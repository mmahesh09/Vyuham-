"""Error tracking (app/errors.py): errors and error logs are reported, and nothing private goes with them."""

import json
import logging

import pytest
import sentry_sdk
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from sentry_sdk.transport import Transport
from sqlalchemy import create_engine, text

from app import errors
from app.config import get_settings


@pytest.fixture
def sent(monkeypatch):
    """The app's own Sentry setup, with everything it would send collected here instead."""
    out: list[str] = []

    class Collect(Transport):
        def capture_envelope(self, envelope):
            out.append(envelope.serialize().decode("utf-8", "replace"))

    real_init = sentry_sdk.init
    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: real_init(**kw, transport=Collect))
    monkeypatch.setattr(get_settings(), "sentry_dsn", "http://key@127.0.0.1:9/1")
    monkeypatch.setattr(errors, "_started", False)
    assert errors.setup_error_tracking("api")
    yield out
    sentry_sdk.get_global_scope().set_client(None)


def test_errors_are_reported_without_private_data(sent):
    # Built at run time: Sentry sends the source lines around an error, which must not contain the values.
    private = {k: "-".join(("private", k)) for k in ("local", "body", "cookie", "auth", "token", "sqlparam")}
    app, db = FastAPI(), create_engine("sqlite://")

    @app.post("/x")
    async def x(request: Request):
        password = private["local"]  # noqa: F841 - what a stack frame would hold
        await request.json()
        errors.identify("user-1", "ws-1")
        with db.connect() as c:
            c.execute(text("SELECT :p"), {"p": private["sqlparam"]})
        logging.getLogger("app.job").error("a logged error")
        try:
            raise ValueError("boom for " + "@".join(("asha", "example.com")))
        except ValueError as e:
            errors.capture(e, "job")
        return {}

    r = TestClient(app).post(
        "/x?token=" + private["token"], json={"k": private["body"]},
        headers={"authorization": "Bearer " + private["auth"], "cookie": "s=" + private["cookie"]},
    )
    assert r.status_code == 200
    body = "".join(sent)
    assert [v for v in private.values() if v in body] == [] and "@".join(("asha", "example.com")) not in body
    assert "boom for [email]" in body and "a logged error" in body and json.dumps("user-1") in body and "ws-1" in body
