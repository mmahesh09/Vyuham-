"""Pipelines: merge (upsert by key) destinations, and running one pipeline after another succeeds."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import jobs
from app.models import Pipeline, PipelineRun
from tests.test_pipelines_pro import dataset_named, edge, make, node, run, table
from tests.test_query import sign_in, upload

BASE = b"id,amount\n1,10\n2,20\n"
CHANGES = b"id,amount\n2,25\n3,30\n"


def writer(dataset_id: str, keys=("id",), mode="merge", target="Target"):
    return {
        "nodes": [
            node("s", "Source", {"type": "source", "name": "src", "dataset_id": dataset_id}),
            node("w", "Write", {"type": "destination", "target_name": target, "layer": "silver", "mode": mode, "keys": list(keys)}),
        ],
        "edges": [edge("s", "w")],
    }


def test_merge_updates_matching_rows_and_adds_new_ones(client, engine):
    ws = sign_in(client, engine)
    base, changes = upload(client, BASE, "base.csv")["id"], upload(client, CHANGES, "changes.csv")["id"]
    first = run(client, make(client, writer(base), name="Load")["id"])
    assert first["status"] == "success", first["error"]
    second = run(client, make(client, writer(changes), name="Changes")["id"])
    assert second["status"] == "success", second["error"]
    assert any("1 updated, 1 added" in line for line in second["steps"]["w"]["logs"])
    target = table(ws, dataset_named(client, "Target")["id"]).sort_values("id")
    assert target[["id", "amount"]].astype(int).values.tolist() == [[1, 10], [2, 25], [3, 30]]


def test_merge_refuses_duplicate_and_empty_keys(client, engine):
    sign_in(client, engine)
    dupes = upload(client, b"id,amount\n4,1\n4,2\n", "dupes.csv")["id"]
    r = run(client, make(client, writer(dupes), name="Dupes")["id"])
    assert r["status"] == "failed" and "share a key" in r["error"]
    blanks = upload(client, b"id,amount\n,5\n6,7\n", "blanks.csv")["id"]
    r = run(client, make(client, writer(blanks), name="Blanks")["id"])
    assert r["status"] == "failed" and "empty key" in r["error"]


def test_merge_needs_keys_that_exist(client, engine):
    sign_in(client, engine)
    base = upload(client, BASE, "base.csv")["id"]
    p = make(client, writer(base, keys=()), name="No keys")
    assert any("need at least one key column" in m for m in p["problems"])
    r = client.post("/pipelines/check", json={"graph": writer(base, keys=("customer",))}).json()
    assert "no key column customer" in str(r)


# ---------- triggers ----------


def _tick(engine):
    with Session(engine) as db:
        jobs.tick(db)


def _runs(engine, pid):
    with Session(engine) as db:
        return db.scalars(select(PipelineRun).where(PipelineRun.pipeline_id == pid).order_by(PipelineRun.created_at)).all()


def _chain(client, engine):
    sign_in(client, engine)
    base = upload(client, BASE, "base.csv")["id"]
    a = make(client, writer(base, mode="replace", target="A out"), name="A")
    b = make(client, writer(base, mode="replace", target="B out"), name="B")
    c = make(client, writer(base, mode="replace", target="C out"), name="C")
    return a, b, c


def test_a_pipeline_runs_once_after_its_upstream_succeeds(client, engine):
    a, b, c = _chain(client, engine)
    assert client.put(f"/pipelines/{b['id']}/triggers", json={"after": [a["id"]]}).json()["run_after"] == [a["id"]]
    assert client.put(f"/pipelines/{c['id']}/triggers", json={"after": [b["id"]]}).status_code == 200
    _tick(engine)
    assert _runs(engine, b["id"]) == []  # nothing upstream has run since the trigger was set
    up = run(client, a["id"])
    _tick(engine)  # B runs for A's run
    _tick(engine)  # C runs for B's run; B doesn't run again
    b_runs, c_runs = _runs(engine, b["id"]), _runs(engine, c["id"])
    assert [(r.trigger, r.status, r.triggered_by_run_id) for r in b_runs] == [("upstream", "success", up["id"])]
    assert [(r.trigger, r.triggered_by_run_id) for r in c_runs] == [("upstream", b_runs[0].id)]


def test_failed_and_partial_upstream_runs_dont_trigger(client, engine):
    a, b, _ = _chain(client, engine)
    client.put(f"/pipelines/{b['id']}/triggers", json={"after": [a["id"]]})
    run(client, a["id"], mode="node", node_id="s")  # one step only
    _tick(engine)
    assert _runs(engine, b["id"]) == []


def test_trigger_loops_and_bad_ids_are_refused(client, engine):
    a, b, c = _chain(client, engine)
    assert client.put(f"/pipelines/{b['id']}/triggers", json={"after": [a["id"]]}).status_code == 200
    assert client.put(f"/pipelines/{c['id']}/triggers", json={"after": [b["id"]]}).status_code == 200
    r = client.put(f"/pipelines/{a['id']}/triggers", json={"after": [c["id"]]})
    assert r.status_code == 422 and "loop" in r.json()["detail"] and "A → B → C → A" in r.json()["detail"]
    r = client.put(f"/pipelines/{a['id']}/triggers", json={"after": [a["id"]]})
    assert r.status_code == 422 and "itself" in r.json()["detail"]
    assert client.put(f"/pipelines/{a['id']}/triggers", json={"after": ["nope"]}).status_code == 422


def test_other_workspaces_pipelines_cant_be_a_trigger(client, engine):
    a, _, _ = _chain(client, engine)
    sign_in(client, engine, uid="u2", token="tok-2", company="Other")
    base = upload(client, BASE, "base.csv")["id"]
    mine = make(client, writer(base, mode="replace", target="Mine"), name="Mine")
    assert client.put(f"/pipelines/{mine['id']}/triggers", json={"after": [a["id"]]}).status_code == 422


def test_deleting_an_upstream_pipeline_clears_the_trigger(client, engine):
    a, b, _ = _chain(client, engine)
    client.put(f"/pipelines/{b['id']}/triggers", json={"after": [a["id"]]})
    assert client.delete(f"/pipelines/{a['id']}").status_code == 204
    with Session(engine) as db:
        assert db.get(Pipeline, b["id"]).triggers is None
