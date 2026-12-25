"""Training in the customer's own Kubeflow: a fake Pipelines server on localhost, and the real job code
(app/ml/kubeflow_job.py) run against this API the way the pipeline step would."""

import io
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pandas as pd
import pytest
from sqlalchemy.orm import Session

from app import signing
from app.config import get_settings
from app.ml import kubeflow, kubeflow_job, service
from app.models import MlModel
from tests.conftest import set_role
from tests.test_ml_api import upload_churn
from tests.test_query import sign_in

TOKEN = "kf-secret-token"


class FakeKubeflow(BaseHTTPRequestHandler):
    calls: list = []
    experiments: list = []
    state = "RUNNING"

    def log_message(self, *a):  # quiet
        pass

    def _handle(self, method):
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n)) if n else None
        path = self.path.split("/pipeline/apis/v2beta1/", 1)[-1]
        code, out = 404, {}
        if self.headers.get("Authorization") != f"Bearer {TOKEN}":
            code = 401
        elif not self.path.startswith("/pipeline/"):
            pass
        else:
            type(self).calls.append((method, path, body))
            if method == "GET" and path.startswith("experiments?"):
                code, out = 200, {"experiments": self.experiments} if self.experiments else {}
            elif path == "experiments":
                self.experiments.append({"experiment_id": "exp-1", "display_name": body["display_name"]})
                code, out = 200, self.experiments[0]
            elif path == "runs":
                code, out = 200, {"run_id": "run-1", "state": "PENDING"}
            elif path == "runs/run-1":
                code, out = 200, {"run_id": "run-1", "state": self.state}
            elif path == "runs/run-1:terminate":
                code = 200
        data = json.dumps(out).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self._handle("GET")

    def do_POST(self):
        self._handle("POST")


@pytest.fixture
def server(monkeypatch):
    monkeypatch.setattr(get_settings(), "connections_allow_private", True)
    monkeypatch.setattr(kubeflow, "ASK_EVERY", 0.0)
    FakeKubeflow.calls, FakeKubeflow.experiments, FakeKubeflow.state = [], [], "RUNNING"
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), FakeKubeflow)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}/pipeline"
    httpd.shutdown()


def connect(client, server):
    r = client.put("/ml/kubeflow", json={"url": server, "token": TOKEN})
    assert r.status_code == 200, r.text
    return r.json()


def start(client, ds, **body):
    r = client.post(f"/datasets/{ds}/models", json={"target": "churned", "where": "kubeflow", **body})
    assert r.status_code == 202, r.text
    return r.json()["id"]


def submitted() -> dict:
    return next(b for (_, p, b) in FakeKubeflow.calls if p == "runs")


def job(client, monkeypatch, tmp_path, tamper=None):
    """Run the step with what the pipeline run was given; its calls go to this API."""
    given = submitted()["runtime_config"]["parameters"]
    sent = []

    def send(method, url, body=None, kind="application/json"):
        path = url[url.index("/ml/jobs/"):]
        sent.append((method, path.rsplit("/", 1)[1], body))
        if tamper:
            body = tamper(path.rsplit("/", 1)[1], body)
        r = client.request(method, path, content=body, headers={"Content-Type": kind})
        if r.status_code >= 400:
            raise SystemExit(f"{r.status_code} {r.text}")
        return r.content

    monkeypatch.setattr(kubeflow_job, "send", send)
    kubeflow_job.main(given["job_url"], given["config"], str(tmp_path / "out" / "model"))
    return sent


def left_over(engine, model_id):
    with Session(engine) as db:
        folder = service.models_dir(db.get(MlModel, model_id).workspace_id)
    return sorted(f.name[33:] for f in folder.glob(f"{model_id}.*"))


def test_connect_train_and_read_the_result(client, engine, server, monkeypatch, tmp_path):
    sign_in(client, engine)
    assert client.get("/ml/kubeflow").json() == {"configured": False}
    ds = upload_churn(client)
    r = client.post(f"/datasets/{ds}/models", json={"target": "churned", "where": "kubeflow"})
    assert r.status_code == 422 and "isn't connected" in r.json()["detail"]
    assert client.put("/ml/kubeflow", json={"url": server, "token": "wrong"}).status_code == 422
    r = client.put("/ml/kubeflow", json={"url": server.removesuffix("/pipeline"), "token": TOKEN})
    assert r.status_code == 422 and "/pipeline" in r.json()["detail"]
    assert connect(client, server) == {"configured": True, "url": server, "namespace": "", "has_token": True}
    assert TOKEN not in client.get("/ml/kubeflow").text

    local = client.get(f"/models/{client.post(f'/datasets/{ds}/models', json={'target': 'churned'}).json()['id']}").json()
    model_id = start(client, ds, inputs=["tenure", "tickets"])
    m = client.get(f"/models/{model_id}").json()
    assert m["status"] == "running" and m["remote"] == {"kind": "kubeflow", "run_id": "run-1", "url": f"{server}/#/runs/details/run-1"}
    assert client.post(f"/datasets/{ds}/models", json={"target": "churned"}).status_code == 409  # one at a time

    link = submitted()["runtime_config"]["parameters"]["job_url"]
    path = link[link.index("/ml/jobs/"):]
    rows = pd.read_parquet(io.BytesIO(client.get(f"{path}/rows").content))
    assert set(rows.columns) == {"tenure", "tickets", "churned"} and len(rows) == 400  # only what it learns from

    sent = job(client, monkeypatch, tmp_path)
    assert [s[1] for s in sent] == ["rows", "predictions", "result"]
    assert (tmp_path / "out" / "model").is_file()  # the model file is the customer's
    m = client.get(f"/models/{model_id}").json()
    assert m["status"] == "done", m["error"]
    assert m["result"]["beat_baseline"] and m["result"]["rows_unlabelled"] == 30
    assert m["result"]["metrics"]["accuracy"] > 0.7 and set(m["result"]) <= set(local["result"])
    assert left_over(engine, model_id) == ["parquet"]  # the copies made for the run are gone, and no model file came back

    # The link is dead now.
    assert client.get(f"{path}/rows").status_code == 404
    assert client.post(f"{path}/result", json={"refused": "x"}).status_code == 404
    assert client.get(f"/models/{model_id}").json()["status"] == "done"

    # Predictions can be saved; new rows can't be predicted without the model file.
    saved = client.post(f"/models/{model_id}/predictions")
    assert saved.status_code == 201 and client.get(f"/datasets/{saved.json()['dataset_id']}").json()["row_count"] == 400
    assert "stays in your Kubeflow" in m["not_usable"]
    assert client.post(f"/models/{model_id}/use").status_code == 409

    assert client.delete("/ml/kubeflow").status_code == 204
    assert client.get("/ml/kubeflow").json() == {"configured": False}


def test_same_scores_as_training_in_vyuham(client, engine, server, monkeypatch, tmp_path):
    sign_in(client, engine)
    connect(client, server)
    ds = upload_churn(client)
    here = client.get(f"/models/{client.post(f'/datasets/{ds}/models', json={'target': 'churned'}).json()['id']}").json()["result"]
    model_id = start(client, ds)
    job(client, monkeypatch, tmp_path)
    there = client.get(f"/models/{model_id}").json()["result"]
    assert {k: there[k] for k in ("metrics", "baseline", "algorithm", "cv", "confusion")} == {k: here[k] for k in ("metrics", "baseline", "algorithm", "cv", "confusion")}


@pytest.mark.parametrize("what", ["rows", "values", "garbage", "nan"])
def test_bad_results_are_refused(client, engine, server, monkeypatch, tmp_path, what):
    sign_in(client, engine)
    connect(client, server)
    model_id = start(client, upload_churn(client))

    def tamper(step, body):
        if what == "nan" and step == "result":
            d = json.loads(body)
            d["metrics"]["accuracy"] = float("nan")
            return json.dumps(d).encode()
        if step != "predictions" or what == "nan":
            return body
        if what == "garbage":
            return b"not a parquet file"
        df = pd.read_parquet(io.BytesIO(body))
        df = df.head(10) if what == "rows" else df.assign(prediction="<script>")
        out = io.BytesIO()
        df.to_parquet(out, index=False)
        return out.getvalue()

    with pytest.raises(SystemExit, match="422"):
        job(client, monkeypatch, tmp_path, tamper)
    if what == "nan":  # not a result at all: the step fails, and Kubeflow says so
        FakeKubeflow.state = "FAILED"
    m = client.get(f"/models/{model_id}").json()
    assert m["status"] == "failed" and m["result"] is None
    assert left_over(engine, model_id) == []


def test_links_are_for_one_run_only(client, engine, server):
    sign_in(client, engine)
    connect(client, server)
    model_id = start(client, upload_churn(client))
    forged = signing.sign("print", {"m": model_id}, 600)
    old = signing.sign(kubeflow.PURPOSE, {"m": model_id}, -1)
    for token in (forged, old, "x.y", model_id):
        assert client.get(f"/ml/jobs/{token}/rows").status_code == 404
    # A model that trained in Vyuham has no link, even with a well-signed token.
    with Session(engine) as db:
        db.get(MlModel, model_id).remote = None
        db.commit()
    assert client.get(f"/ml/jobs/{signing.sign(kubeflow.PURPOSE, {'m': model_id}, 600)}/rows").status_code == 404


@pytest.mark.parametrize("state, says", [("FAILED", "failed in Kubeflow"), ("CANCELED", "stopped in Kubeflow"), ("SUCCEEDED", "sent no result")])
def test_a_run_that_ends_without_a_result(client, engine, server, state, says):
    sign_in(client, engine)
    connect(client, server)
    model_id = start(client, upload_churn(client))
    assert client.get(f"/models/{model_id}").json()["status"] == "running"
    FakeKubeflow.state = state
    m = client.get(f"/models/{model_id}").json()
    assert m["status"] == "failed" and says in m["error"]
    assert left_over(engine, model_id) == []


def test_stop_and_refusals(client, engine, server, monkeypatch, tmp_path):
    sign_in(client, engine)
    connect(client, server)
    ds = upload_churn(client)
    model_id = start(client, ds)
    assert client.post(f"/models/{model_id}/cancel").json()["error"] == "You stopped this training."
    assert ("POST", "runs/run-1:terminate", None) in FakeKubeflow.calls
    assert client.post(f"/models/{model_id}/cancel").status_code == 409

    # A left-out column is refused before anything is sent.
    FakeKubeflow.calls = []
    m = client.get(f"/models/{start(client, ds, inputs=['email'])}").json()
    assert m["status"] == "failed" and "email can't be used" in m["error"]
    assert not any(p == "runs" for _, p, _ in FakeKubeflow.calls)


def test_only_admins_connect_and_a_token_stays_with_its_address(client, engine, server, monkeypatch):
    sign_in(client, engine)
    connect(client, server)
    r = client.put("/ml/kubeflow", json={"url": server.replace("127.0.0.1", "localhost")})
    assert r.status_code == 422 and "token again" in r.json()["detail"]
    monkeypatch.setattr(get_settings(), "connections_allow_private", False)
    for url in ("http://kf.example.com", "https://127.0.0.1/pipeline"):
        assert client.put("/ml/kubeflow", json={"url": url, "token": "x"}).status_code == 422
    set_role(engine, role="viewer")
    assert client.put("/ml/kubeflow", json={"url": server, "token": TOKEN}).status_code == 403
    assert client.delete("/ml/kubeflow").status_code == 403


def test_the_pipeline_carries_code_kubeflow_leaves_alone():
    args = kubeflow.pipeline_spec()["deploymentSpec"]["executors"]["exec-train"]["container"]["args"]
    for source in args[:3]:
        compile(source, "step", "exec")
        assert "{{" not in source  # Kubeflow and Argo would read it as a placeholder
    assert len(json.dumps(kubeflow.pipeline_spec())) < 200_000
