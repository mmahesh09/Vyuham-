"""Whose access a pipeline run reads with: the person who started it, or whoever last published it when it runs by itself."""

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import jobs, pipelines
from app.models import Pipeline, PipelineRun
from tests.test_masking_paths import SECRET, as_analyst, rows_of, world  # noqa: F401
from tests.test_pipelines_pro import dataset_named, edge, make, node, run
from tests.test_platform_wave2 import owner_again


def graph(dataset_id: str, sql: str, target: str) -> dict:
    return {
        "nodes": [
            node("src", "Source", {"type": "source", "name": "raw", "dataset_id": dataset_id}, "integration"),
            node("sql", "SQL", {"type": "sql", "name": "out", "sql": sql}),
            node("dst", "Save", {"type": "destination", "target_name": target, "mode": "replace"}, "delivery"),
        ],
        "edges": [edge("src", "sql"), edge("sql", "dst")],
    }


def tick(engine) -> PipelineRun:
    """One scheduler pass, two hours from now. Returns the newest run."""
    with Session(engine, expire_on_commit=False) as db:
        db.info["rls_bypass"] = True
        jobs.tick(db, datetime.now(timezone.utc) + timedelta(hours=2))
        return db.scalar(select(PipelineRun).order_by(PipelineRun.created_at.desc()))


def save(client, p: dict, g: dict, **extra) -> dict:
    r = client.put(f"/pipelines/{p['id']}", json={"name": p["name"], "graph": g, "schedule": "hourly", "enabled": True, "publish": False, **extra})
    assert r.status_code == 200, r.text
    return r.json()


def test_a_scheduled_run_reads_with_the_access_of_whoever_published_it(client, engine, world):  # noqa: F811
    people = world["people"]["id"]
    p = make(client, graph(people, "SELECT email FROM raw", "emails"))
    save(client, p, graph(people, "SELECT email FROM raw", "emails"), publish=True)
    assert tick(engine).status == "success"
    assert SECRET in rows_of(client, dataset_named(client, "emails")["id"])  # published by the owner

    as_analyst(client)
    save(client, p, graph(people, "SELECT email, region FROM raw", "emails"), publish=True)
    owner_again(client, engine)
    with Session(engine) as db:
        assert pipelines.runs_as(db, db.get(Pipeline, p["id"])) == "e1"


def test_editing_a_draft_that_was_never_published_does_not_borrow_access_either(client, engine, world):  # noqa: F811
    people = world["people"]["id"]
    p = make(client, graph(people, "SELECT count(*) AS n FROM raw", "totals"), publish=False)
    assert p["published_version_id"] is None
    as_analyst(client)
    save(client, p, graph(people, "SELECT email FROM raw", "emails"))
    assert tick(engine).status == "success"
    owner_again(client, engine)
    assert SECRET not in rows_of(client, dataset_named(client, "emails")["id"])


def test_only_renaming_a_draft_keeps_whose_access_it_uses(client, engine, world):  # noqa: F811
    people = world["people"]["id"]
    g = graph(people, "SELECT email FROM raw", "emails")
    p = make(client, g, publish=False)
    as_analyst(client)
    save(client, {**p, "name": "Renamed"}, client.get(f"/pipelines/{p['id']}").json()["graph"])
    owner_again(client, engine)
    with Session(engine) as db:
        assert pipelines.runs_as(db, db.get(Pipeline, p["id"])) != "e1"


def test_a_run_that_fails_for_missing_access_says_so(client, engine, world):  # noqa: F811
    people = world["people"]["id"]
    p = make(client, graph(people, "SELECT count(*) AS n FROM raw", "totals"))
    as_analyst(client)
    save(client, p, graph(people, "SELECT phone FROM raw", "phones"), publish=True)
    r = tick(engine)
    assert r.status == "failed"
    assert "access of the person who published it" in r.error
    mine = run(client, p["id"])
    assert mine["status"] == "failed" and "access of the person who started it" in mine["error"]


def test_masked_values_are_mentioned_in_the_log(client, engine, world):  # noqa: F811
    people = world["people"]["id"]
    as_analyst(client)
    p = make(client, graph(people, "SELECT email FROM raw", "emails"))
    r = run(client, p["id"])
    assert r["status"] == "success"
    assert any("masked" in line for line in r["steps"]["src"]["logs"])


def test_a_step_does_not_reuse_results_made_with_wider_access(client, engine, world):  # noqa: F811
    people = world["people"]["id"]
    p = make(client, graph(people, "SELECT email FROM raw", "emails"))
    assert run(client, p["id"])["status"] == "success"  # the owner's run leaves its step results on disk
    again = run(client, p["id"], mode="from", node_id="dst")
    assert again["steps"]["sql"].get("reused") is True  # the same person may reuse them

    as_analyst(client)
    mine = run(client, p["id"], mode="from", node_id="dst", confirm_overwrite=True)
    assert mine["status"] == "success", mine["error"]
    assert not mine["steps"]["sql"].get("reused")
    owner_again(client, engine)
    assert SECRET not in rows_of(client, dataset_named(client, "emails")["id"])


def test_publishing_again_without_changes_moves_the_run_to_your_access(client, engine, world):  # noqa: F811
    """The way out for an owner when someone with less access published last."""
    people = world["people"]["id"]
    p = make(client, graph(people, "SELECT count(*) AS n FROM raw", "phones"))
    as_analyst(client)
    save(client, p, graph(people, "SELECT phone FROM raw", "phones"), publish=True)
    assert client.post(f"/pipelines/{p['id']}/publish", json={}).status_code == 409  # already theirs, nothing changed
    owner_again(client, engine)
    r = client.post(f"/pipelines/{p['id']}/publish", json={})
    assert r.status_code == 200, r.text
    assert tick(engine).status == "success"
