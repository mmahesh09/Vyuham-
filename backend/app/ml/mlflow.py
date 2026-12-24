"""Log Vyuham's training runs to the customer's own MLflow tracking server.

Vyuham never hosts MLflow. A workspace admin saves the tracking server's address, an optional token and an
experiment name; each finished training run is then logged there through MLflow's REST API (params, metrics,
tags), so the team's existing MLflow UI, comparisons and registry keep working. Nothing is sent unless a
server is saved. The model file itself stays in Vyuham.

The address is user-supplied, so calls get the same SSRF protection as alert webhooks: https only, every
address public, DNS pinned, no redirects. `connections_allow_private` (local development) also allows
http and private addresses, as it does for database connections.
"""

from __future__ import annotations

import ipaddress
import json
import logging
import socket
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from urllib.parse import quote, urlparse

from sqlalchemy.orm import Session

from app import secrets_store
from app.config import get_settings
from app.connectors.base import blocked_address
from app.models import MlModel, WorkspaceMember
from app.notify import _NoRedirect, _PinnedHTTPS

log = logging.getLogger("app.ml.mlflow")
TIMEOUT = 10
SECRET_NAME = "tracking"


class MlflowError(ValueError):
    """A message that can be shown to the person who saved the server."""


@dataclass
class Server:
    url: str
    token: str = ""
    experiment: str = "Vyuham"

    @property
    def base(self) -> str:
        return self.url.rstrip("/")


# ---------- settings ----------


def load(db: Session, workspace_id: str) -> Server | None:
    raw = secrets_store.reveal(db, workspace_id, "mlflow", SECRET_NAME)
    if not raw:
        return None
    d = json.loads(raw)
    return Server(url=d["url"], token=d.get("token", ""), experiment=d.get("experiment") or "Vyuham")


def save(db: Session, member: WorkspaceMember, server: Server) -> None:
    """The caller checks permission, tests the server and commits."""
    value = json.dumps({"url": server.url, "token": server.token, "experiment": server.experiment})
    secrets_store.put(db, member, "mlflow", SECRET_NAME, value)


def forget(db: Session, member: WorkspaceMember) -> bool:
    return secrets_store.delete(db, member, "mlflow", SECRET_NAME)


def check_url(url: str) -> str | None:
    """The public address to pin, or None when private addresses are allowed. MlflowError if refused."""
    parsed = urlparse(url)
    allow_private = get_settings().connections_allow_private
    if parsed.scheme not in (("https", "http") if allow_private else ("https",)) or not parsed.hostname:
        raise MlflowError("The tracking server address must start with https://")
    if parsed.username or parsed.password:
        raise MlflowError("Put the token in the token field, not in the address.")
    if parsed.query or parsed.fragment:
        raise MlflowError("Enter the server's address only, for example https://mlflow.example.com")
    if allow_private:
        return None
    try:
        infos = socket.getaddrinfo(parsed.hostname, parsed.port or 443, proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError) as e:
        raise MlflowError(f"We couldn't find “{parsed.hostname}”. Check the spelling.") from e
    addresses = [info[4][0] for info in infos]
    if not addresses or any(blocked_address(ipaddress.ip_address(a.split("%")[0])) for a in addresses):
        raise MlflowError("The tracking server must be reachable on a public internet address.")
    return sorted(addresses, key=lambda a: ":" in a)[0]


# ---------- REST ----------


def _call(server: Server, method: str, path: str, body: dict | None = None) -> dict:
    address = check_url(server.url)
    headers = {"Content-Type": "application/json", "User-Agent": "Vyuham-ML/1.0"}
    if server.token:
        headers["Authorization"] = f"Bearer {server.token}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{server.base}/api/2.0/mlflow/{path}", data=data, headers=headers, method=method)
    handlers = [urllib.request.ProxyHandler({}), _NoRedirect]
    if address is not None:
        handlers.append(_PinnedHTTPS(address))
    try:
        with urllib.request.build_opener(*handlers).open(req, timeout=TIMEOUT) as resp:
            text = resp.read(1_000_000)
    except urllib.error.HTTPError as e:
        code = ""
        try:
            code = json.loads(e.read(10_000) or b"{}").get("error_code", "")
        except ValueError:
            pass
        if e.code in (401, 403):
            raise MlflowError("The tracking server refused the token.") from e
        raise MlflowError(f"The tracking server answered {e.code}{f' ({code})' if code else ''}.") from e
    except (urllib.error.URLError, OSError) as e:
        raise MlflowError("We couldn't reach the tracking server. Check the address and that it's online.") from e
    try:
        return json.loads(text or b"{}")
    except ValueError as e:
        raise MlflowError("That address answered, but not like an MLflow tracking server.") from e


def experiment_id(server: Server) -> str:
    """The experiment's id, created on first use."""
    try:
        got = _call(server, "GET", f"experiments/get-by-name?experiment_name={quote(server.experiment)}")
        return got["experiment"]["experiment_id"]
    except MlflowError as e:
        if "RESOURCE_DOES_NOT_EXIST" not in str(e) and "404" not in str(e):
            raise
    except KeyError as e:
        raise MlflowError("That address answered, but not like an MLflow tracking server.") from e
    return _call(server, "POST", "experiments/create", {"name": server.experiment})["experiment_id"]


def test(server: Server) -> str:
    """Reach the server and make sure the experiment exists; its id. MlflowError otherwise."""
    return experiment_id(server)


def run_link(server: Server, exp_id: str, run_id: str) -> str:
    if "databricks" in (urlparse(server.url).hostname or ""):
        return f"{server.base}/ml/experiments/{exp_id}/runs/{run_id}"
    return f"{server.base}/#/experiments/{exp_id}/runs/{run_id}"


def _params(m: MlModel, r: dict) -> list[dict]:
    p = {
        "target": m.target, "task": r.get("task"), "algorithm": r.get("algorithm"), "split": r.get("split"),
        "inputs": ", ".join(r.get("inputs") or []), "rows_train": r.get("rows_train"), "rows_test": r.get("rows_test"),
        "sampled": r.get("sampled"), "dataset_id": m.dataset_id, "cv_metric": (r.get("cv") or {}).get("metric"),
    }
    # MLflow caps a param value at 6,000 characters (500 on older servers).
    return [{"key": k, "value": str(v)[:500]} for k, v in p.items() if v is not None]


def _metrics(r: dict, now_ms: int) -> list[dict]:
    out = []
    for prefix, values in (("test", r.get("metrics") or {}), ("baseline", r.get("baseline") or {})):
        for k, v in values.items():
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                out.append({"key": f"{prefix}_{k}", "value": float(v), "timestamp": now_ms, "step": 0})
    cv = r.get("cv") or {}
    for k, v in cv.items():
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            out.append({"key": f"cv_{k}", "value": float(v), "timestamp": now_ms, "step": 0})
    return out


def log_run(db: Session, m: MlModel) -> dict | None:
    """Log a finished run to the workspace's MLflow, if one is saved. Never raises: the training already
    succeeded, so a tracking problem is recorded next to the result instead of failing it."""
    server = load(db, m.workspace_id)
    if server is None:
        return None
    r = m.result or {}
    try:
        exp = experiment_id(server)
        start = int((m.started_at.timestamp() if m.started_at else time.time()) * 1000)
        end = int((m.finished_at.timestamp() if m.finished_at else time.time()) * 1000)
        tags = [
            {"key": "mlflow.runName", "value": f"Predict {m.target}"[:250]},
            {"key": "mlflow.source.name", "value": "Vyuham"},
            {"key": "vyuham.model_id", "value": m.id},
            {"key": "vyuham.beat_baseline", "value": str(bool(r.get("beat_baseline")))},
        ]
        run = _call(server, "POST", "runs/create", {"experiment_id": exp, "start_time": start, "tags": tags})
        run_id = run["run"]["info"]["run_id"]
        _call(server, "POST", "runs/log-batch", {"run_id": run_id, "params": _params(m, r), "metrics": _metrics(r, end)})
        _call(server, "POST", "runs/update", {"run_id": run_id, "status": "FINISHED", "end_time": end})
        return {"run_id": run_id, "experiment_id": exp, "url": run_link(server, exp, run_id)}
    except MlflowError as e:
        return {"error": str(e)}
    except Exception:  # noqa: BLE001 - never fail a finished training over tracking
        log.exception("mlflow logging for %s failed", m.id)
        return {"error": "Logging to MLflow failed unexpectedly."}
