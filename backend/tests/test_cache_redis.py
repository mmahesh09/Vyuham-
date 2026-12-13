"""The query cache with Redis (backend roadmap finding #23, app/cache.py): a down Redis must not slow charts.

Real-Redis tests run when TEST_REDIS_URL is set (CI's Postgres job).
"""

from __future__ import annotations

import os
import time
import uuid

import pytest

from app import cache
from app.config import get_settings


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    monkeypatch.setattr(cache, "_redis", None)  # build the client for this test's URL
    monkeypatch.setattr(cache, "_redis_failed", False)
    cache.clear()
    yield
    cache.clear()


def counter():
    calls = []

    def compute():
        calls.append(1)
        return [{"n": len(calls)}]

    return compute, calls


def test_down_redis_falls_back_to_the_local_cache_without_waiting_again(monkeypatch):
    monkeypatch.setattr(get_settings(), "redis_url", "redis://127.0.0.1:1/0")  # nothing listens there
    compute, calls = counter()
    k = cache.key("t", uuid.uuid4().hex)
    assert cache.cached(k, compute, "test") == [{"n": 1}]
    assert cache._redis_down_until > time.monotonic()
    started = time.monotonic()
    assert cache.cached(k, compute, "test") == [{"n": 1}]  # served from the in-process cache
    assert len(calls) == 1 and time.monotonic() - started < 0.2


def test_redis_is_tried_again_after_the_pause(monkeypatch):
    monkeypatch.setattr(get_settings(), "redis_url", "redis://127.0.0.1:1/0")
    compute, _ = counter()
    cache.cached(cache.key("t", uuid.uuid4().hex), compute, "test")
    assert cache._client() is None  # paused
    monkeypatch.setattr(cache, "_redis_down_until", time.monotonic() - 1)
    assert cache._client() is not None  # pause over: Redis gets another try


def test_cache_through_real_redis(monkeypatch):
    url = os.environ.get("TEST_REDIS_URL")
    if not url:
        pytest.skip("needs TEST_REDIS_URL (CI's Postgres job)")
    monkeypatch.setattr(get_settings(), "redis_url", url)
    compute, calls = counter()
    k = cache.key("t", uuid.uuid4().hex)
    assert cache.cached_at(k, compute, "test") == ([{"n": 1}], None)
    rows, when = cache.cached_at(k, compute, "test")
    assert rows == [{"n": 1}] and when is not None and len(calls) == 1
    assert cache._client().get(k) is not None  # it's in Redis, not only in this process


def test_cache_uses_its_own_redis_when_set(monkeypatch):
    """CACHE_REDIS_URL keeps cached results out of the job queue's Redis (finding #30)."""
    monkeypatch.setattr(get_settings(), "redis_url", "redis://queue.invalid:6379/0")
    monkeypatch.setattr(get_settings(), "cache_redis_url", "redis://cache.invalid:6379/0")
    assert cache._client().connection_pool.connection_kwargs["host"] == "cache.invalid"


def test_cache_falls_back_to_the_main_redis(monkeypatch):
    monkeypatch.setattr(get_settings(), "redis_url", "redis://queue.invalid:6379/0")
    monkeypatch.setattr(get_settings(), "cache_redis_url", "")
    assert cache._client().connection_pool.connection_kwargs["host"] == "queue.invalid"
