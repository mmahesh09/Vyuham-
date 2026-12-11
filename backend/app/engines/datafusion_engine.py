"""Apache DataFusion, the fallback engine (engines plan, E2).

It never sees more than DuckDB would: it builds its views from the very statements app/query.py `connect()`
ran on DuckDB (masking and hidden columns included), translated by app/engines/datafusion_dialect.py. The
person's SQL runs with DDL, DML and other statements refused, so it can only read those views. Same limits as
DuckDB: 512 MB of memory, no spilling to disk, the same timeout and row cap.
"""

from __future__ import annotations

import re
import time
from datetime import datetime
from typing import Any

import pyarrow as pa

from app.engines.base import BuildContext, Kind, QueryError
from app.telemetry import span, timed

NAME = "datafusion"
MEMORY_BYTES = 512 * 1024 * 1024

_CURRENCY = re.compile(r"^[$€£₹¥]")


def _number(v: Any) -> float | None:
    """vy_num in app/query.py: a number stored as text ("₹1,200", "(200)", "12%"), or null when it isn't one."""
    from app.ingest import NUMBER_RE

    if v is None:
        return None
    s = re.sub(r"\s", "", str(v))
    s = _CURRENCY.sub("", s, count=1)
    s = s[:-1] if s.endswith("%") else s
    if s.startswith("(") and s.endswith(")"):
        s = "-" + s[1:-1]
    if not NUMBER_RE.fullmatch(s) or not re.search(r"[0-9]", s):
        return None
    try:
        return float(s.replace(",", ""))
    except ValueError:
        return None


def _vy_num(values: pa.Array) -> pa.Array:
    return pa.array([_number(v) for v in values.to_pylist()], pa.float64())


def _vy_strptime(values: pa.Array, formats: pa.Array) -> pa.Array:
    """TRY_STRPTIME: the timestamp the text spells in that format, or null."""
    out: list[datetime | None] = []
    for v, fmt in zip(values.to_pylist(), formats.to_pylist()):
        try:
            out.append(datetime.strptime(v, fmt) if v is not None and fmt else None)
        except ValueError:
            out.append(None)
    return pa.array(out, pa.timestamp("us"))


def classify(exc: BaseException) -> Kind:
    if isinstance(exc, QueryError):
        return exc.kind
    text = str(exc)
    if "Resources exhausted" in text:
        return "memory"
    if "Internal error" in text or "panicked" in text:
        return "fault"
    return "user"


def _session(ctx: BuildContext):
    from datafusion import RuntimeEnvBuilder, SessionConfig, SessionContext, udf

    from app.engines.datafusion_dialect import to_datafusion

    runtime = RuntimeEnvBuilder().with_greedy_memory_pool(MEMORY_BYTES).with_disk_manager_disabled()
    df = SessionContext(SessionConfig().with_target_partitions(2), runtime)
    df.register_udf(udf(_vy_num, [pa.string()], pa.float64(), "immutable", name="vy_num"))
    df.register_udf(udf(_vy_strptime, [pa.string(), pa.string()], pa.timestamp("us"), "immutable", name="vy_strptime"))
    for i, path in enumerate(ctx.sources):
        df.register_parquet(f"vy_src_{i}", path)
    for statement in ctx.views:
        for i, path in enumerate(ctx.sources):
            statement = statement.replace("read_parquet('" + path.replace("'", "''") + "')", f"vy_src_{i}")
        df.sql(to_datafusion(statement)).collect()  # our own CREATE VIEW statements, not the person's SQL
    return df


def execute(ctx: BuildContext, sql: str, params: list[Any], op: str, *, max_rows: int, timeout: float) -> tuple[list[str], list[tuple]]:
    """Run one query on a fresh DataFusion session built from `ctx`."""
    from datafusion import SQLOptions

    from app.engines.datafusion_dialect import to_datafusion

    deadline = time.monotonic() + timeout
    with span("vyuham.query", **{"vyuham.query.op": op, "db.system": "datafusion", "vyuham.engine": NAME}) as s, timed("vyuham.query.duration", op=op) as m:
        try:
            df = _session(ctx)
            locked = SQLOptions().with_allow_ddl(False).with_allow_dml(False).with_allow_statements(False)
            frame = df.sql_with_options(to_datafusion(sql), locked, param_values={str(i + 1): v for i, v in enumerate(params)})
            names = [f.name for f in frame.schema()]
            rows: list[tuple] = []
            # Checked between batches: DataFusion can't be interrupted mid-batch; the memory pool bounds the rest.
            for batch in frame.execute_stream():
                if time.monotonic() > deadline:
                    raise QueryError("That query took too long. Try a shorter date range or fewer groups.", kind="timeout")
                table = batch.to_pyarrow()
                rows.extend(zip(*(col.to_pylist() for col in table.columns)))  # by position: names may repeat
                if len(rows) >= max_rows:
                    rows = rows[:max_rows]
                    break
            s.set_attribute("vyuham.query.rows", len(rows))
            m["outcome"] = "ok"
            return names, rows
        except Exception as e:
            m["outcome"] = classify(e)
            raise
