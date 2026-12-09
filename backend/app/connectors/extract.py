"""Read a whole table, or the result of one SELECT, from a customer's database into a DataFrame.

A custom query is parsed, checked and then regenerated, and the regenerated SQL is what runs. Comments
never reach the database, so nothing can hide from the check in syntax only the server understands
(MySQL's `/*! ... */`, or `--x`, which MySQL reads as two minus signs).

The checks are a second layer. The read-only transaction stops writes, and a read-only database user
remains the recommended setup; functions the customer defined themselves can't be judged from here.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable, Iterator
from contextvars import ContextVar
from typing import Any

import pandas as pd
import sqlglot
from sqlalchemy import bindparam, column, func, select, text
from sqlglot import exp
from sqlglot.errors import SqlglotError

from app.connectors.base import ConnectorError, ConnSpec, QueryProblem, session
from app.connectors.introspect import SYSTEM_SCHEMAS, find_on, table_ref

CHUNK = 50_000
MAX_QUERY_CHARS = 20_000
READ_DEADLINE_SECONDS = 240  # inside the worker's 300-second job limit, so a slow read fails cleanly
# Anything that writes, changes the schema, locks rows, runs procedures or touches session state.
FORBIDDEN = (
    exp.Insert, exp.Update, exp.Delete, exp.Merge, exp.Create, exp.Drop, exp.Alter, exp.Command,
    exp.Into, exp.Lock, exp.Grant, exp.TruncateTable, exp.Transaction, exp.Commit, exp.Rollback, exp.Set,
    exp.Hint, exp.Parameter, exp.SessionParameter, exp.Placeholder,
)
# Functions that wait, lock, touch files or the network, end other sessions, change settings, or run SQL from text.
BLOCKED_FUNCTIONS = {
    "set_config", "current_setting", "nextval", "setval", "ts_stat", "ts_rewrite", "loread", "lowrite",
    "sleep", "benchmark", "get_lock", "release_lock", "release_all_locks", "is_free_lock", "is_used_lock",
    "load_file", "master_pos_wait", "source_pos_wait", "wait_for_executed_gtid_set",
    "wait_until_sql_thread_after_gtids", "sys_exec", "sys_eval", "sys_get", "sys_set",
}
BLOCKED_PREFIXES = (
    "pg_", "dblink", "lo_", "binary_upgrade_", "crosstab", "query_to_xml", "table_to_xml", "schema_to_xml",
    "database_to_xml", "cursor_to_xml",
)
ALLOWED_PG_FUNCTIONS = {"pg_typeof", "pg_size_pretty", "pg_column_size"}
EXECUTABLE_COMMENT = re.compile(r"/\*M?!")
NOT_READ_ONLY = "Only SELECT queries can be synced. This one writes or locks data."
# Called with the number of rows read so far after every batch, by whoever runs the read (app/incremental.py):
# it records progress and raises to cancel. A context variable, so `extract` keeps its signature.
BATCH_HOOK: ContextVar[Callable[[int], None] | None] = ContextVar("vyuham_batch_hook", default=None)


def _function_name(node: exp.Func) -> str:
    return (node.name if isinstance(node, exp.Anonymous) else node.sql_name()).lower()


def _check(root: exp.Expression, connector) -> None:
    if not isinstance(root, exp.Query):
        raise QueryProblem("Only SELECT queries can be synced.")
    for node in root.walk():
        if isinstance(node, FORBIDDEN):
            raise QueryProblem(NOT_READ_ONLY)
        if isinstance(node, exp.Func):
            name = _function_name(node)
            blocked = name in BLOCKED_FUNCTIONS or name in connector.blocked_functions or name.startswith(BLOCKED_PREFIXES + connector.blocked_prefixes)
            if name not in ALLOWED_PG_FUNCTIONS and blocked:
                raise QueryProblem(f"The function {name} isn't allowed in a synced query.")
        elif isinstance(node, exp.Table):
            parts = {node.db.lower(), node.catalog.lower()}
            if parts & (SYSTEM_SCHEMAS | connector.blocked_schemas) or any(p.startswith("pg_") for p in parts) or node.name.lower().startswith("pg_"):
                raise QueryProblem("Synced queries can't read the database's system tables.")


def _parse(sql: str, dialect: str) -> exp.Expression:
    try:
        statements = [s for s in sqlglot.parse(sql, read=dialect) if s is not None]
    except (SqlglotError, RecursionError) as e:
        raise QueryProblem("We couldn't read this query. Check the SQL.") from e
    if len(statements) != 1:
        raise QueryProblem("Use a single SELECT statement.")
    return statements[0]


def validate_query(sql: str, kind: str) -> str:
    """The SQL to run for this query if it is exactly one safe SELECT; otherwise a ConnectorError."""
    sql = (sql or "").strip().rstrip(";").strip()
    if not sql:
        raise QueryProblem("Write a SELECT query.")
    if len(sql) > MAX_QUERY_CHARS:
        raise QueryProblem("This query is too long.")
    if EXECUTABLE_COMMENT.search(sql):
        raise QueryProblem("Remove the /*! ... */ comment from this query.")
    from app.connectors import registry

    connector = registry.get(kind)
    dialect = connector.dialect
    root = _parse(sql, dialect)
    _check(root, connector)
    connector.check_query(root)
    canonical = root.sql(dialect=dialect, comments=False)
    _check(_parse(canonical, dialect), connector)  # what runs must pass the same checks
    return canonical


def _read_frames(result, max_rows: int) -> pd.DataFrame:
    columns = list(result.keys())
    deadline = time.monotonic() + READ_DEADLINE_SECONDS
    chunks: list[pd.DataFrame] = []
    total = 0
    while rows := result.fetchmany(CHUNK):
        chunks.append(pd.DataFrame.from_records([tuple(r) for r in rows], columns=columns, coerce_float=True))
        total += len(rows)
        if (hook := BATCH_HOOK.get()) is not None:
            hook(total)
        if total > max_rows:
            raise QueryProblem(f"This returns more than {max_rows:,} rows, the beta limit. Use a query with a filter or fewer rows.")
        if time.monotonic() > deadline:
            raise QueryProblem(f"Reading this data took longer than {READ_DEADLINE_SECONDS // 60} minutes. Use a query with fewer rows.")
    return pd.concat(chunks, ignore_index=True) if chunks else pd.DataFrame(columns=columns)


def extract(
    spec: ConnSpec, *, table: str | None = None, query: str | None = None, max_rows: int = 1_000_000,
    columns: list[str] | None = None,
) -> pd.DataFrame:
    """All rows of `table` ("schema.table") or of `query`, capped at `max_rows` (more is an error).
    `columns` picks some of the source's columns (all when empty)."""
    if (table is None) == (query is None):
        raise ConnectorError("Pick a table or write a query.")
    limit = int(max_rows) + 1
    if columns:
        return _drain(stream(spec, table=table, query=query, columns=columns, limit=limit), max_rows)
    if table is not None:
        with session(spec) as conn:
            stmt = select(text("*")).select_from(table_ref(find_on(conn, spec, table))).limit(limit)
            with conn.execution_options(stream_results=spec.connector.stream_results).execute(stmt) as result:
                return _read_frames(result, max_rows)

    sql = spec.connector.wrap_query(validate_query(query or "", spec.kind), limit=limit)
    with session(spec) as conn:
        # no_parameters: a % or : in the query is plain text, not a placeholder.
        streaming = conn.execution_options(stream_results=spec.connector.stream_results, no_parameters=True)
        with streaming.exec_driver_sql(sql) as result:
            return _read_frames(result, max_rows)


# ---------- batched reads for incremental syncs ----------


def _drain(batches: Iterator[pd.DataFrame], max_rows: int) -> pd.DataFrame:
    frames, total = [], 0
    for b in batches:
        frames.append(b)
        total += len(b)
        if total > max_rows:
            raise QueryProblem(f"This returns more than {max_rows:,} rows, the beta limit. Use a query with a filter or fewer rows.")
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def _columns(names: list[str] | None):
    return [column(n) for n in names] if names else [text("*")]


def _placeholder(conn) -> str:
    return "?" if conn.dialect.paramstyle == "qmark" else "%s"


def stream(
    spec: ConnSpec, *, table: str | None = None, query: str | None = None, columns: list[str] | None = None,
    cursor: str | None = None, after: Any = None, inclusive: bool = False, limit: int | None = None,
    batch: int = CHUNK, deadline: float | None = None,
) -> Iterator[pd.DataFrame]:
    """Rows in batches of `batch`, so a large read never sits in memory at once.

    With `cursor` and `after`, only rows whose cursor is past `after` (or equal, when `inclusive`), in cursor
    order. Raw values, exactly as the driver returns them; typing happens later, per batch.
    """
    if (table is None) == (query is None):
        raise ConnectorError("Pick a table or write a query.")
    started = time.monotonic()
    budget = READ_DEADLINE_SECONDS if deadline is None else deadline
    with session(spec) as conn:
        if table is not None:
            stmt = select(*_columns(columns)).select_from(table_ref(find_on(conn, spec, table)))
            if cursor is not None and after is not None:
                c = column(cursor)
                stmt = stmt.where(c >= bindparam("after", after) if inclusive else c > bindparam("after", after))
            if cursor is not None:
                stmt = stmt.order_by(column(cursor))
            if limit is not None:
                stmt = stmt.limit(limit)
            result_ctx = conn.execution_options(stream_results=spec.connector.stream_results).execute(stmt)
        else:
            q = spec.connector.quote
            picked = ", ".join(q(c) for c in columns) if columns else "*"
            checked = validate_query(query or "", spec.kind)
            where, order, params = "", q(cursor) if cursor is not None else "", ()
            if cursor is not None and after is not None:
                mark = _placeholder(conn)
                if mark == "%s":
                    checked = checked.replace("%", "%%")  # with parameters, a literal % in the query must be doubled
                where = f"{q(cursor)} {'>=' if inclusive else '>'} {mark}"
                params = (after,)
            sql = spec.connector.wrap_query(checked, columns=picked, where=where, order=order, limit=limit)
            streaming = spec.connector.stream_results
            if params:
                result_ctx = conn.execution_options(stream_results=streaming).exec_driver_sql(sql, params)
            else:  # no_parameters: a % or : in the query is plain text, not a placeholder
                result_ctx = conn.execution_options(stream_results=streaming, no_parameters=True).exec_driver_sql(sql)
        with result_ctx as result:
            names = list(result.keys())
            total = 0
            while rows := result.fetchmany(batch):
                total += len(rows)
                yield pd.DataFrame.from_records([tuple(r) for r in rows], columns=names, coerce_float=True)
                if (hook := BATCH_HOOK.get()) is not None:
                    hook(total)
                if time.monotonic() - started > budget:
                    raise QueryProblem(
                        f"Reading this data took longer than {int(budget // 60)} minutes. "
                        "Sync fewer rows at a time, or use a query with a filter."
                    )


def source_columns(spec: ConnSpec, *, table: str | None = None, query: str | None = None) -> list[str]:
    """The source's column names, in order, without reading any rows."""
    with session(spec) as conn:
        if table is not None:
            stmt = select(text("*")).select_from(table_ref(find_on(conn, spec, table))).limit(0)
            return list(conn.execute(stmt).keys())
        sql = spec.connector.wrap_query(validate_query(query or "", spec.kind), limit=0)
        return list(conn.execution_options(no_parameters=True).exec_driver_sql(sql).keys())


def count_rows(spec: ConnSpec, *, table: str | None = None, query: str | None = None) -> int:
    """Rows at the source now, for reconciliation."""
    with session(spec) as conn:
        if table is not None:
            return int(conn.execute(select(func.count()).select_from(table_ref(find_on(conn, spec, table)))).scalar_one())
        sql = spec.connector.wrap_query(validate_query(query or "", spec.kind), columns="COUNT(*)")
        return int(conn.execution_options(no_parameters=True).exec_driver_sql(sql).scalar_one())
