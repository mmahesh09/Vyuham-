"""Work that passes through more than one module, from start to finish over HTTP.
tests/test_pipeline_end_to_end.py covers pipeline -> dataset -> dashboard."""

from __future__ import annotations

from collections import Counter

from sqlalchemy.orm import Session

from app.models import AccessGrant
from tests.conftest import set_role
from tests.test_ml_api import frame_csv, put, tick, trained
from tests.test_pipelines_pro import dataset_named, edge, make, node, run, table
from tests.test_query import sign_in


def prepare(dataset_id: str) -> dict:
    """Customers, without the rows that have no region, as the table a model learns from."""
    return {
        "nodes": [
            node("src", "Customers", {"type": "source", "name": "raw", "dataset_id": dataset_id}, "integration"),
            node("clean", "Clean", {"type": "sql", "name": "clean", "sql": "SELECT tenure, tickets, region, churned FROM raw WHERE region IS NOT NULL"}),
            node("out", "Save", {"type": "destination", "target_name": "churn_features", "layer": "silver", "mode": "replace"}, "delivery"),
        ],
        "edges": [edge("src", "clean"), edge("clean", "out")],
    }


def counts_on_dashboard(client, dashboard_id: str) -> dict[str, int]:
    chart = client.get(f"/dashboards/{dashboard_id}/view").json()["charts"][0]
    assert chart.get("error") is None, chart
    return {row.pop("predicted_churned"): int(*row.values()) for row in map(dict, chart["rows"])}


def test_pipeline_to_model_to_dashboard(client, engine):
    """New rows in the source reach the dashboard's predictions through the pipeline, with nothing rebuilt by hand."""
    ws = sign_in(client, engine)
    source = client.post("/datasets", files={"file": ("customers.csv", frame_csv(), "text/csv")}).json()["id"]
    p = make(client, prepare(source))
    assert run(client, p["id"])["status"] == "success"
    features = dataset_named(client, "churn_features")["id"]

    m = trained(client, features)
    assert m["result"]["beat_baseline"]
    assert client.post(f"/models/{m['id']}/use").status_code == 202
    out = client.get(f"/models/{m['id']}").json()["predictions_dataset_id"]

    board = client.post("/dashboards", json={"name": "Churn risk"}).json()["id"]
    spec = {"dataset": out, "title": "Predicted churn", "chartType": "bar", "groupBy": "predicted_churned", "metrics": [{"field": "*", "agg": "count"}]}
    r = client.post(f"/dashboards/{board}/charts", json={"spec": spec})
    assert r.status_code == 201, r.text
    first = counts_on_dashboard(client, board)
    assert first == dict(Counter(table(ws, out)["predicted_churned"])) and sum(first.values()) == 400

    put(client, source, frame_csv(seed=2, n=650))
    assert run(client, p["id"])["status"] == "success"
    tick(engine, client)  # the scheduler sees that the model's dataset changed
    then = counts_on_dashboard(client, board)
    assert then == dict(Counter(table(ws, out)["predicted_churned"])) and sum(then.values()) == 650

    client.cookies.clear()
    sign_in(client, engine, "u2", "tok-2", "Other")
    for path in (f"/pipelines/{p['id']}", f"/datasets/{features}", f"/models/{m['id']}", f"/datasets/{out}", f"/dashboards/{board}"):
        assert client.get(path).status_code == 404, path


def test_a_hidden_column_stays_hidden_all_the_way_to_the_dashboard(client, engine):
    """Hidden in the source: missing from the pipeline's table, the predictions and a chart on them."""
    ws = sign_in(client, engine)
    source = client.post("/datasets", files={"file": ("customers.csv", frame_csv(), "text/csv")}).json()["id"]
    with Session(engine) as db:
        db.add(AccessGrant(workspace_id=ws, dataset_id=source, column="region", role="viewer", access="none"))
        db.commit()
    p = make(client, prepare(source))
    assert run(client, p["id"])["status"] == "success"
    features = dataset_named(client, "churn_features")["id"]
    m = trained(client, features)
    assert client.post(f"/models/{m['id']}/use").status_code == 202
    out = client.get(f"/models/{m['id']}").json()["predictions_dataset_id"]
    board = client.post("/dashboards", json={"name": "Churn risk"}).json()["id"]
    spec = {"dataset": out, "title": "Rows by region", "chartType": "bar", "groupBy": "region", "metrics": [{"field": "*", "agg": "count"}]}
    assert client.post(f"/dashboards/{board}/charts", json={"spec": spec}).status_code == 201
    assert {r["region"] for r in client.get(f"/dashboards/{board}/view").json()["charts"][0]["rows"]} == {"N", "S"}

    set_role(engine, role="viewer")
    for ds in (source, features, out):
        seen = client.get(f"/datasets/{ds}").json()
        assert "region" not in [c["name"] for c in seen["columns"]], ds
        assert "region" not in client.get(f"/datasets/{ds}/rows").json()["rows"][0], ds
    chart = client.get(f"/dashboards/{board}/view").json()["charts"][0]
    assert not chart.get("rows"), chart
