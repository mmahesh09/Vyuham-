"""Logging training runs to the customer's own MLflow, against a fake tracking server on localhost."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app.config import get_settings
from app.ml import mlflow
from tests.conftest import set_role
from tests.test_ml_api import upload_churn
from tests.test_query import sign_in


class FakeMlflow(BaseHTTPRequestHandler):
    calls: list = []
    experiments: dict = {}
    token = "tok-secret"

    def log_message(self, *a):  # quiet
        pass

    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _handle(self, method):
        if self.headers.get("Authorization") != f"Bearer {self.token}":
            return self._send(401, {"error_code": "UNAUTHENTICATED"})
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n)) if n else None
        path = self.path.split("/api/2.0/mlflow/", 1)[-1]
        type(self).calls.append((method, path, body))
        if path.startswith("experiments/get-by-name"):
            name = path.split("experiment_name=", 1)[1]
            if name in self.experiments:
                return self._send(200, {"experiment": {"experiment_id": self.experiments[name]}})
            return self._send(404, {"error_code": "RESOURCE_DOES_NOT_EXIST"})
        if path == "experiments/create":
            self.experiments[body["name"]] = "7"
            return self._send(200, {"experiment_id": "7"})
        if path == "runs/create":
            return self._send(200, {"run": {"info": {"run_id": "run-1"}}})
        if path in ("runs/log-batch", "runs/update"):
            return self._send(200, {})
        return self._send(404, {"error_code": "ENDPOINT_NOT_FOUND"})

    def do_GET(self):
        self._handle("GET")

    def do_POST(self):
        self._handle("POST")


@pytest.fixture
def server(monkeypatch):
    monkeypatch.setattr(get_settings(), "connections_allow_private", True)
    FakeMlflow.calls, FakeMlflow.experiments = [], {}
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), FakeMlflow)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}"
    httpd.shutdown()


def test_save_server_and_log_a_training_run(client, engine, server):
    sign_in(client, engine)
    assert client.get("/ml/mlflow").json() == {"configured": False}

    bad = client.put("/ml/mlflow", json={"url": server, "token": "wrong"})
    assert bad.status_code == 422 and "refused the token" in bad.json()["detail"]

    r = client.put("/ml/mlflow", json={"url": server, "token": FakeMlflow.token, "experiment": "Churn"})
    assert r.status_code == 200, r.text
    assert r.json() == {"configured": True, "url": server, "experiment": "Churn", "has_token": True}
    assert FakeMlflow.experiments == {"Churn": "7"}  # created on save
    assert "tok-secret" not in client.get("/ml/mlflow").text

    ds = upload_churn(client)
    m = client.get(f"/models/{client.post(f'/datasets/{ds}/models', json={'target': 'churned'}).json()['id']}").json()
    assert m["status"] == "done", m["error"]
    assert m["result"]["mlflow"] == {"run_id": "run-1", "experiment_id": "7", "url": f"{server}/#/experiments/7/runs/run-1"}
    batch = next(b for (_, p, b) in FakeMlflow.calls if p == "runs/log-batch")
    params = {p["key"]: p["value"] for p in batch["params"]}
    assert params["target"] == "churned" and params["task"] == "classification"
    assert "email" not in params["inputs"]  # only the columns the model learned from
    assert any(x["key"].startswith("test_") for x in batch["metrics"]) and any(x["key"].startswith("baseline_") for x in batch["metrics"])
    assert FakeMlflow.calls[-1][1:] == ("runs/update", {"run_id": "run-1", "status": "FINISHED", "end_time": FakeMlflow.calls[-1][2]["end_time"]})

    # Re-saving without a token keeps the saved one.
    assert client.put("/ml/mlflow", json={"url": server, "experiment": "Churn"}).status_code == 200
    assert client.delete("/ml/mlflow").status_code == 204
    assert client.get("/ml/mlflow").json() == {"configured": False}


def test_an_unreachable_server_does_not_fail_training(client, engine, server):
    sign_in(client, engine)
    assert client.put("/ml/mlflow", json={"url": server, "token": FakeMlflow.token}).status_code == 200
    FakeMlflow.token = "rotated"  # the saved token stops working
    try:
        ds = upload_churn(client)
        m = client.get(f"/models/{client.post(f'/datasets/{ds}/models', json={'target': 'churned'}).json()['id']}").json()
    finally:
        FakeMlflow.token = "tok-secret"
    assert m["status"] == "done"
    assert m["result"]["mlflow"] == {"error": "The tracking server refused the token."}


def test_only_admins_save_and_addresses_are_checked(client, engine, monkeypatch):
    sign_in(client, engine)
    monkeypatch.setattr(get_settings(), "connections_allow_private", False)
    for url, msg in [
        ("http://mlflow.example.com", "must start with https://"),
        ("https://user:pw@mlflow.example.com", "token field"),
        ("https://127.0.0.1:5000", "public internet address"),
    ]:
        r = client.put("/ml/mlflow", json={"url": url, "token": "t"})
        assert r.status_code == 422 and msg in r.json()["detail"], (url, r.text)
    set_role(engine, role="data_engineer")
    assert client.put("/ml/mlflow", json={"url": "https://mlflow.example.com"}).status_code == 403


def test_databricks_links_use_its_url_shape():
    s = mlflow.Server(url="https://adb-1.azuredatabricks.net/")
    assert mlflow.run_link(s, "5", "r") == "https://adb-1.azuredatabricks.net/ml/experiments/5/runs/r"
