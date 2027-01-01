"""The job history and the Data Engineering overview, from real runs: uploads, pipelines, refreshes and checks."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy.orm import Session

from app import job_history, notify, pipelines
from app.governance import WITHHELD
from app.models import AccessGrant, Connection, Dataset, Pipeline, PipelineRun, SyncRun, WorkspaceMember
from tests.conftest import add_user, join, set_role
from tests.test_list_queries import queries
from tests.test_pipelines_pro import CUSTOMERS, ORDERS, edge, make, node, run
from tests.test_query import sign_in, upload

NOW = datetime.now(timezone.utc)


def save(engine, *rows):
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        db.add_all(rows)
        db.commit()


def copy_graph(ds, **destination):
    return {"nodes": [node("src", "Read orders", {"type": "source", "name": "raw", "dataset_id": ds}, "integration"),
                      node("dst", "Save orders", {"type": "destination", "target_name": "Copy", "mode": "replace", **destination}, "delivery")],
            "edges": [edge("src", "dst")]}


def sync(ws, ds, minutes=5, **kw):
    at = NOW - timedelta(minutes=minutes)
    return SyncRun(workspace_id=ws, dataset_id=ds, strategy="full", started_at=at, finished_at=at + timedelta(seconds=3),
                   **{"status": "success", "duration_ms": 3000, "rows_read": 10, "rows_inserted": 8, "rows_with_errors": 2, **kw})


def connection(ws, name, **kw):
    return Connection(workspace_id=ws, name=name, kind="postgres", host="db.example.com", port=5432, database="shop", username="reader",
                      secret_enc="not-shown", **{"last_checked_at": NOW, **kw})


@pytest.fixture
def shop(client, engine):
    """One of each kind of job. The pipeline, the refresh and the check really run."""
    ws = sign_in(client, engine)
    orders, customers = upload(client, ORDERS, "orders.csv")["id"], upload(client, CUSTOMERS, "customers.csv")["id"]
    save(engine, sync(ws, orders))
    pipeline = make(client, copy_graph(orders), name="Copy orders")
    assert run(client, pipeline["id"])["status"] == "success"
    r = client.post("/dynamic-tables", json={"name": "Totals", "sql": "SELECT status, count(*) AS n FROM orders GROUP BY 1"})
    assert r.status_code == 201, r.text
    assert client.post(f"/datasets/{customers}/quality/rules", json={"kind": "row_count", "params": {"min": 100}, "severity": "error"}).status_code == 201
    assert client.post(f"/datasets/{customers}/quality/run").json()["status"] == "fail"
    return {"ws": ws, "orders": orders, "customers": customers, "pipeline": pipeline["id"]}


def listed(client, query=""):
    r = client.get(f"/engineering/jobs{query}")
    assert r.status_code == 200, r.text
    return r.json()["jobs"]


def test_every_kind_of_job_is_in_one_list(client, shop):
    jobs = {j["kind"]: j for j in listed(client)}
    assert set(jobs) == set(job_history.KINDS)
    assert [j["created_at"] for j in listed(client)] == sorted((j["created_at"] for j in listed(client)), reverse=True)
    assert {k: v["status"] for k, v in jobs.items()} == {"sync": "completed", "pipeline": "completed", "refresh": "completed", "quality": "failed"}
    assert (jobs["sync"]["rows_read"], jobs["sync"]["rows_written"], jobs["sync"]["rows_rejected"]) == (10, 8, 2)
    assert jobs["pipeline"]["rows_written"] == 5 and jobs["pipeline"]["started_by"] == "Asha Rao"
    assert jobs["pipeline"]["target_id"] == shop["pipeline"]
    assert jobs["quality"]["error"].startswith("1 of 1 checks failed") and jobs["quality"]["duration_ms"] is None


def test_filters(client, engine, shop):
    save(engine, sync(shop["ws"], shop["orders"], minutes=60 * 24 * 10, status="failed", error="Too slow"))
    assert {j["kind"] for j in listed(client, "?kind=sync&kind=quality")} == {"sync", "quality"}
    assert [j["kind"] for j in listed(client, "?state=failed")] == ["quality"]
    assert {j["kind"] for j in listed(client, "?state=failed&days=30")} == {"quality", "sync"}
    assert [j["name"] for j in listed(client, "?search=COPY")] == ["Copy orders"]
    assert listed(client, "?search=%25") == []  # a percent sign is text here, not "anything"
    for bad in ("?state=broken", "?kind=query", "?days=0", "?before=nonsense", "?before=2026-01-01~x", "?limit=1000"):
        assert client.get(f"/engineering/jobs{bad}").status_code == 422, bad


def test_pages_neither_repeat_nor_skip_jobs_from_the_same_moment(client, engine, shop):
    save(engine, *[sync(shop["ws"], shop["orders"], minutes=30) for _ in range(7)])
    seen, after = [], ""
    while True:
        body = client.get("/engineering/jobs", params={"limit": 3, **({"before": after} if after else {})}).json()
        seen += [j["id"] for j in body["jobs"]]
        after = body["next"]
        if not after:
            break
    assert len(seen) == len(set(seen)) == 11
    assert seen == [j["id"] for j in listed(client)]


def test_a_retry_waiting_for_its_time(client, engine, shop):
    later = NOW + timedelta(minutes=4)
    save(engine, PipelineRun(workspace_id=shop["ws"], pipeline_id=shop["pipeline"], trigger="retry", status="queued", not_before=later))
    [job] = listed(client, "?state=waiting")
    assert datetime.fromisoformat(job["starts_at"]) == later and job["started_at"] is None
    assert listed(client, "?state=queued") == []


def test_one_job_with_its_steps(client, shop):
    jobs = {j["kind"]: j["id"] for j in listed(client)}
    pipeline = client.get(f"/engineering/jobs/pipeline/{jobs['pipeline']}").json()
    assert [(s["name"], s["status"], s["rows"]) for s in pipeline["steps"]] == [("Read orders", "completed", 5), ("Save orders", "completed", 5)]
    assert any("Replaced 5 rows" in line for line in pipeline["steps"][1]["logs"])
    check = client.get(f"/engineering/jobs/quality/{jobs['quality']}").json()
    assert [s["status"] for s in check["steps"]] == ["failed"] and check["steps"][0]["error"]
    for kind in ("sync", "refresh"):
        assert client.get(f"/engineering/jobs/{kind}/{jobs[kind]}").json()["attempt"] == 1
    assert client.get(f"/engineering/jobs/sync/{jobs['pipeline']}").status_code == 404  # the right id under the wrong kind


def test_restrictions(client, engine, shop):
    """Hidden datasets are left out, and text that can quote their values is withheld."""
    ws = shop["ws"]
    save(engine, AccessGrant(workspace_id=ws, dataset_id=shop["customers"], column="", role="data_engineer", access="none"),
         sync(ws, shop["customers"], status="failed", error="secret 99999"), sync(ws, shop["orders"], status="failed", error="The server is down"),
         PipelineRun(id="f" * 32, workspace_id=ws, pipeline_id=shop["pipeline"], trigger="schedule", status="failed", error="secret 99999",
                     steps={"src": {"status": "failed", "error": "secret 99999", "logs": ["secret 99999"]}}))
    assert "secret 99999" in client.get("/engineering/jobs").text  # the owner sees it
    add_user(engine, "u2", token="tok-2", onboarded=False)
    join(engine, "u2", ws)
    client.cookies.set("better-auth.session_token", "tok-2.signature")
    texts = [client.get(u).text for u in ("/engineering/jobs", f"/engineering/jobs/pipeline/{'f' * 32}", "/engineering/overview")]
    assert "99999" not in "".join(texts) and "customers" not in "".join(texts)
    assert WITHHELD in texts[1] and "The server is down" in texts[0]
    own = run(client, make(client, copy_graph(shop["orders"], mode="merge", keys=["ghost"], target_name="Mine"), name="Mine")["id"])
    assert own["status"] == "failed" and client.get(f"/engineering/jobs/pipeline/{own['id']}").json()["error"] == own["error"] != WITHHELD  # ran as them
    assert client.get("/engineering/overview").json()["quality"] == {"score": None, "checked": 0, "unchecked": 3, "lowest": []}


def test_the_failure_email_follows_the_creators_access(client, engine, shop, monkeypatch):
    """It used to quote the error to whoever made the pipeline, even after columns were hidden from them or they left."""
    sent = []
    monkeypatch.setattr(notify, "send_email", lambda to, title, body, link: sent.append((to, body)))
    add_user(engine, "u2", token="tok-2", onboarded=False)
    join(engine, "u2", shop["ws"])

    def fail(ran_as):
        with Session(engine) as s:
            p = s.get(Pipeline, shop["pipeline"])
            p.created_by, p.notify_on_failure = "u2", True
            r = PipelineRun(workspace_id=shop["ws"], pipeline_id=p.id, trigger="schedule", status="failed", error="secret 99999", created_by=ran_as)
            s.add(r)
            s.commit()
            pipelines.notify_failure(s, p, r)
        return sent.pop() if sent else None

    assert fail("u1") == (["u2@acme.co"], "The scheduled run failed: secret 99999")  # nothing is hidden from them
    save(engine, AccessGrant(workspace_id=shop["ws"], dataset_id=shop["customers"], column="", role="data_engineer", access="none"))
    assert fail("u1") == (["u2@acme.co"], f"The scheduled run failed: {WITHHELD}")
    assert "secret 99999" in fail("u2")[1]  # the run read only what they may read
    with Session(engine) as s:
        s.delete(s.query(WorkspaceMember).filter_by(workspace_id=shop["ws"], user_id="u2").one())
        s.commit()
    assert fail("u1") is None


def test_another_company_sees_nothing(client, engine, shop):
    ids = {j["kind"]: j["id"] for j in listed(client)}
    sign_in(client, engine, "u9", "tok-9", "Other Co")
    assert listed(client) == []
    assert [client.get(f"/engineering/jobs/{k}/{i}").status_code for k, i in ids.items()] == [404] * 4
    body = client.get("/engineering/overview").json()
    assert body["rows_read"] == 0 and body["sources"]["total"] == 0 and body["quality"]["unchecked"] == 0 and sum(body["jobs"].values()) == 0


def test_overview_counts(client, engine, shop):
    ws = shop["ws"]
    save(engine, connection(ws, "Good"), connection(ws, "Broken", status="error", last_error="Wrong password."),
         connection(ws, "Old", last_checked_at=NOW - timedelta(days=5)), connection(ws, "Off", status="error", disabled_at=NOW))
    client.post(f"/datasets/{shop['orders']}/quality/rules", json={"kind": "row_count", "params": {"min": 1}})
    client.post(f"/datasets/{shop['orders']}/quality/run")
    r = client.get("/engineering/overview?days=7&tz=Asia/Kolkata")
    body = r.json()
    assert body["jobs"]["completed"] == 4 and body["jobs"]["failed"] == 1
    assert body["pipelines"] == {"active": 1, "drafts": 0, "running": 0}
    assert body["rows_read"] == 15 and body["bytes_read"] > 0  # 10 from the sync, 5 from the pipeline
    assert len(body["series"]) == 7 and sum(b["completed"] for b in body["series"]) == 4 and sum(b["failed"] for b in body["series"]) == 1
    assert body["run_time"]["median_ms"] == body["run_time"]["max_ms"] is not None
    assert body["quality"]["score"] == 50 and body["quality"]["lowest"][0]["name"] == "customers" and body["quality"]["unchecked"] == 2
    assert [(s["name"], s["health"]) for s in body["sources"]["items"]] == [("Broken", "failing"), ("Old", "stale"), ("Good", "ok"), ("Off", "off")]
    assert (body["sources"]["total"], body["sources"]["failing"]) == (4, 1)
    assert "not-shown" not in r.text and "db.example.com" not in r.text
    assert [f["kind"] for f in body["failures"]] == ["quality"] and [i["kind"] for i in body["ingestion"]] == ["sync"]
    assert len(client.get("/engineering/overview?days=1").json()["series"]) == 24
    assert client.get("/engineering/overview?tz=Mars/Base").status_code == client.get("/engineering/overview?tz=../x").status_code == 422


def test_viewers_do_not_see_connections(client, engine, shop):
    save(engine, connection(shop["ws"], "Warehouse"))
    set_role(engine, "u1", "viewer")
    body = client.get("/engineering/overview").json()
    assert body["sources"] is None and body["jobs"]["completed"] == 3


def test_an_empty_workspace(client, engine):
    sign_in(client, engine)
    body = client.get("/engineering/overview").json()
    assert body["run_time"] == {"median_ms": None, "max_ms": None} and body["quality"]["score"] is None and body["failures"] == []


def test_days_follow_the_readers_clock():
    now = datetime(2027, 1, 1, 20, 0, tzinfo=timezone.utc)  # already 2 January in India
    assert job_history.buckets(now, 7, ZoneInfo("Asia/Kolkata"))[-1] == datetime(2027, 1, 1, 18, 30, tzinfo=timezone.utc)
    assert job_history.buckets(now, 7, ZoneInfo("UTC"))[-1] == datetime(2027, 1, 1, tzinfo=timezone.utc)
    spring = job_history.buckets(datetime(2026, 3, 30, 12, tzinfo=timezone.utc), 7, ZoneInfo("Europe/Berlin"))
    assert {b - a for a, b in zip(spring, spring[1:])} == {timedelta(hours=24), timedelta(hours=23)}  # the clocks changed


def test_reads_stay_the_same_however_much_ran(client, engine, shop):
    few = [queries(engine, lambda u=u: client.get(u)) for u in ("/engineering/jobs", "/engineering/overview")]
    save(engine, *[sync(shop["ws"], shop["orders"], minutes=m) for m in range(1, 60)])
    assert [queries(engine, lambda u=u: client.get(u)) for u in ("/engineering/jobs", "/engineering/overview")] == few
