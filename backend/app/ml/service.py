"""Predict a column, the stored side: read a dataset as the person who asked, train (app/ml/predict.py), keep the
model and every row's prediction on disk, and turn the predictions into a dataset when the person clicks Save.

Training runs on the `ml` Celery queue when Redis is configured (task vyuham.ml.train in app/worker.py), otherwise in
the API process after the response, one at a time (a lock), the same fallback pipelines use. Only files Vyuham wrote
are ever loaded: there is no way to upload a model.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import joblib
import pandas as pd
from sqlalchemy.orm import Session

from app.config import get_settings
from app.governance import access_of_user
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
        return con.execute(f'SELECT * FROM "{view_name(ds.id)}" LIMIT {int(get_settings().report_max_rows)}').df()
    finally:
        con.close()


def models_dir(workspace_id: str) -> Path:
    d = Path(workspace_dir(workspace_id)) / "_models"
    d.mkdir(parents=True, exist_ok=True)
    return d


def reap(db: Session, m: MlModel) -> MlModel:
    """Mark a run that has been "running" far too long as failed, so the page doesn't wait for ever."""
    started = m.started_at or m.created_at
    if m.status in ("queued", "running") and started is not None:
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) - started > STALE_AFTER:
            m.status, m.error, m.finished_at = "failed", STOPPED, datetime.now(timezone.utc)
            db.commit()
    return m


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
    began = time.monotonic()
    try:
        df = read_frame(db, ds, m.created_by)
        result = engine.train(
            df, m.target, masked=masked_columns(db, ds, m.created_by), task=m.task, inputs=m.inputs or None,
            split_by=m.split_by, max_rows=get_settings().ml_max_train_rows,
        )
        folder = models_dir(ds.workspace_id)
        artifact = folder / f"{m.id}.joblib"
        joblib.dump(result.model, artifact)
        preds = engine.predict_frame(result, df)
        frame = df.copy()
        name = f"predicted_{m.target}"
        while name in frame.columns:
            name = f"_{name}"
        frame[name] = preds["prediction"].to_numpy()
        if "confidence" in preds:
            frame[f"{name}_confidence"] = preds["confidence"].to_numpy()
        frame[f"{name}_used_for"] = preds["used_for"].to_numpy()
        predictions = folder / f"{m.id}.parquet"
        frame.to_parquet(predictions, index=False)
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
    m.finished_at = datetime.now(timezone.utc)
    db.commit()
    if m.status == "done":
        from app.ml import mlflow

        logged = mlflow.log_run(db, m)  # the customer's own tracking server, when one is saved
        if logged:
            m.result = {**m.result, "mlflow": logged}
            db.commit()
    _track(m, ds, time.monotonic() - began)
    return m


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
    if not path.is_file() or path.resolve().parent != folder:  # only files this module wrote, in their own folder
        raise FileNotFoundError("The predictions file is missing. Train again.")
    return pd.read_parquet(path)


def delete_files(m: MlModel) -> None:
    folder = models_dir(m.workspace_id).resolve()
    for p in (m.artifact_path, m.predictions_path):
        if p and Path(p).resolve().parent == folder and os.path.exists(p):
            os.remove(p)
