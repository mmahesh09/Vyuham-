"""Data quality checks: rules on a dataset, run in DuckDB, with a sample of the rows that fail.

Rule kinds (params in brackets):
  not_null         the column has no blanks
  unique           no value appears twice (blanks ignored)
  accepted_values  every value is one of [values]
  range            numbers stay within [min] and/or [max]
  regex            every value matches [pattern]
  freshness        the newest date is at most [max_age_days] old
  row_count        the table has between [min] and [max] rows
  sql              a SELECT that returns the bad rows; passes when it returns none
  type_valid       every value reads as [type]: number, integer, date, timestamp, boolean or email
  references       every value exists in another dataset's column [dataset_id, column] (referential integrity)
  duplicate_rows   no row repeats another on [columns] (all columns when empty)
  distribution     the column's distribution stays close to its baseline: PSI at most [max_psi] (default 0.2)
  anomaly          the newest value of a measure stays in the range learned from its own history [measure,
                   date_column, sensitivity]. measure "rows": the table's row count at each quality run;
                   "count" / "sum" / "average": a daily total over [date_column] (sum and average of the
                   rule's number column), the newest complete day against the days before (forecast.check_latest)

A rule with severity "error" fails the run; "warn" only flags it. A *blocking* rule that fails also stops
pipelines, derived datasets and dynamic tables that read this dataset, until the checks pass again.

Quality score (SCORE_DOC): 100 x the weight of rules that passed / the weight of rules that ran, with
error rules weighing 3 and warnings 1. Rules that couldn't run are left out of both and listed. A column's
score uses only the rules on that column. No rules run = no score (never 100 by default).
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal

import duckdb
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.governance import access_of_user
from app.models import Dataset, QualityRule, QualityRun
from app.query import QueryError, _run, connect, quote, records, validate_select, view_name

Kind = Literal["not_null", "unique", "accepted_values", "range", "regex", "freshness", "row_count", "sql",
               "type_valid", "references", "duplicate_rows", "distribution", "anomaly"]
KINDS: tuple[str, ...] = ("not_null", "unique", "accepted_values", "range", "regex", "freshness", "row_count", "sql",
                          "type_valid", "references", "duplicate_rows", "distribution", "anomaly")
NEEDS_COLUMN = {"not_null", "unique", "accepted_values", "range", "regex", "freshness", "type_valid", "references", "distribution"}
TYPE_CHECKS = {"number": "DOUBLE", "integer": "BIGINT", "date": "DATE", "timestamp": "TIMESTAMP", "boolean": "BOOLEAN", "email": None}
EMAIL_PATTERN = r"[^@\s]+@[^@\s]+\.[^@\s]+"
WEIGHT = {"error": 3, "warn": 1}
DEFAULT_MAX_PSI = 0.2
BINS = 10
TOP_CATEGORIES = 20
SCORE_DOC = ("100 × weight of rules that passed ÷ weight of rules that ran (errors weigh 3, warnings 1). "
             "Rules that couldn't run are left out and listed. A column's score uses only its own rules.")
SAMPLE = 5
MAX_RULES = 50
# Anomaly checks: how many standard deviations from the expected value count as unusual, per sensitivity.
SENSITIVITY_Z = {"low": 5.0, "normal": 3.5, "high": 2.5}
ANOMALY_MEASURES = ("rows", "count", "sum", "average")
ANOMALY_DAYS = 90  # daily measures look at this many days before the newest complete one
ANOMALY_KEEP = 60  # points stored with a result, for the chart

LABEL = {
    "not_null": "No blanks",
    "unique": "Unique values",
    "accepted_values": "Allowed values",
    "range": "Within range",
    "regex": "Matches a pattern",
    "freshness": "Fresh data",
    "row_count": "Row count",
    "sql": "Custom SQL check",
    "type_valid": "Valid data type",
    "references": "Exists in another dataset",
    "duplicate_rows": "No duplicate rows",
    "distribution": "Distribution drift",
    "anomaly": "Unusual change",
}

# The rule library: what each check is for, shown in the rule wizard.
LIBRARY = [
    {"kind": "not_null", "group": "Completeness", "column": True, "help": "Required fields such as ids, dates and amounts."},
    {"kind": "unique", "group": "Uniqueness", "column": True, "help": "Keys that must identify one row, such as order or customer ids."},
    {"kind": "duplicate_rows", "group": "Uniqueness", "column": False, "help": "Whole rows (or chosen columns) loaded twice."},
    {"kind": "type_valid", "group": "Validity", "column": True, "help": "Text columns that should hold numbers, dates, yes/no or emails."},
    {"kind": "accepted_values", "group": "Validity", "column": True, "help": "Status or category columns with a fixed list of values."},
    {"kind": "range", "group": "Validity", "column": True, "help": "Numbers that must stay within limits, such as non-negative amounts."},
    {"kind": "regex", "group": "Validity", "column": True, "help": "Codes with a format, such as PIN codes or SKUs."},
    {"kind": "references", "group": "Consistency", "column": True, "help": "Ids that must exist in another dataset, such as customer ids on orders."},
    {"kind": "freshness", "group": "Timeliness", "column": True, "help": "Data that should keep getting new rows, by its newest date."},
    {"kind": "row_count", "group": "Volume", "column": False, "help": "Loads that bring in far fewer (or more) rows than expected."},
    {"kind": "distribution", "group": "Drift", "column": True,
     "help": "Values whose mix shouldn't shift suddenly. Uses PSI against a baseline: under 0.1 is usually stable, 0.1 to 0.25 a moderate shift, over 0.25 a large one."},
    {"kind": "anomaly", "group": "Volume", "column": False,
     "help": "Spikes and drops in the row count or a daily total. Learns the normal range from the data's own history, so there's no limit to set."},
    {"kind": "sql", "group": "Custom", "column": False, "help": "Any rule you can write as a SELECT returning the bad rows."},
]


class RuleIn(BaseModel):
    kind: Kind
    column: str | None = Field(default=None, max_length=255)
    params: dict[str, Any] = Field(default_factory=dict)
    severity: Literal["error", "warn"] = "error"
    enabled: bool = True
    blocking: bool = False

    @model_validator(mode="after")
    def _check(self) -> "RuleIn":
        p = self.params
        if self.kind in NEEDS_COLUMN and not self.column:
            raise ValueError("Pick a column for this check.")
        if self.kind == "accepted_values":
            vals = p.get("values")
            if not isinstance(vals, list) or not vals or len(vals) > 200 or not all(isinstance(v, (str, int, float)) for v in vals):
                raise ValueError("List the allowed values (up to 200).")
            self.params = {"values": [str(v) for v in vals]}
        elif self.kind in ("range", "row_count"):
            lo, hi = p.get("min"), p.get("max")
            for v in (lo, hi):
                if v is not None and not isinstance(v, (int, float)):
                    raise ValueError("Minimum and maximum must be numbers.")
            if lo is None and hi is None:
                raise ValueError("Set a minimum, a maximum or both.")
            if lo is not None and hi is not None and lo > hi:
                raise ValueError("The minimum is above the maximum.")
            self.params = {"min": lo, "max": hi}
        elif self.kind == "regex":
            pattern = p.get("pattern")
            if not isinstance(pattern, str) or not pattern or len(pattern) > 300:
                raise ValueError("Enter a pattern (up to 300 characters).")
            try:
                re.compile(pattern)
            except re.error as e:
                raise ValueError(f"That pattern isn't valid: {e}") from e
            self.params = {"pattern": pattern}
        elif self.kind == "freshness":
            days = p.get("max_age_days")
            if not isinstance(days, (int, float)) or not 0 < days <= 3650:
                raise ValueError("Set how many days old the newest row may be (1 to 3650).")
            self.params = {"max_age_days": days}
        elif self.kind == "sql":
            sql = p.get("sql")
            if not isinstance(sql, str) or not sql.strip() or len(sql) > 5000:
                raise ValueError("Write a SELECT that returns the rows that break the rule.")
            try:
                validate_select(sql)
            except QueryError as e:
                raise ValueError(str(e)) from e
            self.params = {"sql": sql.strip()}
        elif self.kind == "type_valid":
            t = p.get("type")
            if t not in TYPE_CHECKS:
                raise ValueError("Choose the type every value should have: number, integer, date, timestamp, boolean or email.")
            self.params = {"type": t}
        elif self.kind == "references":
            ds_id, col = p.get("dataset_id"), p.get("column")
            if not isinstance(ds_id, str) or not ds_id or not isinstance(col, str) or not col:
                raise ValueError("Choose the dataset and column the values must exist in.")
            self.params = {"dataset_id": ds_id, "column": col}
        elif self.kind == "duplicate_rows":
            cols = p.get("columns") or []
            if not isinstance(cols, list) or len(cols) > 50 or not all(isinstance(c, str) and c for c in cols):
                raise ValueError("List up to 50 columns, or none to compare whole rows.")
            self.params = {"columns": list(dict.fromkeys(cols))}
        elif self.kind == "distribution":
            m = p.get("max_psi", DEFAULT_MAX_PSI)
            if not isinstance(m, (int, float)) or not 0 < m <= 5:
                raise ValueError("The drift limit (PSI) must be between 0 and 5; 0.2 is a common choice.")
            self.params = {"max_psi": float(m)}
        elif self.kind == "anomaly":
            measure, sens, date_col = p.get("measure", "rows"), p.get("sensitivity", "normal"), p.get("date_column")
            if measure not in ANOMALY_MEASURES:
                raise ValueError("Choose what to watch: the row count, or a daily count, sum or average.")
            if sens not in SENSITIVITY_Z:
                raise ValueError("Sensitivity is low, normal or high.")
            if measure in ("sum", "average") and not self.column:
                raise ValueError("Pick the number column to add up or average.")
            if measure != "rows" and (not isinstance(date_col, str) or not date_col):
                raise ValueError("Pick the date column that splits the data into days.")
            if measure not in ("sum", "average"):
                self.column = None
            self.params = {"measure": measure, "sensitivity": sens, **({"date_column": date_col} if measure != "rows" else {})}
            return self
        else:
            self.params = {}
        if self.kind not in NEEDS_COLUMN:
            self.column = None
        return self


def describe(rule: QualityRule | RuleIn) -> str:
    """The rule in plain words, for lists and notifications."""
    p, col = rule.params or {}, rule.column
    match rule.kind:
        case "not_null":
            return f"{col} is never blank"
        case "unique":
            return f"{col} has no duplicates"
        case "accepted_values":
            vals = p.get("values", [])
            shown = ", ".join(vals[:5]) + (f" and {len(vals) - 5} more" if len(vals) > 5 else "")
            return f"{col} is one of {shown}"
        case "range":
            lo, hi = p.get("min"), p.get("max")
            if lo is not None and hi is not None:
                return f"{col} is between {lo:g} and {hi:g}"
            return f"{col} is at least {lo:g}" if lo is not None else f"{col} is at most {hi:g}"
        case "regex":
            return f"{col} matches {p.get('pattern')}"
        case "freshness":
            return f"newest {col} is at most {p.get('max_age_days'):g} days old"
        case "row_count":
            lo, hi = p.get("min"), p.get("max")
            if lo is not None and hi is not None:
                return f"between {lo:,.0f} and {hi:,.0f} rows"
            return f"at least {lo:,.0f} rows" if lo is not None else f"at most {hi:,.0f} rows"
        case "type_valid":
            return f"every {col} is a valid {p.get('type')}"
        case "references":
            return f"every {col} exists in another dataset's {p.get('column')}"
        case "duplicate_rows":
            cols = p.get("columns") or []
            return f"no duplicate rows on {', '.join(cols)}" if cols else "no duplicate rows"
        case "distribution":
            return f"{col} stays close to its baseline (PSI ≤ {p.get('max_psi', DEFAULT_MAX_PSI):g})"
        case "anomaly":
            what = {"rows": "row count", "count": "rows per day", "sum": f"daily total of {col}", "average": f"daily average of {col}"}
            return f"{what.get(p.get('measure', 'rows'), 'row count')} stays in its usual range"
        case _:
            return "custom SQL returns no rows"


def check_columns(rule: RuleIn, ds: Dataset) -> None:
    if rule.kind == "anomaly" and rule.params.get("date_column"):
        d = next((c for c in ds.columns if c["name"] == rule.params["date_column"]), None)
        if d is None or d.get("type") != "date":
            raise ValueError(f'"{rule.params["date_column"]}" isn\'t a date column in {ds.name}.')
    if rule.column is None:
        return
    col = next((c for c in ds.columns if c["name"] == rule.column), None)
    if col is None:
        raise ValueError(f'"{rule.column}" isn\'t a column in {ds.name}.')
    if rule.kind in ("range", "anomaly") and col.get("type") != "number":
        raise ValueError(f'"{rule.column}" isn\'t a number column.')
    if rule.kind == "freshness" and col.get("type") != "date":
        raise ValueError(f'"{rule.column}" isn\'t a date column.')


def check_reference(rule: RuleIn, ds: Dataset, others: list[Dataset]) -> None:
    """A references rule must point at a column of another dataset in the same workspace."""
    if rule.kind == "duplicate_rows":
        for extra in rule.params.get("columns") or []:
            if not any(c["name"] == extra for c in ds.columns):
                raise ValueError(f'"{extra}" isn\'t a column in {ds.name}.')
    if rule.kind != "references":
        return
    target = next((d for d in others if d.id == rule.params["dataset_id"]), None)
    if target is None:
        raise ValueError("The dataset to check against doesn't exist in this workspace.")
    if not any(c["name"] == rule.params["column"] for c in target.columns or []):
        raise ValueError(f'"{rule.params["column"]}" isn\'t a column in {target.name}.')


def _failing(rule: QualityRule, view: str) -> tuple[str, list[Any]] | None:
    """(WHERE clause for the bad rows, params), or None for table-level kinds."""
    c = quote(rule.column) if rule.column else ""
    p = rule.params or {}
    match rule.kind:
        case "not_null":
            return f"{c} IS NULL", []
        case "unique":
            return f"{c} IN (SELECT {c} FROM {view} WHERE {c} IS NOT NULL GROUP BY 1 HAVING COUNT(*) > 1)", []  # nosec B608
        case "accepted_values":
            vals = p.get("values", [])
            return f"{c} IS NOT NULL AND CAST({c} AS VARCHAR) NOT IN ({', '.join('?' for _ in vals)})", list(vals)
        case "range":
            parts, params = [], []
            if p.get("min") is not None:
                parts.append(f"{c} < ?")
                params.append(p["min"])
            if p.get("max") is not None:
                parts.append(f"{c} > ?")
                params.append(p["max"])
            return f"{c} IS NOT NULL AND ({' OR '.join(parts)})", params
        case "regex":
            return f"{c} IS NOT NULL AND NOT regexp_full_match(CAST({c} AS VARCHAR), ?)", [p.get("pattern", "")]
        case "type_valid":
            present = f"{c} IS NOT NULL AND TRIM(CAST({c} AS VARCHAR)) <> ''"
            target = TYPE_CHECKS.get(p.get("type"))
            if target is None:  # email
                return f"{present} AND NOT regexp_full_match(TRIM(CAST({c} AS VARCHAR)), ?)", [EMAIL_PATTERN]
            return f"{present} AND TRY_CAST(TRIM(CAST({c} AS VARCHAR)) AS {target}) IS NULL", []
        case "references":
            ref, ref_col = view_name(p["dataset_id"]), quote(p["column"])
            return (f"{c} IS NOT NULL AND CAST({c} AS VARCHAR) NOT IN "
                    f"(SELECT CAST({ref_col} AS VARCHAR) FROM {ref} WHERE {ref_col} IS NOT NULL)", [])  # nosec B608 - server-built view names, quoted columns
    return None


def _as_date(v: Any) -> date | None:
    if isinstance(v, datetime):
        return v.date()
    return v if isinstance(v, date) else None


def run_rule(con: duckdb.DuckDBPyConnection, rule: QualityRule, ds: Dataset, rows: int, today: date, baseline: dict | None = None,
             history: list[tuple[str, int]] | None = None) -> dict:
    view = view_name(ds.id)
    out: dict[str, Any] = {
        "rule_id": rule.id, "kind": rule.kind, "column": rule.column, "severity": rule.severity, "blocking": bool(getattr(rule, "blocking", False)),
        "description": describe(rule), "status": "pass", "failed": 0, "message": "", "sample": [],
    }
    try:
        if rule.kind == "distribution":
            out.update(_distribution(con, rule, ds, view, baseline, today))
        elif rule.kind == "anomaly":
            out.update(_anomaly(con, rule, view, rows, today, history or []))
        elif rule.kind == "duplicate_rows":
            cols = rule.params.get("columns") or [c["name"] for c in ds.columns]
            keys = ", ".join(quote(x) for x in cols)
            distinct = int(_run(con, f"SELECT COUNT(*) FROM (SELECT DISTINCT {keys} FROM {view})", [], op="quality")[1][0][0])  # nosec B608
            n = rows - distinct
            out["failed"] = n
            if n:
                out["sample"] = records(*_run(con, f"SELECT * FROM {view} WHERE ({keys}) IN (SELECT {keys} FROM {view} GROUP BY ALL HAVING COUNT(*) > 1) LIMIT {SAMPLE}", [], op="quality"))  # nosec B608
            out["message"] = f"{n:,} extra copies of rows already present" if n else "No duplicate rows"
        elif rule.kind == "row_count":
            lo, hi = rule.params.get("min"), rule.params.get("max")
            bad = (lo is not None and rows < lo) or (hi is not None and rows > hi)
            out.update(failed=1 if bad else 0, message=f"{rows:,} rows")
        elif rule.kind == "freshness":
            newest = _as_date(_run(con, f"SELECT MAX({quote(rule.column or '')}) FROM {view}", [], op="quality")[1][0][0])  # nosec B608
            age = (today - newest).days if newest else None
            bad = age is None or age > rule.params.get("max_age_days", 1)
            out.update(failed=1 if bad else 0, message=f"Newest is {newest.isoformat()} ({age} days old)" if newest else "No dates at all")
        elif rule.kind == "sql":
            sql = rule.params.get("sql", "")
            validate_select(sql)
            n = int(_run(con, f"SELECT COUNT(*) FROM ({sql}) AS q", [], op="quality")[1][0][0])  # validated SELECT  # nosec B608
            out["failed"] = n
            if n:
                out["sample"] = records(*_run(con, f"SELECT * FROM ({sql}) AS q LIMIT {SAMPLE}", [], op="quality"))  # nosec B608
        else:
            where, params = _failing(rule, view) or ("FALSE", [])
            n = int(_run(con, f"SELECT COUNT(*) FROM {view} WHERE {where}", list(params), op="quality")[1][0][0])  # nosec B608
            out["failed"] = n
            if n:
                out["sample"] = records(*_run(con, f"SELECT * FROM {view} WHERE {where} LIMIT {SAMPLE}", list(params), op="quality"))  # nosec B608
            out["message"] = f"{n:,} of {rows:,} rows break this rule" if n else "Every row passes"
        if out["failed"]:
            out["status"] = "fail"
    except (QueryError, duckdb.Error) as e:
        out.update(status="error", message=str(e).splitlines()[0][:200])
    return out


def _psi(expected: list[float], actual: list[float]) -> float:
    """Population stability index between two share vectors (a small floor keeps empty bins finite)."""
    import math

    eps = 1e-4
    return sum((max(a, eps) - max(e, eps)) * math.log(max(a, eps) / max(e, eps)) for e, a in zip(expected, actual))


def _distribution(con, rule: QualityRule, ds: Dataset, view: str, baseline: dict | None, today: date) -> dict:
    """Shares per bin (numbers) or per value (others), compared with the baseline the first run recorded."""
    c = quote(rule.column or "")
    numeric = next((x.get("type") for x in ds.columns if x["name"] == rule.column), None) == "number"
    total = int(_run(con, f"SELECT COUNT({c}) FROM {view}", [], op="quality")[1][0][0])  # nosec B608
    if total == 0:
        return {"status": "error", "message": "The column has no values to compare."}
    if numeric:
        edges = (baseline or {}).get("edges")
        if not edges:
            qs = ", ".join(str(i / BINS) for i in range(1, BINS))
            row = _run(con, f"SELECT quantile_cont({c}, [{qs}]) FROM {view} WHERE {c} IS NOT NULL", [], op="quality")[1][0][0]  # nosec B608
            edges = sorted({float(v) for v in row if v is not None})
        case = " ".join(f"WHEN {c} < {float(e)!r} THEN {i}" for i, e in enumerate(edges))
        counts = dict(_run(con, f"SELECT CASE {case} ELSE {len(edges)} END AS b, COUNT(*) FROM {view} WHERE {c} IS NOT NULL GROUP BY 1", [], op="quality")[1])  # nosec B608 - numeric literals
        shares = [counts.get(i, 0) / total for i in range(len(edges) + 1)]
        current = {"kind": "numeric", "edges": edges, "shares": shares}
    else:
        cats = (baseline or {}).get("categories")
        top = _run(con, f"SELECT CAST({c} AS VARCHAR) AS v, COUNT(*) FROM {view} WHERE {c} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT {TOP_CATEGORIES}", [], op="quality")[1]  # nosec B608
        counts = {str(v): n for v, n in top}
        if cats is None:
            cats = list(counts)
        else:  # values outside the top list need their own counts
            missing = [x for x in cats if x not in counts]
            if missing:
                more = _run(con, f"SELECT CAST({c} AS VARCHAR), COUNT(*) FROM {view} WHERE CAST({c} AS VARCHAR) IN ({', '.join('?' for _ in missing)}) GROUP BY 1", list(missing), op="quality")[1]  # nosec B608
                counts.update({str(v): n for v, n in more})
        shares = [counts.get(x, 0) / total for x in cats]
        shares.append(max(0.0, 1 - sum(shares)))  # everything else
        current = {"kind": "categorical", "categories": cats, "shares": shares}
    if not baseline:
        return {"status": "pass", "message": f"Baseline recorded from {total:,} values; later runs compare against it.",
                "baseline": {**current, "recorded": today.isoformat()}}
    psi = round(_psi(baseline["shares"], current["shares"]), 4)
    limit = rule.params.get("max_psi", DEFAULT_MAX_PSI)
    return {
        "status": "fail" if psi > limit else "pass", "failed": 1 if psi > limit else 0, "psi": psi, "baseline": baseline,
        "current": current,
        "message": f"PSI {psi:.3f} against the baseline from {baseline.get('recorded')} (limit {limit:g}). "
                   "Under 0.1 is usually stable, 0.1 to 0.25 a moderate shift, over 0.25 a large one.",
    }


def _daily(con, rule: QualityRule, view: str, today: date) -> list[tuple[str, float]]:
    """The measure per day for the ANOMALY_DAYS days up to the newest complete one (today is left out: it isn't over)."""
    p = rule.params or {}
    d = f"TRY_CAST({quote(p.get('date_column', ''))} AS DATE)"
    agg = {"count": "COUNT(*)", "sum": f"SUM({quote(rule.column or '')})", "average": f"AVG({quote(rule.column or '')})"}[p.get("measure", "count")]
    got = _run(con, f"SELECT {d} AS day, {agg} FROM {view} WHERE {d} IS NOT NULL AND {d} < ? GROUP BY 1 ORDER BY 1 DESC LIMIT {ANOMALY_DAYS}",  # nosec B608 - quoted columns, server-built view
               [today], op="quality")[1]
    by_day = {_as_date(day): v for day, v in got}
    if not by_day:
        return []
    first, last = min(by_day), max(by_day)
    out: list[tuple[str, float]] = []
    day = first
    while day <= last:  # a day with no rows counts and sums to 0; it has no average
        v = by_day.get(day)
        if v is not None or p.get("measure") != "average":
            out.append((day.isoformat(), float(v or 0)))
        day += timedelta(days=1)
    return out


def _anomaly(con, rule: QualityRule, view: str, rows: int, today: date, history: list[tuple[str, int]]) -> dict:
    """Compare the newest value of the measure with the range learned from the values before it."""
    from app.forecast import MIN_POINTS, ForecastError, check_latest

    p = rule.params or {}
    measure = p.get("measure", "rows")
    series = [*history, (today.isoformat(), rows)] if measure == "rows" else _daily(con, rule, view, today)
    series = series[-(ANOMALY_KEEP + 1):]
    points = [{"label": lab, "value": float(v)} for lab, v in series]
    base = {"anomaly": {"measure": measure, "series": points}}
    if not series:
        return {"status": "error", "message": "No dated rows to watch yet.", **base}
    try:
        c = check_latest([v for _, v in series], SENSITIVITY_Z.get(p.get("sensitivity", "normal"), 3.5))
    except ForecastError:
        need = MIN_POINTS + 1 - len(series)
        unit = "more quality run" if measure == "rows" else "more day of data"
        return {"status": "pass", "message": f"Learning what's normal: {need} {unit}{'s' if need != 1 else ''} to go.", **base}
    for pt, e, f in zip(points, c["history_expected"], c["history_flagged"]):
        pt.update(expected=None if e is None else round(e, 4), flagged=f)
    points[-1].update(expected=round(c["expected"], 4), flagged=c["flagged"])
    base["anomaly"].update(low=round(c["low"], 4), high=round(c["high"], 4), spread=round(c["spread"], 4), z=c["z"])
    newest, value = series[-1]
    when = "now" if measure == "rows" else f"on {newest}"
    msg = (f"{_num(value)} {when}; expected about {_num(c['expected'])} (usual range {_num(max(c['low'], 0) if measure != 'average' else c['low'])}"
           f" to {_num(c['high'])}).")
    return {"status": "fail" if c["flagged"] else "pass", "failed": 1 if c["flagged"] else 0, "message": msg, **base}


def _num(v: float) -> str:
    return f"{v:,.0f}" if abs(v) >= 100 else f"{v:,.2f}".rstrip("0").rstrip(".")


def row_history(db: Session, dataset_id: str) -> list[tuple[str, int]]:
    """The row count at each earlier quality run, oldest first: what a row-count anomaly check learns from."""
    runs = db.scalars(select(QualityRun).where(QualityRun.dataset_id == dataset_id, QualityRun.row_count.is_not(None))
                      .order_by(QualityRun.created_at.desc()).limit(ANOMALY_KEEP)).all()
    return [(r.created_at.isoformat(timespec="minutes"), int(r.row_count)) for r in reversed(runs)]


def score(results: list[dict]) -> tuple[float | None, dict[str, float]]:
    """The run's quality score and per-column scores (see SCORE_DOC). None when no rule ran."""
    def of(rs: list[dict]) -> float | None:
        ran = [r for r in rs if r.get("status") in ("pass", "fail")]
        total = sum(WEIGHT.get(r.get("severity"), 1) for r in ran)
        if not total:
            return None
        return round(100 * sum(WEIGHT.get(r.get("severity"), 1) for r in ran if r["status"] == "pass") / total, 1)

    columns: dict[str, float] = {}
    for col in sorted({r["column"] for r in results if r.get("column")}):
        v = of([r for r in results if r.get("column") == col])
        if v is not None:
            columns[col] = v
    return of(results), columns


def blocked_datasets(db: Session, dataset_ids) -> dict[str, str]:
    """Datasets whose latest quality run failed a blocking rule: {dataset_id: why}, for downstream steps to stop on."""
    out: dict[str, str] = {}
    for ds_id in dict.fromkeys(i for i in dataset_ids if i):
        run = db.scalar(select(QualityRun).where(QualityRun.dataset_id == ds_id).order_by(QualityRun.created_at.desc()).limit(1))
        if run is None or not run.blocked:
            continue
        ds = db.get(Dataset, ds_id)
        failed = [r["description"] for r in run.results or [] if r.get("blocking") and r.get("status") != "pass"]
        out[ds_id] = (f"Quality gate: “{ds.name if ds else ds_id}” didn't pass a blocking check ({'; '.join(failed[:3]) or 'the checks could not run'}). "
                      "Fix the data or the check, then run its quality checks again.")
    return out


def run_checks(db: Session, ds: Dataset, trigger: str = "manual", now: datetime | None = None) -> QualityRun | None:
    """Run every enabled rule on the dataset and store the run. None when it has no rules."""
    rules = db.scalars(select(QualityRule).where(QualityRule.dataset_id == ds.id, QualityRule.enabled.is_(True))).all()
    if not rules:
        return None
    now = now or datetime.now(timezone.utc)
    baselines = _baselines(db, ds.id)
    history = row_history(db, ds.id) if any(r.kind == "anomaly" and (r.params or {}).get("measure", "rows") == "rows" for r in rules) else None
    readable = _readable(db, ds, rules)
    con = connect(ds.workspace_id, readable)
    authored: dict[str | None, Any] = {}  # custom rules read only what their author may see
    try:
        rows = int(_run(con, f"SELECT COUNT(*) FROM {view_name(ds.id)}", [], op="quality")[1][0][0])  # nosec B608
        results = []
        for r in rules:
            use = con
            if r.kind in ("sql", "references"):
                if r.created_by not in authored:
                    authored[r.created_by] = connect(ds.workspace_id, readable, access=access_of_user(db, ds.workspace_id, r.created_by))
                use = authored[r.created_by]
            results.append(run_rule(use, r, ds, rows, now.date(), baselines.get(r.id), history))
    except (QueryError, duckdb.Error) as e:
        # Nothing could be checked, so nothing passed: a blocking rule keeps holding the data back.
        run = QualityRun(workspace_id=ds.workspace_id, dataset_id=ds.id, trigger=trigger, status="error",
                         results=[{"status": "error", "message": str(e)[:200]}], row_count=None, created_at=now,
                         blocked=any(r.blocking for r in rules))
        db.add(run)
        db.commit()
        return run
    finally:
        for c in (con, *authored.values()):
            c.close()
    failed = [r for r in results if r["status"] == "fail"]
    if any(r["severity"] == "error" for r in failed):
        status = "fail"
    elif failed or any(r["status"] == "error" for r in results):
        status = "warn"
    else:
        status = "pass"
    total, columns = score(results)
    blocked = any(r.get("blocking") and r["status"] != "pass" for r in results)  # a check that errored hasn't passed
    run = QualityRun(workspace_id=ds.workspace_id, dataset_id=ds.id, trigger=trigger, status=status, results=results, row_count=rows,
                     score=total, column_scores=columns or None, blocked=blocked, created_at=now)
    db.add(run)
    if (status == "fail" and trigger != "manual") or blocked:
        from app.notify import deliver

        names = ", ".join(r["description"] for r in failed[:3])
        gate = " Pipelines and refreshes that read it are paused until the checks pass." if blocked else ""
        deliver(db, ds.workspace_id, {"inapp": True}, f"Quality check failed: {ds.name}", f"{len(failed)} check(s) failed: {names}.{gate}", f"/data/{ds.id}?tab=quality", "alert")
    db.commit()
    return run


def _baselines(db: Session, dataset_id: str) -> dict[str, dict]:
    """The distribution baseline each rule recorded, carried from run to run until the rule is replaced."""
    out: dict[str, dict] = {}
    for run in db.scalars(select(QualityRun).where(QualityRun.dataset_id == dataset_id).order_by(QualityRun.created_at.desc()).limit(20)):
        for r in run.results or []:
            if r.get("kind") == "distribution" and r.get("baseline") and r.get("rule_id") not in out:
                out[r["rule_id"]] = r["baseline"]
    return out


def redact(results: list[dict] | None, dataset_id: str, access: dict) -> list[dict]:
    """Stored results hold real rows. Someone with restrictions gets the counts without the examples."""
    results = results or []
    if not access:
        return results
    return [
        {**r, "sample": [], "message": "" if dataset_id in access else r.get("message", ""),
         **({"anomaly": None} if dataset_id in access and r.get("anomaly") else {})}
        if dataset_id in access or r.get("kind") in ("sql", "references") else r
        for r in results
    ]


def _readable(db: Session, ds: Dataset, rules: list[QualityRule]) -> list[Dataset]:
    """The dataset itself, plus every workspace dataset when a rule may read other tables (custom SQL, references)."""
    if any(r.kind in ("sql", "references") for r in rules):
        return list(db.scalars(select(Dataset).where(Dataset.workspace_id == ds.workspace_id)))
    return [ds]


def suggest(profile: dict, existing: list[QualityRule]) -> list[dict]:
    """Rules worth adding, read off the profile (skipping ones that already exist)."""
    have = {(r.kind, r.column) for r in existing}
    out: list[dict] = []
    rows = profile.get("rows", 0)

    def add(kind: str, column: str | None, params: dict, why: str) -> None:
        if (kind, column) not in have:
            out.append({"kind": kind, "column": column, "params": params, "severity": "error", "why": why})

    for c in profile.get("columns", []):
        name, kind = c["name"], c["type"]
        idish = bool(re.search(r"(^|_|\b)(id|code|key|number|no)$", name, re.I))
        if rows > 1 and c.get("unique") and c["empty"] == 0 and (idish or kind in ("text", "category")) and c["distinct"] == rows:
            add("unique", name, {}, f"Every {name} is different today; keep it that way.")
        if c["empty"] == 0 and rows:
            add("not_null", name, {}, f"{name} has no blanks today.")
        if kind == "category" and 1 < c.get("distinct", 0) <= 8 and c.get("top"):
            add("accepted_values", name, {"values": [t["value"] for t in c["top"]]}, f"{name} only uses {c['distinct']} values.")
        if kind == "number" and c.get("min") is not None and c["min"] >= 0:
            add("range", name, {"min": 0, "max": None}, f"{name} is never negative today.")
        if kind == "date" and c.get("max"):
            add("freshness", name, {"max_age_days": 7}, f"Catch it when {name} stops getting new rows.")
    if rows:
        add("row_count", None, {"min": max(1, int(rows * 0.5)), "max": None}, "Catch a load that brings in far fewer rows than usual.")
    return out[:12]


def due_for_check(last_run_at: datetime | None, now: datetime, every: timedelta = timedelta(days=1)) -> bool:
    if last_run_at is None:
        return True
    if last_run_at.tzinfo is None:
        last_run_at = last_run_at.replace(tzinfo=timezone.utc)
    return now - last_run_at >= every
