"""The engine router: every analytics query goes through `run`.

Today there is one engine, DuckDB, so `run` only executes and records which engine answered. The router
also remembers how each session was built (`remember`), so the DataFusion fallback (engines plan, E2) can
build the same masked views when DuckDB fails with an engine fault.
"""

from __future__ import annotations

import weakref
from contextvars import ContextVar
from typing import Any

from app.engines import duckdb_engine
from app.engines.base import BuildContext

# session -> how it was built. Weak keys: an entry goes when its connection is garbage-collected.
_CONTEXTS: weakref.WeakKeyDictionary[Any, BuildContext] = weakref.WeakKeyDictionary()
# (engine that answered, engine it took over from or None) for the latest query in this request or job.
_ANSWERED: ContextVar[tuple[str, str | None] | None] = ContextVar("vyuham_engine_answered", default=None)


def remember(session: Any, ctx: BuildContext) -> None:
    _CONTEXTS[session] = ctx


def context_of(session: Any) -> BuildContext | None:
    return _CONTEXTS.get(session)


def run(session: Any, sql: str, params: list[Any], op: str, *, max_rows: int, timeout: float) -> tuple[list[str], list[tuple]]:
    _ANSWERED.set((duckdb_engine.NAME, None))
    return duckdb_engine.execute(session, sql, params, op, max_rows=max_rows, timeout=timeout)


def answered() -> tuple[str, str | None] | None:
    """Which engine ran the latest query here, and clear it, so the next record can't reuse a stale answer."""
    value = _ANSWERED.get()
    _ANSWERED.set(None)
    return value
