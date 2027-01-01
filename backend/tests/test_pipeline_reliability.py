"""Pipelines under trouble: crashes, the time limit and automatic retries (docs/audits/2027-01-technical-health.md T5-T7, T10, T11)."""

import time
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import jobs, pipelines
from app.config import get_settings
from app.models import JobRun, Notification, Pipeline, PipelineRun, QueryExecution
from tests.test_pipelines_pro import dataset_named, edge, make, node, run, shop  # noqa: F401


def graph(orders: str, mode: str = "replace", sql: str = "SELECT * FROM raw") -> dict:
    return {
        "nodes": [
            node("src", "Source", {"type": "source", "name": "raw", "dataset_id": orders}, "integration"),
            node("sql", "Tidy", {"type": "sql", "name": "tidy", "sql": sql}),
            node("dst", "Save", {"type": "destination", "target_name": "copy", "mode": mode}, "delivery"),
        ],
        "edges": [edge("src", "sql"), edge("sql", "dst")],
    }


@pytest.fixture
def orders(shop) -> str:  # noqa: F811
    return shop[1]


RETRY = {"max_retries": 2, "delay_minutes": 10}


def runs(engine, pid: str) -> list[PipelineRun]:
    with Session(engine, expire_on_commit=False) as db:
        return list(db.scalars(select(PipelineRun).where(PipelineRun.pipeline_id == pid).order_by(PipelineRun.created_at, PipelineRun.attempt)))


def tick(engine, minutes: float) -> None:
    with Session(engine, expire_on_commit=False) as db:
        jobs.tick(db, datetime.now(timezone.utc) + timedelta(minutes=minutes))


def notices(engine) -> list[str]:
    with Session(engine) as db:
        return [n.title for n in db.scalars(select(Notification)) if "ailed" in n.title]


def breaks(monkeypatch, name: str, error: Exception, times: int = 1, after: bool = False) -> None:
    """Make `pipelines.<name>` raise `error` for its first calls (after doing its work, with `after`)."""
    real, left = getattr(pipelines, name), [times]

    def flaky(*a, **kw):
        if left[0] > 0:
            left[0] -= 1
            if after:
                real(*a, **kw)
            raise error
        return real(*a, **kw)

    monkeypatch.setattr(pipelines, name, flaky)


# ---------- crashes ----------


@pytest.mark.parametrize("where", ["_quality_gate", "_compute_step", "_targets", "connect"])
def test_an_unexpected_error_ends_the_run_as_failed(client, engine, orders, monkeypatch, where):
    p = make(client, graph(orders))
    breaks(monkeypatch, where, KeyError("customer@secret.example"))
    r = run(client, p["id"])
    assert r["status"] == "failed" and r["error_category"] == "internal" and r["finished_at"]
    assert "on our side" in r["error"] and "reference" in r["error"]
    assert "secret.example" not in str(r)  # the exception's own text is for us, not for the page
    assert not {s["status"] for s in r["steps"].values()} & {"running", "pending"}
    assert client.get(f"/pipelines/{p['id']}").json()["last_status"] == "failed"
    assert notices(engine)
    assert run(client, p["id"])["status"] == "success"  # the crashed run doesn't block the next one


def test_a_crash_in_the_quality_checks_keeps_the_rows_and_says_so(client, engine, orders, monkeypatch):
    p = make(client, graph(orders, "append"))
    monkeypatch.setattr("app.quality.run_checks", lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("boom")))
    r = run(client, p["id"])
    assert r["status"] == "success"
    assert any("quality checks couldn't run" in line for line in r["steps"]["dst"]["logs"])


# ---------- the time limit ----------


def test_a_run_over_the_time_limit_stops_and_says_why(client, engine, orders, monkeypatch):
    monkeypatch.setattr(get_settings(), "pipeline_max_seconds", 1)
    monkeypatch.setattr(pipelines, "CANCEL_POLL_SECONDS", 0.1)
    p = make(client, graph(orders, sql="SELECT count(*) AS n FROM range(100000000000) a, raw"), retry_policy=RETRY)
    began = time.monotonic()
    r = run(client, p["id"])
    assert time.monotonic() - began < 20
    assert r["status"] == "failed" and r["error_category"] == "timeout"
    assert "took longer than" in r["error"]
    assert len(runs(engine, p["id"])) == 1  # it would only run out of time again
    with Session(engine) as db:
        assert db.scalar(select(QueryExecution.error_category).where(QueryExecution.kind == "pipeline")) == "timeout"


def test_the_time_limit_is_below_the_workers_own():
    from app.worker import run_job

    assert get_settings().pipeline_max_seconds < run_job.soft_time_limit


# ---------- automatic retries ----------


def test_a_failure_that_can_clear_is_retried_and_only_what_is_left_runs(client, engine, orders, monkeypatch):
    p = make(client, graph(orders), retry_policy=RETRY)
    breaks(monkeypatch, "write_destination", OSError("disk"))
    first = run(client, p["id"])
    assert first["status"] == "failed" and first["error_category"] == "dependency"
    assert notices(engine) == []  # not yet: a retry is coming
    waiting = runs(engine, p["id"])[-1]
    assert (waiting.status, waiting.trigger, waiting.retry_of, waiting.attempt) == ("queued", "retry", first["id"], 2)

    tick(engine, 5)
    assert runs(engine, p["id"])[-1].status == "queued"  # not before its time
    tick(engine, 11)
    done = runs(engine, p["id"])[-1]
    assert done.status == "success" and done.steps["sql"].get("reused") and not done.steps["dst"].get("reused")
    assert len(runs(engine, p["id"])) == 2 and notices(engine) == []


def test_retries_stop_at_the_limit_and_then_people_are_told_once(client, engine, orders, monkeypatch):
    p = make(client, graph(orders), retry_policy=RETRY)
    breaks(monkeypatch, "write_destination", OSError("disk"), times=99)
    run(client, p["id"])
    for minutes in (11, 22, 33, 44):
        tick(engine, minutes)
    assert [r.status for r in runs(engine, p["id"])] == ["failed"] * 3  # the run and two retries
    assert len(notices(engine)) == 1


def test_a_mistake_in_the_pipeline_is_not_retried(client, engine, orders):
    p = make(client, graph(orders, sql="SELECT nope FROM raw"), retry_policy=RETRY)
    assert run(client, p["id"])["error_category"] == "definition"
    assert len(runs(engine, p["id"])) == 1 and len(notices(engine)) == 1


def test_retries_are_off_unless_asked_for(client, engine, orders, monkeypatch):
    p = make(client, graph(orders))
    assert p["retry_policy"] is None
    breaks(monkeypatch, "write_destination", OSError("disk"))
    run(client, p["id"])
    assert len(runs(engine, p["id"])) == 1


def test_an_append_that_broke_off_is_never_repeated_by_itself(client, engine, orders, monkeypatch):
    """Its rows may be in the table already, so a retry could add them twice."""
    p = make(client, graph(orders, "append"), retry_policy=RETRY)
    breaks(monkeypatch, "_locked_write", RuntimeError("lost the connection"), after=True)
    assert run(client, p["id"])["status"] == "failed"
    assert len(runs(engine, p["id"])) == 1 and len(notices(engine)) == 1


def test_an_append_that_finished_is_not_written_again(client, engine, orders, monkeypatch):
    g = graph(orders, "append")
    g["nodes"].append(node("dst2", "Second", {"type": "destination", "target_name": "second", "mode": "replace"}, "delivery"))
    g["edges"].append(edge("sql", "dst2"))
    p = make(client, g, retry_policy=RETRY)
    real = pipelines.write_destination
    failed = []

    def second_fails_once(db, r, pl, n, *a):
        if n["id"] == "dst2" and not failed:
            failed.append(1)
            raise OSError("disk")
        return real(db, r, pl, n, *a)

    monkeypatch.setattr(pipelines, "write_destination", second_fails_once)
    first = run(client, p["id"])
    assert first["status"] == "failed" and first["steps"]["dst"]["status"] == "success"
    tick(engine, 11)
    assert runs(engine, p["id"])[-1].status == "success"
    assert dataset_named(client, "copy")["row_count"] == first["steps"]["dst"]["rows"]


def test_a_new_run_replaces_the_retry_that_is_waiting(client, engine, orders, monkeypatch):
    p = make(client, graph(orders), retry_policy=RETRY)
    breaks(monkeypatch, "write_destination", OSError("disk"))
    run(client, p["id"])
    assert run(client, p["id"])["status"] == "success"  # not refused as "already running"
    tick(engine, 11)
    assert sorted(r.status for r in runs(engine, p["id"])) == ["cancelled", "failed", "success"]


@pytest.mark.parametrize("change", [{"enabled": False}, {"graph": "other"}])
def test_a_retry_is_dropped_when_the_pipeline_was_paused_or_changed(client, engine, orders, monkeypatch, change):
    p = make(client, graph(orders), retry_policy=RETRY)
    breaks(monkeypatch, "write_destination", OSError("disk"))
    run(client, p["id"])
    body = {"name": p["name"], "graph": graph(orders), **change}
    if change.get("graph"):
        body["graph"] = graph(orders, sql="SELECT 1 AS one FROM raw")
    assert client.put(f"/pipelines/{p['id']}", json=body).status_code == 200
    tick(engine, 11)
    last = runs(engine, p["id"])[-1]
    assert last.status == "cancelled" and last.error.startswith("Cancelled: ")
    assert len(notices(engine)) == 1  # the failure it was going to fix is reported after all


def test_a_waiting_retry_can_be_cancelled_and_is_not_taken_for_a_lost_run(client, engine, orders, monkeypatch):
    p = make(client, graph(orders), retry_policy={"max_retries": 1, "delay_minutes": 60})
    breaks(monkeypatch, "write_destination", OSError("disk"))
    run(client, p["id"])
    tick(engine, 50)  # past the 45 minutes after which a queued run counts as lost
    waiting = client.get(f"/pipelines/{p['id']}/runs").json()[0]
    assert waiting["status"] == "queued" and waiting["not_before"]
    assert client.post(f"/pipelines/{p['id']}/runs/{waiting['id']}/cancel").json()["status"] == "cancelled"
    tick(engine, 61)
    assert [r.status for r in runs(engine, p["id"])] == ["failed", "cancelled"]


def test_a_run_lost_in_a_restart_is_closed_and_retried(client, engine, orders):
    p = make(client, graph(orders), retry_policy=RETRY)
    with Session(engine) as db:
        lost = pipelines.start_run(db, db.get(Pipeline, p["id"]), "manual", None)
        lost.status, lost.started_at = "running", datetime.now(timezone.utc) - timedelta(minutes=50)
        lost.steps = {**lost.steps, "sql": {"status": "running", "logs": []}}
        db.commit()
    tick(engine, 0)
    first, again = runs(engine, p["id"])
    assert first.status == "failed" and first.steps["sql"]["status"] == "failed" and again.status == "queued"
    tick(engine, 11)
    assert runs(engine, p["id"])[-1].status == "success"


def test_the_schedule_does_not_repeat_a_slot_its_retry_finished(client, engine, orders, monkeypatch):
    p = make(client, graph(orders), schedule="daily", hour=datetime.now(timezone.utc).hour, retry_policy=RETRY)
    with Session(engine) as db:
        db.get(Pipeline, p["id"]).created_at = datetime.now(timezone.utc) - timedelta(days=2)
        db.commit()
    breaks(monkeypatch, "write_destination", OSError("disk"))
    tick(engine, 0)
    assert [r.status for r in runs(engine, p["id"])] == ["failed", "queued"]
    tick(engine, 11)
    tick(engine, 80)  # an hour after a slot failed the scheduler tries it again, unless it was finished meanwhile
    assert [r.status for r in runs(engine, p["id"])] == ["failed", "success"]


def test_the_setting_is_saved_checked_and_kept_by_older_clients(client, engine, orders):
    p = make(client, graph(orders), retry_policy=RETRY)
    assert p["retry_policy"] == RETRY
    body = {"name": p["name"], "graph": graph(orders)}
    assert client.put(f"/pipelines/{p['id']}", json=body).json()["retry_policy"] == RETRY
    assert client.put(f"/pipelines/{p['id']}", json={**body, "retry_policy": None}).json()["retry_policy"] is None
    for bad in ({"max_retries": 0}, {"max_retries": 6}, {"max_retries": 1, "delay_minutes": 0}, {"max_retries": 1, "delay_minutes": 61}):
        assert client.put(f"/pipelines/{p['id']}", json={**body, "retry_policy": bad}).status_code == 422


# ---------- what the jobs list says ----------


def job(engine, kind: str) -> JobRun:
    with Session(engine, expire_on_commit=False) as db:
        return db.scalar(select(JobRun).where(JobRun.kind == kind).order_by(JobRun.created_at.desc()))


def test_a_quality_job_that_could_not_check_is_failed(client, engine, orders, monkeypatch):
    from app.query import QueryError

    assert client.post(f"/datasets/{orders}/quality/rules", json={"kind": "row_count", "params": {"min": 1}}).status_code == 201
    monkeypatch.setattr("app.quality._run", lambda *a, **kw: (_ for _ in ()).throw(QueryError("no")))
    tick(engine, 25 * 60)
    assert (job(engine, "quality").status, job(engine, "quality").error) == ("failed", "Checks could not run.")


def test_a_cancelled_run_after_another_pipeline_is_not_a_failed_job(client, engine, orders, monkeypatch):
    first, second = make(client, graph(orders), name="First"), make(client, graph(orders), name="Second")
    assert client.put(f"/pipelines/{second['id']}/triggers", json={"after": [first["id"]]}).status_code == 200
    run(client, first["id"])

    def cancelled(db, r):
        r.status = "cancelled"
        db.commit()
        return r

    monkeypatch.setattr(pipelines, "execute", cancelled)
    tick(engine, 1)
    assert job(engine, "pipeline_after").status == "done"


# ---------- why a query failed ----------


def test_failed_queries_record_the_kind_of_failure_but_never_its_text(client, engine, orders):
    assert client.post("/sql/run", json={"sql": "SELECT nope FROM missing_table"}).status_code >= 400
    with Session(engine) as db:
        q = db.scalar(select(QueryExecution).where(QueryExecution.status == "error"))
        assert q.error_category == "definition"
