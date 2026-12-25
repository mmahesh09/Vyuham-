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


# ---------- a model in use ----------


def frame_csv(seed=1, n=400, shift=0.0, drop=()) -> bytes:
    rng = np.random.default_rng(seed)
    a, b = rng.normal(size=n), rng.normal(size=n)
    df = pd.DataFrame({
        "tenure": (a + shift).round(3), "tickets": b.round(3), "region": rng.choice(["N", "S"], n),
        "churned": np.where(a + b + rng.normal(0, 0.5, n) > 0, "Yes", "No"),
    }).drop(columns=list(drop))
    return df.to_csv(index=False).encode()


def put(client, ds, data: bytes):
    r = client.put(f"/datasets/{ds}/file", files={"file": ("customers.csv", data, "text/csv")})
    assert r.status_code == 200, r.text


def trained(client, ds) -> dict:
    mid = client.post(f"/datasets/{ds}/models", json={"target": "churned"}).json()["id"]
    m = client.get(f"/models/{mid}").json()
    assert m["status"] == "done" and m["not_usable"] is None, m
    return m


def tick(engine, client) -> int:
    """One scheduler pass; how many jobs ran. Its files are read through a request afterwards."""
    from app import jobs

    with Session(engine) as db:
        db.info["rls_bypass"] = True
        return jobs.tick(db).get("platform_jobs", 0)


def notices(engine) -> list[str]:
    from app.models import Notification

    with Session(engine) as db:
        db.info["rls_bypass"] = True
        return [n.title for n in db.query(Notification).order_by(Notification.created_at)]


def start(client, engine):
    ws = sign_in(client, engine)
    ds = client.post("/datasets", files={"file": ("customers.csv", frame_csv(), "text/csv")}).json()["id"]
    m = trained(client, ds)
    r = client.post(f"/models/{m['id']}/use")
    assert r.status_code == 202 and r.json()["in_use"], r.text
    m = client.get(f"/models/{m['id']}").json()
    assert m["health"]["status"] == "ok" and m["last_scored_at"], m
    return ws, ds, m


def test_predictions_follow_the_data(client, engine):
    _, ds, m = start(client, engine)
    out = m["predictions_dataset_id"]
    assert client.get(f"/datasets/{out}").json()["row_count"] == 400
    assert tick(engine, client) == 0  # nothing changed since
    put(client, ds, frame_csv(seed=2, n=650))
    assert tick(engine, client) == 1
    now = client.get(f"/models/{m['id']}").json()
    assert now["health"]["status"] == "ok" and now["predictions_dataset_id"] == out  # the same dataset, so dashboards keep working
    rows = client.get(f"/datasets/{out}/rows").json()
    assert client.get(f"/datasets/{out}").json()["row_count"] == 650
    assert rows["rows"][0]["predicted_churned"] in ("Yes", "No") and rows["rows"][0]["predicted_churned_used_for"] == "refreshed"
    assert tick(engine, client) == 0 and notices(engine) == []


def test_drift_warns_once_and_names_the_column(client, engine):
    _, ds, m = start(client, engine)
    for seed in (2, 3):  # still shifted the second time: no second notice
        put(client, ds, frame_csv(seed=seed, shift=3))
        assert tick(engine, client) == 1
    h = client.get(f"/models/{m['id']}").json()["health"]
    assert h["status"] == "drifting" and h["warnings"][0]["column"] == "tenure"
    assert notices(engine) == ["Check your predictions of churned"]


def test_a_refresh_that_fails_keeps_the_earlier_predictions(client, engine):
    _, ds, m = start(client, engine)
    put(client, ds, frame_csv(seed=2, n=500, drop=["tenure"]))
    assert tick(engine, client) == 1 and tick(engine, client) == 0  # not retried until the data changes again
    now = client.get(f"/models/{m['id']}").json()
    assert now["health"]["status"] == "failed" and "tenure is missing" in now["health"]["error"]
    assert client.get(f"/datasets/{now['predictions_dataset_id']}").json()["row_count"] == 400
    assert notices(engine) == ["Predictions stopped updating: churned"]
    put(client, ds, frame_csv(seed=3, n=500))  # put right: it recovers by itself
    tick(engine, client)
    assert client.get(f"/models/{m['id']}").json()["health"]["status"] == "ok"


def test_going_back_to_an_earlier_model(client, engine):
    _, ds, first = start(client, engine)
    second = trained(client, ds)
    assert client.post(f"/models/{second['id']}/use").status_code == 202
    a, b = (client.get(f"/models/{i}").json() for i in (first["id"], second["id"]))
    assert not a["in_use"] and a["predictions_dataset_id"] is None
    assert b["in_use"] and b["predictions_dataset_id"] == first["predictions_dataset_id"]
    assert client.delete(f"/models/{b['id']}").status_code == 409  # not while it is in use
    client.post(f"/models/{first['id']}/use")
    a = client.get(f"/models/{first['id']}").json()
    assert a["in_use"] and a["predictions_dataset_id"] == first["predictions_dataset_id"]
    assert client.delete(f"/models/{second['id']}").status_code == 204
    assert client.delete(f"/models/{a['id']}/use").json()["in_use"] is False
    put(client, ds, frame_csv(seed=2, n=500))
    assert tick(engine, client) == 0  # stopped: the dataset stays as it was
    assert client.get(f"/datasets/{first['predictions_dataset_id']}").json()["row_count"] == 400


def test_a_column_masked_later_stops_the_model(client, engine):
    ws, ds, m = start(client, engine)
    set_role(engine, role="data_engineer")
    with Session(engine) as db:
        db.add(AccessGrant(workspace_id=ws, dataset_id=ds, column="tenure", role="data_engineer", access="masked"))
        db.commit()
    put(client, ds, frame_csv(seed=2, n=500))
    tick(engine, client)
    h = client.get(f"/models/{m['id']}").json()["health"]
    assert h["status"] == "failed" and "tenure is hidden or masked" in h["error"]
    assert client.post(f"/models/{m['id']}/score", json={"dataset_id": ds}).status_code == 422


def test_deleted_predictions_are_not_quietly_made_again(client, engine):
    _, ds, m = start(client, engine)
    client.delete(f"/datasets/{m['predictions_dataset_id']}")
    put(client, ds, frame_csv(seed=2))
    tick(engine, client)
    assert "was deleted" in client.get(f"/models/{m['id']}").json()["health"]["error"]
    client.post(f"/models/{m['id']}/use")
    assert client.get(f"/models/{m['id']}").json()["health"]["status"] == "ok"


def test_a_failed_quality_gate_holds_the_refresh_back(client, engine):
    from app.models import QualityRun

    ws, ds, m = start(client, engine)
    put(client, ds, frame_csv(seed=2, n=500))
    with Session(engine) as db:
        db.add(QualityRun(workspace_id=ws, dataset_id=ds, trigger="manual", status="fail", results=[], blocked=True))
        db.commit()
    assert tick(engine, client) == 0
    with Session(engine) as db:
        db.query(QualityRun).update({"blocked": False})
        db.commit()
    assert tick(engine, client) == 1
    assert client.get(f"/datasets/{m['predictions_dataset_id']}").json()["row_count"] == 500


def test_predict_another_dataset(client, engine):
    _, _, m = start(client, engine)
    other = client.post("/datasets", files={"file": ("leads.csv", frame_csv(seed=5, n=80, drop=["churned"]), "text/csv")}).json()["id"]
    r = client.post(f"/models/{m['id']}/score", json={"dataset_id": other})
    assert r.status_code == 201 and r.json()["warnings"] == [], r.text
    out = client.get(f"/datasets/{r.json()['dataset_id']}").json()
    assert out["row_count"] == 80 and "predicted_churned" in [c["name"] for c in out["columns"]]
    bad = client.post("/datasets", files={"file": ("x.csv", frame_csv(drop=["region"]), "text/csv")}).json()["id"]
    r = client.post(f"/models/{m['id']}/score", json={"dataset_id": bad})
    assert r.status_code == 422 and "region is missing" in r.json()["detail"]


def test_who_may_put_a_model_in_use(client, engine):
    _, ds, m = start(client, engine)
    for role in ("viewer", "data_engineer"):
        set_role(engine, role=role)
        assert client.post(f"/models/{m['id']}/use").status_code == 403
        assert client.delete(f"/models/{m['id']}/use").status_code == 403
    set_role(engine, role="viewer")
    assert client.post(f"/models/{m['id']}/score", json={"dataset_id": ds}).status_code == 403
    sign_in(client, engine, uid="u2", token="tok-2", company="Other")
    theirs = client.post("/datasets", files={"file": ("x.csv", frame_csv(), "text/csv")}).json()["id"]
    assert client.post(f"/models/{m['id']}/use").status_code == 404
    mine = trained(client, theirs)
    assert client.post(f"/models/{mine['id']}/score", json={"dataset_id": ds}).status_code == 404


def test_using_a_model_needs_the_plan(client, engine, owner, enforced):  # noqa: F811
    set_plan(engine, owner.org_id, "pro")
    ds = client.post("/datasets", files={"file": ("customers.csv", frame_csv(), "text/csv")}).json()["id"]
    m = trained(client, ds)
    set_plan(engine, owner.org_id, "free")
    assert client.post(f"/models/{m['id']}/use").status_code == 402
    assert client.post(f"/models/{m['id']}/score", json={"dataset_id": ds}).status_code == 402


def test_models_from_an_older_version_ask_to_be_trained_again(client, engine):
    sign_in(client, engine)
    ds = client.post("/datasets", files={"file": ("customers.csv", frame_csv(), "text/csv")}).json()["id"]
    m = trained(client, ds)
    with Session(engine) as db:
        row = db.get(MlModel, m["id"])
        row.result = {k: v for k, v in row.result.items() if k != "sklearn"}
        db.commit()
    r = client.post(f"/models/{m['id']}/use")
    assert r.status_code == 409 and "Train it again" in r.json()["detail"]


def test_real_values_from_training_never_leave_the_model_file(client, engine):
    _, _, m = start(client, engine)
    assert "profile" not in str(client.get(f"/models/{m['id']}").json())


def test_a_table_too_big_to_predict_is_refused_not_cut_short(client, engine, monkeypatch):
    from app.config import get_settings

    _, ds, m = start(client, engine)
    monkeypatch.setattr(get_settings(), "ml_max_score_rows", 450)
    put(client, ds, frame_csv(seed=2, n=500))
    tick(engine, client)
    now = client.get(f"/models/{m['id']}").json()
    assert "500 rows" in now["health"]["error"]
    assert client.get(f"/datasets/{now['predictions_dataset_id']}").json()["row_count"] == 400
