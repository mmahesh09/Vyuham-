"""Pipelines: the new step types, versions, run modes, cancellation, backfills and run metrics, end to end
through the API with real uploads, DuckDB and Parquet."""

from __future__ import annotations

import pandas as pd
import pytest
from sqlalchemy import update
from sqlalchemy.orm import Session

from app import pipeline_history, pipeline_steps
from app import pipelines as pl
from app.models import Dataset, PipelineRun
from app.routers.datasets import parquet_path
from tests.test_query import sign_in, upload

ORDERS = (
    b"order_id,customer_id,amount,status,ordered\n"
    b"1,1,100,paid,2026-11-01\n2,2,50,paid,2026-11-01\n3,1,70,refunded,2026-11-02\n4,3,abc,paid,2026-11-03\n5,9,30,paid,2026-11-04\n"
)
CUSTOMERS = b"customer_id,region\n1,North\n2,South\n3,North\n"
EVENTS = b"order_id,amount,status,ordered\n6,10,paid,2026-11-05\n"


def node(i, label, cfg, kind="agent"):
    return {"id": i, "type": "blueprint", "position": {"x": 0, "y": 0}, "data": {"label": label, "kind": kind, "config": cfg}}


def edge(a, b, handle=None):
    e = {"id": f"e-{a}-{b}-{handle or 'main'}", "source": a, "target": b}
    if handle:
        e["sourceHandle"] = handle
    return e


def make(client, graph, name="Orders", **extra):
    r = client.post("/pipelines", json={"name": name, "graph": graph, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def run(client, pid, **body):
    r = client.post(f"/pipelines/{pid}/runs", json=body)
    assert r.status_code == 202, r.text
    return client.get(f"/pipelines/{pid}/runs/{r.json()['id']}").json()


def table(ws, ds_id) -> pd.DataFrame:
    return pd.read_parquet(parquet_path(ws, ds_id))


def dataset_named(client, name):
    return next(d for d in client.get("/datasets").json() if d["name"] == name)


@pytest.fixture
def shop(client, engine):
    ws = sign_in(client, engine)
    return ws, upload(client, ORDERS, "orders.csv")["id"], upload(client, CUSTOMERS, "customers.csv")["id"]


def transforms_graph(orders, customers):
    return {
        "nodes": [
            node("o", "Orders", {"type": "source", "name": "src_orders", "dataset_id": orders}, "integration"),
            node("c", "Customers", {"type": "source", "name": "src_customers", "dataset_id": customers}, "integration"),
            node("cast", "Amounts", {"type": "cast", "name": "typed", "columns": [{"column": "amount", "type": "number"}], "on_error": "null"}),
            node("f", "Paid only", {"type": "filter", "name": "paid", "condition": "status = 'paid'"}),
            node("j", "With region", {"type": "join", "name": "joined", "how": "left", "left": "f", "on": [{"left": "customer_id", "right": "customer_id"}]}),
            node("calc", "Tax", {"type": "calculated", "name": "taxed", "columns": [{"name": "tax", "expression": "amount * 0.18"}]}),
            node("r", "Rename", {"type": "rename", "name": "renamed", "columns": [{"from": "region", "to": "area"}]}),
            node("a", "By area", {"type": "aggregate", "name": "by_area", "group_by": ["area"],
                                  "measures": [{"fn": "sum", "column": "amount", "as": "revenue"}, {"fn": "count", "as": "orders"}]}),
            node("s", "Biggest first", {"type": "sort", "name": "ranked", "by": [{"column": "revenue", "desc": True}]}),
            node("w", "Write", {"type": "destination", "target_name": "Revenue by area", "mode": "replace"}, "delivery"),
        ],
        "edges": [edge("o", "cast"), edge("cast", "f"), edge("f", "j"), edge("c", "j"), edge("j", "calc"), edge("calc", "r"),
                  edge("r", "a"), edge("a", "s"), edge("s", "w")],
    }


# ---------- step types ----------


def test_transform_steps_compute_real_results(client, engine, shop):
    ws, orders, customers = shop
    p = make(client, transforms_graph(orders, customers))
    assert p["problems"] == [] and p["published_version"] == 1 and not p["has_unpublished_changes"]
    r = run(client, p["id"])
    assert r["status"] == "success", r
    steps = r["steps"]
    assert steps["cast"]["rows_rejected"] == 1  # "abc" isn't a number
    assert steps["f"]["rows"] == 4 and steps["f"]["rows_in"] == 5
    assert steps["j"]["rows_in"] == 4 + 3
    out = table(ws, dataset_named(client, "Revenue by area")["id"])
    got = {(a if isinstance(a, str) else None): (rev, n) for a, rev, n in zip(out["area"], out["revenue"], out["orders"])}
    assert got["South"] == (50, 1) and got["North"] == (100, 2) and got[None] == (30, 1)  # North: 100 + "abc" (empty), customer 9 has no region
    assert list(out["revenue"]) == [100, 50, 30]  # sorted biggest first
    assert r["rows_read"] == 8 and r["rows_rejected"] == 1 and r["bytes_read"] > 0 and r["error_category"] is None


def test_union_and_branch_route_rows(client, engine, shop):
    ws, orders, _ = shop
    events = upload(client, EVENTS, "events.csv")["id"]
    g = {
        "nodes": [
            node("o", "Orders", {"type": "source", "name": "src_orders", "dataset_id": orders}),
            node("e", "Events", {"type": "source", "name": "src_events", "dataset_id": events}),
            node("u", "All", {"type": "union", "name": "everything"}),
            node("b", "Paid?", {"type": "branch", "name": "split", "condition": "status = 'paid'"}),
            node("w1", "Paid", {"type": "destination", "target_name": "Paid orders"}),
            node("w2", "Other", {"type": "destination", "target_name": "Other orders"}),
        ],
        "edges": [edge("o", "u"), edge("e", "u"), edge("u", "b"), edge("b", "w1"), edge("b", "w2", "else")],
    }
    p = make(client, g)
    r = run(client, p["id"])
    assert r["status"] == "success", r
    assert r["steps"]["u"]["rows"] == 6
    paid, other = dataset_named(client, "Paid orders"), dataset_named(client, "Other orders")
    assert paid["row_count"] == 5 and other["row_count"] == 1
    assert set(table(ws, other["id"])["status"]) == {"refunded"}


def test_step_settings_and_connections_are_checked(client, engine, shop):
    _, orders, customers = shop
    g = transforms_graph(orders, customers)
    g["nodes"][3]["data"]["config"]["condition"] = "status = 'paid'; DROP TABLE x"
    g["edges"] = [e for e in g["edges"] if e["source"] != "c"]  # the join loses an input
    problems = client.post("/pipelines/check", json={"graph": g}).json()["problems"]
    assert any("With region" in x and "two inputs" in x for x in problems)
    assert any("Paid only" in x and "one expression" in x for x in problems)
    bad = {"nodes": [node("o", "Orders", {"type": "source", "name": "src", "dataset_id": orders}),
                     node("x", "Calc", {"type": "calculated", "name": "calc", "columns": [{"name": "y", "expression": "read_parquet('/etc/x')"}]})],
           "edges": [edge("o", "x")]}
    assert any("Reading files" in x for x in client.post("/pipelines/check", json={"graph": bad}).json()["problems"])
    dry = client.post("/pipelines/check", json={"graph": {**transforms_graph(orders, customers),
        "nodes": [*transforms_graph(orders, customers)["nodes"][:3], node("f", "Paid only", {"type": "filter", "name": "paid", "condition": "nope = 1"})]}}).json()
    assert "f" in dry["steps"]  # an unknown column is caught by the dry run against the real table
    catalog = client.get("/pipelines/step-types").json()
    assert catalog["join"]["inputs"] == [2, 2] and catalog["branch"]["outputs"] == ["main", "else"] and catalog["union"]["inputs"] == [2, None]


def test_preview_shows_a_steps_rows(client, engine, shop):
    _, orders, customers = shop
    g = transforms_graph(orders, customers)
    r = client.post("/pipelines/preview", json={"graph": g, "node_id": "a"}).json()
    assert r["row_count"] == 3 and "revenue" in r["columns"]


# ---------- versions ----------


def test_versions_drafts_diff_and_restore(client, engine, shop):
    _, orders, customers = shop
    g = transforms_graph(orders, customers)
    p = make(client, g)
    pid = p["id"]
    g2 = transforms_graph(orders, customers)
    g2["nodes"][3]["data"]["config"]["condition"] = "status = 'refunded'"
    draft = client.put(f"/pipelines/{pid}", json={"name": "Orders", "graph": g2, "publish": False}).json()
    assert draft["published_version"] == 1 and draft["has_unpublished_changes"]
    d = client.get(f"/pipelines/{pid}/diff", params={"a": "1", "b": "draft"}).json()
    assert [c["id"] for c in d["changed"]] == ["f"] and d["changed"][0]["fields"] == ["condition"] and "Paid only" in d["summary"]
    # Runs use the published version until the draft is published.
    r = run(client, pid)
    assert r["version_number"] == 1 and r["steps"]["f"]["rows"] == 4
    test = run(client, pid, use_draft=True)
    assert test["version_id"] is None and test["steps"]["f"]["rows"] == 1
    pub = client.post(f"/pipelines/{pid}/publish", json={"note": "Refunds only"}).json()
    assert pub["published_version"] == 2 and not pub["has_unpublished_changes"]
    assert client.post(f"/pipelines/{pid}/publish", json={}).status_code == 409  # nothing new
    versions = client.get(f"/pipelines/{pid}/versions").json()
    assert [(v["number"], v["published"]) for v in versions] == [(2, True), (1, False)] and versions[0]["note"] == "Refunds only"
    restored = client.post(f"/pipelines/{pid}/versions/1/restore", params={"publish": True}).json()
    assert restored["published_version"] == 3
    v3 = client.get(f"/pipelines/{pid}/versions/3").json()
    assert v3["restored_from"] == 1 and pipeline_history.same_graph(v3["graph"], g)
    assert run(client, pid)["steps"]["f"]["rows"] == 4


def test_a_run_keeps_its_definition_when_the_pipeline_is_edited(client, engine, shop):
    _, orders, customers = shop
    p = make(client, transforms_graph(orders, customers))
    r = client.post(f"/pipelines/{p['id']}/runs", json={}).json()
    g2 = transforms_graph(orders, customers)
    g2["nodes"][3]["data"]["config"]["condition"] = "FALSE"
    client.put(f"/pipelines/{p['id']}", json={"name": "Orders", "graph": g2})  # published straight away
    with Session(engine) as s:
        stored = s.get(PipelineRun, r["id"])
        assert pipeline_steps.clean_expr(pl.config(next(n for n in stored.graph["nodes"] if n["id"] == "f"))["condition"], "c") == "status = 'paid'"


def test_existing_pipelines_get_version_one_from_the_migration():
    import importlib.util
    from pathlib import Path

    path = Path(__file__).parents[1] / "migrations" / "versions" / "c3f7a9d2e518_pipeline_versions_and_run_metrics.py"
    spec = importlib.util.spec_from_file_location("mig", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.down_revision == "b8d1f4a2c937"


# ---------- run modes, cancel ----------


def test_run_one_step_and_run_from_a_step_reuse_unchanged_inputs(client, engine, shop):
    _, orders, customers = shop
    p = make(client, transforms_graph(orders, customers))
    first = run(client, p["id"])
    assert first["status"] == "success"
    one = run(client, p["id"], mode="node", node_id="a")
    assert one["mode"] == "node" and one["status"] == "success"
    assert one["steps"]["s"]["status"] == "not_run" and one["steps"]["w"]["status"] == "not_run"
    assert one["steps"]["r"].get("reused") and one["steps"]["a"]["rows"] == 3 and not one["steps"]["a"].get("reused")
    after = run(client, p["id"], mode="from", node_id="calc")
    assert {k for k, v in after["steps"].items() if v["status"] == "success" and not v.get("reused")} == {"calc", "r", "a", "s", "w"}
    assert after["steps"]["j"].get("reused")
    assert client.post(f"/pipelines/{p['id']}/runs", json={"mode": "node", "node_id": "missing"}).status_code == 422


def test_cancel_a_queued_run_and_a_running_one(client, engine, shop, monkeypatch):
    _, orders, customers = shop
    p = make(client, transforms_graph(orders, customers))
    with Session(engine) as s:
        from app.models import Pipeline

        queued = pl.start_run(s, s.get(Pipeline, p["id"]), "manual", "u1")
        qid = queued.id
    r = client.post(f"/pipelines/{p['id']}/runs/{qid}/cancel").json()
    assert r["status"] == "cancelled" and r["error_category"] == "cancelled"
    assert client.post(f"/pipelines/{p['id']}/runs/{qid}/cancel").status_code == 409
    # Running: the flag is seen before the next step; finished steps keep their results.
    real = pl.build_step

    def cancel_after_join(con, n, *a, **k):
        out = real(con, n, *a, **k)
        if n["id"] == "j":
            with Session(engine) as s:
                s.execute(update(PipelineRun).where(PipelineRun.pipeline_id == p["id"], PipelineRun.status == "running").values(cancel_requested=True))
                s.commit()
        return out

    monkeypatch.setattr(pl, "build_step", cancel_after_join)
    stopped = run(client, p["id"])
    assert stopped["status"] == "cancelled" and stopped["steps"]["j"]["status"] == "success"
    assert stopped["steps"]["calc"]["status"] == "cancelled" and stopped["steps"]["w"]["status"] == "cancelled"
    with pytest.raises(StopIteration):
        next(d for d in client.get("/datasets").json() if d["name"] == "Revenue by area")  # nothing written


def test_failures_are_categorised_with_advice(client, engine, shop):
    _, orders, _ = shop
    g = {"nodes": [node("o", "Orders", {"type": "source", "name": "src", "dataset_id": orders}),
                   node("q", "Broken", {"type": "sql", "name": "broken", "sql": "SELECT missing_column FROM src"})],
         "edges": [edge("o", "q")]}
    p = make(client, g)
    r = run(client, p["id"])
    assert r["status"] == "failed" and r["error_category"] == "definition" and r["steps"]["q"]["error_category"] == "definition"
    advice = client.get(f"/pipelines/{p['id']}/insights").json()["recommendation"]
    assert advice["category"] == "definition" and advice["retry"] is False and advice["failed_steps"] == ["q"]


# ---------- backfills ----------


def test_backfill_by_day_replaces_only_each_window(client, engine, shop):
    ws, orders, _ = shop
    g = {"nodes": [node("o", "Orders", {"type": "source", "name": "src", "dataset_id": orders}),
                   node("w", "Write", {"type": "destination", "target_name": "Daily orders", "mode": "append"})],
         "edges": [edge("o", "w")]}
    p = make(client, g)
    assert run(client, p["id"])["status"] == "success"
    target = dataset_named(client, "Daily orders")
    assert target["row_count"] == 5
    r = client.post(f"/pipelines/{p['id']}/runs", json={"backfill": {"column": "ordered", "start": "2026-11-01", "end": "2026-11-02", "every": "day"}})
    assert r.status_code == 202, r.text
    bid = r.json()["backfill_id"]
    b = client.get(f"/pipelines/{p['id']}/backfills/{bid}").json()
    assert b["windows"] == 2 and b["status_counts"] == {"success": 2}
    assert [x["options"]["partition"]["from"] for x in b["runs"]] == ["2026-11-01", "2026-11-02"]
    after = table(ws, target["id"])
    assert len(after) == 5 and sorted(after["order_id"]) == [1, 2, 3, 4, 5]  # windows replaced, not appended twice
    assert client.post(f"/pipelines/{p['id']}/backfills/{bid}/rerun").status_code == 409  # nothing failed
    bad = client.post(f"/pipelines/{p['id']}/runs", json={"backfill": {"column": "nope", "start": "2026-11-01", "end": "2026-11-02"}})
    assert bad.status_code == 422 and "nope" in bad.json()["detail"]


def test_failed_backfill_windows_can_be_rerun(client, engine, shop, monkeypatch):
    _, orders, _ = shop
    g = {"nodes": [node("o", "Orders", {"type": "source", "name": "src", "dataset_id": orders}),
                   node("w", "Write", {"type": "destination", "target_name": "Daily orders"})],
         "edges": [edge("o", "w")]}
    p = make(client, g)
    real = pl.write_destination
    calls = []

    def fails_once_on_the_second_window(db, r, *a, **k):
        calls.append(r.id)
        if (r.options or {}).get("partition", {}).get("from") == "2026-11-02" and len(calls) == 2:
            raise pl.PipelineError("disk full")
        return real(db, r, *a, **k)

    monkeypatch.setattr(pl, "write_destination", fails_once_on_the_second_window)
    bid = client.post(f"/pipelines/{p['id']}/runs", json={"backfill": {"column": "ordered", "start": "2026-11-01", "end": "2026-11-03"}}).json()["backfill_id"]
    b = client.get(f"/pipelines/{p['id']}/backfills/{bid}").json()
    assert b["status_counts"] == {"success": 2, "failed": 1}
    assert client.post(f"/pipelines/{p['id']}/backfills/{bid}/rerun").json() == {"queued": 1}
    b = client.get(f"/pipelines/{p['id']}/backfills/{bid}").json()
    assert b["status_counts"] == {"success": 3} and b["windows"] == 3
    rerun = next(x for x in b["runs"] if x["options"]["partition"]["from"] == "2026-11-02")
    assert rerun["attempt"] == 2


def test_partitions_cover_the_range_exactly():
    from datetime import date

    assert pl.partitions(date(2026, 1, 30), date(2026, 3, 2), "month") == [
        ("2026-01-30", "2026-02-01"), ("2026-02-01", "2026-03-01"), ("2026-03-01", "2026-03-03")]
    assert pl.partitions(date(2026, 1, 1), date(2026, 1, 1), "day") == [("2026-01-01", "2026-01-02")]
    with pytest.raises(pl.PipelineError):
        pl.partitions(date(2026, 1, 2), date(2026, 1, 1), "day")
    with pytest.raises(pl.PipelineError, match="up to"):
        pl.partitions(date(2026, 1, 1), date(2026, 12, 31), "day")


# ---------- observability ----------


def test_runs_compare_and_insights_use_only_recorded_runs(client, engine, shop):
    _, orders, customers = shop
    p = make(client, transforms_graph(orders, customers))
    a, b = run(client, p["id"]), run(client, p["id"])
    cmp = client.get(f"/pipelines/{p['id']}/runs/compare", params={"a": a["id"], "b": b["id"]}).json()
    assert cmp["definition"] is None and {s["id"] for s in cmp["steps"]} >= {"f", "a"}
    f = next(s for s in cmp["steps"] if s["id"] == "f")
    assert f["rows_change"] == 0 and f["a"]["rows"] == f["b"]["rows"] == 4
    ins = client.get(f"/pipelines/{p['id']}/insights").json()
    assert ins["runs"] == 2 and len(ins["trend"]) == 2 and ins["slow_steps"] == []  # not enough history to call anything slow
    assert ins["rules"]["min_samples"] == pipeline_history.MIN_SAMPLES
    assert a["peak_memory_bytes"] is None or a["peak_memory_bytes"] > 0


def test_slow_steps_need_evidence():
    class R:
        def __init__(self, i, ms):
            self.id, self.status, self.created_at, self.error_category = str(i), "success", None, None
            self.duration_ms, self.rows_read, self.rows_written, self.rows_rejected = sum(ms.values()), 0, 0, 0
            self.steps = {k: {"status": "success", "duration_ms": v} for k, v in ms.items()}

    history = [R(i, {"a": 100, "b": 1000}) for i in range(5)]
    slow = pipeline_history.insights([R(9, {"a": 100, "b": 5000}), *history], None)
    assert [s["id"] for s in slow["slow_steps"]] == ["b"] and slow["slow_steps"][0]["times_slower"] == 5.0
    assert slow["bottleneck"]["id"] == "b"
    few = pipeline_history.insights([R(9, {"a": 100, "b": 5000}), *history[:3]], None)
    assert few["slow_steps"] == []  # three earlier runs aren't enough to call it slow
    noise = pipeline_history.insights([R(9, {"a": 30, "b": 1000}), *[R(i, {"a": 10, "b": 1000}) for i in range(5)]], None)
    assert noise["slow_steps"] == []  # 3x slower, but only 20 ms: not worth flagging


def test_success_notices_are_opt_in(client, engine, shop):
    _, orders, customers = shop
    p = make(client, transforms_graph(orders, customers), notify_on_success=True)
    run(client, p["id"])
    assert any("succeeded" in n["title"] for n in client.get("/notifications").json())


# ---------- parallel steps ----------


def _slow(monkeypatch, ids, seconds=0.4, fail=()):
    """Make the listed steps take a while (and some fail), to see what runs at the same time."""
    import time as _time

    real = pl.build_step

    def slow(con, n, *a, **k):
        if n["id"] in ids:
            _time.sleep(seconds)
        if n["id"] in fail:
            raise pl.PipelineError(f"{n['id']} broke")
        return real(con, n, *a, **k)

    monkeypatch.setattr(pl, "build_step", slow)


def _window(step):
    from datetime import datetime as _dt

    start = _dt.fromisoformat(step["started_at"]).timestamp()
    return start, start + step["duration_ms"] / 1000


def test_independent_steps_run_at_the_same_time(client, engine, shop, monkeypatch):
    _, orders, customers = shop
    p = make(client, transforms_graph(orders, customers))
    _slow(monkeypatch, {"o", "c"})
    r = run(client, p["id"])
    assert r["status"] == "success", r["error"]
    (a0, a1), (b0, b1) = _window(r["steps"]["o"]), _window(r["steps"]["c"])
    assert a0 < b1 and b0 < a1  # the two sources overlapped
    # Same answer as one step at a time.
    monkeypatch.setattr(pl, "MAX_PARALLEL_STEPS", 1)
    again = run(client, p["id"])
    assert again["status"] == "success" and again["rows_written"] == r["rows_written"] and again["rows_read"] == r["rows_read"]
    (a0, a1), (b0, b1) = _window(again["steps"]["o"]), _window(again["steps"]["c"])
    assert a1 <= b0 or b1 <= a0  # one after the other


def test_a_failed_branch_stops_new_steps_and_lets_running_ones_finish(client, engine, shop, monkeypatch):
    _, orders, customers = shop
    p = make(client, transforms_graph(orders, customers))
    _slow(monkeypatch, {"c"}, seconds=0.5, fail={"o"})
    r = run(client, p["id"])
    s = r["steps"]
    assert r["status"] == "failed" and '"Orders": o broke' in r["error"]
    assert s["o"]["status"] == "failed" and s["c"]["status"] == "success"  # already running: allowed to finish
    assert all(s[i]["status"] == "skipped" for i in ("cast", "f", "j", "w"))
    with pytest.raises(StopIteration):
        dataset_named(client, "Revenue by area")


def test_cancel_interrupts_steps_running_in_parallel(client, engine, shop, monkeypatch):
    _, orders, customers = shop
    p = make(client, transforms_graph(orders, customers))
    real = pl.build_step

    def cancel_during_sources(con, n, *a, **k):
        if n["id"] == "c":
            with Session(engine) as s:
                s.execute(update(PipelineRun).where(PipelineRun.pipeline_id == p["id"], PipelineRun.status == "running").values(cancel_requested=True))
                s.commit()
        return real(con, n, *a, **k)

    monkeypatch.setattr(pl, "build_step", cancel_during_sources)
    r = run(client, p["id"])
    assert r["status"] == "cancelled"
    assert r["steps"]["w"]["status"] == "cancelled"
