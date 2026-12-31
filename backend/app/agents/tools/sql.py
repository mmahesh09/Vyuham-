"""One checked, read-only SELECT over Vyuham's copy of the data."""

from __future__ import annotations

import time

from app.agents.tools.base import Context, Tool
from app.ask_agent import ROWS_TO_MODEL, _for_model
from app.audit import log_query
from app.permissions import Perm
from app.query import QueryError, run_sql


def _run_query(ctx: Context, step: dict, purpose: str, sql: str) -> dict:
    step.update(label=purpose[:200], sql=sql)
    con, started = ctx.con, time.perf_counter()
    where = (ctx.db, ctx.member.workspace_id, ctx.member.user_id, "sql", started)
    ref = {"sql": sql, "datasets": ctx.datasets, "ref_kind": "agent"}
    try:
        rows = run_sql(con, sql)
    except QueryError:
        log_query(*where, "error", **ref)
        raise
    log_query(*where, rows=len(rows), **ref)
    step["row_count"] = len(rows)
    return _for_model(rows)


TOOLS = [
    # DATA_WRITE isn't about writing here: it's the same people as SQL Lab.
    Tool("run_query", "sql", f"Run one read-only DuckDB SELECT. You see the first {ROWS_TO_MODEL} rows, so aggregate in SQL. "
         "Quote column names that aren't plain lowercase identifiers with double quotes.", Perm.DATA_WRITE, _run_query, {
             "purpose": {"type": "string", "description": "What this query finds out, in a few plain words."},
             "sql": {"type": "string"}}),
]
