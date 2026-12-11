"""DuckDB, the primary engine. Sessions come from app/query.py `connect()` (sandboxed, masked views)."""

from __future__ import annotations

import threading
from typing import Any

import duckdb

from app.engines.base import Kind, QueryError
from app.telemetry import span, timed

NAME = "duckdb"


def classify(exc: BaseException) -> Kind:
    """Why a DuckDB run failed, for the router. Unknown errors count as the user's (bad SQL), never as faults."""
    if isinstance(exc, QueryError):
        return exc.kind
    if isinstance(exc, (duckdb.InternalException, duckdb.FatalException)):
        return "fault"
    return "user"


def execute(con: duckdb.DuckDBPyConnection, sql: str, params: list[Any], op: str, *, max_rows: int, timeout: float) -> tuple[list[str], list[tuple]]:
    """Execute with a wall-clock timeout.

    Traced as `vyuham.query` with the kind of query (`op`), row count and outcome only: the SQL text
    and its parameters are customer data and are never put on the span.
    """
    with span("vyuham.query", **{"vyuham.query.op": op, "db.system": "duckdb", "vyuham.engine": NAME}) as s, timed("vyuham.query.duration", op=op) as m:
        timer = threading.Timer(timeout, con.interrupt)
        timer.start()
        try:
            cur = con.execute(sql, params)
            names = [d[0] for d in cur.description]
            rows = cur.fetchmany(max_rows)
            s.set_attribute("vyuham.query.rows", len(rows))
            s.set_attribute("vyuham.query.truncated", len(rows) >= max_rows)
            m["outcome"] = "ok"
            return names, rows
        except duckdb.InterruptException as e:
            m["outcome"] = "timeout"
            raise QueryError("That query took too long. Try a shorter date range or fewer groups.", kind="timeout") from e
        except duckdb.OutOfMemoryException as e:
            m["outcome"] = "memory"
            raise QueryError("That query needs too much memory. Try fewer groups or a filter.", kind="memory") from e
        except Exception:
            m["outcome"] = "error"
            raise
        finally:
            timer.cancel()
