"""Predict a column (docs/plans/predict-a-column.md): preview, train, results, history, save predictions, delete.

Who: anyone who can see the dataset sees earlier results; training needs Perm.ML_WRITE and the `ml.predict` plan
feature (402 names the plan); saving predictions also needs Perm.DATA_WRITE and dataset quota.
"""

from __future__ import annotations

from datetime import timezone
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import plans
from app.audit import record_action
from app.config import get_settings
from app.db import get_db
from app.ingest import IngestError, profile_frame, write_parquet
from app.materialize import record_lineage
from app.ml import mlflow
from app.ml import predict as engine
from app.ml import service
from app.models import Dataset, MlModel, WorkspaceMember
from app.permissions import Perm, has, require
from app.routers.datasets import _unique_name, check_quota, owned_dataset, parquet_path
from app.security import current_membership

router = APIRouter(tags=["ml"])
FEATURE = "ml.predict"


class PreviewIn(BaseModel):
    target: str = Field(min_length=1, max_length=200)
    task: Literal["classification", "regression"] | None = None


class MlflowIn(BaseModel):
    url: str = Field(min_length=8, max_length=500)
    token: str | None = Field(default=None, max_length=4000)  # None keeps the saved token
    experiment: str = Field(default="Vyuham", min_length=1, max_length=250)


class TrainIn(PreviewIn):
    inputs: list[str] | None = Field(default=None, max_length=1000)
    split_by: str | None = Field(default=None, max_length=200)


def _plan_ok(db: Session, member: WorkspaceMember) -> bool:
    try:
        plans.require_feature(db, member, FEATURE)
        return True
    except HTTPException:
        return False


def _model(db: Session, member: WorkspaceMember, model_id: str) -> MlModel:
    m = db.get(MlModel, model_id)
    if m is None or m.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Model not found")
    owned_dataset(db, member, m.dataset_id)  # same 404 if the dataset is hidden from this role
    return service.reap(db, m)


def _utc(t):
    """SQLite hands back naive datetimes; they are UTC. Say so, or browsers read them as local time."""
    return None if t is None else (t if t.tzinfo else t.replace(tzinfo=timezone.utc)).isoformat()


def _out(db: Session, m: MlModel) -> dict:
    ds = db.get(Dataset, m.dataset_id)
    trained_on, current = m.dataset_updated_at, ds.updated_at if ds else None
    return {
        "id": m.id, "dataset_id": m.dataset_id, "target": m.target, "task": m.task, "inputs": m.inputs,
        "excluded": m.excluded, "split_by": m.split_by, "status": m.status, "error": m.error, "result": m.result,
        "predictions_dataset_id": m.predictions_dataset_id,
        "stale": bool(trained_on and current and current.replace(tzinfo=None) > trained_on.replace(tzinfo=None)),
        "created_at": _utc(m.created_at), "started_at": _utc(m.started_at), "finished_at": _utc(m.finished_at),
    }


@router.post("/datasets/{dataset_id}/predict/preview")
def preview(dataset_id: str, body: PreviewIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """What would be learned from what. Fast: reads the rows, trains nothing."""
    ds = owned_dataset(db, member, dataset_id)
    df = service.read_frame(db, ds, member.user_id)
    try:
        pv = engine.preview(df, body.target, masked=service.masked_columns(db, ds, member.user_id), task=body.task)
    except engine.Refused as e:
        return {"ok": False, "error": str(e), "can_train": has(member, Perm.ML_WRITE), "plan_ok": _plan_ok(db, member)}
    return {"ok": True, **pv.to_dict(), "max_train_rows": get_settings().ml_max_train_rows,
            "can_train": has(member, Perm.ML_WRITE), "plan_ok": _plan_ok(db, member)}


@router.post("/datasets/{dataset_id}/models", status_code=status.HTTP_202_ACCEPTED)
def train(dataset_id: str, body: TrainIn, background: BackgroundTasks, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require(member, Perm.ML_WRITE, "Your role can look at models but not train them.")
    plans.require_feature(db, member, FEATURE)
    ds = owned_dataset(db, member, dataset_id)
    busy = db.scalar(select(MlModel).where(MlModel.dataset_id == ds.id, MlModel.status.in_(("queued", "running"))).limit(1))
    if busy is not None and service.reap(db, busy).status in ("queued", "running"):
        raise HTTPException(status.HTTP_409_CONFLICT, "A model is already training on this dataset. Wait for it to finish.")
    df = service.read_frame(db, ds, member.user_id)
    try:  # refuse up front what the job would refuse, so the person gets the reason straight away
        pv = engine.preview(df, body.target, masked=service.masked_columns(db, ds, member.user_id), task=body.task)
    except engine.Refused as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    m = MlModel(
        workspace_id=ds.workspace_id, dataset_id=ds.id, dataset_updated_at=ds.updated_at, target=body.target,
        task=pv.task, inputs=body.inputs if body.inputs is not None else pv.inputs,
        excluded=[e.__dict__ for e in pv.excluded], split_by=body.split_by or None, status="queued", created_by=member.user_id,
    )
    db.add(m)
    db.flush()
    record_action(db, member, "ml.train", "ml_model", m.id, {"dataset_id": ds.id, "task": pv.task})
    db.commit()
    service.dispatch(db, m, background)
    return _out(db, m)


@router.get("/models/{model_id}")
def get_model(model_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    return _out(db, _model(db, member, model_id))


@router.get("/datasets/{dataset_id}/models")
def list_models(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    ds = owned_dataset(db, member, dataset_id)
    rows = db.scalars(select(MlModel).where(MlModel.dataset_id == ds.id).order_by(MlModel.created_at.desc()).limit(50)).all()
    return [_out(db, service.reap(db, m)) for m in rows]


@router.post("/models/{model_id}/predictions", status_code=status.HTTP_201_CREATED)
def save_predictions(model_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Save every row with its prediction as a new dataset, linked to the source in lineage."""
    require(member, Perm.ML_WRITE)
    require(member, Perm.DATA_WRITE)
    plans.require_feature(db, member, FEATURE)
    m = _model(db, member, model_id)
    if m.status != "done":
        raise HTTPException(status.HTTP_409_CONFLICT, "The model hasn't finished training.")
    if not (m.result or {}).get("beat_baseline"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This model didn't beat guessing, so its predictions aren't worth saving.")
    if m.predictions_dataset_id and db.get(Dataset, m.predictions_dataset_id) is not None:
        return {"dataset_id": m.predictions_dataset_id}
    source = db.get(Dataset, m.dataset_id)
    try:
        frame = service.load_predictions(m)
        result = profile_frame(frame, get_settings().report_max_rows, retype_text=False)
    except (FileNotFoundError, IngestError) as e:
        raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e
    check_quota(db, member.workspace_id, new_datasets=1, new_bytes=int(result.frame.memory_usage(deep=True).sum() // 4))
    ds = Dataset(
        workspace_id=member.workspace_id, created_by=member.user_id,
        name=_unique_name(db, member.workspace_id, f"{source.name} predictions ({m.target})"[:190]),
        source_filename="Predictions", source_kind="derived", row_count=0, columns=[], file_size=0,
        description=f"Predicted {m.target} for every row of {source.name}."[:500], origin={"kind": "model", "model_id": m.id},
    )
    db.add(ds)
    db.flush()
    ds.file_size = write_parquet(result.frame, parquet_path(ds.workspace_id, ds.id))
    ds.columns = [c.as_dict() for c in result.columns]
    ds.row_count = len(result.frame)
    record_lineage(db, ds, [source], "model")
    m.predictions_dataset_id = ds.id
    record_action(db, member, "ml.save_predictions", "ml_model", m.id, {"dataset_id": ds.id})
    db.commit()
    return {"dataset_id": ds.id}


@router.delete("/models/{model_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_model(model_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require(member, Perm.ML_WRITE)
    m = _model(db, member, model_id)
    if m.status in ("queued", "running"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Wait for training to finish before deleting it.")
    service.delete_files(m)
    record_action(db, member, "ml.delete", "ml_model", m.id, None)
    db.delete(m)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- the customer's MLflow ----------


def _mlflow_out(server: mlflow.Server | None) -> dict:
    if server is None:
        return {"configured": False}
    return {"configured": True, "url": server.url, "experiment": server.experiment, "has_token": bool(server.token)}


@router.get("/ml/mlflow")
def get_mlflow(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Whether training runs are logged to an MLflow tracking server. The token is never returned."""
    return _mlflow_out(mlflow.load(db, member.workspace_id))


@router.put("/ml/mlflow")
def put_mlflow(body: MlflowIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Save the tracking server after checking it answers and the experiment exists (it is created if not)."""
    require(member, Perm.ML_DEPLOY)
    plans.require_feature(db, member, FEATURE)
    saved = mlflow.load(db, member.workspace_id)
    token = body.token if body.token is not None else (saved.token if saved else "")
    server = mlflow.Server(url=body.url.strip(), token=token.strip(), experiment=body.experiment.strip())
    try:
        mlflow.test(server)
    except mlflow.MlflowError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    mlflow.save(db, member, server)
    db.commit()
    return _mlflow_out(server)


@router.delete("/ml/mlflow", status_code=status.HTTP_204_NO_CONTENT)
def delete_mlflow(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require(member, Perm.ML_DEPLOY)
    mlflow.forget(db, member)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
