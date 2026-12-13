"""Background job reliability (backend roadmap findings #18, #19, #26)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import yaml
from sqlalchemy.orm import Session

from app import jobs
from app.models import JobRun
from tests.test_jobs import NOON, _digest, _events

ROOT = Path(__file__).resolve().parents[2]


# ---------- #26: a job runs once, even with two copies of its message ----------


def _queued_job(client, engine) -> tuple[dict, str]:
    a = _digest(client, engine)
    queued: list[str] = []
    with Session(engine) as s:
        jobs.tick(s, NOON, enqueue=queued.append)
    return a, queued[0]


def test_a_job_running_elsewhere_is_not_run_again(client, engine):
    a, job_id = _queued_job(client, engine)
    with Session(engine) as s:  # another worker has just taken it
        run = s.get(JobRun, job_id)
        run.status, run.started_at, run.attempts = "running", datetime.now(timezone.utc), 1
        s.commit()
        jobs.run_job(s, job_id)  # the second copy of the message
        run = s.get(JobRun, job_id)
        s.refresh(run)
        assert (run.status, run.attempts) == ("running", 1)
    assert _events(engine, automation_id=a["id"]) == 0  # nothing sent by the second copy


def test_an_abandoned_running_job_is_taken_over(client, engine):
    """Its worker died (Celery's hard limit is 360 s): a redelivered message may run it."""
    a, job_id = _queued_job(client, engine)
    with Session(engine) as s:
        run = s.get(JobRun, job_id)
        run.status, run.attempts = "running", 1
        run.started_at = datetime.now(timezone.utc) - jobs.RUNNING_ABANDONED_AFTER - timedelta(seconds=5)
        s.commit()
        jobs.run_job(s, job_id)
        run = s.get(JobRun, job_id)
        s.refresh(run)
        assert (run.status, run.attempts) == ("done", 2)
    assert _events(engine, automation_id=a["id"]) == 1


def test_a_retrying_job_runs_again(client, engine):
    a, job_id = _queued_job(client, engine)
    with Session(engine) as s:
        run = s.get(JobRun, job_id)
        run.status, run.attempts = "retry", 1
        s.commit()
        jobs.run_job(s, job_id)
        run = s.get(JobRun, job_id)
        s.refresh(run)
        assert (run.status, run.attempts) == ("done", 2)
    assert _events(engine, automation_id=a["id"]) == 1


# ---------- #19: worker processes are recycled ----------


def test_worker_processes_are_recycled():
    from app.worker import celery_app

    assert celery_app.conf.worker_max_tasks_per_child == 200
    assert celery_app.conf.worker_max_memory_per_child == 1024 * 1024  # KiB


# ---------- #18: queued jobs survive a Redis restart ----------


def test_redis_keeps_queued_jobs_on_disk():
    for name in ("docker-compose.yml", "docker-compose.prod.yml"):
        compose = yaml.safe_load((ROOT / name).read_text(encoding="utf-8"))
        redis = compose["services"]["redis"]
        command = redis["command"]
        assert command[command.index("--appendonly") + 1] == "yes", name
        assert any(v.endswith(":/data") for v in redis["volumes"]), name
        assert "redisdata" in compose["volumes"], name


# ---------- #30: cached results can't fill the job queue's Redis ----------


def test_production_cache_has_its_own_evicting_redis():
    compose = yaml.safe_load((ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8"))
    queue, cache = compose["services"]["redis"]["command"], compose["services"]["redis-cache"]["command"]
    assert queue[queue.index("--maxmemory-policy") + 1] == "noeviction"  # job messages are never dropped
    assert cache[cache.index("--maxmemory-policy") + 1] == "allkeys-lru"
    assert compose["x-backend-env"]["CACHE_REDIS_URL"] == "redis://redis-cache:6379/0"
