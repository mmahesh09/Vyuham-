"""A short-lived cache for query results: chart rows and a column's distinct values.

Keys include the data's version (see `dataset_version`), so an upload, a sync, a column-type change or a
new metric version is a different key: nothing has to be invalidated by hand, and a cached result can
never be stale data. In Redis entries expire after TTL_SECONDS; locally an LRU bounds memory.

Redis when CACHE_REDIS_URL or REDIS_URL is set (shared by every API process), otherwise a small in-process LRU. A cache
failure is logged and treated as a miss: it never breaks the request. After a Redis failure the in-process
LRU stands in for SKIP_AFTER_FAILURE seconds, so a down Redis doesn't add a timeout to every chart.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

from app.config import get_settings
from app.telemetry import count

log = logging.getLogger("app.cache")

TTL_SECONDS = 600
MAX_LOCAL_ENTRIES = 256
MAX_CACHED_ROWS = 2_000  # bigger results (data grids, exports) aren't worth the memory
PREFIX = "vyuham:qc:"
SKIP_AFTER_FAILURE = 30.0  # seconds to use the in-process cache after Redis fails

_local: OrderedDict[str, str] = OrderedDict()  # JSON text, like Redis: every hit is a fresh copy
_lock = threading.Lock()
_redis = None
_redis_failed = False
_redis_down_until = 0.0


def _client():
    global _redis, _redis_failed
    s = get_settings()
    url = s.cache_redis_url or s.redis_url
    if not url or _redis_failed or time.monotonic() < _redis_down_until:
        return None
    if _redis is None:
        try:
            import redis

            _redis = redis.Redis.from_url(url, socket_timeout=0.5, socket_connect_timeout=0.5)
        except Exception:  # bad URL, driver missing: use the local cache for this process
            log.warning("query cache: Redis unavailable, using the in-process cache")
            _redis_failed = True
            return None
    return _redis


def _redis_trouble(op: str, e: Exception) -> None:
    global _redis_down_until
    _redis_down_until = time.monotonic() + SKIP_AFTER_FAILURE
    count("vyuham.cache.redis_errors", op=op)
    log.warning("query cache %s failed (%s); using the in-process cache for %.0f s", op, type(e).__name__, SKIP_AFTER_FAILURE)


def key(*parts: Any) -> str:
    raw = json.dumps(parts, sort_keys=True, default=str, separators=(",", ":"))
    return PREFIX + hashlib.sha256(raw.encode()).hexdigest()


def dataset_version(dataset: Any, parquet_path: str) -> list:
    """What a dataset's query results depend on: the file's identity and the column definitions
    (types and calculated columns live in `columns`, not in the file)."""
    try:
        st = os.stat(parquet_path)
        stamp = [st.st_mtime_ns, st.st_size]
    except OSError:
        stamp = [None, None]
    cols = hashlib.sha256(json.dumps(dataset.columns, sort_keys=True, default=str).encode()).hexdigest()[:16]
    return [dataset.id, *stamp, cols]


def _get(k: str) -> Any | None:
    r = _client()
    if r is not None:
        try:
            raw = r.get(k)
        except Exception as e:  # Redis down or slow: a miss, never an error
            _redis_trouble("read", e)
            return None
    else:
        with _lock:
            raw = _local.get(k)
            if raw is not None:
                _local.move_to_end(k)
    return None if raw is None else json.loads(raw)


def _set(k: str, value: Any) -> None:
    # Stored with when it was computed, so a page can say how fresh a cached result is.
    raw = json.dumps({"t": time.time(), "v": value}, default=str, separators=(",", ":"))
    r = _client()
    if r is not None:
        try:
            r.set(k, raw, ex=TTL_SECONDS)
        except Exception as e:
            _redis_trouble("write", e)
        return
    with _lock:
        _local[k] = raw
        _local.move_to_end(k)
        while len(_local) > MAX_LOCAL_ENTRIES:
            _local.popitem(last=False)


def _unwrap(hit: Any) -> tuple[Any, float | None]:
    if isinstance(hit, dict) and set(hit) == {"t", "v"}:
        return hit["v"], hit["t"]
    return hit, None  # written before entries carried a time


def cached_at(k: str, compute: Callable[[], list], kind: str) -> tuple[list, float | None]:
    """(value, when it was computed if it came from the cache, else None). Computes and keeps it on a miss
    (when it's small enough)."""
    hit = _get(k)
    if hit is not None:
        count("vyuham.cache", kind=kind, outcome="hit")
        return _unwrap(hit)
    count("vyuham.cache", kind=kind, outcome="miss")
    value = compute()
    if len(value) <= MAX_CACHED_ROWS:
        _set(k, value)
    return value, None


def cached(k: str, compute: Callable[[], list], kind: str) -> list:
    """The cached value for `k`, or compute it and keep it (when it's small enough)."""
    return cached_at(k, compute, kind)[0]


def clear() -> None:
    """Empty the in-process cache and forget Redis failures (tests)."""
    global _redis_down_until
    _redis_down_until = 0.0
    with _lock:
        _local.clear()
