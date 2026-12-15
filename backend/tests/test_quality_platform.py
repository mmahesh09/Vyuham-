"""Data quality: new check kinds, the quality score, drift, blocking gates, the tester, history and export."""

from __future__ import annotations

import pytest

from app import quality
from tests.test_query import sign_in, upload

ORDERS = (
    b"order_id,customer_id,amount,status,email,placed\n"
    b"1,1,100,paid,a@x.com,2026-11-01\n2,2,50,paid,b@x.com,2026-11-02\n3,9,abc,paid,not-an-email,2026-11-03\n"
    b"4,1,70,refunded,c@x.com,someday\n4,1,70,refunded,c@x.com,someday\n"
)
CUSTOMERS = b"customer_id,region\n1,North\n2,South\n3,West\n"


def rule(client, ds, **body):
    r = client.post(f"/datasets/{ds}/quality/rules", json={"severity": "error", "params": {}, **body})
    assert r.status_code == 201, r.text
    return r.json()


def run(client, ds):
    r = client.post(f"/datasets/{ds}/quality/run")
    assert r.status_code == 200, r.text
    return r.json()


def result(run_out, kind):
    return next(x for x in run_out["results"] if x["kind"] == kind)


@pytest.fixture
def shop(client, engine):
    sign_in(client, engine)
    orders = upload(client, ORDERS, "orders.csv")
    customers = upload(client, CUSTOMERS, "customers.csv")
    return orders, customers


def test_type_reference_and_duplicate_checks_find_real_problems(client, shop):
    orders, customers = shop
    rule(client, orders["id"], kind="type_valid", column="email", params={"type": "email"})
    rule(client, orders["id"], kind="type_valid", column="placed", params={"type": "date"}, severity="warn")
    rule(client, orders["id"], kind="references", column="customer_id", params={"dataset_id": customers["id"], "column": "customer_id"})
    rule(client, orders["id"], kind="duplicate_rows")
    out = run(client, orders["id"])
    by = {(x["kind"], x["column"]): x for x in out["results"]}
    assert by[("type_valid", "email")]["failed"] == 1 and by[("type_valid", "email")]["status"] == "fail"
    assert by[("type_valid", "placed")]["failed"] == 2
    assert by[("references", "customer_id")]["failed"] == 1  # customer 9 doesn't exist
    assert result(out, "duplicate_rows")["failed"] == 1 and result(out, "duplicate_rows")["sample"]


def test_references_and_columns_are_checked_when_saving(client, shop):
    orders, customers = shop
    bad = client.post(f"/datasets/{orders['id']}/quality/rules", json={"kind": "references", "column": "customer_id", "params": {"dataset_id": customers["id"], "column": "nope"}})
    assert bad.status_code == 422 and "nope" in bad.json()["detail"]
    bad = client.post(f"/datasets/{orders['id']}/quality/rules", json={"kind": "references", "column": "customer_id", "params": {"dataset_id": "missing", "column": "x"}})
    assert bad.status_code == 422 and "doesn't exist" in bad.json()["detail"]
    bad = client.post(f"/datasets/{orders['id']}/quality/rules", json={"kind": "duplicate_rows", "params": {"columns": ["ghost"]}})
    assert bad.status_code == 422 and "ghost" in bad.json()["detail"]
    bad = client.post(f"/datasets/{orders['id']}/quality/rules", json={"kind": "type_valid", "column": "email", "params": {"type": "uuid"}})
    assert bad.status_code == 422


def test_score_weighs_errors_and_warnings_and_leaves_out_broken_rules():
    results = [
        {"status": "pass", "severity": "error", "column": "a"},
        {"status": "fail", "severity": "error", "column": "a"},
        {"status": "pass", "severity": "warn", "column": "b"},
        {"status": "error", "severity": "error", "column": "c"},  # couldn't run: not counted
    ]
    total, cols = quality.score(results)
    assert total == round(100 * (3 + 1) / (3 + 3 + 1), 1)
    assert cols == {"a": 50.0, "b": 100.0}
    assert quality.score([{"status": "error", "severity": "error", "column": None}]) == (None, {})


def test_score_is_stored_and_shown_with_its_formula(client, shop):
    orders, _ = shop
    rule(client, orders["id"], kind="not_null", column="order_id")
    rule(client, orders["id"], kind="duplicate_rows", severity="warn")
    out = run(client, orders["id"])
    assert out["score"] == round(100 * 3 / 4, 1) and out["column_scores"] == {"order_id": 100.0}
    overview = client.get(f"/datasets/{orders['id']}/quality").json()
    assert overview["score"] == out["score"] and "weight" in overview["scoring"]
    history = client.get(f"/datasets/{orders['id']}/quality/history").json()
    assert history[-1]["score"] == out["score"] and history[-1]["failed"] == 1


def test_distribution_records_a_baseline_then_catches_a_shift(client, shop):
    orders, _ = shop
    rule(client, orders["id"], kind="distribution", column="status", params={"max_psi": 0.2})
    first = result(run(client, orders["id"]), "distribution")
    assert first["status"] == "pass" and "Baseline recorded" in first["message"]
    again = result(run(client, orders["id"]), "distribution")
    assert again["status"] == "pass" and again["psi"] == 0
    shifted = b"order_id,customer_id,amount,status,email,placed\n" + b"".join(
        f"{i},1,10,refunded,a@x.com,2026-11-01\n".encode() for i in range(10, 30))
    assert client.put(f"/datasets/{orders['id']}/file", files={"file": ("orders.csv", shifted, "text/csv")}).status_code == 200
    latest = client.get(f"/datasets/{orders['id']}/quality").json()["runs"][0]
    drift = result(latest, "distribution")
    assert drift["status"] == "fail" and drift["psi"] > 0.2 and drift["baseline"]["recorded"]


def test_the_tester_runs_a_check_without_saving_it(client, shop):
    orders, _ = shop
    r = client.post(f"/datasets/{orders['id']}/quality/test", json={"kind": "type_valid", "column": "email", "params": {"type": "email"}})
    assert r.status_code == 200 and r.json()["failed"] == 1 and r.json()["sample"]
    assert client.get(f"/datasets/{orders['id']}/quality").json()["rules"] == []


def test_export_and_library(client, shop):
    orders, _ = shop
    rule(client, orders["id"], kind="not_null", column="order_id")
    out = run(client, orders["id"])
    csv = client.get(f"/datasets/{orders['id']}/quality/runs/{out['id']}/export")
    assert csv.status_code == 200 and csv.headers["content-type"].startswith("text/csv")
    assert "order_id is never blank" in csv.text and "score method" in csv.text
    lib = client.get("/quality/library").json()
    assert {x["kind"] for x in lib["rules"]} == set(quality.KINDS) and lib["scoring"]


# ---------- gates ----------


def _blocked(client, orders):
    rule(client, orders["id"], kind="references", column="customer_id", params={"dataset_id": orders["_customers"], "column": "customer_id"}, blocking=True)
    out = run(client, orders["id"])
    assert out["blocked"] is True
    return out


def test_a_blocking_failure_stops_pipelines_rebuilds_and_dynamic_tables(client, shop):
    orders, customers = shop
    orders["_customers"] = customers["id"]
    derived = client.post("/datasets/derived", json={"name": "Paid", "sql": "SELECT * FROM orders WHERE status = 'paid'"})
    assert derived.status_code == 201, derived.text  # built before the gate closes
    _blocked(client, orders)
    # Derived dataset rebuild
    assert client.post(f"/datasets/{derived.json()['id']}/sync").status_code == 202
    assert "Quality gate" in (client.get(f"/datasets/{derived.json()['id']}").json()["sync_error"] or "")
    # Pipeline reading the dataset
    graph = {"nodes": [
        {"id": "o", "position": {"x": 0, "y": 0}, "data": {"label": "Orders", "config": {"type": "source", "name": "src", "dataset_id": orders["id"]}}},
        {"id": "w", "position": {"x": 0, "y": 0}, "data": {"label": "Write", "config": {"type": "destination", "target_name": "Copy"}}},
    ], "edges": [{"id": "e", "source": "o", "target": "w"}]}
    p = client.post("/pipelines", json={"name": "Copy orders", "graph": graph}).json()
    r = client.post(f"/pipelines/{p['id']}/runs", json={}).json()
    r = client.get(f"/pipelines/{p['id']}/runs/{r['id']}").json()
    assert r["status"] == "failed" and "Quality gate" in r["steps"]["o"]["error"] and r["error_category"] == "data"
    # Dynamic table reading it
    dt = client.post("/dynamic-tables", json={"name": "Order copy", "sql": "SELECT * FROM orders"})
    assert dt.status_code == 201, dt.text
    table = client.get(f"/dynamic-tables/{dt.json()['id']}").json()
    assert table["status"] == "failed" and "Quality gate" in table["last_error"]


def test_non_blocking_failures_dont_stop_anything(client, shop):
    orders, customers = shop
    rule(client, orders["id"], kind="references", column="customer_id", params={"dataset_id": customers["id"], "column": "customer_id"})
    assert run(client, orders["id"])["blocked"] is False
    d = client.post("/datasets/derived", json={"name": "Paid", "sql": "SELECT * FROM orders WHERE status = 'paid'"})
    assert d.status_code == 201, d.text


def test_blocking_can_be_switched_on_later_and_unblocks_when_fixed(client, shop):
    orders, customers = shop
    r = rule(client, orders["id"], kind="references", column="customer_id", params={"dataset_id": customers["id"], "column": "customer_id"})
    assert client.patch(f"/datasets/{orders['id']}/quality/rules/{r['id']}", json={"blocking": True}).json()["blocking"] is True
    assert run(client, orders["id"])["blocked"] is True
    fixed = ORDERS.replace(b"3,9,abc", b"3,2,abc")
    assert client.put(f"/datasets/{orders['id']}/file", files={"file": ("orders.csv", fixed, "text/csv")}).status_code == 200
    assert client.get(f"/datasets/{orders['id']}/quality").json()["blocked"] is False


def test_anomaly_on_row_count_learns_then_flags_a_jump(client, shop):
    orders, _ = shop
    rule(client, orders["id"], kind="anomaly", params={"measure": "rows"})
    first = result(run(client, orders["id"]), "anomaly")
    assert first["status"] == "pass" and first["message"].startswith("Learning what's normal")
    for _ in range(6):
        steady = result(run(client, orders["id"]), "anomaly")
    assert steady["status"] == "pass" and "expected about 5" in steady["message"]
    assert len(steady["anomaly"]["series"]) == 7
    big = b"order_id,customer_id,amount,status,email,placed\n" + b"".join(
        f"{i},1,10,paid,a@x.com,2026-11-01\n".encode() for i in range(400))
    assert client.put(f"/datasets/{orders['id']}/file", files={"file": ("orders.csv", big, "text/csv")}).status_code == 200
    jump = result(client.get(f"/datasets/{orders['id']}/quality").json()["runs"][0], "anomaly")
    assert jump["status"] == "fail" and jump["anomaly"]["series"][-1] == {**jump["anomaly"]["series"][-1], "value": 400.0, "flagged": True}


def test_anomaly_on_a_daily_total_flags_the_odd_day(client, engine):
    sign_in(client, engine)
    days = [f"2026-10-{d:02d}" for d in range(1, 21)]
    amounts = [100 + (i % 3) * 5 for i in range(19)] + [1000]
    csv = b"day,amount\n" + b"".join(f"{d},{a}\n".encode() for d, a in zip(days, amounts))
    ds = upload(client, csv, "sales.csv")
    rule(client, ds["id"], kind="anomaly", column="amount", params={"measure": "sum", "date_column": "day", "sensitivity": "normal"})
    out = result(run(client, ds["id"]), "anomaly")
    assert out["status"] == "fail" and "on 2026-10-20" in out["message"]
    assert len(out["anomaly"]["series"]) == 20 and out["anomaly"]["low"] < 110 < out["anomaly"]["high"]
    calm = client.post(f"/datasets/{ds['id']}/quality/test",
                       json={"kind": "anomaly", "params": {"measure": "count", "date_column": "day"}}).json()
    assert calm["status"] == "pass"


def test_anomaly_rules_are_validated(client, shop):
    orders, _ = shop
    bad = [
        {"kind": "anomaly", "params": {"measure": "sum", "date_column": "placed"}},  # no number column
        {"kind": "anomaly", "params": {"measure": "count"}},  # no date column
        {"kind": "anomaly", "params": {"measure": "count", "date_column": "status"}},  # not a date
        {"kind": "anomaly", "params": {"measure": "rows", "sensitivity": "extreme"}},
    ]
    for body in bad:
        r = client.post(f"/datasets/{orders['id']}/quality/rules", json={"severity": "error", **body})
        assert r.status_code == 422, (body, r.text)


def test_latest_lists_only_runs_that_did_not_pass(client, shop):
    orders, customers = shop
    rule(client, orders["id"], kind="type_valid", column="email", params={"type": "email"})
    rule(client, customers["id"], kind="not_null", column="customer_id")
    run(client, orders["id"])
    run(client, customers["id"])
    latest = client.get("/quality/latest")
    assert latest.status_code == 200, latest.text
    rows = latest.json()
    assert [r["dataset_id"] for r in rows] == [orders["id"]]
    assert rows[0]["status"] == "fail" and rows[0]["failed"] == 1 and rows[0]["first"] and rows[0]["anomaly"] is False
