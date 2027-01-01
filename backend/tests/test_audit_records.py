"""Changes that used to leave no trace (docs/audits/2027-01-security.md S7), and that no record holds private values."""

import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog
from tests.test_labs_alerts import alert_body
from tests.test_pipelines_pro import edge, make, node
from tests.test_query import sign_in, upload
from tests.test_support import TICKET, login, staff_settings  # noqa: F401

SQL = "SELECT 'private-value' AS one"


def records(engine, prefix: str = "") -> list[AuditLog]:
    with Session(engine, expire_on_commit=False) as db:
        return [a for a in db.scalars(select(AuditLog).order_by(AuditLog.created_at)) if a.action.startswith(prefix)]


def actions(engine, prefix: str) -> list[str]:
    return [a.action.removeprefix(prefix) for a in records(engine, prefix)]


def test_alerts_and_automations(client, engine):
    sign_in(client, engine)
    ds = upload(client)
    body = alert_body(ds["id"], channels={"inapp": True, "emails": ["boss@partner.example"]})
    a = client.post("/alerts", json=body).json()
    assert client.put(f"/alerts/{a['id']}", json=body).status_code == 200
    assert client.delete(f"/alerts/{a['id']}").status_code == 204
    assert actions(engine, "alert.") == ["create", "update", "delete"]

    d = client.post(f"/datasets/{ds['id']}/starter-dashboard").json()
    body = {"name": "Digest", "dashboard_id": d["id"], "schedule": "daily", "hour": 9, "timezone": "UTC", "period_days": 366}
    m = client.post("/automations", json=body).json()
    assert client.put(f"/automations/{m['id']}", json=body).status_code == 200
    assert client.delete(f"/automations/{m['id']}").status_code == 204
    assert actions(engine, "automation.") == ["create", "update", "delete"]
    everything = json.dumps([r.detail for r in records(engine)])
    assert "partner.example" not in everything and '"emails": 1' in everything  # how many people it reaches, not who


def test_reports_queries_and_tasks(client, engine):
    sign_in(client, engine)
    ds = upload(client)
    d = client.post(f"/datasets/{ds['id']}/starter-dashboard").json()
    body = {"name": "Weekly", "source": "dashboard", "source_id": d["id"], "format": "xlsx", "options": {"period_days": 7}}
    r = client.post("/reports", json=body).json()
    assert client.put(f"/reports/{r['id']}", json=body).status_code == 200
    assert client.delete(f"/reports/{r['id']}").status_code == 204
    assert actions(engine, "report.") == ["create", "update", "delete"]

    q = client.post("/sql/saved", json={"name": "One", "sql": SQL}).json()
    assert client.put(f"/sql/saved/{q['id']}", json={"name": "One", "sql": SQL}).status_code == 200
    assert client.put(f"/sql/saved/{q['id']}/schedule", json={"schedule": "daily"}).status_code == 200
    assert client.delete(f"/sql/saved/{q['id']}/schedule").status_code == 204
    assert client.delete(f"/sql/saved/{q['id']}").status_code == 204
    assert actions(engine, "query.") == ["create", "update", "schedule", "unschedule", "delete"]
    assert "private-value" not in json.dumps([a.detail for a in records(engine)])

    t = client.post("/tasks", json={"title": "Check March"}).json()
    assert client.delete(f"/tasks/{t['id']}").status_code == 204
    assert actions(engine, "task.") == ["create", "delete"]


def test_a_pipeline_change_is_recorded_only_when_something_changed(client, engine):
    sign_in(client, engine)
    ds = upload(client)
    g = {"nodes": [node("src", "Source", {"type": "source", "name": "raw", "dataset_id": ds["id"]}, "integration"),
                   node("dst", "Save", {"type": "destination", "target_name": "copy", "mode": "replace"}, "delivery")],
         "edges": [edge("src", "dst")]}
    p = make(client, g)
    assert client.put(f"/pipelines/{p['id']}", json={"name": p["name"], "graph": g}).status_code == 200
    assert "update" not in actions(engine, "pipeline.")
    retry = {"max_retries": 2, "delay_minutes": 5}
    client.put(f"/pipelines/{p['id']}", json={"name": p["name"], "graph": g, "schedule": "hourly", "retry_policy": retry})
    detail = records(engine, "pipeline.update")[0].detail
    assert detail["steps_changed"] is False
    assert (detail["schedule"]["before"]["schedule"], detail["schedule"]["after"]["schedule"]) == ("manual", "hourly")
    assert detail["schedule"]["after"]["retry_policy"] == retry


def test_staff_opening_a_ticket_is_in_the_customers_log_once_an_hour(client, engine):
    login(client, engine, "u1")
    t = client.post("/support/tickets", json=TICKET).json()
    login(client, engine, "staff")
    for _ in range(3):
        assert client.get(f"/support/admin/tickets/{t['id']}").status_code == 200
    seen = records(engine, "support.ticket_view")
    assert [(a.user_id, a.target_id, a.detail) for a in seen] == [("staff", t["id"], {"by": "Vyuham support"})]
    login(client, engine, "u1")
    ws = client.get("/me").json()["workspace"]["id"]
    assert seen[0].workspace_id == ws
    assert "support.ticket_view" in [e["action"] for e in client.get("/governance/audit").json()["events"]]


def test_a_deleted_account_leaves_a_record_without_an_identity(client, engine):
    from tests.conftest import add_user, join

    ws = sign_in(client, engine)
    cookie = add_user(engine, "u2", token="tok-2", company="Acme", onboarded=False)
    join(engine, "u2", ws, "viewer")
    client.cookies.set("better-auth.session_token", cookie)
    r = client.request("DELETE", "/account", json={"confirm": "u2@acme.co"})
    assert r.status_code in (200, 204), r.text
    gone = records(engine, "member.account_deleted")
    assert len(gone) == 1 and gone[0].user_id is None and "u2" not in json.dumps(gone[0].detail)
