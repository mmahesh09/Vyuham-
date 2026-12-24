"""Predict a column over HTTP: preview, train (in the API without Redis), results, save, roles, plans."""

import io

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from app.models import AccessGrant, Dataset, LineageEdge, MlModel
from tests.conftest import set_role
from tests.test_plans import enforced, owner, set_plan  # noqa: F401  (fixtures)
from tests.test_query import sign_in


def churn_csv(n=400, unlabelled=30) -> bytes:
    rng = np.random.default_rng(7)
    a, b = rng.normal(size=n), rng.normal(size=n)
    churned = np.where(a + b + rng.normal(0, 0.5, n) > 0, "Yes", "No").astype(object)
    churned[:unlabelled] = None
    df = pd.DataFrame({
        "customer": [f"c{i}" for i in range(n)], "email": [f"u{i}@x.com" for i in range(n)],
        "tenure": a.round(3), "tickets": b.round(3), "region": rng.choice(["N", "S"], n), "churned": churned,
    })
    buf = io.StringIO()
    df.to_csv(buf, index=False)
    return buf.getvalue().encode()


def upload_churn(client):
    r = client.post("/datasets", files={"file": ("customers.csv", churn_csv(), "text/csv")})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_preview_train_and_save(client, engine):
    sign_in(client, engine)
    ds = upload_churn(client)

    pv = client.post(f"/datasets/{ds}/predict/preview", json={"target": "churned"}).json()
    assert pv["ok"] and pv["task"] == "classification" and pv["unlabelled"] == 30
    reasons = {e["column"]: e["reason"] for e in pv["excluded"]}
    assert reasons["customer"] == "id" and reasons["email"] == "id"
    assert set(pv["inputs"]) == {"tenure", "tickets", "region"}

    r = client.post(f"/datasets/{ds}/models", json={"target": "churned"})
    assert r.status_code == 202, r.text
    m = client.get(f"/models/{r.json()['id']}").json()  # the background task ran after the response
    assert m["status"] == "done", m["error"]
    res = m["result"]
    assert res["beat_baseline"] and res["rows_unlabelled"] == 30
    assert {i["column"] for i in res["importances"][:2]} == {"tenure", "tickets"}
    assert not m["stale"]
    assert [x["id"] for x in client.get(f"/datasets/{ds}/models").json()] == [m["id"]]

    saved = client.post(f"/models/{m['id']}/predictions")
    assert saved.status_code == 201, saved.text
    new_id = saved.json()["dataset_id"]
    assert client.post(f"/models/{m['id']}/predictions").json()["dataset_id"] == new_id  # saving twice: same dataset
    with Session(engine) as db:
        out = db.get(Dataset, new_id)
        assert out.row_count == 400
        names = [c["name"] for c in out.columns]
        assert {"predicted_churned", "predicted_churned_confidence", "predicted_churned_used_for"} <= set(names)
        edge = db.query(LineageEdge).filter_by(to_id=new_id).one()
        assert edge.from_id == ds and edge.via == "model"

    assert client.delete(f"/models/{m['id']}").status_code == 204
    assert client.get(f"/models/{m['id']}").status_code == 404


def test_refusal_is_immediate_and_plain(client, engine):
    sign_in(client, engine)
    ds = upload_churn(client)
    r = client.post(f"/datasets/{ds}/models", json={"target": "region", "task": "regression"})
    assert r.status_code == 422 and "isn't a number" in r.json()["detail"]
    assert client.post(f"/datasets/{ds}/predict/preview", json={"target": "nope"}).json()["ok"] is False


def test_masked_columns_are_never_inputs(client, engine):
    ws = sign_in(client, engine)
    ds = upload_churn(client)
    with Session(engine) as db:
        db.add(AccessGrant(workspace_id=ws, dataset_id=ds, column="tenure", role="data_engineer", access="masked"))
        db.commit()
    set_role(engine, role="data_engineer")
    pv = client.post(f"/datasets/{ds}/predict/preview", json={"target": "churned"}).json()
    assert {e["column"]: e["reason"] for e in pv["excluded"]}["tenure"] == "masked"
    r = client.post(f"/datasets/{ds}/models", json={"target": "churned", "inputs": ["tenure", "tickets"]})
    m = client.get(f"/models/{r.json()['id']}").json()
    assert m["status"] == "failed" and "tenure" in m["error"]


def test_viewer_sees_results_but_cannot_train(client, engine):
    sign_in(client, engine)
    ds = upload_churn(client)
    mid = client.post(f"/datasets/{ds}/models", json={"target": "churned"}).json()["id"]
    set_role(engine, role="viewer")
    assert client.get(f"/models/{mid}").status_code == 200
    assert client.post(f"/datasets/{ds}/models", json={"target": "churned"}).status_code == 403
    assert client.post(f"/datasets/{ds}/predict/preview", json={"target": "churned"}).json()["can_train"] is False


def test_plan_without_feature_gets_402(client, engine, owner, enforced):  # noqa: F811
    ds = upload_churn(client)
    assert client.post(f"/datasets/{ds}/predict/preview", json={"target": "churned"}).json()["plan_ok"] is False
    r = client.post(f"/datasets/{ds}/models", json={"target": "churned"})
    assert r.status_code == 402 and r.json()["detail"]["required_plan"] == "pro"
    set_plan(engine, owner.org_id, "pro")
    assert client.post(f"/datasets/{ds}/models", json={"target": "churned"}).status_code == 202


def test_other_workspace_gets_404(client, engine):
    sign_in(client, engine)
    ds = upload_churn(client)
    mid = client.post(f"/datasets/{ds}/models", json={"target": "churned"}).json()["id"]
    sign_in(client, engine, uid="u2", token="tok-2", company="Other")
    assert client.get(f"/models/{mid}").status_code == 404
    assert client.post(f"/datasets/{ds}/models", json={"target": "churned"}).status_code == 404
    with Session(engine) as db:
        assert db.query(MlModel).count() == 1
