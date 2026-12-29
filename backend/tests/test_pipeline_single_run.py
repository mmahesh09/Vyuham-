"""A pipeline never has two active runs, however they are started."""

from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import jobs
from app import pipelines as pl
from app.models import JobRun, Pipeline, PipelineRun
from tests.test_pipelines_pro import make, node, run
from tests.test_query import sign_in, upload

on_postgres = pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="needs separate connections (Postgres)")


@pytest.fixture
def pid(client, engine):
    sign_in(client, engine)
    ds = upload(client)
    return make(client, {"nodes": [node("o", "Orders", {"type": "source", "name": "src", "dataset_id": ds["id"]})], "edges": []})["id"]


def statuses(db, pid):
    return sorted(db.scalars(select(PipelineRun.status).where(PipelineRun.pipeline_id == pid)))


def test_a_second_run_is_refused_or_recorded_as_skipped(client, engine, pid):
    with Session(engine) as db:
        first = pl.start_run(db, db.get(Pipeline, pid), "manual", "u1")
        with pytest.raises(HTTPException) as refused:
            pl.start_run(db, db.get(Pipeline, pid), "manual", "u1")
        assert refused.value.status_code == 409 and refused.value.detail == pl.ALREADY_RUNNING
        skipped = pl.execute(db, pl.start_run(db, db.get(Pipeline, pid), "schedule", "u1"))
        assert skipped.status == "skipped" and "still in progress" in skipped.error
        assert statuses(db, pid) == ["queued", "skipped"]
        assert client.post(f"/pipelines/{pid}/runs", json={}).status_code == 409
        assert pl.execute(db, first).status == "success"
    assert run(client, pid)["status"] == "success"


def test_the_database_itself_refuses_a_second_active_run(engine, pid):
    with Session(engine) as db:
        ws = db.get(Pipeline, pid).workspace_id
        db.add_all([PipelineRun(workspace_id=ws, pipeline_id=pid, trigger="manual", status=s) for s in ("queued", "running")])
        with pytest.raises(IntegrityError):
            db.commit()


def test_a_window_does_not_run_beside_another_run(engine, pid):
    with Session(engine) as db:
        p = db.get(Pipeline, pid)
        db.add(PipelineRun(workspace_id=p.workspace_id, pipeline_id=pid, trigger="manual", status="running", started_at=datetime.now(timezone.utc)))
        db.commit()
        window = pl.start_run(db, p, "backfill", "u1", mode="backfill", backfill_id="b1")
        done = pl.execute(db, window)
        assert done.status == "failed" and "still in progress" in done.error
        assert statuses(db, pid) == ["failed", "running"]


def test_a_run_already_taken_or_cancelled_is_not_executed_again(engine, pid):
    with Session(engine) as db, Session(engine) as other:
        r = pl.start_run(db, db.get(Pipeline, pid), "manual", "u1")
        copy = other.get(PipelineRun, r.id)  # a second worker, holding the run as it was when queued
        assert copy.status == "queued"
        other.commit()
        assert pl.execute(db, r).status == "success"
        finished = r.finished_at
        assert pl.execute(other, copy).finished_at == finished


def test_a_due_schedule_waits_for_the_active_run(engine, pid):
    now = datetime.now(timezone.utc)
    with Session(engine) as db:
        p = db.get(Pipeline, pid)
        p.schedule, p.interval_minutes, p.created_at = "interval", 30, now - timedelta(days=1)
        r = pl.start_run(db, p, "manual", "u1")
        assert pid not in {d.target_id for d in jobs._pipelines_due(db, now)}
        pl.execute(db, r)
        assert pid in {d.target_id for d in jobs._pipelines_due(db, now)}


def test_a_queued_run_lost_in_a_restart_frees_the_pipeline(engine, pid):
    now = datetime.now(timezone.utc)
    with Session(engine) as db:
        p = db.get(Pipeline, pid)
        db.add(PipelineRun(workspace_id=p.workspace_id, pipeline_id=pid, trigger="manual", status="queued", created_at=now - timedelta(hours=1)))
        db.add(PipelineRun(workspace_id=p.workspace_id, pipeline_id=pid, trigger="backfill", status="queued", backfill_id="b1", created_at=now - timedelta(hours=1)))
        db.commit()
        jobs.reap_stuck(db, now)
        assert statuses(db, pid) == ["failed", "queued"]  # a backfill window waits its turn


def test_a_backfill_goes_on_after_its_worker_died(engine, pid):
    """The dead window is still "running"; the redelivered job closes it, so the next window can start."""
    now = datetime.now(timezone.utc)
    with Session(engine) as db:
        p = db.get(Pipeline, pid)
        first, second = (pl.start_run(db, p, "backfill", "u1", mode="backfill", backfill_id="b1") for _ in range(2))
        first.status, first.started_at = "running", now - timedelta(minutes=10)
        job = JobRun(kind=jobs.PIPELINE_RUN, target_id=first.id, scheduled_for=now, status="running", attempts=1, started_at=now - timedelta(minutes=10))
        db.add(job)
        db.commit()
        jobs.run_job(db, job.id)
        db.refresh(first), db.refresh(second)
        assert first.status == "failed" and "stopped" in first.error and second.status == "success"


@on_postgres
@pytest.mark.parametrize("backfill", [False, True])
def test_requests_at_the_same_moment_start_one_run(client, engine, monkeypatch, backfill):
    sign_in(client, engine)
    ds = upload(client, b"day,amount\n2026-11-01,1\n2026-11-02,2\n", "days.csv")
    p = make(client, {"nodes": [node("o", "Days", {"type": "source", "name": "src", "dataset_id": ds["id"]})], "edges": []})["id"]
    monkeypatch.setattr("app.routers.pipelines.dispatch", lambda *a, **k: None)  # keep whatever starts active
    body = {"backfill": {"column": "day", "start": "2026-11-01", "end": "2026-11-02", "every": "day"}} if backfill else {}
    with ThreadPoolExecutor(6) as pool:
        codes = sorted(pool.map(lambda _: client.post(f"/pipelines/{p}/runs", json=body).status_code, range(6)))
    assert codes == [202] + [409] * 5
    with Session(engine) as db:
        groups = db.execute(select(func.count(PipelineRun.id), func.count(PipelineRun.backfill_id.distinct())).where(PipelineRun.pipeline_id == p)).one()
        assert tuple(groups) == ((2, 1) if backfill else (1, 0))
