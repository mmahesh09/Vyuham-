"""The website's integration grid: no status without evidence, whoever asks."""

import json
from datetime import date
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.connectors import catalog, integrations
from app.models import IntegrationStatusChange
from tests.test_connector_catalog import ROOT, unearned
from tests.test_security_audit import world  # noqa: F401 - two companies

ENTRIES = integrations.ENTRIES
ADMIN = "/support/admin/connectors/integrations"


def by_status(status):
    return {i for i, e in ENTRIES.items() if integrations.evidence(e) == status}


def test_what_is_integrated_today():
    """Change this on purpose, when something has earned it."""
    assert by_status("integrated") == {"postgresql", "mysql", "sql-server"}
    assert by_status("testing") == {"redshift", "bigquery", "aws-s3", "kafka", "airflow", "airbyte", "mlflow", "anthropic"}
    assert by_status("unverified") == set() and len(ENTRIES) == 43


def test_integrated_is_earned():
    ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8").replace("\r\n", "\n")
    for i in by_status("integrated"):
        assert unearned(catalog.ENTRIES[ENTRIES[i].connector], ci) is None, i
        assert ENTRIES[i].last_verified_at <= date.today(), i
    # Take away any one piece of the evidence and it stops being integrated.
    postgres = ENTRIES["postgresql"]
    assert integrations.evidence(postgres.model_copy(update={"last_verified_at": None})) == "testing"
    assert integrations.evidence(postgres.model_copy(update={"connector": "redshift"})) == "testing"
    assert integrations.evidence(postgres.model_copy(update={"connector": "snowflake"})) == "not_integrated"
    assert integrations.evidence(postgres.model_copy(update={"connector": "gone"})) == "unverified"
    assert integrations.evidence(ENTRIES["kafka"].model_copy(update={"code": "hub/plugins/gone"})) == "unverified"


def test_nothing_that_works_is_left_out_and_nothing_else_makes_promises():
    assert {e.id for e in catalog.ENTRIES.values() if e.connectable} == {e.connector for e in ENTRIES.values() if e.connector}
    plugins = {p.name for p in (ROOT / "backend/app/hub/plugins").iterdir() if (p / "plugin.json").is_file()}
    assert plugins <= by_status("testing") | by_status("integrated")
    for i in by_status("not_integrated"):
        e = ENTRIES[i]
        assert (e.connector_type, e.supported_features, e.requirements, e.auth_methods, e.operations, e.last_verified_at) == (None, [], [], [], [], None), i
    for i in by_status("testing"):
        assert ENTRIES[i].supported_features and ENTRIES[i].auth_methods and ENTRIES[i].last_verified_at is None, i


def test_the_website_has_the_same_list():
    copy = json.loads(integrations.COPY.read_text(encoding="utf-8"))
    assert copy == integrations.site_copy(), "run `python -m app.connectors.integrations` in backend/"
    assert [r["status"] for r in copy["integrations"]] == ["integrated"] * 3 + ["testing"] * 8 + ["not_integrated"] * 32
    for row in copy["integrations"]:
        assert row["logo"] is None or (ROOT / "frontend/public" / row["logo"].lstrip("/")).is_file(), row["name"]


@pytest.mark.parametrize("set_to, proven, shown", [
    ("integrated", "testing", "testing"), ("integrated", "integrated", "integrated"), ("testing", "integrated", "testing"), (None, "testing", "testing"),
])
def test_a_staff_status_never_outlives_its_evidence(monkeypatch, set_to, proven, shown):
    monkeypatch.setattr(integrations, "evidence", lambda e: proven)
    assert integrations.effective(ENTRIES["kafka"], SimpleNamespace(status=set_to)) == shown


def test_staff_can_lower_a_status_but_not_invent_one(client, engine, world, monkeypatch):  # noqa: F811
    a, _, _, _ = world
    visitor = TestClient(client.app)  # never signed in
    public = lambda: visitor.get("/connectors/status").json()  # noqa: E731
    assert public() == {i: integrations.evidence(e) for i, e in ENTRIES.items()}

    put = lambda i, **body: a.request("PUT", f"{ADMIN}/{i}", json={"note": "Checked by hand", **body})  # noqa: E731
    assert a.get(ADMIN).status_code == 404 and put("mysql", status="testing").status_code == 404  # customers can't see that it exists
    assert visitor.get(ADMIN).status_code == 401

    me = a.get("/me").json()
    monkeypatch.setattr(get_settings(), "support_staff_emails", me["email"])
    assert put("kafka", status="integrated").status_code == 409 and put("oracle", status="integrated").status_code == 409
    assert put("nope", status="testing").status_code == 404
    assert put("mysql", status="testing", note="  ").status_code == 422 and put("mysql", status="perfect").status_code == 422
    assert public()["kafka"] == "testing" and public()["oracle"] == "not_integrated"

    lowered = put("mysql", status="testing", note="A customer's sync fails")
    assert lowered.status_code == 200 and lowered.json()["evidence"] == "integrated"
    assert put("oracle", status="testing").status_code == 200  # work has started
    assert public()["mysql"] == public()["oracle"] == "testing"
    row = next(r for r in a.get(ADMIN).json() if r["integration_id"] == "mysql")
    assert (row["status"], row["note"]) == ("testing", "A customer's sync fails") and row["changed_at"]
    assert "customer" not in visitor.get("/connectors/status").text  # the reason stays with staff

    assert put("mysql", status=None, note="Fixed").json()["status"] == "integrated" and public()["mysql"] == "integrated"
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        kept = db.scalars(select(IntegrationStatusChange).where(IntegrationStatusChange.integration_id == "mysql").order_by(IntegrationStatusChange.id)).all()
        assert [(c.status, c.note, c.changed_by) for c in kept] == [("testing", "A customer's sync fails", kept[0].changed_by), (None, "Fixed", kept[0].changed_by)]
        assert kept[0].changed_by
