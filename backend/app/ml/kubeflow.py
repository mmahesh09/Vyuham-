"""Train "Predict a column" in the customer's own Kubeflow Pipelines instead of on Vyuham's servers.

Vyuham never hosts Kubeflow. A workspace admin saves the address, an optional token and, on a shared Kubeflow, the
namespace. A training run is then one pipeline run there, submitted through the v2beta1 REST API with the pipeline
inline: a single step (app/ml/kubeflow_job.py) that carries the source of app/ml/predict.py, so what runs can be read
in Kubeflow and gives the same model Vyuham would.

What crosses the line:
- out: the rows with the target and the chosen inputs only, read as the person who asked (masking applied), through a
  signed link that works only for this run and only while it is running (app/routers/ml_jobs.py);
- back: scores and one prediction per row, checked before use (app/ml/service.py `finish_remote`).
The model file stays in the customer's artifact store. Vyuham never loads it: a pickle can run any code.
"""

from __future__ import annotations

import inspect
import json
import logging
import time
from dataclasses import dataclass
from datetime import timedelta
from importlib.metadata import version
from pathlib import Path
from urllib.parse import quote

from sqlalchemy.orm import Session

from app import quality, secrets_store, signing
from app.config import get_settings
from app.ml import outbound
from app.models import MlModel, WorkspaceMember

log = logging.getLogger("app.ml.kubeflow")
SECRET_NAME = "pipelines"
EXPERIMENT = "Vyuham"
PURPOSE = "ml-job"
TIME_LIMIT = timedelta(hours=6)
ASK_EVERY = 10.0  # seconds between two looks at the same run
IMAGE = "python:3.13-slim"
PACKAGES = ("scikit-learn", "pandas", "numpy", "pyarrow")  # the versions Vyuham itself runs
_asked: dict[str, float] = {}


class KubeflowError(ValueError):
    """A message that can be shown to the person who saved the server or started the training."""


@dataclass
class Server:
    url: str
    token: str = ""
    namespace: str = ""

    @property
    def base(self) -> str:
        return self.url.rstrip("/")


# ---------- settings ----------


def load(db: Session, workspace_id: str) -> Server | None:
    raw = secrets_store.reveal(db, workspace_id, "kubeflow", SECRET_NAME)
    return Server(**json.loads(raw)) if raw else None


def save(db: Session, member: WorkspaceMember, server: Server) -> None:
    """The caller checks permission, tests the server and commits."""
    secrets_store.put(db, member, "kubeflow", SECRET_NAME, json.dumps(server.__dict__))


def forget(db: Session, member: WorkspaceMember) -> bool:
    return secrets_store.delete(db, member, "kubeflow", SECRET_NAME)


# ---------- REST ----------


def _call(server: Server, method: str, path: str, body: dict | None = None) -> dict:
    try:
        address = outbound.check_url(server.url, "Kubeflow", "https://kubeflow.example.com/pipeline")
        return outbound.call(address, f"{server.base}/apis/v2beta1/{path}", server.token, method, body, name="Kubeflow server", product="Kubeflow Pipelines")
    except outbound.Answered as e:
        if e.status in (301, 302, 303, 307, 401, 403):  # a sign-in page is how most installs refuse
            raise KubeflowError("Kubeflow refused the token, or the token can't use that namespace.") from e
        if e.status == 404:
            raise KubeflowError("There's no Kubeflow Pipelines v2 at that address. On a full Kubeflow it usually ends in /pipeline.") from e
        said = str(e.body.get("message") or e.body.get("error") or "")[:200]
        raise KubeflowError(f"Kubeflow answered {e.status}{f': {said}' if said else ''}.") from e
    except outbound.OutboundError as e:
        raise KubeflowError(str(e)) from e


def experiment_id(server: Server) -> str:
    """The "Vyuham" experiment's id, created on first use. Also how a new server is tested."""
    where = json.dumps({"predicates": [{"operation": "EQUALS", "key": "display_name", "stringValue": EXPERIMENT}]})
    query = f"page_size=1&filter={quote(where)}" + (f"&namespace={quote(server.namespace)}" if server.namespace else "")
    found = _call(server, "GET", f"experiments?{query}").get("experiments") or []
    if not found:
        body = {"display_name": EXPERIMENT, "description": "Models trained from Vyuham"}
        found = [_call(server, "POST", "experiments", {**body, "namespace": server.namespace} if server.namespace else body)]
    try:
        return found[0]["experiment_id"]
    except (KeyError, TypeError) as e:
        raise KubeflowError("That address answered, but not like Kubeflow Pipelines.") from e


def run_link(server: Server, run_id: str) -> str:
    return f"{server.base}/#/runs/details/{quote(run_id)}"


# ---------- the pipeline ----------

_START = """set -e
work=$(mktemp -d)
mkdir -p "$work/app/ml" "$work/lib"
touch "$work/app/__init__.py" "$work/app/ml/__init__.py"
printf '%s' "$1" > "$work/app/quality.py"
printf '%s' "$2" > "$work/app/ml/predict.py"
printf '%s' "$3" > "$work/job.py"
python -m pip install --quiet --no-cache-dir --disable-pip-version-check --target "$work/lib" PACKAGES
cd "$work"
PYTHONPATH="$work:$work/lib" exec python job.py "$4" "$5" "$6"
"""


def sources() -> tuple[str, str, str]:
    """The files the step writes: the little predict.py needs from app/quality.py, predict.py itself, and the job."""
    here = Path(__file__).parent
    needed = f"import math\n\nBINS = {quality.BINS!r}\nDEFAULT_MAX_PSI = {quality.DEFAULT_MAX_PSI!r}\n\n\n{inspect.getsource(quality._psi)}"
    return needed, (here / "predict.py").read_text(encoding="utf-8"), (here / "kubeflow_job.py").read_text(encoding="utf-8")


def pipeline_spec() -> dict:
    """One training step in Kubeflow's pipeline format (what `kfp compile` would write)."""
    start = _START.replace("PACKAGES", " ".join(f"{p}=={version(p)}" for p in PACKAGES))
    text = {"parameterType": "STRING"}
    params = {"parameters": {"job_url": text, "config": text}}
    return {
        "schemaVersion": "2.1.0",
        "sdkVersion": "kfp-2.18.3",
        "pipelineInfo": {"name": "vyuham-predict-a-column", "description": "Train and test a model on rows sent by Vyuham."},
        "root": {
            "inputDefinitions": params,
            "dag": {"tasks": {"train": {
                "taskInfo": {"name": "train"},
                "componentRef": {"name": "comp-train"},
                "inputs": {"parameters": {k: {"componentInputParameter": k} for k in params["parameters"]}},
            }}},
        },
        "components": {"comp-train": {
            "executorLabel": "exec-train",
            "inputDefinitions": params,
            "outputDefinitions": {"artifacts": {"model": {"artifactType": {"schemaTitle": "system.Model", "schemaVersion": "0.0.1"}}}},
        }},
        "deploymentSpec": {"executors": {"exec-train": {"container": {
            "image": IMAGE,
            "command": ["sh", "-c", start, "vyuham"],
            "args": [*sources(), "{{$.inputs.parameters['job_url']}}", "{{$.inputs.parameters['config']}}", "{{$.outputs.artifacts['model'].path}}"],
            "resources": {
                "resourceCpuRequest": "1", "resourceMemoryRequest": "2G", "resourceMemoryLimit": "8G",
                "cpuRequest": 1.0, "memoryRequest": 2.0, "memoryLimit": 8.0,  # the same, for older versions
            },
        }}}},
    }


# ---------- runs ----------


def job_url(m: MlModel) -> str:
    s = get_settings()
    base = (s.ml_jobs_url or f"{s.app_url.rstrip('/')}/api").rstrip("/")
    return f"{base}/ml/jobs/{signing.sign(PURPOSE, {'m': m.id}, int(TIME_LIMIT.total_seconds()))}"


def submit(server: Server, m: MlModel) -> dict:
    """Start the run; what to remember about it. The caller has already saved the rows."""
    config = {"target": m.target, "task": m.task, "inputs": m.inputs, "split_by": m.split_by, "max_rows": get_settings().ml_kubeflow_max_train_rows}
    run = _call(server, "POST", "runs", {
        "display_name": f"Predict {m.target}"[:120],
        "experiment_id": experiment_id(server),
        "pipeline_spec": pipeline_spec(),
        "runtime_config": {"parameters": {"job_url": job_url(m), "config": json.dumps(config)}},
    })
    if not run.get("run_id"):
        raise KubeflowError("Kubeflow accepted the run but didn't say which one it is.")
    return {"kind": "kubeflow", "run_id": run["run_id"], "url": run_link(server, run["run_id"])}


def what_stopped(db: Session, m: MlModel) -> str | None:
    """Why the run ended without a result, or None while it may still send one. Asks at most every ASK_EVERY seconds."""
    run_id = (m.remote or {}).get("run_id")
    now = time.monotonic()
    if not run_id or now - _asked.get(m.id, -ASK_EVERY) < ASK_EVERY:
        return None
    _asked[m.id] = now
    server = load(db, m.workspace_id)
    if server is None:
        return "Kubeflow was disconnected before the training finished."
    try:
        state = _call(server, "GET", f"runs/{quote(run_id)}").get("state")
    except KubeflowError as e:  # a blip; the time limit still applies
        log.info("asking about run %s failed: %s", run_id, e)
        return None
    return {
        "FAILED": "The training step failed in Kubeflow. Open the run there to see its log.",
        "CANCELED": "The run was stopped in Kubeflow.",
        "SKIPPED": "Kubeflow skipped the run.",
        "SUCCEEDED": "The run finished in Kubeflow but sent no result. Check that your cluster can reach Vyuham.",
    }.get(state or "")


def terminate(db: Session, m: MlModel) -> None:
    """Best effort: the run stops counting here whether or not Kubeflow answers."""
    server, run_id = load(db, m.workspace_id), (m.remote or {}).get("run_id")
    if server and run_id:
        try:
            _call(server, "POST", f"runs/{quote(run_id)}:terminate")
        except KubeflowError as e:
            log.info("terminating run %s failed: %s", run_id, e)
