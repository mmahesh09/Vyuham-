"""What a training step in the customer's Kubeflow calls (app/ml/kubeflow_job.py): download its rows, upload its
predictions, report its scores.

No sign-in: the signed token in the path names one training run and works only while that run is going, so a link found
later in a Kubeflow log opens nothing. What comes back is treated as untrusted: sizes are capped, the scores must fit
`RemoteResult`, and the predictions are checked against the rows that were sent (app/ml/service.py).
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app import signing, tenancy
from app.db import get_db
from app.ml import kubeflow, service
from app.models import MlModel

router = APIRouter(prefix="/ml/jobs", tags=["ml"])
MAX_PREDICTIONS = 100_000_000  # bytes; a million rows are about 15 MB

Num = Annotated[float, Field(allow_inf_nan=False)]
Count = Annotated[int, Field(ge=0)]
Text = Annotated[str, StringConstraints(max_length=1000)]


class Importance(BaseModel):
    column: Text
    importance: Num


class Point(BaseModel):
    actual: Num
    predicted: Num


class RemoteResult(BaseModel):
    """TrainResult.to_dict() from app/ml/predict.py, as sent by the job. Fields Vyuham already knows are dropped."""

    model_config = ConfigDict(extra="ignore")
    algorithm: Literal["linear", "gradient_boosting"]
    metrics: dict[Text, Num] = Field(max_length=10)
    baseline: dict[Text, Num] = Field(max_length=10)
    beat_baseline: bool
    importances: list[Importance] = Field(max_length=1000)
    rows_train: Count
    rows_test: Count
    rows_unlabelled: Count
    sampled: bool
    split: Literal["random", "time"]
    cv: dict[Text, Num | Text] = Field(max_length=10)
    classes: list[Text] = Field(max_length=20)
    confusion: list[Annotated[list[Count], Field(max_length=20)]] = Field(max_length=20)
    sample: list[Point] = Field(max_length=200)


class Refusal(BaseModel):
    refused: Annotated[str, StringConstraints(min_length=1, max_length=500)]


def _job(db: Session, token: str) -> MlModel:
    """The running training this token is for, locked, with the session bound to its workspace."""
    gone = HTTPException(status.HTTP_404_NOT_FOUND, "This training isn't running any more.")
    try:
        model_id = signing.verify(kubeflow.PURPOSE, token).get("m")
    except signing.BadToken:
        raise gone from None
    tenancy.bypass(db)  # find the run's workspace first; everything after is bound to it
    m = db.scalar(select(MlModel).where(MlModel.id == model_id).with_for_update())
    if m is None or not m.remote or m.status != "running":
        raise gone
    tenancy.bind(db, m.workspace_id)
    return m


@router.get("/{token}/rows")
def rows(token: str, db: Session = Depends(get_db)):
    path = service.job_file(_job(db, token))
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The rows are gone. Start the training again.")
    return FileResponse(path, media_type="application/octet-stream")


@router.put("/{token}/predictions", status_code=status.HTTP_204_NO_CONTENT)
async def predictions(token: str, request: Request, db: Session = Depends(get_db)):
    m = await run_in_threadpool(_job, db, token)
    path = service.returned_file(m)
    size = 0
    try:
        with open(path, "wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_PREDICTIONS:
                    raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "The predictions are too large.")
                f.write(chunk)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    await run_in_threadpool(service.files.save, path)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{token}/result", status_code=status.HTTP_204_NO_CONTENT)
def result(token: str, body: Refusal | RemoteResult, db: Session = Depends(get_db)):
    m = _job(db, token)
    if isinstance(body, Refusal):
        service.stop_remote(db, m, body.refused)
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    try:
        service.finish_remote(db, m, body.model_dump())
    except service.BadResult as e:
        service.stop_remote(db, m, str(e))
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    return Response(status_code=status.HTTP_204_NO_CONTENT)
