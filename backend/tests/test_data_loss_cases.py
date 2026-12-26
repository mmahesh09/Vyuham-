"""Cases where a sync, a dynamic table or a pipeline could lose, repeat or change rows without saying so."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pandas as pd
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import dynamic_tables as dt
from app import jobs, sync
from app.config import get_settings
from app.ingest import profile_frame
from app.models import Dataset, DynamicTable, Pipeline, PipelineRun
from app.routers.datasets import parquet_path
from tests.test_incremental_sync import T0, connect, db_path, do_sync, run as sql, settings, source  # noqa: F401
from tests.test_pipelines_pro import dataset_named, edge, make, node, run, table
from tests.test_query import sign_in, upload

UTC = timezone.utc


def stored(ws, ds_id) -> pd.DataFrame:
    return pd.read_parquet(parquet_path(ws, ds_id))


# ---------- syncs ----------


def test_a_sync_with_nothing_new_doesnt_look_interrupted(client, engine, source):  # noqa: F811
    _, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id")
    for _ in range(3):
        r = do_sync(engine, ds_id)
    assert r.notes == ["No rows changed since the last sync."]


def test_a_key_with_an_empty_part_still_identifies_its_row(client, engine, source):  # noqa: F811
    ws, ds_id = connect(client, engine, db_path(source))
    sql(source, "INSERT INTO orders VALUES (4, NULL, 5, ?)", T0 + timedelta(minutes=9))
    settings(client, ds_id, strategy="upsert", cursor="updated_at", primary_key=["id", "customer"], detect_deletes=True)
    for _ in range(3):  # each sync reads the row at the checkpoint again
        do_sync(engine, ds_id)
    assert sorted(stored(ws, ds_id)["id"]) == [1, 2, 3, 4]


def test_text_codes_keep_their_zeros_when_a_batch_is_all_digits(client, engine, source):  # noqa: F811
    ws, ds_id = connect(client, engine, db_path(source))
    sql(source, "UPDATE orders SET customer = 'C-' || id")
    settings(client, ds_id, strategy="upsert", cursor="updated_at", primary_key=["customer"], detect_deletes=True)
    do_sync(engine, ds_id)
    sql(source, "INSERT INTO orders VALUES (4, '00123', 5, ?)", T0 + timedelta(minutes=9))
    sql(source, "INSERT INTO orders VALUES (5, '1.10', 5, ?)", T0 + timedelta(minutes=10))
    for _ in range(2):
        do_sync(engine, ds_id)
    assert sorted(stored(ws, ds_id)["customer"]) == ["00123", "1.10", "C-1", "C-2", "C-3"]


@pytest.mark.parametrize("ask", ["settings", "backfill"])
def test_a_full_read_asked_for_during_a_sync_still_happens(client, engine, source, monkeypatch, ask):  # noqa: F811
    _, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id")
    do_sync(engine, ds_id)
    sql(source, "INSERT INTO orders VALUES (4, 'Cara', 10, ?)", T0)
    real = sync.stream

    def asks(*a, **k):
        with Session(engine) as s:
            ds = s.get(Dataset, ds_id)
            if ask == "settings":  # what PUT /sync-settings stores
                ds.sync_strategy, ds.sync_config = "upsert", {"cursor": "updated_at", "primary_key": ["id"]}
            ds.sync_state = {**({} if ask == "settings" else ds.sync_state), "backfill": True}
            s.commit()
        yield from real(*a, **k)

    monkeypatch.setattr(sync, "stream", asks)
    do_sync(engine, ds_id)
    monkeypatch.setattr(sync, "stream", real)
    assert do_sync(engine, ds_id).trigger == "backfill"


def test_codes_with_leading_zeros_stay_text():
    out = profile_frame(pd.DataFrame({"zip": ["02134", "10001"], "qty": ["0", "12"], "price": ["0.5", "1,200"], "day": ["01/02/2026", "03/02/2026"]}))
    assert [c.type for c in out.columns] == ["text", "number", "number", "date"]
    assert list(out.frame["zip"]) == ["02134", "10001"]


# ---------- dynamic tables ----------


def _replace(engine, ds_id, frame):
    """The source's next version, as a sync would leave it."""
    with Session(engine) as s:
        ds = s.get(Dataset, ds_id)
        frame.to_parquet(parquet_path(ds.workspace_id, ds_id), index=False)
        ds.row_count, ds.last_synced_at = len(frame), datetime.now(UTC)
        s.commit()


def test_an_incremental_table_picks_up_more_rows_for_its_newest_day(client, engine):
    ws = sign_in(client, engine)
    src = upload(client, b"day,amount\n2026-11-01,10\n2026-11-02,20\n", "sales.csv")["id"]
    t = client.post("/dynamic-tables", json={"name": "Daily", "sql": "SELECT day, SUM(amount) AS total FROM sales GROUP BY day",
                                             "refresh_mode": "incremental", "watermark_column": "day"}).json()
    more = pd.concat([stored(ws, src), pd.DataFrame({"day": pd.to_datetime(["2026-11-02", "2026-11-03"]), "amount": [5, 7]})], ignore_index=True)
    _replace(engine, src, more)
    for _ in range(2):
        client.post(f"/dynamic-tables/{t['id']}/refresh", json={})
    assert client.get(f"/dynamic-tables/{t['id']}/refreshes").json()[0]["mode"] == "incremental"
    out = stored(ws, t["dataset_id"]).sort_values("day")
    assert [int(v) for v in out["total"]] == [10, 25, 7]


def test_a_change_that_lands_during_a_refresh_isnt_missed(client, engine, monkeypatch):
    from app import materialize

    sign_in(client, engine)
    src = upload(client, b"day,amount\n2026-11-01,10\n", "sales.csv")["id"]
    t = client.post("/dynamic-tables", json={"name": "Copy", "sql": "SELECT * FROM sales", "on_upstream_change": True}).json()
    real = materialize.build

    def build(db, *a, **k):
        out = real(db, *a, **k)
        db.get(Dataset, src).last_synced_at = datetime.now(UTC)
        db.commit()
        return out

    monkeypatch.setattr(materialize, "build", build)
    client.post(f"/dynamic-tables/{t['id']}/refresh", json={})
    with Session(engine) as s:
        assert [x.id for x, _ in dt.find_due(s, datetime.now(UTC))] == [t["id"]]


def test_a_slow_sync_that_finishes_after_a_refresh_counts_as_a_change(client, engine):
    sign_in(client, engine)
    src = upload(client, b"day,amount\n2026-11-01,10\n", "sales.csv")["id"]
    t = client.post("/dynamic-tables", json={"name": "Copy", "sql": "SELECT * FROM sales", "on_upstream_change": True}).json()
    now = datetime.now(UTC)
    with Session(engine) as s:
        ds, row = s.get(Dataset, src), s.get(DynamicTable, t["id"])
        row.last_refresh_at = now - timedelta(minutes=2)
        ds.last_synced_at = ds.sync_started_at = now - timedelta(minutes=5)  # a sync records when it began
        ds.sync_finished_at = now - timedelta(minutes=1)
        s.commit()
        assert [x.id for x, _ in dt.find_due(s, now)] == [t["id"]]


# ---------- pipelines ----------


def test_a_full_workspace_fails_the_run_instead_of_leaving_it_running(client, engine, monkeypatch):
    sign_in(client, engine)
    src = upload(client, b"id,v\n1,2\n", "a.csv")["id"]
    p = make(client, {"nodes": [node("s", "S", {"type": "source", "name": "src", "dataset_id": src}),
                                node("w", "W", {"type": "destination", "target_name": "Out"})], "edges": [edge("s", "w")]})
    monkeypatch.setattr(get_settings(), "max_workspace_datasets", 1)
    r = run(client, p["id"])
    assert r["status"] == "failed" and "limit of 1 datasets" in r["error"]


def test_a_backfill_window_never_adds_rows_from_outside_it(client, engine):
    ws = sign_in(client, engine)
    a = upload(client, b"id,day\n1,2026-11-01\n2,2026-11-02\n", "a.csv")["id"]
    b = upload(client, b"id,happened\n3,2026-11-01\n4,2026-11-02\n", "b.csv")["id"]
    p = make(client, {
        "nodes": [node("a", "A", {"type": "source", "name": "src_a", "dataset_id": a}), node("b", "B", {"type": "source", "name": "src_b", "dataset_id": b}),
                  node("r", "R", {"type": "rename", "name": "r", "columns": [{"from": "happened", "to": "day"}]}),
                  node("u", "U", {"type": "union", "name": "u"}), node("w", "W", {"type": "destination", "target_name": "Out"})],
        "edges": [edge("b", "r"), edge("a", "u"), edge("r", "u"), edge("u", "w")]})
    assert run(client, p["id"])["status"] == "success"
    r = client.post(f"/pipelines/{p['id']}/runs", json={"backfill": {"column": "day", "start": "2026-11-01", "end": "2026-11-01", "every": "day"}})
    assert r.status_code == 202, r.text
    assert sorted(table(ws, dataset_named(client, "Out")["id"])["id"]) == [1, 2, 3, 4]


def test_a_merge_on_digit_codes_doesnt_repeat_rows(client, engine):
    ws = sign_in(client, engine)
    src = upload(client, b"id,v\n1,2\n2,3\n", "a.csv")["id"]
    p = make(client, {"nodes": [node("s", "S", {"type": "source", "name": "src", "dataset_id": src}),
                                node("q", "Q", {"type": "sql", "name": "q", "sql": "SELECT lpad(CAST(id AS VARCHAR), 1, '0') AS code, v FROM src"}),
                                node("w", "W", {"type": "destination", "target_name": "Out", "mode": "merge", "keys": ["code"]})],
                      "edges": [edge("s", "q"), edge("q", "w")]})
    for _ in range(2):
        r = run(client, p["id"])
        assert r["status"] == "success", r["error"]
    assert list(table(ws, dataset_named(client, "Out")["id"])["code"].astype(str)) == ["1", "2"]


def _one_good_one_bad(client, **extra):
    """Writes "Good" (append), then a second branch fails."""
    src = upload(client, b"id,v\n1,2\n2,x\n", "a.csv")["id"]
    return make(client, {
        "nodes": [node("s", "S", {"type": "source", "name": "src", "dataset_id": src}),
                  node("w", "W", {"type": "destination", "target_name": "Good", "mode": "append"}),
                  node("gate", "Wait", {"type": "sql", "name": "gate", "sql": "SELECT * FROM src"}),
                  node("c", "C", {"type": "cast", "name": "c", "columns": [{"column": "v", "type": "number"}], "on_error": "fail"}),
                  node("w2", "W2", {"type": "destination", "target_name": "Other", "mode": "append"})],
        "edges": [edge("s", "w"), edge("s", "gate"), edge("gate", "c"), edge("c", "w2")]}, **extra)


def test_retrying_the_failed_step_doesnt_write_finished_tables_again(client, engine):
    ws = sign_in(client, engine)
    p = _one_good_one_bad(client)
    first = run(client, p["id"])
    assert first["status"] == "failed" and first["steps"]["w"]["status"] == "success"
    again = run(client, p["id"], retry_of=first["id"], only_steps=["c"])
    assert again["steps"]["w"]["status"] == "success" and again["steps"]["c"]["status"] == "failed"
    assert len(table(ws, dataset_named(client, "Good")["id"])) == 2


def _scheduled(engine, pid):
    with Session(engine) as s:
        p = s.get(Pipeline, pid)
        p.schedule, p.hour, p.enabled = "daily", 0, True
        p.created_at = datetime.now(UTC) - timedelta(days=3)
        s.commit()


def test_the_schedules_own_retry_doesnt_write_finished_tables_again(client, engine):
    ws = sign_in(client, engine)
    p = _one_good_one_bad(client)
    _scheduled(engine, p["id"])
    now = datetime.now(UTC).replace(hour=1)
    with Session(engine) as s:
        jobs.tick(s, now)
        s.query(jobs.JobRun).filter_by(kind=jobs.PIPELINE).update({"finished_at": now - timedelta(hours=2)})
        s.commit()
        jobs.tick(s, now)
        runs = s.scalars(select(PipelineRun).where(PipelineRun.pipeline_id == p["id"])).all()
        assert len(runs) >= 2 and {r.status for r in runs} == {"failed"}  # it is still retried
    assert len(table(ws, dataset_named(client, "Good")["id"])) == 2


def test_a_cancelled_scheduled_run_isnt_started_again(client, engine, monkeypatch):
    from app import pipelines

    sign_in(client, engine)
    p = _one_good_one_bad(client)
    _scheduled(engine, p["id"])

    def cancelled(db, r):
        r.status, r.error, r.finished_at = "cancelled", "Cancelled.", datetime.now(UTC)
        db.commit()
        return r

    monkeypatch.setattr(pipelines, "execute", cancelled)
    now = datetime.now(UTC).replace(hour=1)
    with Session(engine) as s:
        jobs.tick(s, now)
        assert s.query(jobs.JobRun).filter_by(kind=jobs.PIPELINE).one().status == "done"


def test_a_table_two_pipelines_add_to_keeps_both_sources(client, engine):
    from app.models import LineageEdge

    sign_in(client, engine)
    sources = {upload(client, b"id,v\n%d,2\n" % i, f"{n}.csv")["id"] for i, n in enumerate(("north", "south"))}
    for src in sources:
        p = make(client, {"nodes": [node("s", "S", {"type": "source", "name": "src", "dataset_id": src}),
                                    node("w", "W", {"type": "destination", "target_name": "Out", "mode": "append"})], "edges": [edge("s", "w")]}, name=src)
        for _ in range(2):  # and running again doesn't repeat them
            assert run(client, p["id"])["status"] == "success"
    with Session(engine) as s:
        edges = s.scalars(select(LineageEdge.from_id).where(LineageEdge.to_id == dataset_named(client, "Out")["id"])).all()
    assert sorted(edges) == sorted(sources)
