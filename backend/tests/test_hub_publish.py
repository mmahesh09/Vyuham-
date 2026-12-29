"""Plugins from outside: checking and submitting manifests, and Vyuham staff reviewing them. Nothing submitted ever runs."""

import copy
import json

import pytest

from app.config import get_settings
from app.hub import publish
from tests.hub_fakes import teammate
from tests.test_security_audit import Tenant

AT, STAFF = "/hub/v1", "/support/admin/hub"


def plugin(**more) -> dict:
    return {**copy.deepcopy(publish.TEMPLATE), "publisher": "acme-labs", "slug": "acme-crm", "name": "Acme CRM", "id": "com.acme.crm", **more}


def version(v, **more) -> dict:
    return plugin(version=v, changelog=[{"version": v, "date": "2026-12-28", "changes": ["x"]}], **more)


@pytest.fixture
def people(client, engine, monkeypatch):
    a, b, staff = (Tenant(client, engine, n) for n in ("alpha", "bravo", "staff"))
    monkeypatch.setattr(get_settings(), "support_staff_emails", "staff@acme.co")
    assert a.request("PUT", f"{AT}/publisher", json={"slug": "acme-labs", "name": "Acme Labs", "website": "https://acme.example.com"}).status_code == 200
    return a, b, staff


def submit(t, m) -> object:
    return t.post(f"{AT}/publisher/versions", json={"manifest": m})


def listed(t) -> dict:
    return {p["slug"]: p for p in t.get(f"{AT}/plugins").json()["plugins"]}


def test_the_checker_explains_every_problem(people):
    a, *_ = people
    check = lambda m: a.post(f"{AT}/manifests/validate", json={"manifest": m}).json()  # noqa: E731
    assert check(publish.TEMPLATE) == {"valid": True, "errors": [], "advice": []}
    out = check(plugin(version="1", documentation_url="http://x"))
    assert not out["valid"] and {"version", "documentation_url"} <= {e["where"] for e in out["errors"]}
    out = check(plugin(documentation_url=None, minimum_vyuham_version="9.0.0", permissions=[{"scope": "data.read", "reason": "x"}], capabilities={}))
    assert out["valid"] and len(out["advice"]) == 5
    assert "<script>" not in json.dumps(check({"<script>": "secret-value"})["errors"][0]["message"]) and not check({})["valid"]


def test_from_submission_to_the_catalogue(people):
    a, b, staff = people
    r = submit(a, plugin())
    assert r.status_code == 201 and r.json()["state"] == "in_review" and "acme-crm" not in listed(b)
    seen = staff.get(STAFF).json()
    sub = seen["submissions"][0]
    review = lambda i, **body: staff.post(f"{STAFF}/versions/{i}/review", json=body)  # noqa: E731
    assert (sub["publisher"], sub["publisher_approved"]) == ("Acme Labs", False)
    assert "Approve the publisher first" in review(sub["id"], approve=True).text
    staff.request("PATCH", f"{STAFF}/publishers/{seen['publishers'][0]['id']}", json={"approved": True})
    assert review(sub["id"], approve=True).json()["state"] == "published" and review(sub["id"], approve=True).status_code == 409
    p = listed(b)["acme-crm"]
    assert (p["status"], p["builtin"], p["publisher"], p["version"]) == ("planned", False, "Acme Labs", "1.0.0")
    # Listed is all it is: nobody can install it.
    form = {"config": {"url": "https://x.example.com"}, "secrets": {"token": "t"}, "scopes": [x["scope"] for x in plugin()["permissions"]], "approved": True}
    assert b.post(f"{AT}/plugins/acme-crm/installation", json=form).status_code == 409
    assert b.post(f"{AT}/plugins/acme-crm/run", json={"action": "x"}).status_code in (409, 422)

    assert "must be higher" in submit(a, plugin()).text
    two = submit(a, version("1.1.0", name="Acme CRM 2")).json()
    assert "Say what has to change" in review(two["id"], approve=False).text
    assert review(two["id"], approve=False, note="Explain data.read.").json()["note"] == "Explain data.read."
    assert listed(b)["acme-crm"]["name"] == "Acme CRM"
    three = submit(a, version("1.2.0", name="Acme CRM 2")).json()
    review(three["id"], approve=True)
    assert listed(b)["acme-crm"]["name"] == "Acme CRM 2"

    dep = lambda t, v: t.post(f"{AT}/publisher/deprecate", json={"slug": "acme-crm", "version": v})  # noqa: E731
    assert dep(b, "1.2.0").status_code == 409  # not a publisher
    assert dep(a, "1.2.0").status_code == 200 and listed(b)["acme-crm"]["version"] == "1.0.0"
    assert dep(a, "1.2.0").status_code == 409
    dep(a, "1.0.0")
    assert "acme-crm" not in listed(b)


def test_what_a_submission_may_not_do(people):
    a, b, staff = people
    assert "Register as a publisher" in submit(b, plugin()).text
    b.request("PUT", f"{AT}/publisher", json={"slug": "bravo", "name": "Bravo"})
    submit(a, plugin())
    for m, says in [
        (plugin(publisher="bravo"), "already has a plugin"), (plugin(slug="other-one"), "your registered short name"),
        (plugin(publisher="bravo", slug="postgresql"), "already has"), (plugin(publisher="bravo", slug="snowflake"), "already has"),
        (plugin(publisher="bravo", slug="mine", runtime="builtin"), "ship with Vyuham"), (plugin(publisher="bravo", slug="mine", extra=1), "Extra"),
    ]:
        r = submit(b, m)
        assert r.status_code == 422 and says in r.text, r.text
    reg = lambda t, slug, name="X Co", **m: t.request("PUT", f"{AT}/publisher", json={"slug": slug, "name": name, **m}).status_code  # noqa: E731
    assert [reg(b, "acme-labs"), reg(b, "vyuham"), reg(b, "bravo", "Vyuham Inc"), reg(b, "bravo", website="javascript:1")] == [409, 409, 409, 422]
    assert reg(a, "renamed") == 409  # it already has a plugin under the old name
    assert a.get(f"{AT}/publisher").json()["publisher"]["submissions"][0]["slug"] == "acme-crm"
    assert b.get(f"{AT}/publisher").json()["publisher"]["submissions"] == []


def test_a_new_name_has_to_be_approved_again(people):
    a, _, staff = people
    pid = staff.get(STAFF).json()["publishers"][0]["id"]
    staff.request("PATCH", f"{STAFF}/publishers/{pid}", json={"approved": True})
    assert a.get(f"{AT}/publisher").json()["publisher"]["approved"]
    out = a.request("PUT", f"{AT}/publisher", json={"slug": "acme-labs", "name": "Amazon Web Services"}).json()
    assert out["approved"] is False


def test_a_suspended_publisher_disappears(people):
    a, b, staff = people
    v = submit(a, plugin()).json()
    pid = staff.get(STAFF).json()["publishers"][0]["id"]
    staff.request("PATCH", f"{STAFF}/publishers/{pid}", json={"approved": True})
    staff.post(f"{STAFF}/versions/{v['id']}/review", json={"approve": True})
    assert "acme-crm" in listed(b)
    staff.request("PATCH", f"{STAFF}/publishers/{pid}", json={"suspended": True})
    assert "acme-crm" not in listed(b) and "suspended" in submit(a, version("2.0.0")).text


def test_blocking_and_who_is_staff(people, engine):
    a, b, staff = people
    calls = [("GET", STAFF, None), ("POST", f"{STAFF}/versions/x/review", {"approve": True}), ("PATCH", f"{STAFF}/publishers/x", {}), ("PUT", f"{STAFF}/plugins/kafka/block", {"reason": "x"})]
    for method, path, body in calls:
        assert a.request(method, path, json=body).status_code == 404, path
    assert staff.request("PUT", f"{STAFF}/plugins/kafka/block", json={"reason": "A bad release."}).status_code == 204
    assert listed(a)["kafka"]["blocked"] == "A bad release."
    r = a.post(f"{AT}/plugins/kafka/installation", json={"config": {}, "secrets": {}, "scopes": [], "approved": True})
    assert r.status_code == 409 and "A bad release." in r.text
    staff.request("PUT", f"{STAFF}/plugins/kafka/block", json={"reason": None})
    assert listed(a)["kafka"]["blocked"] is None
    eng = teammate(a, engine, "engin", "data_engineer")
    assert submit(eng, plugin()).status_code == 403 and eng.get(f"{AT}/publisher").json()["publisher"] is None


def test_the_home_page_numbers_are_counts(people):
    a, b, _ = people
    from app.routers import hub

    a.request("PUT", f"{AT}/plugins/snowflake/request")
    hub._wanted.clear()
    assert a.get(f"{AT}/plugins").json()["most_requested"] == []  # one workspace isn't "most requested"
    b.request("PUT", f"{AT}/plugins/snowflake/request")
    hub._wanted.clear()
    body = a.get(f"{AT}/plugins").json()
    assert body["most_requested"] == [{"slug": "snowflake", "workspaces": 2}]
    assert body["recommended"] == [{"slug": "postgresql", "reason": "No database is connected to this workspace yet."}]
