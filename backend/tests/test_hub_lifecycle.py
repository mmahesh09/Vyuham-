"""Installing, changing and removing Hub plugins: what works, what fails, and what never leaks."""

import json
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.hub import lifecycle
from app.hub.sdk import Context, Params, Plugin, PluginError, ScopeError, action, check_form, guarded
from app.models import (
    AuditLog, Connection, Dataset, JobRun, PluginConfiguration, PluginEvent, PluginInstallation, PluginJob, PluginPermission, Secret,
)
from tests.hub_fakes import FORM, SECRET, Demo, Demo2, manifest, reset, ship, teammate
from tests.test_security_audit import Tenant

AT = "/hub/v1/plugins/demo/installation"
PG = "/hub/v1/plugins/postgresql/installation"
PG_FORM = {
    "config": {"host": "db.example.com", "port": 5432, "database": "shop", "username": "reader"}, "secrets": {"password": SECRET},
    "scopes": ["network.connect", "credentials.use", "metadata.read", "data.read"], "approved": True,
}


@pytest.fixture
def a(client, engine, monkeypatch):
    reset()
    ship(monkeypatch, manifest(), {"1.0.0": Demo})
    yield Tenant(client, engine, "alpha")
    from app.hub import registry

    registry._synced.clear()


def rows(engine, model):
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        return list(db.scalars(select(model)))


def installed(t) -> dict:
    r = t.post(AT, json=FORM)
    assert r.status_code == 202, r.text
    out = t.get(AT).json()
    assert out["state"] == "installed", out
    return out


# ---------- installing ----------


def test_an_install_goes_through_every_step_and_keeps_its_secret(a, engine):
    first = a.post(AT, json=FORM)
    assert first.status_code == 202 and first.json()["state"] == "installing"  # not "installed" before it is
    out = a.get(AT).json()
    assert (out["state"], out["health"], out["version"]) == ("installed", "ok", "1.0.0")
    assert [s["status"] for s in out["job"]["steps"]] == ["done"] * 10
    assert out["config"] == {"url": "https://demo.example.com", "size": 5}
    assert out["secrets"][0]["field"] == "token" and out["secrets"][0]["last4"] == SECRET[-4:]
    assert {p["scope"]: p["approved"] for p in out["permissions"]} == {"network.connect": True, "metadata.read": True, "actions.trigger": False}
    everything = json.dumps([out, a.get("/hub/v1/installed").json(), a.get("/hub/v1/plugins").json(), a.get("/hub/v1/plugins/demo").json()])
    assert SECRET not in everything
    stored = rows(engine, Secret)
    assert len(stored) == 1 and SECRET not in stored[0].value_enc
    for model in (PluginConfiguration, PluginJob, PluginEvent, AuditLog):
        assert SECRET not in json.dumps([{c.name: str(getattr(r, c.name)) for c in model.__table__.columns} for r in rows(engine, model)])
    assert {"hub.approve", "hub.install", "secret.create"} <= {r.action for r in rows(engine, AuditLog)}


@pytest.mark.parametrize("change, status, says", [
    ({"approved": False}, 422, "Approve"),
    ({"scopes": ["network.connect"]}, 422, "can't work without"),
    ({"scopes": ["network.connect", "metadata.read", "data.read"]}, 422, "doesn't ask for"),
    ({"config": {}}, 422, "url"),
    ({"config": {"url": "https://x.example.com", "size": "many"}}, 422, "whole number"),
    ({"config": {"url": "https://x.example.com", "extra": "1"}}, 422, "extra"),
    ({"secrets": {}}, 422, "token"),
])
def test_a_request_that_is_not_complete_saves_nothing(a, engine, change, status, says):
    r = a.post(AT, json={**FORM, **change})
    assert r.status_code == status and says in r.text and SECRET not in r.text
    assert rows(engine, PluginInstallation) == [] and rows(engine, Secret) == []
    assert a.get(AT).status_code == 404


def test_a_failed_check_says_so_and_can_be_retried(a):
    Demo.broken = f"The server refused the token {SECRET}."
    a.post(AT, json=FORM)
    out = a.get(AT).json()
    assert out["state"] == "failed" and out["error"] == "The server refused the token [hidden]."
    assert [s["status"] for s in out["job"]["steps"]] == ["done"] * 6 + ["failed"] + ["waiting"] * 3
    assert a.post("/hub/v1/plugins/demo/run", json={"action": "things"}).status_code == 409
    Demo.broken = ""
    assert a.post(f"{AT}/retry").status_code == 202
    assert a.get(AT).json()["state"] == "installed"
    assert a.post(f"{AT}/retry").status_code == 409  # nothing left to retry


def test_a_bug_in_a_plugin_is_contained(a, caplog):
    Demo.crash = True
    a.post(AT, json=FORM)
    out = a.get(AT).json()
    assert out["state"] == "failed" and "unexpected" in out["error"]
    assert SECRET not in caplog.text and SECRET not in json.dumps(out)


def test_a_bug_of_ours_does_not_leave_it_installing(a, monkeypatch):
    monkeypatch.setattr(lifecycle, "_dependencies", lambda *x: 1 / 0)
    a.post(AT, json=FORM)
    out = a.get(AT).json()
    assert out["state"] == "failed" and [s["status"] for s in out["job"]["steps"]].count("failed") == 1


def test_a_worker_that_died_is_noticed(a, engine, monkeypatch):
    monkeypatch.setattr("app.jobs.dispatch", lambda *x, **k: None)
    a.post(AT, json=FORM)
    assert a.get(AT).json()["state"] == "installing"
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert lifecycle.reap(db, datetime.now(UTC)) == 0
        assert lifecycle.reap(db, datetime.now(UTC) + timedelta(minutes=20)) == 1
    out = a.get(AT).json()
    assert out["state"] == "failed" and "stopped before finishing" in out["error"]


def test_a_job_runs_once(a, engine):
    installed(a)
    job = rows(engine, PluginJob)[0]
    before = len(Demo.seen)
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert lifecycle.run_job(db, job.id) is None
    assert len(Demo.seen) == before and len([j for j in rows(engine, JobRun) if j.kind == "hub_job"]) == 1


def test_planned_blocked_and_incompatible_plugins_are_refused(a, engine, monkeypatch):
    assert a.post("/hub/v1/plugins/snowflake/installation", json=FORM).status_code == 409
    ship(monkeypatch, manifest(minimum_vyuham_version="99.0.0"), {"1.0.0": Demo})
    assert "doesn't work with" in a.post(AT, json=FORM).text
    ship(monkeypatch, manifest(dependencies=[{"plugin": "kafka", "minimum_version": "1.0.0"}]), {"1.0.0": Demo})
    a.post(AT, json=FORM)
    assert "Install kafka" in a.get(AT).json()["error"]


# ---------- who may do what ----------


def test_an_engineer_asks_and_an_admin_decides(a, engine):
    eng, viewer = teammate(a, engine, "engin", "data_engineer"), teammate(a, engine, "viewer", "viewer")
    assert viewer.post(AT, json=FORM).status_code == 403
    r = eng.post(AT, json={**FORM, "scopes": [*FORM["scopes"], "actions.trigger"]})
    assert r.status_code == 202 and r.json()["state"] == "awaiting_approval" and r.json()["job"] is None
    assert Demo.seen == []  # nothing ran before someone approved it
    seen = eng.get(AT).json()
    assert seen["config"] == {} and seen["secrets"] == [] and not seen["can_manage"]
    for path in ("approve", "reject", "disable", "enable", "upgrade", "rollback", "retry"):
        assert eng.post(f"{AT}/{path}", json={}).status_code == 403, path
    assert eng.request("DELETE", AT).status_code == 403 and eng.request("PUT", f"{AT}/permissions", json={"scopes": []}).status_code == 403
    assert a.post(f"{AT}/approve", json={"scopes": FORM["scopes"]}).status_code == 409  # not the list that was asked for
    assert a.post(f"{AT}/approve", json={"scopes": [*FORM["scopes"], "actions.trigger"]}).status_code == 202
    out = a.get(AT).json()
    assert out["state"] == "installed" and {p["approved_by"] for p in out["permissions"]} == {"Asha Rao"}


def test_a_refused_request_keeps_no_secret(a, engine):
    eng = teammate(a, engine, "engin", "data_engineer")
    eng.post(AT, json=FORM)
    assert len(rows(engine, Secret)) == 1
    out = a.post(f"{AT}/reject", json={"reason": "Use the shared account."}).json()
    assert out["state"] == "draft" and out["error"] == "Use the shared account." and rows(engine, Secret) == []
    assert a.post(f"{AT}/approve", json={"scopes": FORM["scopes"]}).status_code == 409
    assert eng.post(AT, json=FORM).json()["state"] == "awaiting_approval"  # and may ask again


def test_two_companies_never_meet(a, client, engine):
    installed(a)
    b = Tenant(client, engine, "bravo")
    assert b.get("/hub/v1/installed").json() == [] and b.get(AT).status_code == 404
    for method, path, body in [
        ("POST", f"{AT}/disable", {}), ("DELETE", AT, None), ("PUT", f"{AT}/configuration", {"config": {}}), ("POST", f"{AT}/test", None),
        ("GET", f"{AT}/uninstall", None),
    ]:
        assert b.request(method, path, json=body).status_code == 404, path
    assert b.post("/hub/v1/plugins/demo/run", json={"action": "things"}).status_code == 409
    b.post(AT, json={**FORM, "secrets": {"token": "bravo-secret-token"}})
    assert Demo.seen[-1][1] == {"token": "bravo-secret-token"}
    a.post(f"{AT}/test")
    assert Demo.seen[-1][1] == {"token": SECRET}
    b.request("DELETE", AT)
    assert a.get(AT).json()["state"] == "installed"


# ---------- after it is installed ----------


def test_a_permission_is_checked_every_time(a):
    installed(a)
    run = lambda action, **p: a.post("/hub/v1/plugins/demo/run", json={"action": action, "params": p})  # noqa: E731
    assert run("things").json()["table"]["rows"][0]["cells"] == {"a": 1}
    assert run("start").status_code == 422 and "An admin can turn it on" in run("start").text
    assert run("things", surprise=1).status_code in (200, 422) and run("nope").status_code == 422
    a.request("PUT", f"{AT}/permissions", json={"scopes": [*FORM["scopes"], "actions.trigger"]})
    assert run("start").json()["message"] == "Started."
    a.request("PUT", f"{AT}/permissions", json={"scopes": FORM["scopes"]})
    assert run("start").status_code == 422
    assert a.request("PUT", f"{AT}/permissions", json={"scopes": ["network.connect"]}).status_code == 422  # it can't work without the other
    assert "Started." in [e["message"] for e in a.get(AT).json()["events"]]


def test_new_settings_are_tried_before_they_are_saved(a):
    installed(a)
    put = lambda config, secrets=None: a.request("PUT", f"{AT}/configuration", json={"config": config, "secrets": secrets or {}})  # noqa: E731
    same = {"url": "https://demo.example.com"}
    assert put({**same, "size": 9}).json()["config"]["size"] == 9
    Demo.broken = "No."
    r = put({**same, "size": 10})
    assert r.status_code == 422 and "Nothing was changed" in r.text and a.get(AT).json()["config"]["size"] == 9
    Demo.broken = ""
    before = len(Demo.seen)
    r = put({"url": "https://attacker.example.com"})  # the saved token must not be sent to a new address
    assert r.status_code == 422 and "token" in r.text and len(Demo.seen) == before
    assert put({"url": "https://new.example.com"}, {"token": "another-token-1"}).status_code == 200
    assert Demo.seen[-1][1] == {"token": "another-token-1"}


def test_off_means_off(a):
    installed(a)
    assert a.post(f"{AT}/disable").json()["state"] == "disabled"
    assert a.post("/hub/v1/plugins/demo/run", json={"action": "things"}).status_code == 409
    assert a.post(f"{AT}/disable").status_code == 409
    assert a.post(f"{AT}/enable").json()["state"] == "installed"


def test_health_is_recorded_when_it_changes(a, engine):
    installed(a)
    Demo.broken = "It went away."
    out = a.post(f"{AT}/test").json()
    a.post(f"{AT}/test")
    assert (out["state"], out["health"], out["health_detail"]) == ("installed", "failing", "It went away.")
    assert [e["kind"] for e in a.get(AT).json()["events"]].count("health") == 1
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        now = datetime.now(UTC)
        assert lifecycle.health_due(db, now) == []
        assert len(lifecycle.health_due(db, now + timedelta(hours=2))) == 1


def test_upgrade_asks_for_new_permissions_and_can_go_back(a, monkeypatch):
    installed(a)
    assert a.post(f"{AT}/upgrade").status_code == 409  # already the newest
    more = [{"scope": s, "reason": "x"} for s in ("network.connect", "metadata.read", "data.read")]
    ship(monkeypatch, manifest("1.1.0", permissions=more), {"1.0.0": Demo, "1.1.0": Demo2})
    out = a.get(AT).json()
    assert (out["update"], out["new_scopes"]) == ("1.1.0", ["data.read"])
    r = a.post(f"{AT}/upgrade")
    assert r.status_code == 409 and "data.read" in r.text and a.get(AT).json()["version"] == "1.0.0"
    assert a.post(f"{AT}/upgrade", json={"scopes": ["data.read"]}).status_code == 202
    out = a.get(AT).json()
    assert (out["state"], out["version"], out["rollback_to"], Demo.seen[-1][0]) == ("installed", "1.1.0", "1.0.0", "Demo2")
    a.post(f"{AT}/rollback")
    out = a.get(AT).json()
    assert (out["state"], out["version"], Demo.seen[-1][0]) == ("installed", "1.0.0", "Demo")


def test_an_upgrade_that_does_not_work_is_undone(a, monkeypatch):
    installed(a)
    ship(monkeypatch, manifest("1.1.0"), {"1.0.0": Demo, "1.1.0": Demo2})
    monkeypatch.setattr(Demo2, "broken", "The new version can't sign in.")
    a.post(f"{AT}/upgrade")
    out = a.get(AT).json()
    assert (out["state"], out["version"], out["job"]["status"]) == ("installed", "1.0.0", "failed")
    assert "can't sign in" in out["job"]["error"] and out["events"][0]["kind"] == "rolled_back"


def test_uninstall_deletes_the_credentials_and_keeps_the_history(a, engine):
    installed(a)
    assert a.get(f"{AT}/uninstall").json() == {"datasets": 0, "refreshing": 0, "connections": [], "credentials": 1, "needed_by": []}
    assert a.request("DELETE", AT).status_code == 202
    assert a.get(AT).status_code == 404
    assert [rows(engine, m) for m in (PluginInstallation, PluginConfiguration, PluginPermission, Secret)] == [[], [], [], []]
    assert "uninstalled" in {e.kind for e in rows(engine, PluginEvent)} and len(rows(engine, PluginJob)) == 2
    installed(a)  # and it can come back


def test_staff_can_stop_a_plugin_everywhere(a, engine):
    installed(a)
    with Session(engine) as db:
        from app.models import Plugin as Row

        db.scalar(select(Row).where(Row.slug == "demo")).blocked_reason = "It leaked data."
        db.commit()
    assert "It leaked data." in a.post("/hub/v1/plugins/demo/run", json={"action": "things"}).text
    a.post(f"{AT}/disable")
    assert a.post(f"{AT}/enable").status_code == 409
    assert a.request("DELETE", AT).status_code == 202  # leaving is always possible


# ---------- a database, end to end ----------


@pytest.fixture
def pg(a, monkeypatch):
    from app.connectors.introspect import Access

    state = {"error": None, "seen": []}

    def tables(spec):
        from app.connectors.base import ConnectorError

        state["seen"].append(spec.password)
        if state["error"]:
            raise ConnectorError(state["error"])
        return [{"schema": "public", "name": "orders"}]

    monkeypatch.setattr("app.connectors.introspect.list_tables", tables)
    monkeypatch.setattr("app.hub.adapters.database.list_tables", tables)
    monkeypatch.setattr("app.connectors.introspect.check_access", lambda spec: Access())
    return a, state


def test_a_database_becomes_an_ordinary_connection(pg, engine):
    a, state = pg
    assert a.post(PG, json=PG_FORM).status_code == 202
    out = a.get(PG).json()
    assert out["state"] == "installed" and out["connections"] == 1 and state["seen"][0] == SECRET
    conn = a.get("/connections").json()[0]
    assert (conn["kind"], conn["host"], conn["database"]) == ("postgres", "db.example.com", "shop")
    assert [s for s in rows(engine, Secret) if s.kind == "hub"] == []  # moved, not copied
    assert a.request("PUT", f"{PG}/configuration", json={"config": {}}).status_code == 409  # that is on the Connections page

    state["error"] = "Wrong password."
    assert a.post(f"{PG}/test").json()["health"] == "failing"
    assert a.get("/connections").json()[0]["status"] == "error"
    state["error"] = None
    assert a.post(f"{PG}/test").json()["health"] == "ok"
    a.post(f"{PG}/disable")
    assert rows(engine, Connection)[0].disabled_at is not None
    a.post(f"{PG}/enable")
    assert rows(engine, Connection)[0].disabled_at is None

    with Session(engine) as db:
        db.info["rls_bypass"] = True
        db.add(Dataset(workspace_id=a.workspace, name="orders", source_filename="orders", source_kind="postgres", row_count=1, columns=[], file_size=0,
                       connection_id=conn["id"], refresh="daily"))
        db.commit()
    assert a.get(f"{PG}/uninstall").json() | {"credentials": 0} == {"datasets": 1, "refreshing": 1, "connections": ["shop"], "credentials": 0, "needed_by": []}
    a.request("DELETE", PG)
    assert a.get("/connections").json() == [] and a.get(PG).status_code == 404
    kept = rows(engine, Dataset)[0]
    assert (kept.connection_id, kept.refresh) == (None, "manual")


def test_a_database_that_refuses_creates_no_connection(pg, engine):
    a, state = pg
    state["error"] = "Wrong password."
    a.post(PG, json=PG_FORM)
    assert a.get(PG).json()["state"] == "failed" and rows(engine, Connection) == []
    state["error"] = None
    a.post(f"{PG}/retry")
    assert a.get(PG).json()["state"] == "installed" and len(rows(engine, Connection)) == 1


def test_the_hub_follows_the_connections_page(a, engine):
    from app import crypto

    with Session(engine) as db:
        db.info["rls_bypass"] = True
        db.add(Connection(workspace_id=a.workspace, name="old", kind="mysql", host="db.example.com", port=3306, database="shop", username="r", secret_enc=crypto.encrypt("x"), status="ok"))
        db.commit()
    assert [(i["slug"], i["state"], i["connections"]) for i in a.get("/hub/v1/installed").json()] == [("mysql", "installed", 1)]
    a.request("DELETE", f"/connections/{a.get('/connections').json()[0]['id']}")
    assert a.get("/hub/v1/installed").json() == []


# ---------- the SDK ----------


def test_the_sdk_refuses_what_was_not_approved():
    class P(Plugin):
        @action("Read", "data.read")
        def read(self, p: Params):
            return "rows"

    with pytest.raises(ScopeError):
        P(Context({}, {}, frozenset())).execute("read", {})
    assert P(Context({}, {}, frozenset({"data.read"}))).execute("read", {}) == "rows"
    assert SECRET not in repr(Context({}, {"token": SECRET}))
    with pytest.raises(ValueError, match="unknown scope"):
        action("x", "root")


def test_errors_never_carry_a_secret():
    ctx = Context({}, {"token": SECRET})

    def fail(e):
        raise e

    with pytest.raises(PluginError) as e:
        guarded(ctx, lambda: fail(PluginError(f"bad {SECRET}")))
    assert str(e.value) == "bad [hidden]"
    with pytest.raises(PluginError) as e:
        guarded(ctx, lambda: fail(KeyError(SECRET)))
    assert SECRET not in str(e.value) and e.value.__cause__ is None


def test_the_form_check():
    m = manifest()
    assert check_form(m.configuration_schema, {"url": " https://x.example.com ", "size": "7"}) == ({"url": "https://x.example.com", "size": 7}, {})
    for bad in ({"url": "a\nb"}, {"url": "x" * 1001}, {"url": ["x"]}, {"url": "x", "size": True}):
        assert check_form(m.configuration_schema, bad)[1], bad
    assert check_form(m.secrets_schema, {}, frozenset({"token"}))[1] == {}
