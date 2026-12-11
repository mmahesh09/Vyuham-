"""Phase 1 hardening: the cross-site write guard, login history / new-device detection, and required
two-factor sign-in for organization owners and admins."""

from datetime import timedelta

import pytest
from sqlalchemy import insert, select, update

from app import logins
from app.auth_tables import session_table, user_table
from app.config import get_settings
from app.csrf import forged, origin_allowed
from app.models import AuditLog, LoginEvent

from tests.conftest import NOW, add_user, join

CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"
APP = "http://localhost:3000"


def sign_in_again(engine, uid, token, ip=None, ua=None):
    """Another Better Auth session for the same user (a new sign-in); returns its cookie value."""
    with engine.begin() as conn:
        conn.execute(insert(session_table).values(
            id=f"s-{token}", token=token, userId=uid, expiresAt=NOW + timedelta(days=7), createdAt=NOW, updatedAt=NOW,
            ipAddress=ip, userAgent=ua,
        ))
    return f"{token}.c2ln"


def set_session_device(engine, session_id, ip, ua):
    with engine.begin() as conn:
        conn.execute(update(session_table).where(session_table.c.id == session_id).values(ipAddress=ip, userAgent=ua))


def enable_2fa(engine, uid):
    with engine.begin() as conn:
        conn.execute(update(user_table).where(user_table.c.id == uid).values(twoFactorEnabled=True))


@pytest.fixture
def sent(monkeypatch):
    """New-device emails, captured instead of sent from a thread."""
    out = []
    monkeypatch.setattr(logins, "notify_new_device", lambda email, name, event: out.append((email, event.device, event.suspicious)))
    return out


# ---------- cross-site write guard ----------


def test_cross_site_write_with_session_cookie_is_refused(client, engine):
    client.cookies.set("better-auth.session_token", add_user(engine))
    r = client.patch("/organizations/current", json={"name": "Evil"}, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "csrf_blocked"
    r = client.patch("/organizations/current", json={"name": "Evil"}, headers={"Sec-Fetch-Site": "cross-site"})
    assert r.status_code == 403
    assert client.get("/organizations/current").json()["name"] == "Acme Co"  # nothing changed


def test_same_origin_write_is_allowed(client, engine):
    client.cookies.set("better-auth.session_token", add_user(engine))
    r = client.patch("/organizations/current", json={"name": "Acme Labs"}, headers={"Origin": APP, "Sec-Fetch-Site": "same-origin"})
    assert r.status_code == 200, r.text
    assert r.json()["name"] == "Acme Labs"


def test_reads_and_cookieless_requests_are_not_checked(client, engine):
    client.cookies.set("better-auth.session_token", add_user(engine))
    assert client.get("/organizations/current", headers={"Origin": "https://evil.example"}).status_code == 200
    client.cookies.clear()
    # No session cookie: nothing to forge; the route itself answers (401 here).
    assert client.patch("/organizations/current", json={"name": "x"}, headers={"Origin": "https://evil.example"}).status_code == 401


def test_origin_rules(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "environment", "production")
    monkeypatch.setattr(s, "app_url", "https://app.vyuham.example/")
    monkeypatch.setattr(s, "trusted_origins", "https://vyuham-*-team.vercel.app, https://other.example")
    assert origin_allowed("https://app.vyuham.example")
    assert origin_allowed("https://APP.vyuham.example/")
    assert origin_allowed("https://other.example")
    assert origin_allowed("https://vyuham-abc123-team.vercel.app")
    assert not origin_allowed("https://vyuham-a.b-team.vercel.app")  # `*` never spans a dot
    assert not origin_allowed("https://app.vyuham.example.evil.com")
    assert not origin_allowed("http://localhost:3000")  # local origins only outside production
    assert forged({"origin": "null"})
    assert forged({"origin": "https://evil.example"})
    assert not forged({"origin": "https://app.vyuham.example", "sec-fetch-site": "same-origin"})
    assert not forged({})


# ---------- login history ----------


def test_first_sign_in_is_recorded_once_and_not_flagged(client, engine, sent):
    client.cookies.set("better-auth.session_token", add_user(engine))
    set_session_device(engine, "s-u1", "203.0.113.7", CHROME_WIN)
    client.get("/me")
    client.get("/me")
    with engine.connect() as conn:
        rows = conn.execute(select(LoginEvent)).all()
    assert len(rows) == 1
    assert rows[0].device == "Chrome on Windows"
    assert rows[0].ip_network == "203.0.113.0/24"
    assert not rows[0].new_device and not rows[0].suspicious
    assert sent == []


def test_same_device_is_quiet_new_device_emails_and_new_network_is_suspicious(client, engine, sent):
    client.cookies.set("better-auth.session_token", add_user(engine))
    set_session_device(engine, "s-u1", "203.0.113.7", CHROME_WIN)
    client.get("/me")

    client.cookies.set("better-auth.session_token", sign_in_again(engine, "u1", "tok-2", "203.0.113.9", CHROME_WIN))
    client.get("/me")
    assert sent == []  # same browser, same network

    client.cookies.set("better-auth.session_token", sign_in_again(engine, "u1", "tok-3", "203.0.113.20", FIREFOX_LINUX))
    client.get("/me")
    assert sent == [("u1@acme.co", "Firefox on Linux", False)]  # new device, known network

    client.cookies.set("better-auth.session_token", sign_in_again(engine, "u1", "tok-4", "198.51.100.5", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1"))
    client.get("/me")
    assert sent[-1] == ("u1@acme.co", "Safari on iOS", True)  # new device on a new network

    history = client.get("/me/login-history").json()
    assert [h["device"] for h in history][0] == "Safari on iOS"
    assert history[0]["current"] is True and history[0]["suspicious"] is True
    assert set(history[0]["reasons"]) == {"new_device", "new_network"}
    assert sum(h["current"] for h in history) == 1


def test_many_networks_in_an_hour_is_suspicious():
    prev = [("Chrome on Windows", f"10.0.{i}.0/24", NOW - timedelta(minutes=10)) for i in range(3)]
    reasons = logins.assess(prev, "Chrome on Windows", "10.0.9.0/24", NOW)
    assert "many_networks" in reasons and logins.is_suspicious(reasons)
    old = [(d, n, NOW - timedelta(hours=3)) for d, n, _ in prev]
    assert "many_networks" not in logins.assess(old, "Chrome on Windows", "10.0.9.0/24", NOW)


def test_network_and_device_parsing():
    assert logins.network("2001:db8:1234:5678::1") == "2001:db8:1234::/48"
    assert logins.network("::") is None and logins.network("not-an-ip") is None and logins.network(None) is None
    assert logins.device_label(None) == "Unknown device"
    assert logins.device_label("Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36 Edg/131.0") == "Edge on Windows"


def test_record_race_keeps_one_row(engine, sent):
    from sqlalchemy.orm import Session

    add_user(engine)
    with Session(engine) as db:
        assert logins.record(db, user_id="u1", email="u1@acme.co", name="Asha", session_id="s-u1", ip=None, user_agent=None)
    with Session(engine) as db:
        assert logins.record(db, user_id="u1", email="u1@acme.co", name="Asha", session_id="s-u1", ip=None, user_agent=None) is None


def test_login_history_is_only_your_own(client, engine, sent):
    client.cookies.set("better-auth.session_token", add_user(engine))
    client.get("/me")
    client.cookies.set("better-auth.session_token", add_user(engine, uid="u2", token="tok-b", company="Other"))
    history = client.get("/me/login-history").json()
    assert len(history) == 1 and history[0]["current"]
    with engine.connect() as conn:
        mine = conn.execute(select(LoginEvent.id).where(LoginEvent.user_id == "u2")).scalars().all()
    assert [h["id"] for h in history] == mine


def test_login_history_needs_sign_in(client):
    assert client.get("/me/login-history").status_code == 401


# ---------- required two-factor sign-in for owners and admins ----------


def test_turning_on_the_policy_needs_your_own_2fa(client, engine):
    client.cookies.set("better-auth.session_token", add_user(engine))
    r = client.patch("/organizations/current", json={"require_admin_mfa": True})
    assert r.status_code == 422
    enable_2fa(engine, "u1")
    r = client.patch("/organizations/current", json={"require_admin_mfa": True})
    assert r.status_code == 200 and r.json()["require_admin_mfa"] is True
    with engine.connect() as conn:
        assert conn.execute(select(AuditLog.detail).where(AuditLog.action == "org.mfa_policy")).scalar_one() == {"require_admin_mfa": True}


def test_admin_without_2fa_is_blocked_until_they_turn_it_on(client, engine):
    client.cookies.set("better-auth.session_token", add_user(engine))
    enable_2fa(engine, "u1")
    ws_id = client.get("/me").json()["workspace"]["id"]
    assert client.patch("/organizations/current", json={"require_admin_mfa": True}).status_code == 200

    add_user(engine, uid="adm", token="tok-adm", onboarded=False)
    join(engine, "adm", ws_id, role="admin")
    add_user(engine, uid="ana", token="tok-ana", onboarded=False)
    join(engine, "ana", ws_id, role="data_engineer")

    client.cookies.set("better-auth.session_token", "tok-adm.c2ln")
    me = client.get("/me")
    assert me.status_code == 200 and me.json()["mfa_setup_required"] is True  # /me still works, to show the prompt
    for r in (client.get("/organizations/current"), client.get("/datasets"), client.get(f"/workspaces/{ws_id}")):
        assert r.status_code == 403 and r.json()["detail"]["code"] == "mfa_required", r.text

    enable_2fa(engine, "adm")
    assert client.get("/me").json()["mfa_setup_required"] is False
    assert client.get("/organizations/current").status_code == 200
    assert client.get(f"/workspaces/{ws_id}").status_code == 200

    client.cookies.set("better-auth.session_token", "tok-ana.c2ln")  # the policy covers owners and admins only
    assert client.get("/me").json()["mfa_setup_required"] is False
    assert client.get("/datasets").status_code == 200


def test_policy_off_by_default(client, engine):
    client.cookies.set("better-auth.session_token", add_user(engine))
    assert client.get("/organizations/current").json()["require_admin_mfa"] is False
    assert client.get("/me").json()["mfa_setup_required"] is False
