"""The rate limiter with Redis (backend roadmap finding #22, app/ratelimit.py): it must never stall the API.

Real-Redis tests run when TEST_REDIS_URL is set (CI's Postgres job); the failure tests need no Redis.
"""

from __future__ import annotations

import os
import socket
import threading
import time
import uuid

import pytest

from app import ratelimit
from app.config import get_settings
from tests.test_pilots import FORM


def _post(client, ip: str):
    return client.post("/pilot-requests", json=FORM, headers={"x-forwarded-for": ip})


def test_unreachable_redis_lets_requests_through_then_stops_asking(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "redis_url", "redis://127.0.0.1:1/0")  # nothing listens there
    assert _post(client, "198.51.100.1").status_code == 201
    assert ratelimit._redis_down_until > time.monotonic()  # skips Redis for a while
    started = time.monotonic()
    assert _post(client, "198.51.100.1").status_code == 201
    assert time.monotonic() - started < 0.4  # no second timeout paid


def test_hung_redis_costs_at_most_the_timeout(client, monkeypatch):
    """A server that accepts connections and never answers: the old blocking client had no timeout here."""
    server = socket.socket()
    server.bind(("127.0.0.1", 0))
    server.listen(16)
    held: list[socket.socket] = []
    stop = threading.Event()

    def accept():
        server.settimeout(0.2)
        while not stop.is_set():
            try:
                held.append(server.accept()[0])  # keep it open, say nothing
            except OSError:
                pass

    t = threading.Thread(target=accept, daemon=True)
    t.start()
    try:
        monkeypatch.setattr(get_settings(), "redis_url", f"redis://127.0.0.1:{server.getsockname()[1]}/0")
        started = time.monotonic()
        assert _post(client, "198.51.100.2").status_code == 201
        assert time.monotonic() - started < 2.5
    finally:
        stop.set()
        t.join()
        for c in held:
            c.close()
        server.close()


def test_sync_hit_has_timeouts_too(monkeypatch):
    monkeypatch.setattr(get_settings(), "redis_url", "redis://127.0.0.1:1/0")
    started = time.monotonic()
    with pytest.raises(Exception):
        ratelimit.hit("5/minute", "test", "k")
    assert time.monotonic() - started < 2


@pytest.fixture
def real_redis(monkeypatch):
    url = os.environ.get("TEST_REDIS_URL")
    if not url:
        pytest.skip("needs TEST_REDIS_URL (CI's Postgres job)")
    monkeypatch.setattr(get_settings(), "redis_url", url)
    return url


def test_limits_hold_with_real_redis(client, real_redis):
    ip = f"203.0.113.{uuid.uuid4().int % 250 + 1}-{uuid.uuid4().hex[:6]}"  # a fresh budget each run
    codes = [_post(client, ip).status_code for _ in range(6)]
    assert codes[:5] == [201] * 5 and codes[5] == 429


def test_sync_and_async_paths_share_one_budget(client, real_redis):
    """`hit` (sync code) and the middleware (async) count in the same Redis keys."""
    key = "ip:" + uuid.uuid4().hex
    for _ in range(5):
        assert ratelimit.hit("5/hour", "POST:/pilot-requests", key)
    r = _post(client, key.removeprefix("ip:"))
    assert r.status_code == 429
