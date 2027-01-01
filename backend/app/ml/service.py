"""Predict a column, the stored side: read a dataset as the person who asked, train (app/ml/predict.py), keep the
model and every row's prediction on disk, and turn the predictions into a dataset when the person clicks Save.

Training runs on the `ml` Celery queue when Redis is configured (task vyuham.ml.train in app/worker.py), otherwise in
the API process after the response, one at a time (a lock), the same fallback pipelines use. Only files Vyuham wrote
are ever loaded: there is no way to upload a model.

A person can also train in the workspace's own Kubeflow (app/ml/kubeflow.py): `_submit` starts the run, and
`finish_remote` checks and stores what it sends back. Such a model has scores and predictions but no model file here.
"""

from __future__ import annotations

import logging
import math
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import joblib
import pandas as pd
import pyarrow.parquet as pq
import sklearn
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import files
from app.config import get_settings
from app.ingest import IngestError, profile_frame, write_parquet
from app.materialize import record_lineage
from app.governance import access_of_user
from app.ml import kubeflow
from app.ml import predict as engine
from app.models import Dataset, MlModel
from app.query import connect, view_name, workspace_dir

log = logging.getLogger(__name__)

STALE_AFTER = timedelta(minutes=20)  # a run still "running" after this was cut off (restart, out of memory)
STOPPED = "Training stopped before it finished (the server restarted or ran out of memory). Train again."
_inline = threading.Lock()  # without a worker: one training at a time in the API


def masked_columns(db: Session, ds: Dataset, user_id: str | None) -> set[str]:
    acc = access_of_user(db, ds.workspace_id, user_id).get(ds.id)
    return set(acc.columns) if acc is not None else set()


def read_frame(db: Session, ds: Dataset, user_id: str | None) -> pd.DataFrame:
    """Every row the person may see, masking applied, in the dataset's stored order."""
    con = connect(ds.workspace_id, [ds], access=access_of_user(db, ds.workspace_id, user_id))
    try:
        return con.execute(f'SELECT * FROM "{view_name(ds.id)}" LIMIT {int(get_settings().report_max_rows)}').df()  # nosec B608 - our view name and an integer
    finally:
        con.close()


def models_dir(workspace_id: str) -> Path:
    d = Path(workspace_dir(workspace_id)) / "_models"
    d.mkdir(parents=True, exist_ok=True)
    return d


def reap(db: Session, m: MlModel) -> MlModel:
    """Mark a run that has been "running" far too long as failed, so the page doesn't wait for ever."""
    started = _aware(m.started_at or m.created_at)
    if m.status not in ("queued", "running") or started is None:
        return m
    over = datetime.now(timezone.utc) - started > (kubeflow.TIME_LIMIT if m.remote else STALE_AFTER)
    if m.remote:
        why = "Kubeflow didn't send a result in time. Open the run there to see why." if over else kubeflow.what_stopped(db, m)
        if why:
            db.refresh(m)  # the result may have arrived while we asked
            if m.status in ("queued", "running"):
                stop_remote(db, m, why)
    elif over:
        m.status, m.error, m.finished_at = "failed", STOPPED, datetime.now(timezone.utc)
        db.commit()
    return m


def _with_predictions(df: pd.DataFrame, preds: pd.DataFrame, target: str) -> pd.DataFrame:
    """The rows with predicted_<target>, its confidence (categories) and what each row was used for."""
    name = f"predicted_{target}"
    while name in df.columns:
        name = f"_{name}"
    cols = {"prediction": name, "confidence": f"{name}_confidence", "used_for": f"{name}_used_for"}
    return df.assign(**{cols[c]: preds[c].to_numpy() for c in preds.columns})


def run_training(db: Session, model_id: str) -> MlModel | None:
    m = db.get(MlModel, model_id)
    if m is None or m.status != "queued":
        return m
    ds = db.get(Dataset, m.dataset_id)
    if ds is None:
        m.status, m.error = "failed", "The dataset was deleted."
        db.commit()
        return m
    m.status, m.started_at = "running", datetime.now(timezone.utc)
    db.commit()
    if m.remote:
        return _submit(db, m, ds)
    began = time.monotonic()
    try:
        df = read_frame(db, ds, m.created_by)
        result = engine.train(
            df, m.target, masked=masked_columns(db, ds, m.created_by), task=m.task, inputs=m.inputs or None,
            split_by=m.split_by, max_rows=get_settings().ml_max_train_rows,
        )
        folder = models_dir(ds.workspace_id)
        artifact = folder / f"{m.id}.joblib"
        joblib.dump({"model": result.model, "profile": result.profile}, artifact)
        preds = engine.predict_frame(result, df)
        frame = _with_predictions(df, preds, m.target)
        predictions = folder / f"{m.id}.parquet"
        frame.to_parquet(predictions, index=False)
        files.save(artifact)
        files.save(predictions)
        m.result = result.to_dict()
        m.inputs = result.inputs
        m.task = result.task
        m.artifact_path, m.predictions_path = str(artifact), str(predictions)
        m.status = "done"
    except engine.Refused as e:
        m.status, m.error = "failed", str(e)[:500]
    except Exception as e:  # noqa: BLE001 - the run must end in a state the page can show
        log.exception("ml training %s failed", m.id)
        m.status, m.error = "failed", "Training failed unexpectedly. Try again, or with fewer inputs."
        if isinstance(e, MemoryError):
            m.error = "Training ran out of memory. Untick some text columns or use a smaller dataset."
    _finished(db, m, ds, time.monotonic() - began)
    return m


def _finished(db: Session, m: MlModel, ds: Dataset, seconds: float) -> None:
    m.finished_at = datetime.now(timezone.utc)
    db.commit()
    if m.status == "done":
        from app.ml import mlflow

        logged = mlflow.log_run(db, m)  # the customer's own tracking server, when one is saved
        if logged:
            m.result = {**m.result, "mlflow": logged}
            db.commit()
    _track(m, ds, seconds)


# ---------- training in the customer's Kubeflow ----------


def _work_file(m: MlModel, what: str) -> Path:
    """rows: everything the person may see, to put the predictions next to. job: only what the run may download."""
    return models_dir(m.workspace_id) / f"{m.id}.{what}.parquet"


def job_file(m: MlModel) -> Path:
    return files.local(_work_file(m, "job"))


def returned_file(m: MlModel) -> Path:
    return _work_file(m, "returned")


def _clear_work(m: MlModel) -> None:
    for what in ("rows", "job", "returned"):
        files.remove(_work_file(m, what))


def stop_remote(db: Session, m: MlModel, why: str) -> None:
    m.status, m.error, m.finished_at = "failed", why[:500], datetime.now(timezone.utc)
    db.commit()
    _clear_work(m)


def _submit(db: Session, m: MlModel, ds: Dataset) -> MlModel:
    """Save the rows and start the run. The result arrives later, at app/routers/ml_jobs.py."""
    try:
        server = kubeflow.load(db, m.workspace_id)
        if server is None:
            raise kubeflow.KubeflowError("Kubeflow isn't connected any more. Connect it again, or train in Vyuham.")
        df = read_frame(db, ds, m.created_by)
        pv = engine.preview(df, m.target, masked=masked_columns(db, ds, m.created_by), task=m.task)
        allowed = set(pv.inputs) | {e.column for e in pv.excluded if e.reason in engine.OVERRIDABLE}
        if bad := [c for c in m.inputs if c not in allowed]:  # the run can't know what is masked, so refuse here
            raise engine.Refused(f"{bad[0]} can't be used as an input.")
        if m.split_by and m.split_by not in pv.date_columns:
            raise engine.Refused("Pick a date column to split older rows from newer ones.")
        send = {m.target, *m.inputs, *([m.split_by] if m.split_by else [])}
        if m.split_by and m.split_by in masked_columns(db, ds, m.created_by):
            raise engine.Refused(f"{m.split_by} is masked for your role, so it can't split the rows.")
        for what, frame in (("rows", df), ("job", df[[c for c in df.columns if c in send]])):
            frame.to_parquet(_work_file(m, what), index=False)
            files.save(_work_file(m, what))
        m.remote = kubeflow.submit(server, m)
        db.commit()
    except (engine.Refused, kubeflow.KubeflowError) as e:
        stop_remote(db, m, str(e))
    except Exception:  # noqa: BLE001 - the run must end in a state the page can show
        log.exception("starting kubeflow training %s failed", m.id)
        db.rollback()
        stop_remote(db, m, "The training couldn't be started in Kubeflow. Try again.")
    return m


class BadResult(ValueError):
    """What came back from the run isn't usable."""


def _returned_predictions(m: MlModel, rows: int, classes: list[str]) -> pd.DataFrame:
    """The predictions the run sent, after checking they are what predict_frame makes and nothing else."""
    path = files.local(returned_file(m), fresh=True)
    if not path.is_file():
        raise BadResult("The run sent no predictions.")
    want = {"prediction", "used_for"} | ({"confidence"} if m.task == "classification" else set())
    try:
        meta = pq.read_metadata(path)  # size and columns first: reading a wrong file could take any amount of memory
        if meta.num_rows != rows or set(meta.schema.to_arrow_schema().names) != want:
            raise BadResult("The predictions don't match the rows that were sent.")
        preds = pd.read_parquet(path)
    except BadResult:
        raise
    except Exception as e:  # noqa: BLE001 - whatever a broken file makes the reader raise
        raise BadResult("The predictions couldn't be read.") from e
    if not set(preds["used_for"].unique()) <= {"train", "test", "unlabelled", "unused"}:
        raise BadResult("The predictions don't match the rows that were sent.")
    numbers = ["confidence"] if m.task == "classification" else ["prediction"]
    if m.task == "classification" and not set(preds["prediction"].unique()) <= set(classes):
        raise BadResult("The predictions have values the column doesn't.")
    if not all(pd.api.types.is_float_dtype(preds[c]) and preds[c].map(math.isfinite).all() for c in numbers):
        raise BadResult("The predictions aren't numbers.")
    return preds[[c for c in ("prediction", "confidence", "used_for") if c in want]]


def finish_remote(db: Session, m: MlModel, result: dict) -> None:
    """Store a finished run. `result` has been through RemoteResult; what we already know is ours, not the run's."""
    ds = db.get(Dataset, m.dataset_id)
    df = pd.read_parquet(files.local(_work_file(m, "rows")))
    preds = _returned_predictions(m, len(df), result["classes"])
    predictions = models_dir(m.workspace_id) / f"{m.id}.parquet"
    _with_predictions(df, preds, m.target).to_parquet(predictions, index=False)
    files.save(predictions)
    m.result = {**result, "task": m.task, "target": m.target, "inputs": m.inputs}
    m.predictions_path, m.status = str(predictions), "done"
    began = _aware(m.started_at)
    _finished(db, m, ds, (datetime.now(timezone.utc) - began).total_seconds() if began else 0.0)
    _clear_work(m)


def _track(m: MlModel, ds: Dataset, seconds: float) -> None:
    """PostHog event: sizes, timings and outcome only, never column names or values."""
    from app.product_analytics import track

    r = m.result or {}
    track("ml_model_trained", {
        "status": m.status, "task": m.task, "algorithm": r.get("algorithm"), "beat_baseline": r.get("beat_baseline"),
        "rows": (r.get("rows_train") or 0) + (r.get("rows_test") or 0), "inputs": len(m.inputs or []),
        "sampled": r.get("sampled"), "split": r.get("split"), "duration_s": round(seconds, 1), "dataset_rows": ds.row_count,
    })


def run_inline(bind, model_id: str) -> None:
    """Without Redis: run after the response, one training at a time in this process."""
    db = Session(bind)
    db.info["rls_bypass"] = True  # background job: trusted, like the worker
    db.info["worker"] = True
    try:
        with _inline:
            run_training(db, model_id)
    except Exception:  # noqa: BLE001
        log.exception("inline ml training %s crashed", model_id)
    finally:
        db.close()


def dispatch(db: Session, m: MlModel, background) -> None:
    if get_settings().redis_url:
        from app.worker import ml_train

        ml_train.delay(m.id)
    else:
        background.add_task(run_inline, db.get_bind(), m.id)


def load_predictions(m: MlModel) -> pd.DataFrame:
    path = Path(m.predictions_path or "")
    folder = models_dir(m.workspace_id).resolve()
    if path.resolve().parent != folder or not files.local(path).is_file():  # only files this module wrote, in their own folder
        raise FileNotFoundError("The predictions file is missing. Train again.")
    return pd.read_parquet(path)


def delete_files(m: MlModel) -> None:
    folder = models_dir(m.workspace_id).resolve()
    for p in (m.artifact_path, m.predictions_path):
        if p and Path(p).resolve().parent == folder:
            files.remove(Path(p))
    if m.remote:
        _clear_work(m)


# ---------- keeping a model in use ----------


class ScoreError(ValueError):
    """The predictions can't be refreshed. The message is for the person, in plain words."""


def why_not_usable(m: MlModel) -> str | None:
    """Why this model can't predict new rows, or None when it can."""
    r = m.result or {}
    if m.status != "done":
        return "The model hasn't finished training."
    if not r.get("beat_baseline"):
        return "This model didn't beat guessing, so its predictions aren't worth using."
    if m.remote:
        return "The model's file stays in your Kubeflow, so Vyuham can't use it on new rows. Train in Vyuham to keep predictions up to date."
    if r.get("sklearn") != sklearn.__version__:  # also every model trained before new rows could be predicted
        return "This model was trained by an earlier version of Vyuham. Train it again to use it on new rows."
    return None


def _load(m: MlModel) -> dict:
    path = Path(m.artifact_path or "")
    if path.resolve().parent != models_dir(m.workspace_id).resolve() or not files.local(path).is_file():  # only our own files
        raise ScoreError("The model's file is missing. Train again.")
    return joblib.load(path)


def predict_rows(db: Session, m: MlModel, ds: Dataset, user_id: str | None) -> tuple[pd.DataFrame, dict]:
    """Every row of `ds`, read as `user_id`, with this model's predictions; and how the rows compare with training."""
    if why := why_not_usable(m):
        raise ScoreError(why)
    limit = min(get_settings().ml_max_score_rows, get_settings().report_max_rows)
    if ds.row_count > limit:  # never quietly predict only some of the rows
        raise ScoreError(f"The dataset has {ds.row_count:,} rows, and a model can predict {limit:,} at once. Split or filter it into a smaller dataset.")
    acc = access_of_user(db, ds.workspace_id, user_id).get(ds.id)
    if acc is not None and acc.hidden:
        raise ScoreError("The person who trained this model can't see the dataset any more. Train again.")
    masked = sorted(set(m.inputs) & masked_columns(db, ds, user_id))
    if masked:
        raise ScoreError(f"The column {masked[0]} is hidden or masked now, so the model can't use it. Train again without it.")
    saved = _load(m)
    df = read_frame(db, ds, user_id)
    if not len(df):
        raise ScoreError("The dataset has no rows to predict.")
    r = m.result or {}
    try:
        warnings = engine.check_inputs(saved["profile"], df, r.get("importances") or [])
    except engine.Refused as e:
        raise ScoreError(str(e)) from e
    preds = engine.score(saved["model"], m.inputs, m.task, df)
    live = engine.live_score(preds["prediction"], df, m.target, m.task, m.split_by, saved["profile"]["trained_through"])
    if live and _worse(live, r.get("metrics") or {}):
        warnings.insert(0, {"column": None, "kind": "accuracy", "message": "It is less accurate on newer rows than it was in testing."})
    preds["used_for"] = "refreshed"  # which rows it once learned from can't be told after the data changes
    return _with_predictions(df, preds, m.target), {"warnings": warnings, "live": live}


def _worse(live: dict, tested: dict) -> bool:
    if "accuracy" in live:
        return live["accuracy"] < tested.get("accuracy", 0) - 0.1
    return live["mae"] > 1.5 * tested.get("mae", float("inf"))


def write_predictions(db: Session, m: MlModel, source: Dataset, frame: pd.DataFrame, user_id: str | None, out: Dataset | None = None) -> Dataset:
    """Save predicted rows as a new dataset, or as the new data of `out`. The caller commits."""
    from app.column_rules import carry_rules, of_dataset
    from app.routers.datasets import _unique_name, check_quota, parquet_path

    result = profile_frame(frame, get_settings().report_max_rows, retype_text=False)
    size = int(result.frame.memory_usage(deep=True).sum() // 4)  # rough Parquet size, checked before writing
    check_quota(db, source.workspace_id, new_datasets=0 if out else 1, new_bytes=max(0, size - (out.file_size if out else 0)))
    if out is None:
        out = Dataset(
            workspace_id=source.workspace_id, created_by=user_id,
            name=_unique_name(db, source.workspace_id, f"{source.name} predictions ({m.target})"[:190]),
            source_filename="Predictions", source_kind="derived", row_count=0, columns=[], file_size=0,
            description=f"Predicted {m.target} for every row of {source.name}."[:500],
        )
        db.add(out)
        db.flush()
    out.file_size = write_parquet(result.frame, parquet_path(out.workspace_id, out.id))
    before = out.columns
    out.columns = [c.as_dict() for c in result.columns]
    out.row_count = len(result.frame)
    out.origin = {"kind": "model", "model_id": m.id}
    record_lineage(db, out, [source], "model")
    feeds = of_dataset(source)  # the added columns tell something about the one that is predicted
    carry_rules(db, out, {c["name"].lower(): feeds.get(c["name"].lower()) or feeds.get(m.target.lower(), set()) for c in out.columns}, before)
    return out


def start_using(db: Session, m: MlModel) -> None:
    """Make this the model in use for its dataset and target. It takes over the predictions dataset of the one it
    replaces, so dashboards built on that keep working. The caller commits, then refreshes it."""
    before = db.scalar(select(MlModel).where(
        MlModel.dataset_id == m.dataset_id, MlModel.target == m.target, MlModel.in_use.is_(True), MlModel.id != m.id))
    if before is not None:
        before.in_use, before.health = False, None
        if before.predictions_dataset_id and db.get(Dataset, before.predictions_dataset_id) is not None:
            m.predictions_dataset_id, before.predictions_dataset_id = before.predictions_dataset_id, None
        db.flush()  # before the next line: only one may be in use at a time
    if m.predictions_dataset_id and db.get(Dataset, m.predictions_dataset_id) is None:
        m.predictions_dataset_id = None
    m.in_use, m.last_scored_at, m.health = True, None, {"status": "pending"}


def find_due(db: Session) -> list[tuple[MlModel, datetime]]:
    """Models in use whose dataset changed since they last looked at it, with when it changed. A dataset that is being
    refreshed, or held back by a failed quality check, waits."""
    from app.quality import blocked_datasets
    from app.sync import sync_in_progress

    out = []
    for m, ds in db.execute(select(MlModel, Dataset).join(Dataset, Dataset.id == MlModel.dataset_id).where(MlModel.in_use.is_(True))).all():
        changed = _aware(ds.updated_at) or _aware(ds.created_at)
        checked = (m.health or {}).get("checked_at")
        if checked and changed <= datetime.fromisoformat(checked):
            continue
        if not sync_in_progress(ds) and not blocked_datasets(db, [ds.id]):
            out.append((m, changed))
    return out


def _aware(t: datetime | None) -> datetime | None:
    return t.replace(tzinfo=timezone.utc) if t is not None and t.tzinfo is None else t


_RANK = {"failed": 2, "drifting": 1}


def refresh_predictions(db: Session, model_id: str) -> str | None:
    """Predict the dataset's current rows into the model's predictions dataset. Returns what stopped it, if anything;
    the earlier predictions then stay as they were."""
    m = db.get(MlModel, model_id)
    if m is None or not m.in_use:
        return None
    from app.quality import blocked_datasets

    began = datetime.now(timezone.utc)  # before reading: a change that lands meanwhile makes it due again
    source, was = db.get(Dataset, m.dataset_id), m.health or {}
    health: dict = {"checked_at": began.isoformat()}
    try:
        if source is None:
            raise ScoreError("The dataset was deleted.")
        if held := blocked_datasets(db, [source.id]).get(source.id):
            health.pop("checked_at")  # still due once the checks pass
            raise ScoreError(held)
        out = db.get(Dataset, m.predictions_dataset_id) if m.predictions_dataset_id else None
        if out is None and m.last_scored_at is not None:
            raise ScoreError("The predictions dataset was deleted. Use the model again to make a new one.")
        frame, seen = predict_rows(db, m, source, m.created_by)
        out = write_predictions(db, m, source, frame, m.created_by, out)
        m.predictions_dataset_id, m.last_scored_at = out.id, datetime.now(timezone.utc)
        health |= {"status": "drifting" if seen["warnings"] else "ok", **seen}
    except (ScoreError, IngestError, HTTPException) as e:
        db.rollback()
        m = db.get(MlModel, model_id)
        if m is None or not m.in_use:
            return None
        health |= {"status": "failed", "error": str(getattr(e, "detail", None) or e)[:500]}
    m.health = health
    if _RANK.get(health["status"], 0) > _RANK.get(was.get("status"), 0):  # when it gets worse, not on every refresh
        from app.notify import deliver

        failed = health["status"] == "failed"
        name = source.name if source is not None else "a deleted dataset"
        deliver(
            db, m.workspace_id, {"inapp": True},
            f"Predictions stopped updating: {m.target}" if failed else f"Check your predictions of {m.target}",
            f"{name}: " + (health["error"] if failed else health["warnings"][0]["message"] + " Consider training again."),
            f"/data/{m.dataset_id}?tab=predict", "alert",
        )
    db.commit()
    return health.get("error")
