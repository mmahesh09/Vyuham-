"""Pipelines must not lose or corrupt rows: dropped duplicates, runs writing at once."""

from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app import pipelines as pl
from app.db import Base
from app.models import Pipeline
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
