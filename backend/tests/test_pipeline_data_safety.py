"""Pipelines must not lose or corrupt rows."""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine

from app.db import Base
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
