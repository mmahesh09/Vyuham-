"""Pipelines must not lose or corrupt rows: dropped duplicates, runs writing at once, late rows, checks after a write."""

from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app import pipelines as pl
from app.db import Base
from app.models import Pipeline, QualityRun
from tests.test_pipelines_pro import dataset_named, edge, make, node, run, table
from tests.test_query import sign_in, upload


@pytest.fixture
def engine(engine, tmp_path):
    """Threads need a connection each; the shared in-memory SQLite has one for everybody."""
    if engine.dialect.name == "postgresql":
        yield engine
        return
    eng = create_engine(f"sqlite:///{tmp_path / 'test.db'}", connect_args={"check_same_thread": False, "timeout": 30})
    Base.metadata.create_all(eng)
    yield eng
    eng.dispose()


def writer(dataset_id: str, checks=None, target="Target", **dest):
    nodes = [node("s", "Source", {"type": "source", "name": "src", "dataset_id": dataset_id})]
    edges = []
    if checks:
        nodes.append(node("v", "Check", {"type": "validate", "name": "checked", "checks": checks, "on_fail": "drop"}))
        edges = [edge("s", "v"), edge("v", "w")]
    nodes.append(node("w", "Write", {"type": "destination", "target_name": target, **dest}))
    return {"nodes": nodes, "edges": edges or [edge("s", "w")]}


def load(client, csv: bytes, name: str, **dest):
    r = run(client, make(client, writer(upload(client, csv, f"{name}.csv")["id"], **dest), name=name)["id"])
    return r


def ids(ws, client, target="Target"):
    return sorted(int(i) for i in table(ws, dataset_named(client, target)["id"])["id"])


# ---------- dropping duplicates ----------


def _drop(client, ws, csv, checks):
    r = load(client, csv, "Drop", checks=checks)
    assert r["status"] == "success", r["error"]
    return r, table(ws, dataset_named(client, "Target")["id"])


def test_dropping_duplicates_keeps_the_first_row_of_each(client, engine):
    ws = sign_in(client, engine)
    r, out = _drop(client, ws, b"id,amount\n1,10\n1,11\n2,20\n1,12\n", [{"type": "unique", "column": "id"}])
    assert out[["id", "amount"]].astype(int).values.tolist() == [[1, 10], [2, 20]]
    assert r["steps"]["v"]["checks"][0]["failed_rows"] == r["steps"]["v"]["rows_rejected"] == 2


def test_dropping_duplicates_keeps_rows_with_an_empty_value(client, engine):
    ws = sign_in(client, engine)
    _, out = _drop(client, ws, b"id,amount\n,1\n,2\n3,3\n3,4\n5,5\n", [{"type": "unique", "column": "id"}])
    assert sorted(out["amount"].astype(int)) == [1, 2, 3, 5]


def test_the_duplicate_kept_is_one_that_passes_the_other_checks(client, engine):
    ws = sign_in(client, engine)
    checks = [{"type": "unique", "column": "id"}, {"type": "expression", "sql": "amount > 0"}]
    _, out = _drop(client, ws, b"id,amount\n1,-5\n1,10\n2,20\n", checks)
    assert out[["id", "amount"]].astype(int).values.tolist() == [[1, 10], [2, 20]]


# ---------- two runs writing one table ----------


def _run_together(client, engine, monkeypatch, pipeline_ids):
    """Execute one run of each pipeline at the same time, with the read-to-write gap held open."""
    import app.ingest

    real, inside, most, guard = app.ingest.write_parquet, 0, 0, threading.Lock()

    def slow(*a, **k):
        nonlocal inside, most
        with guard:
            inside += 1
            most = max(most, inside)
        time.sleep(0.5)
        try:
            return real(*a, **k)
        finally:
            with guard:
                inside -= 1

    monkeypatch.setattr(app.ingest, "write_parquet", slow)
    start = threading.Barrier(len(pipeline_ids))

    def go(pid):
        with Session(engine, expire_on_commit=False) as db:
            db.info["rls_bypass"] = True
            p = db.get(Pipeline, pid)
            r = pl.start_run(db, p, "schedule", p.created_by)
            start.wait(10)
            r = pl.execute(db, r)
            return r.status, r.error

    with ThreadPoolExecutor(len(pipeline_ids)) as pool:
        results = list(pool.map(go, pipeline_ids))
    assert results == [("success", None)] * len(pipeline_ids)
    return most


def _pipelines(client, mode, **dest):
    out = []
    for i in range(2):
        ds = upload(client, f"id,amount\n{i + 10},1\n".encode(), f"part{i}.csv")["id"]
        out.append(make(client, writer(ds, mode=mode, **dest), name=f"P{i}")["id"])
    return out


@pytest.mark.parametrize("mode", ["append", "merge"])
def test_runs_writing_one_table_at_once_keep_every_row(client, engine, monkeypatch, mode):
    ws = sign_in(client, engine)
    assert load(client, b"id,amount\n1,1\n", "Seed")["status"] == "success"
    assert _run_together(client, engine, monkeypatch, _pipelines(client, mode, keys=["id"])) == 1
    assert ids(ws, client) == [1, 10, 11]


def test_runs_creating_one_table_at_once_share_it(client, engine, monkeypatch):
    ws = sign_in(client, engine)
    _run_together(client, engine, monkeypatch, _pipelines(client, "append"))
    assert [d["name"] for d in client.get("/datasets").json() if d["name"].startswith("Target")] == ["Target"]
    assert ids(ws, client) == [10, 11]


def test_different_tables_dont_wait_for_each_other(client, engine):
    ws = sign_in(client, engine)
    for name in ("One", "Two"):
        assert load(client, b"id,amount\n1,1\n", f"{name} source", target=name)["status"] == "success"
    with Session(engine) as db, pl._write_lock(db, dataset_named(client, "One")["id"]):  # a long write to One is under way
        assert load(client, b"id,amount\n2,2\n", "More", target="Two", mode="append")["status"] == "success"
    assert ids(ws, client, "Two") == [1, 2]


# ---------- late rows ----------

FIRST = b"id,amount,day\n1,10,2026-11-01\n2,20,2026-11-05\n"
# 3 is late but inside two days, 4 is older than that, 2 changed on the newest day, 5 is new, 6 has no date.
SECOND = b"id,amount,day\n3,30,2026-11-04\n4,40,2026-10-01\n2,25,2026-11-05\n5,50,2026-11-06\n6,60,\n"


def test_lookback_brings_in_late_rows_and_reports_the_rest(client, engine):
    ws = sign_in(client, engine)
    dest = {"mode": "incremental", "watermark": "day", "lookback_minutes": 2 * 1440, "keys": ["id"]}
    assert load(client, FIRST, "First", **dest)["status"] == "success"
    r = load(client, SECOND, "Second", **dest)
    assert r["status"] == "success", r["error"]
    out = table(ws, dataset_named(client, "Target")["id"])
    assert dict(zip(out["id"].astype(int), out["amount"].astype(int))) == {1: 10, 2: 25, 3: 30, 5: 50}
    log = " ".join(r["steps"]["w"]["logs"])
    assert "1 of them replaced a row" in log and "Skipped 1 rows before 2026-11-03" in log and "Skipped 1 rows with an empty day" in log


def test_incremental_without_lookback_says_what_it_skipped(client, engine):
    ws = sign_in(client, engine)
    dest = {"mode": "incremental", "watermark": "day"}
    load(client, FIRST, "First", **dest)
    r = load(client, SECOND, "Second", **dest)
    assert ids(ws, client) == [1, 2, 5]
    log = " ".join(r["steps"]["w"]["logs"])
    assert "Skipped 3 rows at or before 2026-11-05" in log and "Skipped 1 rows with an empty day" in log


@pytest.mark.parametrize("dest,problem", [
    ({"lookback_minutes": 60}, "needs key columns"),
    ({"lookback_minutes": 99999, "keys": ["id"]}, "between 0 minutes and 7 days"),
    ({"lookback_minutes": "60", "keys": ["id"]}, "between 0 minutes and 7 days"),
])
def test_lookback_settings_are_checked(client, engine, dest, problem):
    sign_in(client, engine)
    ds = upload(client, FIRST, "first.csv")["id"]
    p = make(client, writer(ds, mode="incremental", watermark="day", **dest))
    assert any(problem in m for m in p["problems"])


def test_lookback_needs_a_date_watermark(client, engine):
    sign_in(client, engine)
    dest = {"mode": "incremental", "watermark": "id", "lookback_minutes": 60, "keys": ["id"]}
    load(client, FIRST, "First", **dest)
    r = load(client, SECOND, "Second", **dest)
    assert r["status"] == "failed" and "needs a date or time watermark" in r["error"]


# ---------- quality checks after a write ----------


def test_a_write_is_checked_and_a_failed_blocking_rule_stops_readers(client, engine):
    sign_in(client, engine)
    assert load(client, b"id,amount\n1,10\n", "Seed")["status"] == "success"
    target = dataset_named(client, "Target")["id"]
    rule = client.post(f"/datasets/{target}/quality/rules", json={"kind": "unique", "column": "id", "blocking": True})
    assert rule.status_code == 201, rule.text
    r = load(client, b"id,amount\n1,11\n", "More", mode="append")
    assert r["status"] == "success" and "Its quality checks failed" in " ".join(r["steps"]["w"]["logs"])
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        last = db.scalars(select(QualityRun).where(QualityRun.dataset_id == target).order_by(QualityRun.created_at.desc())).first()
        assert (last.trigger, last.status, last.blocked, last.row_count) == ("refresh", "fail", True, 2)
    reader = run(client, make(client, writer(target, target="Copy"), name="Reader")["id"])
    assert reader["status"] == "failed" and "Quality gate" in reader["error"]
