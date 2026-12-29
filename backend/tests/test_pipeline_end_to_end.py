"""The whole workflow on controlled data: a source, Bronze, SQL, Silver, checks, Gold, a SQL query and a dashboard.
tests/test_connectors_live.py runs the same chain from a real database."""

from __future__ import annotations

import pytest

from app import pipelines as pl
from tests.test_pipelines_pro import dataset_named, edge, make, node, run, table
from tests.test_query import sign_in, upload

CSV = b"order_id,region,amount\n1,North,100\n2,South,50\n2,South,50\n3,North,70\n4,South,\n"
CLEAN = "SELECT DISTINCT order_id, region, amount FROM raw WHERE amount IS NOT NULL"
REVENUE = "SELECT region, sum(amount) AS revenue FROM checked GROUP BY region"


def layers(dataset_id: str, clean: str = CLEAN, revenue: str = REVENUE, silver_mode: str = "replace") -> dict:
    return {
        "nodes": [
            node("src", "Orders", {"type": "source", "name": "raw", "dataset_id": dataset_id}, "integration"),
            node("clean", "Clean", {"type": "sql", "name": "clean", "sql": clean}),
            node("silver", "Silver", {"type": "destination", "target_name": "orders_silver", "layer": "silver", "mode": silver_mode}, "delivery"),
            node("check", "Checks", {"type": "validate", "name": "checked", "on_fail": "fail", "checks": [
                {"type": "unique", "column": "order_id"}, {"type": "not_null", "column": "amount"}]}, "review"),
            node("sum", "Revenue", {"type": "sql", "name": "revenue", "sql": revenue}),
            node("gold", "Gold", {"type": "destination", "target_name": "revenue_gold", "layer": "gold", "mode": "replace"}, "delivery"),
        ],
        "edges": [edge("src", "clean"), edge("clean", "silver"), edge("clean", "check"), edge("check", "sum"), edge("sum", "gold")],
    }


def check_chain(client, ws: str, source_id: str, graph: dict, silver_rows: int, expected: dict[str, float]) -> str:
    """Runs the pipeline twice, then reads its result the way a person would. Returns the pipeline id."""
    assert client.patch(f"/datasets/{source_id}", json={"layer": "bronze"}).status_code == 200
    p = make(client, graph)
    for _ in range(2):  # the second run must not add rows
        r = run(client, p["id"])
        assert r["status"] == "success", r["error"]
        assert {s["status"] for s in r["steps"].values()} == {"success"}
        silver, gold = dataset_named(client, "orders_silver"), dataset_named(client, "revenue_gold")
        assert (silver["layer"], gold["layer"]) == ("silver", "gold")
        assert len(table(ws, silver["id"])) == r["steps"]["silver"]["rows"] == silver_rows
        assert len(table(ws, gold["id"])) == r["steps"]["gold"]["rows"] == len(expected)
    assert [h["status"] for h in client.get(f"/pipelines/{p['id']}/runs").json()] == ["success", "success"]

    q = client.post("/sql/run", json={"sql": "SELECT region, revenue FROM revenue_gold"})
    assert q.status_code == 200, q.text
    assert {row["region"]: float(row["revenue"]) for row in q.json()["rows"]} == expected

    board = client.post("/dashboards", json={"name": "Revenue"}).json()
    spec = {"dataset": gold["id"], "title": "Revenue", "chartType": "bar", "groupBy": "region", "metrics": [{"field": "revenue", "agg": "sum"}]}
    assert client.post(f"/dashboards/{board['id']}/charts", json={"spec": spec}).status_code == 201
    chart = client.get(f"/dashboards/{board['id']}/view").json()["charts"][0]
    assert {row["region"]: float(row["sum_revenue"]) for row in chart["rows"]} == expected
    return p["id"]


def test_csv_to_dashboard(client, engine):
    ws = sign_in(client, engine)
    ds = upload(client, CSV, "orders.csv")
    pid = check_chain(client, ws, ds["id"], layers(ds["id"]), 3, {"North": 170, "South": 50})
    client.cookies.clear()
    sign_in(client, engine, "u2", "tok-2", "Other")
    assert client.get(f"/pipelines/{pid}").status_code == client.get(f"/pipelines/{pid}/runs").status_code == 404
    assert client.post(f"/pipelines/{pid}/runs", json={}).status_code == 404
    assert client.get("/datasets").json() == [] and client.get("/dashboards").json() == []


def test_a_failed_step_stops_what_follows_and_its_retry_adds_no_rows_twice(client, engine, monkeypatch):
    """Silver appends, so running it again in the retry would show up as six rows."""
    ws = sign_in(client, engine)
    ds = upload(client, CSV, "orders.csv")
    p = make(client, layers(ds["id"], silver_mode="append"))
    real = pl.write_destination

    def gold_fails(db, run_, p_, n, *a, **k):
        if n["id"] == "gold":
            raise pl.PipelineError("The disk is full.")
        return real(db, run_, p_, n, *a, **k)

    monkeypatch.setattr(pl, "write_destination", gold_fails)
    failed = run(client, p["id"])
    assert failed["status"] == "failed" and "disk is full" in failed["error"]
    assert failed["steps"]["silver"]["status"] == "success" and failed["steps"]["gold"]["status"] == "failed"
    monkeypatch.setattr(pl, "write_destination", real)
    again = run(client, p["id"], retry_of=failed["id"], only_steps=["gold"])
    assert again["status"] == "success" and again["attempt"] == 2 and again["steps"]["gold"]["rows"] == 2
    assert len(table(ws, dataset_named(client, "orders_silver")["id"])) == 3


def test_a_step_that_cannot_run_skips_the_ones_after_it(client, engine):
    sign_in(client, engine)
    ds = upload(client, CSV, "orders.csv")
    bad = run(client, make(client, layers(ds["id"], revenue="SELECT region, sum(CAST(region AS INTEGER)) AS revenue FROM checked GROUP BY region"))["id"])
    assert bad["status"] == "failed" and bad["steps"]["sum"]["status"] == "failed" and bad["steps"]["gold"]["status"] == "skipped"
    assert "revenue_gold" not in [d["name"] for d in client.get("/datasets").json()]


@pytest.mark.parametrize("rows, message", [(b"1,North,100\n1,South,5\n", "order_id")])
def test_failed_checks_keep_gold_from_being_written(client, engine, rows, message):
    sign_in(client, engine)
    ds = upload(client, b"order_id,region,amount\n" + rows, "orders.csv")
    r = run(client, make(client, layers(ds["id"]))["id"])
    assert r["status"] == "failed" and r["steps"]["check"]["status"] == "failed" and message in r["error"]
    assert "revenue_gold" not in [d["name"] for d in client.get("/datasets").json()]
