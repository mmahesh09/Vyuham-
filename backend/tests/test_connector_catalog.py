"""The connector catalog tells the truth, and the store built on it."""

import json
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.connectors import catalog, registry
from app.models import ConnectorRequest
from tests.test_security_audit import world  # noqa: F401 - two companies

ROOT = Path(__file__).resolve().parents[2]
CONNECTABLE = [e for e in catalog.ENTRIES.values() if e.connectable]
WANTED = [e for e in catalog.ENTRIES.values() if not e.connectable]


def unearned(entry: catalog.Entry, ci: str) -> str | None:
    """Why this connector may not say `available`, or None."""
    if entry.kind is None or registry.find(entry.kind) is None:
        return "no registered connector"
    test = ROOT / "backend" / (entry.live_test or "missing")
    if not test.is_file() or f'"{entry.kind}"' not in test.read_text(encoding="utf-8"):
        return "no test against a real server"
    job = ci.partition("\n  connectors:\n")[2].partition("\n  frontend:\n")[0]
    if entry.live_test not in job or 'REQUIRE_LIVE_CONNECTORS: "1"' not in job:
        return "CI doesn't run that test"
    return None


def test_available_is_earned():
    ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8").replace("\r\n", "\n")
    assert {e.id: why for e in catalog.ENTRIES.values() if e.status == "available" and (why := unearned(e, ci))} == {}
    postgres = catalog.ENTRIES["postgresql"]
    # And the check itself notices each way of not earning it.
    assert unearned(catalog.ENTRIES["spark"], ci) == "no registered connector"
    assert unearned(catalog.ENTRIES["redshift"], ci) == "no test against a real server"
    assert unearned(postgres, ci.replace("REQUIRE_LIVE_CONNECTORS", "X")) == "CI doesn't run that test"


def test_statuses_match_what_the_code_can_do():
    assert {e.kind for e in CONNECTABLE} == {c.kind for c in registry.all_connectors() if c.listed}
    for e in CONNECTABLE:
        c = registry.get(e.kind)
        real = {"scheduled_refresh"} | {name for name, on in {
            "schemas": c.capabilities.schemas, "incremental": c.capabilities.incremental,
            "delete_detection": c.capabilities.delete_detection, "client_certificates": c.capabilities.client_certificates}.items() if on}
        assert set(e.capabilities) == real, e.id
        assert e.setup and e.permissions and e.docs == f"/integrations/{e.id}", e.id
    assert {e.status for e in CONNECTABLE} == {"available", "beta"} and {e.status for e in WANTED} == {"coming_soon", "on_request"}
    for e in WANTED:  # nothing to follow or rely on yet, so nothing is promised
        assert (e.kind, e.docs, e.live_test, e.setup, e.permissions, e.capabilities) == (None, None, None, [], [], []), e.id
    assert {e.category for e in catalog.ENTRIES.values()} == {c.id for c in catalog.CATEGORIES}


def test_the_website_has_the_same_catalog():
    source = json.loads((ROOT / "backend/app/connectors/catalog.json").read_text(encoding="utf-8"))
    copy = json.loads((ROOT / "frontend/src/config/connectors.generated.json").read_text(encoding="utf-8"))
    assert copy == source, "run `npm run connectors:sync` in frontend/"


def test_requests_are_kept_per_workspace_and_counted_for_staff(client, engine, world, monkeypatch):  # noqa: F811
    a, b, _, _ = world
    asked = lambda who: {c["id"] for c in who.get("/connectors").json()["connectors"] if c["requested"]}  # noqa: E731
    assert a.get("/connectors").status_code == 200 and asked(a) == set()
    for _ in range(2):  # asking twice is one request
        assert a.request("PUT", "/connectors/snowflake/request").status_code == 204
    assert b.request("PUT", "/connectors/snowflake/request").status_code == 204
    assert b.request("PUT", "/connectors/oracle/request").status_code == 204
    assert asked(a) == {"snowflake"} and asked(b) == {"snowflake", "oracle"}
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert len(db.scalars(select(ConnectorRequest)).all()) == 3

    assert a.request("PUT", "/connectors/postgresql/request").status_code == 409
    assert a.request("PUT", "/connectors/nope/request").status_code == 404

    assert a.get("/support/admin/connectors").status_code == 404  # customers can't see that it exists
    monkeypatch.setattr(get_settings(), "support_staff_emails", a.get("/me").json()["email"])
    counts = a.get("/support/admin/connectors").json()
    assert [(c["id"], c["workspaces"]) for c in counts[:2]] == [("snowflake", 2), ("oracle", 1)]
    assert {c["id"] for c in counts} == {e.id for e in WANTED}

    assert b.request("DELETE", "/connectors/snowflake/request").status_code == 204
    assert asked(b) == {"oracle"} and asked(a) == {"snowflake"}


def test_the_store_needs_sign_in(client):
    assert client.get("/connectors").status_code == 401
