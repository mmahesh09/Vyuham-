"""DATASET_STORAGE=s3: the bucket is the master copy, and this server's disk is only a cache (app/files.py)."""

from __future__ import annotations

import os

import pandas as pd
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import files, versions
from app.config import Settings, get_settings
from app.ingest import write_parquet
from app.models import Dataset
from tests.fake_s3 import use_fake_s3, wipe
from tests.test_query import sign_in, upload


@pytest.fixture
def s3(monkeypatch, data_dir):
    return use_fake_s3(monkeypatch)


@pytest.fixture
def later(monkeypatch):
    """Let recent listings expire without waiting."""
    def go():
        with files._lock:
            files._listings.clear()
    return go


def ids(path) -> list[int]:
    return pd.read_parquet(files.local(path))["id"].tolist()


def write(path, *values):
    write_parquet(pd.DataFrame({"id": list(values)}), path)


def elsewhere(s3, path, tmp_path, *values):
    """Another process replaces the file: the bucket changes, nothing here notices."""
    f = tmp_path / "other.parquet"
    pd.DataFrame({"id": list(values)}).to_parquet(f, index=False)
    s3.objects[files._key(path)] = (f.read_bytes(), {})


def test_local_storage_never_talks_to_a_bucket(data_dir, monkeypatch):
    monkeypatch.setattr(get_settings(), "dataset_storage", "local")
    monkeypatch.setattr(files, "_call", lambda *a, **k: pytest.fail("used the bucket"))
    p = data_dir / "ws" / "a.parquet"
    write(p, 1)
    write(p, 2)
    assert files.exists(p) and ids(p) == [2] and len(versions.list_versions(p)) == 2
    files.remove(p)
    versions.remove_all(p)
    assert not files.exists(p) and versions.list_versions(p) == []


def test_data_versions_and_uploads_survive_losing_the_disk(client, engine, s3, data_dir):
    ws = sign_in(client, engine)
    d = upload(client, b"id,amount\n1,10\n2,20\n", "sales.csv")
    r = client.put(f"/datasets/{d['id']}/file", files={"file": ("sales.csv", b"id,amount\n3,30\n", "text/csv")})
    assert r.status_code == 200, r.text
    wipe(data_dir)
    assert client.get(f"/datasets/{d['id']}/rows").json()["rows"][0]["id"] == 3
    wipe(data_dir)
    kept = client.get(f"/datasets/{d['id']}/versions").json()
    assert [v["row_count"] for v in kept] == [1, 2]
    wipe(data_dir)
    r = client.post(f"/datasets/{d['id']}/versions/{kept[1]['id']}/restore")
    assert r.status_code == 200 and r.json()["row_count"] == 2, r.text
    wipe(data_dir)
    assert client.post(f"/datasets/{d['id']}/reprocess", json={}).status_code == 200  # reads the original upload
    assert all(k.startswith(f"data/{ws}/") for k in s3.objects)


def test_a_failed_upload_changes_nothing(s3, data_dir):
    p = data_dir / "ws" / "a.parquet"
    write(p, 1)
    before = dict(s3.objects)
    s3.fail = {"put_object"}
    with pytest.raises(files.StorageError):
        write(p, 2)
    s3.fail = set()
    assert ids(p) == [1] and s3.objects == before  # no new data, and no version of a file that wasn't replaced
    assert [f.name for f in p.parent.glob("*.tmp")] == []


def test_an_unreachable_store_is_never_an_empty_one(s3, data_dir, later):
    p = data_dir / "ws" / "a.parquet"
    write(p, 1)
    later()
    s3.down = True
    assert files.exists(p) and ids(p) == [1]  # reading goes on from the copy here
    with pytest.raises(files.StorageError):
        files.local(p, fresh=True)  # but nothing may build on a copy that might be old
    wipe(data_dir)
    for check in (files.exists, files.local):
        with pytest.raises(files.StorageError):
            check(p)


def test_people_see_a_clear_message_when_the_store_is_down(client, engine, s3, data_dir, later):
    sign_in(client, engine)
    d = upload(client, b"id\n1\n", "sales.csv")
    wipe(data_dir)
    later()
    s3.down = True
    r = client.get(f"/datasets/{d['id']}/rows")
    assert r.status_code == 503 and "can't be reached" in r.json()["detail"]
    r = client.post(f"/datasets/{d['id']}/reprocess", json={})
    assert r.status_code == 503, r.text  # not "the original file is no longer stored"


def test_changes_from_another_process_are_picked_up(s3, data_dir, tmp_path, later):
    p = data_dir / "ws" / "a.parquet"
    write(p, 1)
    assert ids(p) == [1]
    elsewhere(s3, p, tmp_path, 7)
    assert ids(p) == [1]  # a recent listing is trusted for a few seconds
    assert pd.read_parquet(files.local(p, fresh=True))["id"].tolist() == [7]
    elsewhere(s3, p, tmp_path, 8)
    later()
    assert ids(p) == [8]


def test_a_pipeline_adds_to_the_stored_table_not_the_old_copy_here(client, engine, s3, data_dir, tmp_path):
    from tests.test_pipeline_data_safety import dataset_named, load

    ws = sign_in(client, engine)
    assert load(client, b"id,amount\n1,1\n", "Seed", mode="append")["status"] == "success"
    p = data_dir / ws / f"{dataset_named(client, 'Target')['id']}.parquet"
    pd.DataFrame({"id": [1, 2], "amount": [1, 2]}).to_parquet(tmp_path / "x.parquet", index=False)
    s3.objects[files._key(p)] = ((tmp_path / "x.parquet").read_bytes(), {})  # another process added row 2
    assert load(client, b"id,amount\n3,3\n", "More", mode="append")["status"] == "success"
    assert sorted(ids(p)) == [1, 2, 3]


def test_losing_step_results_only_costs_a_recompute(client, engine, s3, data_dir):
    from tests.test_pipelines_pro import CUSTOMERS, ORDERS, make, run, transforms_graph

    ws = sign_in(client, engine)
    p = make(client, transforms_graph(upload(client, ORDERS, "orders.csv")["id"], upload(client, CUSTOMERS, "customers.csv")["id"]))
    first = run(client, p["id"])
    assert first["status"] == "success", first
    assert (data_dir / ws / "_pipeline_runs").exists()
    wipe(data_dir)
    again = run(client, p["id"], mode="from", node_id="calc")
    assert again["status"] == "success" and again["steps"]["w"]["rows"] == first["steps"]["w"]["rows"], again


def test_readiness_reports_the_bucket(client, engine, s3):
    assert client.get("/health/ready").json()["checks"]["file_storage"] == "ok"
    s3.down = True
    r = client.get("/health/ready")
    assert r.status_code == 503 and r.json()["checks"]["file_storage"] == "fail"


def test_nothing_is_downloaded_twice(s3, data_dir, later):
    p = data_dir / "ws" / "a.parquet"
    write(p, 1)
    wipe(data_dir)
    s3.calls.clear()
    for _ in range(3):
        ids(p)
        later()
    assert s3.calls.count("get_object") == 1
    s3.calls.clear()
    ids(p)
    ids(p)
    assert s3.calls == ["list_objects_v2"]  # one listing serves every dataset in the workspace


def test_files_from_before_the_store_was_turned_on_still_work(data_dir, monkeypatch):
    monkeypatch.setattr(get_settings(), "dataset_storage", "local")
    p = data_dir / "ws" / "a.parquet"
    write(p, 1)
    s3 = use_fake_s3(monkeypatch)
    assert files.exists(p) and ids(p) == [1]
    write(p, 2)
    wipe(data_dir)
    assert ids(p) == [2] and [v["row_count"] for v in versions.list_versions(p)] == [1, 1] and len(s3.objects) == 2


def test_old_versions_are_dropped_and_keep_their_dates(s3, data_dir, monkeypatch):
    monkeypatch.setattr(get_settings(), "dataset_versions_kept", 2)
    p = data_dir / "ws" / "a.parquet"
    write(p, 0)
    os.utime(p, (1_700_000_000, 1_700_000_000))
    files.save(p)
    for i in range(1, 3):
        write(p, i)
    wipe(data_dir)
    listed = versions.list_versions(p)
    assert len(listed) == 3 and listed[-1]["written_at"].startswith("2023-11-14")
    write(p, 9)
    assert len(versions.list_versions(p)) == 3 and len(s3.objects) == 3


def test_deleting_a_workspace_deletes_only_its_files(s3, data_dir):
    s3.page = 2  # several pages of listing
    for ws in ("ws1", "ws10"):
        for n in "abc":
            write(data_dir / ws / f"{n}.parquet", 1)
    files.remove_tree(data_dir / "ws1")
    assert sorted(s3.objects) == [f"data/ws10/{n}.parquet" for n in "abc"]
    assert not files.exists(data_dir / "ws1" / "a.parquet") and files.exists(data_dir / "ws10" / "a.parquet")


def test_deleting_a_dataset_deletes_every_copy(client, engine, s3):
    sign_in(client, engine)
    d = upload(client, b"id\n1\n", "sales.csv")
    client.put(f"/datasets/{d['id']}/file", files={"file": ("sales.csv", b"id\n2\n", "text/csv")})
    assert client.delete(f"/datasets/{d['id']}").status_code == 204
    assert s3.objects == {}


def test_a_failed_first_upload_leaves_no_dataset(client, engine, s3):
    sign_in(client, engine)
    s3.fail = {"put_object"}
    r = client.post("/datasets", files={"file": ("sales.csv", b"id\n1\n", "text/csv")})
    assert r.status_code == 503, r.text
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert db.scalars(select(Dataset)).all() == []


def test_paths_outside_the_data_folder_are_refused(s3, data_dir, tmp_path):
    for p in (tmp_path / "x", data_dir, data_dir / ".." / "x"):
        with pytest.raises(ValueError):
            files._key(p)


def test_a_listing_that_started_before_a_write_isnt_kept(s3, data_dir, monkeypatch):
    p = data_dir / "ws" / "a.parquet"
    real = s3.list_objects_v2

    def slow(**k):
        page = real(**k)
        monkeypatch.setattr(s3, "list_objects_v2", real)
        write(p, 1)  # lands while the listing is on its way back
        return page

    monkeypatch.setattr(s3, "list_objects_v2", slow)
    files._listing(p.parent)
    wipe(data_dir)
    assert files.exists(p)


def test_a_slow_download_never_lands_on_a_newer_file(s3, data_dir, tmp_path):
    import threading

    p = data_dir / "ws" / "a.parquet"
    write(p, 1)
    wipe(data_dir)
    started, go, real = threading.Event(), threading.Event(), s3.get_object

    def slow(**k):
        got = real(**k)
        if not started.is_set():
            started.set()
            go.wait(10)
        return got

    s3.get_object = slow
    reader = threading.Thread(target=files.local, args=(p,))
    reader.start()
    assert started.wait(10)
    elsewhere(s3, p, tmp_path, 1, 2)
    seen = []
    writer = threading.Thread(target=lambda: seen.append(files.local(p, fresh=True)))
    writer.start()
    writer.join(0.3)
    assert not seen  # waits for the old download rather than racing it
    go.set()
    reader.join(10)
    writer.join(10)
    assert pd.read_parquet(p)["id"].tolist() == [1, 2]


def test_s3_needs_its_settings():
    with pytest.raises(ValueError, match="DATASET_STORAGE=s3 needs"):
        Settings(_env_file=None, dataset_storage="s3")
