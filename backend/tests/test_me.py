from datetime import timedelta

from sqlalchemy import delete, insert

from app.auth_tables import session_table

from tests.conftest import NOW, add_user


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_me_requires_session(client):
    assert client.get("/me").status_code == 401
    client.cookies.set("better-auth.session_token", "nope.sig")
    assert client.get("/me").status_code == 401


def test_me_creates_workspace_once(client, engine):
    client.cookies.set("better-auth.session_token", add_user(engine))
    first = client.get("/me")
    assert first.status_code == 200
    body = first.json()
    assert body["email"] == "u1@acme.co"
    assert body["role"] == "owner"
    assert body["workspace"]["name"] == "Acme Co"
    assert client.get("/me").json()["workspace"]["id"] == body["workspace"]["id"]


def test_workspace_name_falls_back_to_first_name(client, engine):
    client.cookies.set("__Secure-better-auth.session_token", add_user(engine, company=None))
    assert client.get("/me").json()["workspace"]["name"] == "Asha's workspace"


def test_expired_session_rejected(client, engine):
    client.cookies.set("better-auth.session_token", add_user(engine, expires=NOW - timedelta(minutes=1)))
    assert client.get("/me").status_code == 401


def test_revoked_session_stops_working_but_other_devices_stay_signed_in(client, engine):
    """"Sign out" on the signed-in devices card deletes the session row (Better Auth's revokeSession)."""
    laptop = add_user(engine)
    with engine.begin() as conn:
        conn.execute(insert(session_table).values(id="s-u1-phone", token="tok-phone", userId="u1", expiresAt=NOW + timedelta(days=7), createdAt=NOW, updatedAt=NOW))
    phone = "tok-phone.c2lnbmF0dXJl"
    for cookie in (laptop, phone):
        client.cookies.set("better-auth.session_token", cookie)
        assert client.get("/me").status_code == 200

    with engine.begin() as conn:
        conn.execute(delete(session_table).where(session_table.c.token == "tok-phone"))
    client.cookies.set("better-auth.session_token", phone)
    assert client.get("/me").status_code == 401
    client.cookies.set("better-auth.session_token", laptop)
    assert client.get("/me").status_code == 200


def test_secure_cookie_name_is_accepted(client, engine):
    """Over HTTPS Better Auth prefixes the cookie with __Secure-."""
    client.cookies.set("__Secure-better-auth.session_token", add_user(engine))
    assert client.get("/me").status_code == 200


def test_users_get_separate_workspaces(client, engine):
    a = add_user(engine, "a", token="ta")
    b = add_user(engine, "b", token="tb")
    client.cookies.set("better-auth.session_token", a)
    wa = client.get("/me").json()["workspace"]["id"]
    client.cookies.set("better-auth.session_token", b)
    wb = client.get("/me").json()["workspace"]["id"]
    assert wa != wb


def test_production_refuses_unsafe_defaults():
    import pytest
    from pydantic import ValidationError

    from cryptography.fernet import Fernet

    from app.config import Settings

    with pytest.raises(ValidationError, match="Postgres"):
        Settings(environment="production", database_url="sqlite:///./dev.db", data_dir="/data")
    with pytest.raises(ValidationError, match="DATA_DIR"):
        Settings(environment="production", database_url="postgresql+psycopg://x@db/app", data_dir="./data")
    with pytest.raises(ValidationError, match="SIGNING_SECRET"):
        Settings(environment="production", database_url="postgresql+psycopg://x@db/app", data_dir="/data")
    with pytest.raises(ValidationError, match="CONNECTIONS_KEY"):
        Settings(environment="production", database_url="postgresql+psycopg://x@db/app", data_dir="/data", signing_secret="s" * 32)
    safe = {"database_url": "postgresql+psycopg://x@db/app", "data_dir": "/data", "signing_secret": "s" * 32, "connections_key": Fernet.generate_key().decode(), "app_url": "https://app.example.com"}
    with pytest.raises(ValidationError, match="must be one or more Fernet keys"):
        Settings(environment="production", **{**safe, "connections_key": "not-a-key"})
    with pytest.raises(ValidationError, match="CONNECTIONS_ALLOW_PRIVATE"):
        Settings(environment="production", connections_allow_private=True, **safe)
    ok = Settings(environment="production", **safe)
    assert ok.environment == "production"
