"""Work that dies half way, checks that can't run, and exports that must be complete."""

from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app import jobs
from app.models import DynamicRefresh, DynamicTable, Pipeline, PipelineRun
from tests.test_platform_wave2 import PEOPLE
from tests.test_query import sign_in, upload


def _pipeline_run(engine, ws, **run):
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        p = Pipeline(workspace_id=ws, name="p", graph={"nodes": [], "edges": []})
        db.add(p)
        db.flush()
        r = PipelineRun(workspace_id=ws, pipeline_id=p.id, trigger="manual", **run)
        db.add(r)
        db.commit()
        return r.id


def _tick(engine, now):
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        jobs.tick(db, now)


def test_a_run_left_behind_by_a_dead_worker_is_failed(client, engine):
    ws = sign_in(client, engine)
    now = datetime.now(timezone.utc)
    dead = _pipeline_run(engine, ws, status="running", started_at=now - timedelta(hours=2))
    alive = _pipeline_run(engine, ws, status="running", started_at=now - timedelta(minutes=2))
    _tick(engine, now)
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert db.get(PipelineRun, dead).status == "failed" and "stopped" in db.get(PipelineRun, dead).error
        assert db.get(PipelineRun, alive).status == "running"


def test_a_stuck_refresh_is_failed_and_the_table_can_refresh_again(client, engine):
    ws = sign_in(client, engine)
    ds = upload(client, PEOPLE, "people.csv")
    now = datetime.now(timezone.utc)
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        t = DynamicTable(workspace_id=ws, dataset_id=ds["id"], name="t", sql="SELECT 1", status="refreshing")
        db.add(t)
        db.flush()
        r = DynamicRefresh(workspace_id=ws, table_id=t.id, trigger="manual", mode="full", status="running", started_at=now - timedelta(hours=2))
        db.add(r)
        db.commit()
        tid, rid = t.id, r.id
    _tick(engine, now)
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert db.get(DynamicRefresh, rid).status == "failed"
        assert db.get(DynamicTable, tid).status == "failed"


def test_a_blocking_check_that_cannot_run_blocks(client, engine):
    sign_in(client, engine)
    ds = upload(client, PEOPLE, "people.csv")["id"]
    r = client.post(f"/datasets/{ds}/quality/rules", json={"kind": "sql", "params": {"sql": "SELECT missing_column FROM people"}, "blocking": True})
    assert r.status_code == 201, r.text
    run = client.post(f"/datasets/{ds}/quality/run").json()
    assert run["results"][0]["status"] == "error"
    assert run["blocked"] is True


def test_sql_export_has_every_row(client, engine):
    sign_in(client, engine)
    upload(client, b"n\n" + b"".join(b"%d\n" % i for i in range(6000)), "numbers.csv")
    r = client.post("/sql/export", json={"sql": "SELECT n FROM numbers ORDER BY n"})
    assert r.status_code == 200, r.text
    assert len(r.text.strip().splitlines()) == 6001
    assert client.post("/sql/export", json={"sql": "SELECT * FROM read_csv('x.csv')"}).status_code == 422
