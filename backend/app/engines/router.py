"""The engine router: every analytics query goes through `run`.

DuckDB answers first. If it fails with an engine fault (out of memory, internal error), the same query runs on
DataFusion, over the same masked views (`remember` keeps how each session was built). A mistake in the SQL,
or a timeout, never moves a query: those would fail on every engine or just as slowly. If DataFusion fails
too, the person sees DuckDB's error, which is about their query.

Circuit breakers: after repeated internal errors DuckDB is skipped for a while and DataFusion answers first
(DuckDB still runs if DataFusion can't); after repeated faults DataFusion stops being tried.
"""

from __future__ import annotations

import logging
import threading
import time
import weakref
from contextvars import ContextVar
from typing import Any

from app.config import get_settings
from app.engines import datafusion_engine, duckdb_engine
from app.engines.base import BuildContext
from app.telemetry import count

log = logging.getLogger("app.engines")

FALLBACK_KINDS = {"memory", "fault"}

# session -> how it was built. Weak keys: an entry goes when its connection is garbage-collected.
_CONTEXTS: weakref.WeakKeyDictionary[Any, BuildContext] = weakref.WeakKeyDictionary()
# (engine that answered, engine it took over from or None) for the latest query in this request or job.
_ANSWERED: ContextVar[tuple[str, str | None] | None] = ContextVar("vyuham_engine_answered", default=None)


class Breaker:
    """Open after `threshold` faults within `window` seconds; closed again `cooldown` seconds later."""

    def __init__(self, threshold: int = 3, window: float = 60.0, cooldown: float = 30.0):
        self.threshold, self.window, self.cooldown = threshold, window, cooldown
        self._faults: list[float] = []
        self._open_until = 0.0
        self._lock = threading.Lock()

    def is_open(self) -> bool:
        return time.monotonic() < self._open_until

    def fault(self) -> None:
        now = time.monotonic()
        with self._lock:
            self._faults = [t for t in self._faults if now - t < self.window] + [now]
            if len(self._faults) >= self.threshold:
                self._open_until = now + self.cooldown
                self._faults = []

    def ok(self) -> None:
        with self._lock:
            self._faults = []


BREAKERS = {duckdb_engine.NAME: Breaker(), datafusion_engine.NAME: Breaker()}


def remember(session: Any, ctx: BuildContext) -> None:
    _CONTEXTS[session] = ctx


def context_of(session: Any) -> BuildContext | None:
    return _CONTEXTS.get(session)


def _fallback(ctx: BuildContext, sql: str, params: list[Any], op: str, max_rows: int, timeout: float, reason: str):
    rows = datafusion_engine.execute(ctx, sql, params, op, max_rows=max_rows, timeout=timeout)
    BREAKERS[datafusion_engine.NAME].ok()
    _ANSWERED.set((datafusion_engine.NAME, duckdb_engine.NAME))
    count("vyuham.query.fallback", op=op, reason=reason)
    return rows


def run(session: Any, sql: str, params: list[Any], op: str, *, max_rows: int, timeout: float) -> tuple[list[str], list[tuple]]:
    ctx = _CONTEXTS.get(session)
    usable = ctx is not None and get_settings().engine_fallback and not BREAKERS[datafusion_engine.NAME].is_open()

    if usable and BREAKERS[duckdb_engine.NAME].is_open():
        try:
            return _fallback(ctx, sql, params, op, max_rows, timeout, "duckdb_circuit_open")
        except Exception as e:
            if datafusion_engine.classify(e) == "fault":
                BREAKERS[datafusion_engine.NAME].fault()
            # Fall through: DuckDB still gets its turn.

    _ANSWERED.set((duckdb_engine.NAME, None))
    try:
        result = duckdb_engine.execute(session, sql, params, op, max_rows=max_rows, timeout=timeout)
    except Exception as e:
        kind = duckdb_engine.classify(e)
        if kind == "fault":
            BREAKERS[duckdb_engine.NAME].fault()
        if not usable or kind not in FALLBACK_KINDS:
            raise
        try:
            return _fallback(ctx, sql, params, op, max_rows, timeout, kind)
        except Exception as e2:
            if datafusion_engine.classify(e2) == "fault":
                BREAKERS[datafusion_engine.NAME].fault()
            log.warning("DataFusion couldn't take over from DuckDB (%s): %s", kind, type(e2).__name__)
            raise e
    BREAKERS[duckdb_engine.NAME].ok()
    return result


def peek() -> tuple[str, str | None] | None:
    """Which engine ran the latest query here, without clearing it (for the response)."""
    return _ANSWERED.get()


def answered() -> tuple[str, str | None] | None:
    """Which engine ran the latest query here, and clear it, so the next record can't reuse a stale answer."""
    value = _ANSWERED.get()
    _ANSWERED.set(None)
    return value
