"""The website's "Trusted by" companies: nobody appears without a logo and a recorded permission."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from tests.test_security_audit import world  # noqa: F401 - two companies

ADMIN = "/support/admin/companies"
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 40
SVG = b'<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg>'
AGREED = {"permission_by": "Their founder, by email", "permission_on": "2027-01-01"}


@pytest.fixture
def staff(world, monkeypatch):  # noqa: F811
    a = world[0]
    monkeypatch.setattr(get_settings(), "support_staff_emails", a.get("/me").json()["email"])
    return a


@pytest.fixture
def visitor(client):
    return TestClient(client.app)  # never signed in


def add(staff, name="Alpha Foods", **more):
    r = staff.request("POST", ADMIN, json={"name": name, "website_url": "https://example.com", **more})
    assert r.status_code == 201, r.text
    return r.json()


def logo(staff, company, data=PNG, name="logo.png"):
    return staff.request("PUT", f"{ADMIN}/{company['id']}/logo", files={"file": (name, data)})


def save(staff, company, **change):
    fields = ("name", "website_url", "description", "case_study_url", "permission_by", "permission_on", "visible")
    return staff.request("PUT", f"{ADMIN}/{company['id']}", json={**{f: company[f] for f in fields}, **change})


def test_a_company_needs_a_logo_and_a_permission_to_be_shown(staff, visitor):
    shown = lambda: visitor.get("/showcase/companies").json()  # noqa: E731
    assert shown() == []
    assert staff.request("POST", ADMIN, json={"name": "X", "website_url": "https://example.com", "visible": True, **AGREED}).status_code == 409
    c = add(staff)
    picture = f"/showcase/companies/{c['id']}/logo"
    assert c["visible"] is False and save(staff, c, visible=True, **AGREED).status_code == 409  # no logo
    assert logo(staff, c).status_code == 200
    for missing in ("permission_by", "permission_on"):
        assert save(staff, c, visible=True, **{**AGREED, missing: None}).status_code == 409
    assert save(staff, c, visible=True, **{**AGREED, "permission_by": "   "}).status_code == 409
    assert save(staff, c, visible=True, **{**AGREED, "permission_on": str(date.today() + timedelta(days=2))}).status_code == 422
    assert shown() == [] and visitor.get(picture).status_code == 404

    saved = save(staff, c, visible=True, description="  ", **AGREED)
    assert saved.status_code == 200 and saved.json()["description"] is None
    assert [set(x) for x in shown()] == [{"id", "name", "website_url", "description", "case_study_url", "logo_version"}]
    assert "founder" not in visitor.get("/showcase/companies").text  # who agreed stays with staff
    got = visitor.get(picture)
    assert got.status_code == 200 and got.content == PNG and got.headers["content-type"] == "image/png"

    assert save(staff, saved.json(), visible=False).status_code == 200  # hide
    assert shown() == [] and visitor.get(picture).status_code == 404
    assert save(staff, saved.json(), visible=True).status_code == 200
    assert save(staff, saved.json(), visible=True, permission_by=None).status_code == 409  # permission can't be removed while shown
    assert len(shown()) == 1
    assert staff.request("DELETE", f"{ADMIN}/{c['id']}").status_code == 204
    assert shown() == [] and staff.get(ADMIN).json() == []


@pytest.mark.parametrize("data, code", [
    (PNG, 200), (b"RIFF\0\0\0\0WEBPVP8 ", 200), (SVG, 200), (b"\xef\xbb\xbf" + SVG, 200),
    (b"", 400), (b"GIF89a", 400), (b"<html><svg></svg></html>", 400), (PNG + b"\0" * 200 * 1024, 413),
    (b"<svg><script>alert(1)</script></svg>", 400), (b'<svg onload="alert(1)"/>', 400), (b'<svg x="1"ONLOAD=alert(1) />', 400),
    (b'<svg><a href="JavaScript:alert(1)"/></svg>', 400), (b"<svg><foreignObject/></svg>", 400),
    (b'<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "b">]><svg/>', 400),
])
def test_only_plain_pictures_are_taken(staff, data, code):
    assert logo(staff, add(staff), data, name="logo.png").status_code == code


def test_an_svg_cannot_run_or_load_anything_even_when_opened_alone(staff, visitor):
    c = add(staff)
    logo(staff, c, SVG, "logo.svg")
    assert save(staff, c, visible=True, **AGREED).status_code == 200
    head = visitor.get(f"/showcase/companies/{c['id']}/logo").headers
    assert head["content-type"].startswith("image/svg+xml") and head["x-content-type-options"] == "nosniff"
    assert "default-src 'none'" in head["content-security-policy"] and head["content-security-policy"].endswith("sandbox")
    assert logo(staff, c, PNG).json()["logo_version"] == 2  # a new logo gets a new address


def test_staff_order_them_and_links_are_web_links(staff, visitor):
    ids = [add(staff, n)["id"] for n in ("A", "B", "C")]
    assert [c["name"] for c in staff.get(ADMIN).json()] == ["A", "B", "C"]
    assert staff.request("PUT", f"{ADMIN}/order", json={"ids": [ids[2], ids[0], ids[1]]}).status_code == 204
    assert [c["name"] for c in staff.get(ADMIN).json()] == ["C", "A", "B"]
    assert staff.request("PUT", f"{ADMIN}/order", json={"ids": ids[:2]}).status_code == 409  # someone added one meanwhile
    for bad in ("javascript:alert(1)", "example.com", "ftp://example.com"):
        assert staff.request("POST", ADMIN, json={"name": "D", "website_url": bad}).status_code == 422
        assert staff.request("POST", ADMIN, json={"name": "D", "website_url": "https://example.com", "case_study_url": bad}).status_code == 422


def test_only_staff_can_see_or_change_the_list(world, client, visitor, monkeypatch):  # noqa: F811
    a, b, _, _ = world
    monkeypatch.setattr(get_settings(), "support_staff_emails", a.get("/me").json()["email"])
    c = add(a)
    logo(a, c)
    assert a.get(f"{ADMIN}/{c['id']}/logo").status_code == 200 and a.get(f"{ADMIN}/nope/logo").status_code == 404
    body = {"name": "Mine", "website_url": "https://example.com"}
    for method, path, kw in [("GET", "", {}), ("POST", "", {"json": body}), ("PUT", "/order", {"json": {"ids": []}}), ("PUT", f"/{c['id']}", {"json": body}),
                             ("PUT", f"/{c['id']}/logo", {"files": {"file": ("l.png", PNG)}}), ("GET", f"/{c['id']}/logo", {}), ("DELETE", f"/{c['id']}", {})]:
        assert b.request(method, ADMIN + path, **kw).status_code == 404, (method, path)
        assert visitor.request(method, ADMIN + path, **kw).status_code == 401, (method, path)
    assert [x["name"] for x in a.get(ADMIN).json()] == ["Alpha Foods"]
