"""The Hub's catalogue: the manifest standard, honest labels, the registry sync and requests per workspace."""

import copy
from pathlib import Path

import pytest
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.connectors import catalog, registry as connectors
from app.hub import VYUHAM_VERSION, builtin, registry
from app.hub.manifest import CATEGORIES, Manifest
from app.models import Plugin, PluginVersion
from tests.test_connector_catalog import ROOT, unearned
from tests.test_security_audit import world  # noqa: F401 - two companies

GOOD = builtin.manifests()["postgresql"].model_dump(mode="json")


def changed(**values) -> dict:
    return {**copy.deepcopy(GOOD), **values}


# ---------- the standard ----------


def test_a_manifest_survives_the_round_trip():
    assert Manifest.model_validate(GOOD).model_dump(mode="json") == GOOD


@pytest.mark.parametrize("values, says", [
    ({"surprise": 1}, "Extra inputs"),
    ({"version": "1.0"}, "three parts"),
    ({"version": "latest"}, "must be a version"),
    ({"version": "2.0.0"}, "changelog has no entry"),
    ({"documentation_url": "javascript:alert(1)"}, "https://"),
    ({"source_repository": "http://example.com/x"}, "https://"),
    ({"documentation_url": "https://user:pw@example.com"}, "https://"),
    ({"category": "games"}, "unknown category"),
    ({"slug": "../etc"}, "pattern"),
    ({"entrypoint": "os.system('x')"}, "pattern"),
    ({"capabilities": {"fly": True}}, "unknown capability"),
    ({"permissions": [{"scope": "root", "reason": "because"}]}, "unknown scope"),
    ({"permissions": [{"scope": "data.read", "reason": "a"}] * 2}, "listed once"),
    ({"permissions": [{"scope": "data.read", "reason": "a", "sensitive": False}]}, "Extra inputs"),
    ({"maximum_vyuham_version": "0.0.1"}, "below minimum"),
    ({"secrets_schema": {"properties": {"token": {"type": "string", "title": "T", "default": "x"}}}}, "no default"),
    ({"secrets_schema": {"properties": {"host": {"type": "string", "title": "T"}}}}, "both a setting and a secret"),
    ({"configuration_schema": {"properties": {}, "required": ["ghost"]}}, "ghost"),
])
def test_bad_manifests_are_refused_with_a_reason(values, says):
    with pytest.raises(ValidationError, match=says):
        Manifest.model_validate(changed(**values))


def test_compatibility():
    m = Manifest.model_validate(changed(minimum_vyuham_version="0.2.0", maximum_vyuham_version="0.4.0"))
    assert [m.works_with(v) for v in ("0.1.9", "0.2.0", "0.4.0", "0.10.0")] == [False, True, True, False]
    assert all(m.works_with(VYUHAM_VERSION) for m in builtin.manifests().values())


# ---------- what we list ----------


LIVE = "tests/test_hub_live.py"


def not_earned(slug: str, m: Manifest, ci: str) -> str | None:
    """Why this plugin may not say Production ready, or None. Database plugins follow their connector."""
    if builtin.database_kind(slug):
        return unearned(catalog.ENTRIES[slug], ci)
    test = ROOT / "backend" / LIVE
    if not test.is_file() or f'"{slug}"' not in test.read_text(encoding="utf-8"):
        return "no test against a real server"
    job = ci.partition("\n  connectors:\n")[2].partition("\n  frontend:\n")[0]
    return None if LIVE in job and 'REQUIRE_LIVE_CONNECTORS: "1"' in job else "CI doesn't run that test"


def test_nothing_is_called_working_unless_it_is():
    ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8").replace("\r\n", "\n")
    for slug, m in builtin.manifests().items():
        module, _, cls = m.entrypoint.partition(":")
        assert (Path(__file__).parents[1] / f"{module.replace('.', '/')}.py").is_file(), slug
        assert hasattr(__import__(module, fromlist=[cls]), cls), slug
        if m.status == "production":
            assert not_earned(slug, m, ci) is None, slug
    assert not set(builtin.manifests()) & set(builtin.planned()), "an installable plugin is still listed as planned"


def test_the_hub_and_the_connector_catalog_agree():
    for e in catalog.ENTRIES.values():
        # Something the connect dialog can't do yet may already be a plugin that isn't a database connection (BigQuery).
        assert e.id in builtin.manifests() or (not e.connectable and e.id in builtin.planned()), e.id
    for slug, m in builtin.manifests().items():
        if kind := builtin.database_kind(slug):
            caps = connectors.get(kind).capabilities
            assert {k: m.capabilities[k] for k in ("schemas", "incremental", "delete_detection", "client_certificates", "cdc")} == {
                k: v for k, v in caps.as_dict().items() if k != "ssl_modes"}


# ---------- the registry ----------


def test_sync_writes_once_and_only_changes_what_differs(engine):
    with Session(engine) as db:
        registry.sync(db)
        db.commit()
        plugins, versions = db.scalar(select(func.count(Plugin.id))), db.scalar(select(func.count(PluginVersion.id)))
        assert plugins == len(builtin.manifests()) + len(builtin.planned()) and versions == len(builtin.manifests())
        registry.sync(db)
        assert not db.new and not db.dirty

        stale = db.scalar(select(Plugin).where(Plugin.slug == "postgresql"))
        stale.description = "An old description"
        ghost = Plugin(slug="retired", builtin=True, publisher_id=stale.publisher_id, name="Retired", description="Gone from the code", category="apis", status="beta")
        theirs = Plugin(slug="theirs", builtin=False, publisher_id=stale.publisher_id, name="Theirs", description="Someone else's plugin", category="custom", status="planned")
        db.add_all([ghost, theirs])
        db.commit()
        registry.sync(db)
        db.commit()
        assert stale.description == GOOD["description"]
        assert ghost.listed is False and theirs.listed is True


# ---------- the API ----------


def test_the_catalogue_shows_what_this_workspace_has(client, engine, world):  # noqa: F811
    from app import crypto
    from app.models import Connection

    a, b, _, _ = world
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        for i, extra in enumerate(({"status": "ok"}, {"status": "error"})):
            db.add(Connection(workspace_id=a.workspace, name=f"c{i}", kind="postgres", host="db.example.com", port=5432,
                              database="shop", username="reader", secret_enc=crypto.encrypt("s3cret"), **extra))
        db.commit()
    body = a.get("/hub/v1/plugins").json()
    by = {p["slug"]: p for p in body["plugins"]}
    assert [c["id"] for c in body["categories"]] == list(CATEGORIES)
    assert by["postgresql"]["install"] == {
        "state": "installed", "version": "1.0.0", "health": "failing", "update": None, "connections": 2, "failing": 1, "paused": 0}
    assert (by["postgresql"]["version"], by["postgresql"]["compatible"], by["postgresql"]["kind"]) == ("1.0.0", True, "postgres")
    assert (by["snowflake"]["version"], by["snowflake"]["compatible"], by["snowflake"]["install"]) == (None, None, None)
    assert {p["slug"]: p["install"] for p in b.get("/hub/v1/plugins").json()["plugins"]}["postgresql"] is None

    detail = a.get("/hub/v1/plugins/postgresql").json()
    assert detail["manifest"]["secrets_schema"]["required"] == ["password"]
    assert {p["scope"]: p["sensitive"] for p in detail["permissions"]}["data.read"] is True
    assert {"id": "cdc", "label": "Change data capture", "supported": False} in detail["capabilities"]
    assert "s3cret" not in str(detail) and a.get("/hub/v1/plugins/nope").status_code == 404
    assert a.get("/hub/v1/manifest-schema").json()["title"] == "Manifest"


def test_requests_belong_to_a_workspace(client, world):  # noqa: F811
    a, b, _, _ = world
    asked = lambda who: {p["slug"] for p in who.get("/hub/v1/plugins").json()["plugins"] if p["requested"]}  # noqa: E731
    for _ in range(2):
        assert a.request("PUT", "/hub/v1/plugins/clickhouse/request").status_code == 204
    assert asked(a) == {"clickhouse"} and asked(b) == set()
    assert a.request("PUT", "/hub/v1/plugins/postgresql/request").status_code == 409
    assert a.request("PUT", "/hub/v1/plugins/nope/request").status_code == 404
    assert b.request("DELETE", "/hub/v1/plugins/clickhouse/request").status_code == 204 and asked(a) == {"clickhouse"}
    assert a.request("DELETE", "/hub/v1/plugins/clickhouse/request").status_code == 204 and asked(a) == set()
    # What people asked for in the old connector store is still theirs here.
    assert a.request("PUT", "/connectors/snowflake/request").status_code == 204 and asked(a) == {"snowflake"}


def test_the_hub_needs_a_sign_in(client):
    assert client.get("/hub/v1/plugins").status_code == 401
