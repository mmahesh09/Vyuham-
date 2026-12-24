"""Ask your data with Claude: a plain-English question -> the same chart spec the rule-based parser builds.

- Claude sees only what `ai.schema_context` gives this person (hidden datasets and columns left out, no
  example values for masked or classified columns) plus the workspace's approved metric and dimension words.
  The question passes through `governance.redact_text` first.
- Claude returns a small structured plan, never SQL. `to_parsed` checks every dataset, column, aggregate,
  filter value and date against the person's own datasets before the normal query engine runs it.
- A plan that fails the check gets one repair round with the check's error. If that fails too, `AskPlanError`
  is raised and the caller falls back to the rule-based parser (`app.ask`).
- When Claude says the data can't answer the question, that is returned as-is instead of guessing.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

import duckdb
from sqlalchemy.orm import Session

from app.ai import ask_json, schema_context, update_output
from app.analytics.semantic import AskTerm
from app.ask import Parsed
from app.governance import redact_text
from app.insights import metric_label
from app.models import AiAction, Dataset, WorkspaceMember
from app.query import ROW_KEY, Filters, distinct_values

KIND = "ask"
CHART_TYPES = ["kpi", "bar", "hbar", "line", "area", "pie", "table"]
BUCKETS = ["day", "week", "month", "quarter", "year"]
AGGS = ["sum", "avg", "min", "max", "count", "count_distinct", "metric"]
OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "in", "contains"]
MAX_LIMIT = 50
VALUE_LOOKUP = 500  # distinct values read to match a filter value to the data's own spelling

PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "answerable": {"type": "boolean"},
        "reason": {"type": "string", "description": "When not answerable: what's missing, in one short sentence. Otherwise empty."},
        "dataset_id": {"type": "string"},
        "metric": {
            "type": "object",
            "properties": {
                "agg": {"type": "string", "enum": AGGS},
                "field": {"type": "string", "description": 'A column name; "*" with agg count to count rows; an approved metric id with agg metric.'},
            },
            "required": ["agg", "field"],
            "additionalProperties": False,
        },
        "group_by": {"type": "string", "description": "A column to group by, or empty."},
        "date_bucket": {"type": "string", "enum": ["", *BUCKETS]},
        "chart_type": {"type": "string", "enum": CHART_TYPES},
        "sort": {"type": "string", "enum": ["", "value_desc", "value_asc", "label"]},
        "limit": {"type": "integer", "description": "Top/bottom N, or 0 for all."},
        "filters": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "field": {"type": "string"},
                    "op": {"type": "string", "enum": OPS},
                    "values": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["field", "op", "values"],
                "additionalProperties": False,
            },
        },
        "date_column": {"type": "string", "description": "The date column the date range applies to, or empty."},
        "date_from": {"type": "string", "description": "YYYY-MM-DD or empty."},
        "date_to": {"type": "string", "description": "YYYY-MM-DD or empty."},
        "title": {"type": "string"},
        "understood": {"type": "array", "items": {"type": "string"}, "description": "Short phrases: how the question was read."},
    },
    "required": ["answerable", "reason", "dataset_id", "metric", "group_by", "date_bucket", "chart_type", "sort", "limit",
                 "filters", "date_column", "date_from", "date_to", "title", "understood"],
    "additionalProperties": False,
}

SYSTEM = (
    "You turn a business question into a chart plan for Vyuham, a data platform. You never write SQL. "
    "Use only the datasets, columns and approved metrics listed; never invent a name. Pick the one dataset that answers the question.\n"
    "Rules:\n"
    '- metric: sum/avg need a number column; min/max a number or date column; count_distinct any column; count uses field "*" '
    "(count rows). When an approved metric matches the question's wording, use it: agg \"metric\", field = its id.\n"
    "- group_by: a column for \"by X\", \"per X\", \"top N X\"; a date column (with date_bucket) for trends over time. "
    "Empty for a single number.\n"
    "- chart_type: kpi for a single number; line for a date group; bar for categories (pie only when asked for a share or split).\n"
    "- Top/bottom N: limit N with sort value_desc / value_asc.\n"
    "- filters: specific values the question names (\"in North\", \"for Acme\"). Values are strings; numbers written plainly.\n"
    "- Relative dates (\"last month\", \"this year\", \"last 7 days\") become date_from/date_to, worked out from today's date. "
    "Work out the first and last day step by step in your thinking before you fill them in.\n"
    "- understood: 2-5 short phrases saying how you read the question, e.g. \"sum of Amount\", \"by Region\", \"last month\".\n"
    "- If no listed dataset can answer it, set answerable false and say what's missing in reason; fill other fields with empty values."
)


class AskPlanError(ValueError):
    """Claude's plan didn't check out against the data; the message says why (it's sent back for repair)."""


@dataclass
class AiAnswer:
    parsed: Parsed | None
    reason: str | None  # set when Claude said the data can't answer the question
    action: AiAction


def _vocabulary_text(vocabulary: Sequence[AskTerm], visible: set[str]) -> str:
    metrics, dims = [], []
    for t in vocabulary:
        if t.dataset_id not in visible:
            continue
        if t.kind == "metric":
            metrics.append({"id": t.target, "label": t.label, "dataset_id": t.dataset_id, "date_column": t.date_column})
        elif t.kind == "dimension":
            dims.append({"word": t.label, "column": t.target, "dataset_id": t.dataset_id})
    # One entry per metric/dimension (the vocabulary has one row per synonym phrase).
    metrics = list({json.dumps(m, sort_keys=True): m for m in metrics}.values())
    dims = list({json.dumps(d, sort_keys=True): d for d in dims}.values())
    return json.dumps({"approved_metrics": metrics, "approved_dimensions": dims})


def _iso(v: str, what: str) -> date | None:
    if not v:
        return None
    try:
        return date.fromisoformat(v)
    except ValueError:
        raise AskPlanError(f"{what} {v!r} isn't a YYYY-MM-DD date.") from None


def _match_value(con: duckdb.DuckDBPyConnection, ds: Dataset, column: str, value: str) -> str:
    """The data's own spelling of a value the question named ("north" -> "North")."""
    values = distinct_values(con, ds, column, limit=VALUE_LOOKUP)
    if value in values:
        return value
    folded = value.casefold()
    hit = next((v for v in values if str(v).casefold() == folded), None)
    if hit is not None:
        return hit
    if len(values) < VALUE_LOOKUP:  # the full list was read, so the value really isn't there
        raise AskPlanError(f'No row has {column} = "{value}".')
    return value


def to_parsed(
    plan: dict, datasets: list[Dataset], vocabulary: Sequence[AskTerm], con: duckdb.DuckDBPyConnection,
) -> Parsed:
    """Check Claude's plan against the person's datasets and turn it into a chart spec. Raises AskPlanError."""
    ds = next((d for d in datasets if d.id == plan["dataset_id"]), None)
    if ds is None:
        raise AskPlanError(f"There's no dataset with id {plan['dataset_id']!r}.")
    types = {c["name"]: c.get("type", "text") for c in ds.columns}

    def column(name: str, allowed: set[str], role: str) -> str:
        if name not in types:
            raise AskPlanError(f"{ds.name} has no column {name!r} (for {role}).")
        if types[name] not in allowed:
            raise AskPlanError(f"{name} is a {types[name]} column and can't be used for {role}.")
        return name

    # Measure
    agg, field = plan["metric"]["agg"], plan["metric"]["field"]
    approved = None
    if agg == "metric":
        approved = next((t for t in vocabulary if t.kind == "metric" and t.dataset_id == ds.id and t.target == field), None)
        if approved is None:
            raise AskPlanError(f"There's no approved metric {field!r} on {ds.name}.")
        metric = {"field": field, "agg": "metric", "label": approved.label}
    elif agg == "count":
        metric = {"field": ROW_KEY, "agg": "count"}
    elif agg == "count_distinct":
        metric = {"field": column(field, set(types.values()), "a distinct count"), "agg": agg}
    elif agg in ("sum", "avg"):
        metric = {"field": column(field, {"number"}, agg), "agg": agg}
    elif agg in ("min", "max"):
        metric = {"field": column(field, {"number", "date"}, agg), "agg": agg}
    else:
        raise AskPlanError(f"Unknown aggregate {agg!r}.")

    spec: dict = {"dataset": ds.id, "metrics": [metric], "filters": [], "chartType": "kpi"}
    understood = [s.strip()[:80] for s in plan["understood"] if s.strip()][:6] or [approved.label if approved else metric_label(metric)]

    # Grouping and chart
    group = plan["group_by"]
    if group:
        column(group, {"category", "text", "date", "number"}, "grouping")
        spec["groupBy"] = group
        if types[group] == "date":
            spec["dateBucket"] = plan["date_bucket"] or "month"
            spec["chartType"] = plan["chart_type"] if plan["chart_type"] in ("line", "area", "bar", "table") else "line"
        else:
            spec["chartType"] = plan["chart_type"] if plan["chart_type"] in ("bar", "hbar", "pie", "table") else "bar"
        if plan["sort"]:
            spec["sort"] = plan["sort"]
        if plan["limit"]:
            if not 1 <= plan["limit"] <= MAX_LIMIT:
                raise AskPlanError(f"limit must be between 1 and {MAX_LIMIT}.")
            spec["limit"] = plan["limit"]
            spec.setdefault("sort", "value_desc")

    # Filters on named values
    for f in plan["filters"][:10]:
        name, op, values = f["field"], f["op"], [v for v in f["values"] if v != ""]
        kind = types[column(name, set(types.values()), "a filter")]
        if not values:
            raise AskPlanError(f"The filter on {name} has no value.")
        if op in ("gt", "gte", "lt", "lte"):
            if kind == "number":
                try:
                    value: object = float(values[0])
                except ValueError:
                    raise AskPlanError(f"{name} is a number column; {values[0]!r} isn't a number.") from None
            elif kind == "date":
                value = _iso(values[0], f"The {name} filter value").isoformat()
            else:
                raise AskPlanError(f"{name} isn't a number or date column, so {op} doesn't apply.")
        elif op == "contains":
            value = values[0]
        else:  # eq, neq, in
            if kind == "number":
                try:
                    nums = [float(v) for v in values]
                except ValueError:
                    raise AskPlanError(f"{name} is a number column; {values!r} aren't numbers.") from None
                value = nums if op == "in" else nums[0]
            elif kind in ("category", "text"):
                matched = [_match_value(con, ds, name, v) for v in values]
                value = matched if op == "in" else matched[0]
            else:
                value = values if op == "in" else values[0]
        spec["filters"].append({"field": name, "op": op, "value": value})

    # Date range
    filters = None
    lo, hi = _iso(plan["date_from"], "date_from"), _iso(plan["date_to"], "date_to")
    if lo or hi:
        dates = [n for n, t in types.items() if t == "date"]
        date_col = plan["date_column"] or (approved.date_column if approved and approved.date_column else None) or (dates[0] if dates else "")
        if not date_col:
            raise AskPlanError(f"{ds.name} has no date column for the date range.")
        column(date_col, {"date"}, "the date range")
        if lo and hi and lo > hi:
            raise AskPlanError("date_from is after date_to.")
        filters = Filters(date_col, lo, hi)

    spec["title"] = (plan["title"].strip() or " ".join(understood[:2]))[:200]
    return Parsed(ds, spec, filters, understood, score=0)


def ai_parse(
    db: Session, member: WorkspaceMember, question: str, rows: list[Dataset], datasets: list[Dataset],
    con: duckdb.DuckDBPyConnection, vocabulary: Sequence[AskTerm], today: date | None = None,
) -> AiAnswer:
    """Claude's reading of the question, checked. `rows` are the real datasets (for the schema context),
    `datasets` the governed copies the query runs on. Raises AiUnavailable, AiError, HTTPException (402,
    credits used up) or AskPlanError (still invalid after one repair round)."""
    today = today or date.today()
    _, tables = schema_context(db, member, rows)
    visible = {t["dataset_id"] for t in tables}
    context = [{"dataset_id": t["dataset_id"], "name": t["name"], "rows": t["rows"], "columns": t["columns"]} for t in tables]
    system = (
        f"{SYSTEM}\n\nToday is {today.isoformat()} ({today:%A}).\n\nDatasets this person can see:\n{json.dumps(context)}"
        f"\n\nApproved business words:\n{_vocabulary_text(vocabulary, visible)}"
    )
    prompt = f"Question: {redact_text(question)}"
    allowed = [d for d in datasets if d.id in visible]
    trace_id = str(uuid.uuid4())  # the first answer and its repair round share one AI Observability trace

    r = ask_json(db, member, KIND, system, prompt, PLAN_SCHEMA, effort="low", max_tokens=4000, trace_id=trace_id)
    for attempt in (1, 2):
        plan = r.data
        if not plan["answerable"]:
            update_output(db, r.action, {**plan, "valid": None})
            return AiAnswer(None, plan["reason"].strip() or "Your datasets don't have what that question needs.", r.action)
        try:
            parsed = to_parsed(plan, allowed, vocabulary, con)
        except AskPlanError as e:
            update_output(db, r.action, {**plan, "valid": False, "check_error": str(e)})
            if attempt == 2:
                raise
            r = ask_json(db, member, KIND, system,
                         f"{prompt}\n\nYour previous plan failed the check: {redact_text(str(e))}\n"
                         f"Previous plan: {json.dumps(plan)}\nFix it using only the listed datasets, columns and values.",
                         PLAN_SCHEMA, effort="low", max_tokens=4000, trace_id=trace_id)
            continue
        update_output(db, r.action, {**plan, "valid": True})
        return AiAnswer(parsed, None, r.action)
    raise AssertionError("unreachable")
