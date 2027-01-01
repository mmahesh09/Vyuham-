"""The Data Engineering overview and the job history (app/job_history.py). Read only.

    GET /engineering/overview              key numbers, charts, recent failures, source health, lowest quality scores
    GET /engineering/jobs                  every sync, pipeline run, table refresh and quality check, newest first
    GET /engineering/jobs/{kind}/{job_id}  one job with its steps and logs

Running something again goes through the route that started it, which checks who may.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import job_history
from app.db import get_db
from app.models import WorkspaceMember
from app.permissions import WRITERS, Perm, require
from app.schemas import UtcDatetime
from app.security import current_membership


def viewer(member: WorkspaceMember = Depends(current_membership)) -> WorkspaceMember:
    require(member, Perm.JOBS_VIEW)
    return member


router = APIRouter(prefix="/engineering", tags=["engineering"])

Kind = Literal["sync", "pipeline", "refresh", "quality"]
JobStatus = Literal["queued", "waiting", "running", "completed", "failed", "cancelled", "skipped"]


class JobOut(BaseModel):
    kind: Kind
    id: str
    target_id: str  # the dataset, pipeline or dynamic table it ran on
    name: str
    status: str  # one of JobStatus; a value we don't know is shown as stored rather than failing the page
    trigger: str
    started_by: str | None  # a person, when one is on record
    created_at: UtcDatetime
    started_at: UtcDatetime | None
    starts_at: UtcDatetime | None  # an automatic retry, waiting until then
    finished_at: UtcDatetime | None
    duration_ms: int | None
    rows_read: int | None
    rows_written: int | None
    rows_rejected: int | None
    error: str | None


class JobsOut(BaseModel):
    jobs: list[JobOut]
    next: str | None


class StepOut(BaseModel):
    id: str
    name: str
    status: str
    rows: int | None
    duration_ms: int | None
    error: str | None
    logs: list[str]


class JobDetailOut(JobOut):
    attempt: int
    steps: list[StepOut]
    notes: list[str]


class PipelineCounts(BaseModel):
    active: int
    drafts: int
    running: int


class RunTime(BaseModel):
    median_ms: int | None
    max_ms: int | None


class Bar(RunTime):
    start: UtcDatetime
    completed: int
    failed: int


class LowScore(BaseModel):
    dataset_id: str
    name: str
    score: float


class QualityOut(BaseModel):
    score: float | None
    checked: int
    unchecked: int
    lowest: list[LowScore]


class SourceOut(BaseModel):
    id: str
    name: str
    kind: str
    health: Literal["ok", "failing", "stale", "off"]
    checked_at: UtcDatetime | None
    error: str | None


class SourcesOut(BaseModel):
    total: int
    failing: int
    items: list[SourceOut]


class OverviewOut(BaseModel):
    days: int
    pipelines: PipelineCounts
    jobs: dict[str, int]
    rows_read: int
    bytes_read: int
    run_time: RunTime
    series: list[Bar]
    quality: QualityOut
    sources: SourcesOut | None  # None: this person may not see connections
    failures: list[JobOut]
    ingestion: list[JobOut]


@router.get("/overview", response_model=OverviewOut)
def overview(
    days: Literal["1", "7", "30"] = "7", tz: str = Query("UTC", max_length=64),
    member: WorkspaceMember = Depends(viewer), db: Session = Depends(get_db),
):
    try:
        zone = ZoneInfo(tz)
    except (KeyError, ValueError, OSError) as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That isn't a time zone.") from e
    # Viewers can't list connections (app/routers/connections.py), so they don't see them here either.
    return job_history.overview(db, member, int(days), zone, sources=member.role in WRITERS)


@router.get("/jobs", response_model=JobsOut)
def jobs(
    kind: Annotated[list[Kind] | None, Query()] = None, state: Annotated[list[JobStatus] | None, Query()] = None,
    days: int = Query(7, ge=1, le=365), search: str = Query("", max_length=200), before: str | None = Query(None, max_length=100),
    limit: int = Query(50, ge=1, le=100), member: WorkspaceMember = Depends(viewer), db: Session = Depends(get_db),
):
    try:
        cursor = job_history.parse_cursor(before) if before else None
    except ValueError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That page doesn't exist. Load the list again.") from e
    page, following = job_history.list_jobs(
        db, member, kinds=kind or job_history.KINDS, statuses=state or (), since=datetime.now(timezone.utc) - timedelta(days=days),
        search=search.strip(), before=cursor, limit=limit)
    return {"jobs": page, "next": following}


@router.get("/jobs/{kind}/{job_id}", response_model=JobDetailOut)
def job(kind: Kind, job_id: str, member: WorkspaceMember = Depends(viewer), db: Session = Depends(get_db)):
    found = job_history.get_job(db, member, kind, job_id)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Job not found")
    return found
