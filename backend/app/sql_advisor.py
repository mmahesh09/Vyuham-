"""SQL performance advisor: findings from the query itself, DuckDB's plan, and the workspace's own run history.

Each finding says what the issue is, why it matters, how to fix it and, where a rewrite is mechanical, the SQL.
Nothing here claims a speed-up: `compare()` runs the original and a rewrite on the current data and reports
measured times, and checks they return the same rows.

What isn't advised, on purpose:
- Indexes. Queries run in DuckDB over Parquet files, which have no indexes; DuckDB skips row groups using the
  min/max statistics Parquet keeps, which is why filters on plain columns (not wrapped in functions) matter.
- Join order. DuckDB's optimizer reorders joins itself from cardinality estimates; we only flag joins its plan
  shows as cross products or nested loops.
"""

from __future__ import annotations

import json
import re
import statistics

from dataclasses import asdict, dataclass, field
from typing import Any

import duckdb
import sqlglot
from sqlglot import exp
from sqlglot.errors import SqlglotError
from sqlglot.tokens import TokenType

from app.query import QueryError, duckdb_message, quote, validate_select

LARGE_ROWS = 1_000_000  # "large" for full-scan and distinct-count findings: evidence, not a guess
REPEAT_RUNS = 5  # the same query this many times in REPEAT_DAYS suggests materialising it
REPEAT_DAYS = 7
COMPARE_RUNS = 3
MAX_JOINS = 6
MAX_SUBQUERY_DEPTH = 3


@dataclass
class Finding:
    rule: str
    severity: str  # high | medium | low | info
    title: str
    issue: str
    impact: str
    fix: str
    proposed_sql: str | None = None
    evidence: dict = field(default_factory=dict)


def _parse(sql: str) -> exp.Expression:
    validate_select(sql)
    try:
        return sqlglot.parse_one(sql, read="duckdb")
    except (SqlglotError, RecursionError) as e:
        raise QueryError("The advisor couldn't read this query.") from e


def _tables(tree: exp.Expression) -> list[str]:
    return [t.name for t in tree.find_all(exp.Table) if t.name]


def _depth(node: exp.Expression) -> int:
    d, cur = 0, node.parent
    while cur is not None:
        if isinstance(cur, exp.Subquery):
            d += 1
        cur = cur.parent
    return d


def plan_tree(con: duckdb.DuckDBPyConnection, sql: str, params: list | None = None) -> list[dict]:
    """DuckDB's physical plan as a tree: [{name, extra_info, children}]."""
    validate_select(sql)
    try:
        rows = con.execute(f"EXPLAIN (FORMAT JSON) {sql}", params or []).fetchall()
    except duckdb.Error as e:
        raise QueryError(f"The query failed: {duckdb_message(e)}") from e
    return json.loads(rows[0][-1]) if rows else []


def _walk(nodes: list[dict]):
    for n in nodes or []:
        yield n
        yield from _walk(n.get("children") or [])


def _estimate(n: dict) -> int | None:
    v = (n.get("extra_info") or {}).get("Estimated Cardinality")
    try:
        return int(str(v).replace(",", "")) if v is not None else None
    except ValueError:
        return None


def analyze(sql: str, con: duckdb.DuckDBPyConnection, params: list | None, tables: dict[str, dict], history: dict | None = None) -> dict:
    """Findings for one SELECT. `tables`: {table name: {"rows", "bytes", "columns"}} for the datasets it can read;
    `history`: {"runs", "avg_ms"} for this query's fingerprint over the last REPEAT_DAYS days."""
    tree = _parse(sql)
    findings: list[Finding] = []
    read = [t for t in _tables(tree) if t in tables]

    # SELECT * where the tables are known: list the columns instead.
    for sel in tree.find_all(exp.Select):
        if any(isinstance(e, exp.Star) for e in sel.expressions):
            source = sel.args.get("from_") or sel.args.get("from")  # sqlglot 30 calls it from_
            name = source.this.name if source is not None and isinstance(source.this, exp.Table) else None
            info = tables.get(name or "")
            proposed = None
            if info and _depth(sel) == 0 and len(sel.args.get("joins") or []) == 0:
                cols = [exp.column(c, quoted=True) for c in info["columns"]]
                proposed = sel.copy().select(*cols, append=False).sql(dialect="duckdb", pretty=True)
            findings.append(Finding(
                "select_star", "medium" if info and len(info["columns"]) > 8 else "low", "SELECT * reads every column",
                "The query asks for every column" + (f" of {name} ({len(info['columns'])} columns)" if info else "") + ".",
                "Datasets are stored by column (Parquet), so each extra column is more data read, held in memory and sent to the browser.",
                "List only the columns you use." + (" The rewrite below lists them all; delete the ones you don't need." if proposed else ""),
                proposed, {"table": name, "columns": len(info["columns"]) if info else None},
            ))
            break

    # The same subquery more than once: compute it once in a CTE.
    seen: dict[str, int] = {}
    for sub in tree.find_all(exp.Subquery):
        key = sub.this.sql(dialect="duckdb")
        seen[key] = seen.get(key, 0) + 1
    for key, n in seen.items():
        if n > 1:
            body = sqlglot.parse_one(key, read="duckdb")
            proposed = None
            try:
                rewritten = tree.copy()
                for s in list(rewritten.find_all(exp.Subquery)):
                    if s.this.sql(dialect="duckdb") == key:
                        s.replace(exp.Table(this=exp.to_identifier("repeated")).as_(s.alias or "repeated") if s.alias else exp.Table(this=exp.to_identifier("repeated")))
                proposed = rewritten.with_("repeated", as_=body).sql(dialect="duckdb", pretty=True)
            except (SqlglotError, AttributeError):
                proposed = None
            findings.append(Finding(
                "repeated_subquery", "medium", f"The same subquery appears {n} times",
                "An identical subquery is written more than once.", "It can be computed once and reused, and the query is easier to change in one place.",
                "Move it into a WITH (CTE) and refer to it by name.", proposed, {"times": n},
            ))
            break

    # ORDER BY inside a subquery or CTE without LIMIT: the order is thrown away.
    for order in tree.find_all(exp.Order):
        sel = order.parent
        if isinstance(sel, exp.Select) and (_depth(sel) > 0 or isinstance(sel.parent, exp.CTE)) and not sel.args.get("limit"):
            findings.append(Finding(
                "inner_order_by", "low", "Sorting inside a subquery",
                "A subquery or CTE sorts its rows but doesn't limit them.",
                "SQL doesn't keep that order for the outer query, so the sort is work for nothing.",
                "Remove the inner ORDER BY and sort once at the end, if at all.",
            ))
            break

    # Functions around columns in WHERE: the row-group statistics can't be used.
    where = tree.find(exp.Where)
    if where is not None:
        for fn in where.find_all(exp.Func):
            col = fn.find(exp.Column)
            parent = fn.parent
            if col is None or not isinstance(parent, (exp.EQ, exp.GT, exp.GTE, exp.LT, exp.LTE, exp.Like, exp.ILike)):
                continue
            name = (fn.sql_name() if not isinstance(fn, exp.Anonymous) else fn.name).upper()
            proposed = None
            if name == "YEAR" and isinstance(parent, exp.EQ):
                lit = parent.expression if parent.this is fn else parent.this
                if isinstance(lit, exp.Literal) and str(lit.this).isdigit():
                    y = int(lit.this)
                    rewritten = tree.copy()
                    target = next(p for p in rewritten.find_all(type(parent)) if p.sql() == parent.sql())
                    target.replace(sqlglot.parse_one(
                        f"{col.sql(dialect='duckdb')} >= DATE '{y}-01-01' AND {col.sql(dialect='duckdb')} < DATE '{y + 1}-01-01'", read="duckdb"))
                    proposed = rewritten.sql(dialect="duckdb", pretty=True)
            findings.append(Finding(
                "function_on_filter_column", "medium", f"{name}() around a filtered column",
                f"The filter applies {name}() to {col.sql()} before comparing.",
                "DuckDB skips whole row groups using each column's min/max, but only for plain column comparisons; wrapped in a function, every row is read.",
                "Compare the column itself, for example a date range instead of YEAR(date) = 2026." if name == "YEAR" else "Compare the column itself where you can.",
                proposed, {"function": name, "column": col.sql()},
            ))
            break
        for like in where.find_all(exp.Like, exp.ILike):
            pattern = like.expression
            if isinstance(pattern, exp.Literal) and str(pattern.this).startswith("%"):
                findings.append(Finding(
                    "leading_wildcard", "info", "LIKE starting with %",
                    f"The pattern {pattern.sql()} starts with a wildcard.", "Every value has to be checked; there's no shortcut.",
                    "Fine for small tables. For large ones, filter on another column first.",
                ))
                break

    # Joins without a condition, and comma joins. sqlglot reads a JOIN with a forgotten ON as a CROSS JOIN, so
    # only as many of those as the query spells out are deliberate.
    spelled_out = sum(t.token_type == TokenType.CROSS for t in sqlglot.tokenize(sql, read="duckdb"))
    for join in tree.find_all(exp.Join):
        if join.args.get("on") or join.args.get("using"):
            continue
        if (join.args.get("kind") or "").upper() == "CROSS" and spelled_out:
            spelled_out -= 1
        else:
            findings.append(Finding(
                "missing_join_condition", "high", "A join without a condition",
                "A table is joined without ON or USING.", "Every row is matched with every row of the other table: rows multiply and the query slows sharply.",
                "Add the join condition, for example ON orders.customer_id = customers.id.",
            ))
            break

    # UNION (de-duplicating) where UNION ALL may be enough.
    for union in tree.find_all(exp.Union):
        if union.args.get("distinct"):
            proposed = tree.copy()
            for u in proposed.find_all(exp.Union):
                u.set("distinct", False)
            findings.append(Finding(
                "union_distinct", "low", "UNION removes duplicates",
                "UNION compares every row from both sides to drop duplicates.", "That costs a sort or hash of all rows.",
                "If the two sides can't overlap, or duplicates are fine, use UNION ALL.", proposed.sql(dialect="duckdb", pretty=True),
            ))
            break

    # Exact distinct counts over large tables.
    if any(tables[t]["rows"] >= LARGE_ROWS for t in read):
        for agg in tree.find_all(exp.Count):
            if isinstance(agg.this, exp.Distinct):
                findings.append(Finding(
                    "exact_count_distinct", "low", "Exact COUNT(DISTINCT …) on a large table",
                    "Counting distinct values exactly keeps every value in memory.",
                    f"On tables over {LARGE_ROWS:,} rows that is memory-heavy.",
                    "If an estimate is enough (dashboards, trends), approx_count_distinct() is much lighter; it is approximate, so don't use it for billing or reconciliation.",
                    evidence={"tables": [t for t in read if tables[t]["rows"] >= LARGE_ROWS]},
                ))
                break

    # Complexity.
    joins = len(list(tree.find_all(exp.Join)))
    depth = max((_depth(s) for s in tree.find_all(exp.Select)), default=0)
    if joins > MAX_JOINS or depth > MAX_SUBQUERY_DEPTH:
        findings.append(Finding(
            "complexity", "info", "A complex query",
            f"{joins} joins and subqueries nested {depth} deep.", "Hard to read and to check, and every run repeats all of it.",
            "Build the stable parts as a derived dataset or dynamic table and query that.", evidence={"joins": joins, "depth": depth},
        ))

    # The plan: cross products and nested loops, and full scans of large tables without a filter.
    plan_error = None
    try:
        plan = plan_tree(con, sql, params)
    except QueryError as e:  # findings from the SQL itself still stand; say why the plan is missing
        plan, plan_error = [], str(e)
    for n in _walk(plan):
        if n.get("name") in ("CROSS_PRODUCT", "NESTED_LOOP_JOIN", "BLOCKWISE_NL_JOIN"):
            findings.append(Finding(
                "plan_nested_loop", "high", f"The plan uses a {n['name'].replace('_', ' ').lower()}",
                "DuckDB couldn't use a hash join here, usually because the join has no equality condition.",
                "Every row is compared with every row of the other side.", "Join on equal keys (a = b) where you can.",
                evidence={"operator": n["name"], "estimated_rows": _estimate(n)},
            ))
            break
    if where is None:
        big = [t for t in read if tables[t]["rows"] >= LARGE_ROWS]
        if big:
            findings.append(Finding(
                "full_scan", "info", "Reads a large table without a filter",
                f"No WHERE clause, and {', '.join(big)} has over {LARGE_ROWS:,} rows.", "Every row is read on every run.",
                "Filter to the rows you need, or pre-aggregate the table as a derived dataset.",
                evidence={t: tables[t]["rows"] for t in big},
            ))

    # History: the same query run again and again.
    if history and history.get("runs", 0) >= REPEAT_RUNS:
        findings.append(Finding(
            "materialize", "medium", f"Run {history['runs']} times in the last {REPEAT_DAYS} days",
            "This exact query (by fingerprint) keeps being run.", f"Each run repeats the work (about {round(history.get('avg_ms') or 0):,} ms on average).",
            "Save it as a dynamic table that refreshes on a schedule, and query that instead.", evidence=history,
        ))
        if any(tables[t]["bytes"] >= 100 * 1024 * 1024 for t in read) and tree.find(exp.Group):
            findings.append(Finding(
                "pre_aggregate", "low", "Pre-aggregate a large, repeatedly grouped table",
                "A large dataset is grouped the same way on every run.",
                "Vyuham stores each dataset as one Parquet file (no partitions), so each run reads it in full.",
                "Make a derived dataset grouped by the columns you filter on (for example by month), and query that.",
                evidence={t: tables[t]["bytes"] for t in read},
            ))

    order = {"high": 0, "medium": 1, "low": 2, "info": 3}
    findings.sort(key=lambda f: order[f.severity])
    return {
        "findings": [asdict(f) for f in findings], "plan": plan, "plan_error": plan_error,
        "not_checked": ["Indexes: DuckDB over Parquet has none; it skips row groups using column statistics instead.",
                        "Join order: DuckDB's optimizer reorders joins itself."],
    }


def _measure(con: duckdb.DuckDBPyConnection, sql: str, params: list | None) -> float:
    rows = con.execute(f"EXPLAIN ANALYZE {sql}", params or []).fetchall()
    m = re.search(r"Total Time: ([0-9.]+)s", rows[0][-1] if rows else "")
    return float(m.group(1)) * 1000 if m else float("nan")


def compare(con: duckdb.DuckDBPyConnection, original: str, improved: str, params: list | None = None, runs: int = COMPARE_RUNS) -> dict:
    """Run both queries `runs` times each, alternating, on the current data; report median times and whether
    they return the same rows (as multisets). Read-only: both pass the same check as every query."""
    for q in (original, improved):
        validate_select(q)
    try:
        times: dict[str, list[float]] = {"original": [], "improved": []}
        for _ in range(runs):
            times["original"].append(_measure(con, original, params))
            times["improved"].append(_measure(con, improved, params))
        a, b = f"({original})", f"({improved})"
        diff = con.execute(f"SELECT (SELECT COUNT(*) FROM (SELECT * FROM {a} EXCEPT ALL SELECT * FROM {b})) + "  # nosec B608 - both validated read-only SELECTs
                           f"(SELECT COUNT(*) FROM (SELECT * FROM {b} EXCEPT ALL SELECT * FROM {a}))", (params or []) * 4).fetchone()[0]
        same_rows: bool | None = diff == 0
    except duckdb.Error as e:
        msg = duckdb_message(e)
        if "EXCEPT" in msg.upper() or "column" in msg.lower():
            same_rows = None  # different shapes: can't compare row for row
        else:
            raise QueryError(f"The comparison failed: {msg}") from e
    med = {k: round(statistics.median(v), 2) for k, v in times.items() if v}
    return {
        "runs": runs, "median_ms": med, "all_ms": {k: [round(x, 2) for x in v] for k, v in times.items()},
        "same_rows": same_rows,
        "note": f"Measured on the current data, {runs} runs each, alternating; times vary with load. "
                + ("Both return the same rows." if same_rows else "They return different rows." if same_rows is False else "Their columns differ, so the rows weren't compared."),
    }


def table_stats(datasets) -> dict[str, dict[str, Any]]:
    """{table name: rows, bytes, columns} for the datasets a query can read."""
    from app.query import table_names

    names = table_names(datasets)
    return {names[d.id]: {"rows": d.row_count or 0, "bytes": d.file_size or 0, "columns": [c["name"] for c in d.columns or []]} for d in datasets if d.id in names}


def history_for(db, workspace_id: str, sql: str) -> dict:
    """How often this query (by fingerprint) ran in the workspace recently, and how long it took."""
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import func, select

    from app.audit import fingerprint
    from app.models import QueryExecution

    fp = fingerprint(sql)
    since = datetime.now(timezone.utc) - timedelta(days=REPEAT_DAYS)
    n, avg = db.execute(select(func.count(), func.avg(QueryExecution.duration_ms)).where(
        QueryExecution.workspace_id == workspace_id, QueryExecution.fingerprint == fp, QueryExecution.created_at >= since)).one()
    return {"runs": int(n or 0), "avg_ms": float(avg or 0), "days": REPEAT_DAYS}


