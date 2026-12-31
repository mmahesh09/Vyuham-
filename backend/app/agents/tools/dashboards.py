"""Approved metrics, charts shown with the answer, and the dashboards that already exist."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.agents.tools.base import Context, Tool, ToolError
from app.ask_agent import _for_model
from app.ask_ai import PLAN_SCHEMA, to_parsed
from app.governance import redact_text
from app.models import Dashboard
from app.permissions import Perm
from app.query import run_spec
from app.sharing import visible_clause

LISTED = 50
_PLAN = PLAN_SCHEMA["properties"]


def _work_out(ctx: Context, plan: dict):
    parsed = to_parsed({**plan, "understood": []}, ctx.datasets, ctx.vocabulary, ctx.con)
    return parsed, run_spec(ctx.con, parsed.spec, parsed.dataset, parsed.filters)


def _get_metric(ctx: Context, step: dict, metric_id: str, **args) -> dict:
    visible = {d.id for d in ctx.datasets}
    term = next((t for t in ctx.vocabulary if t.kind == "metric" and t.target == metric_id and t.dataset_id in visible), None)
    if term is None:
        raise ToolError(f"There's no approved metric {metric_id!r}.")
    step["label"] = f"Worked out {term.label}"[:200]
    _, rows = _work_out(ctx, {**args, "dataset_id": term.dataset_id, "metric": {"agg": "metric", "field": metric_id},
                              "chart_type": "", "sort": "", "limit": 0, "date_column": "", "title": term.label})
    step["row_count"] = len(rows)
    return _for_model(rows)


def _make_chart(ctx: Context, step: dict, **args) -> dict:
    step["label"] = f"Made a chart: {args['title']}"[:200]
    parsed, rows = _work_out(ctx, args)
    step["row_count"] = len(rows)
    f = parsed.filters
    ctx.charts.append({
        "title": parsed.spec["title"], "spec": parsed.spec, "rows": rows, "dataset_id": parsed.dataset.id,
        "date_from": f.date_from.isoformat() if f and f.date_from else None,
        "date_to": f.date_to.isoformat() if f and f.date_to else None,
    })
    return {"shown": True, **_for_model(rows)}


def _list_dashboards(ctx: Context, step: dict) -> dict:
    step["label"] = "Looked at the dashboards"
    visible = {d.id for d in ctx.datasets}
    rows = ctx.db.scalars(
        select(Dashboard).where(Dashboard.workspace_id == ctx.member.workspace_id, visible_clause(Dashboard, ctx.member))
        .order_by(Dashboard.updated_at.desc()).limit(LISTED).options(selectinload(Dashboard.charts))).all()
    step["row_count"] = len(rows)
    return {"dashboards": [{
        "id": d.id, "name": redact_text(d.name), "description": redact_text(d.description or ""), "updated_at": d.updated_at,
        "charts": [redact_text(str(c.spec.get("title") or "Untitled")) for c in d.charts if c.dataset_id in visible],
    } for d in rows]}


TOOLS = [
    Tool("get_metric", "dashboards", "An approved metric, worked out with the company's own definition.", Perm.CONTENT_VIEW, _get_metric, {
        "metric_id": {"type": "string"}, **{k: _PLAN[k] for k in ("group_by", "date_bucket", "filters", "date_from", "date_to")}}),
    Tool("make_chart", "dashboards", "Show the person a chart of one dataset with your answer. It isn't saved to a dashboard.",
         Perm.CONTENT_VIEW, _make_chart, {k: v for k, v in _PLAN.items() if k not in ("answerable", "reason", "understood")}),
    Tool("list_dashboards", "dashboards", f"The {LISTED} most recently changed dashboards this person can open, with their chart titles.",
         Perm.CONTENT_VIEW, _list_dashboards),
]
