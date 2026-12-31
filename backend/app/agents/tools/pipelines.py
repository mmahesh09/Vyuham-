"""Which pipelines there are, how their runs went and why one failed."""

from __future__ import annotations

from sqlalchemy import select

from app.agents.tools.base import Context, Tool, ToolError
from app.governance import redact_error_values, redact_text
from app.models import Pipeline, PipelineRun
from app.permissions import Perm

LISTED, RUNS = 50, 10


def _list_pipelines(ctx: Context, step: dict) -> dict:
    step["label"] = "Looked at the pipelines"
    rows = ctx.db.scalars(select(Pipeline).where(Pipeline.workspace_id == ctx.member.workspace_id)
                          .order_by(Pipeline.updated_at.desc()).limit(LISTED)).all()
    step["row_count"] = len(rows)
    return {"pipelines": [{
        "id": p.id, "name": redact_text(p.name), "description": redact_text(p.description or "")[:300], "schedule": p.schedule,
        "enabled": p.enabled, "published": p.published_version_id is not None, "last_run_at": p.last_run_at, "last_status": p.last_status,
    } for p in rows]}


def _pipeline_runs(ctx: Context, step: dict, pipeline_id: str) -> dict:
    p = ctx.db.get(Pipeline, pipeline_id)
    if p is None or p.workspace_id != ctx.member.workspace_id:
        raise ToolError(f"There's no pipeline with id {pipeline_id!r}.")
    step["label"] = f"Read the runs of {p.name}"[:200]
    runs = ctx.db.scalars(select(PipelineRun).where(PipelineRun.workspace_id == p.workspace_id, PipelineRun.pipeline_id == p.id)
                          .order_by(PipelineRun.created_at.desc()).limit(RUNS)).all()
    step["row_count"] = len(runs)
    return {"pipeline": redact_text(p.name), "runs": [_run(ctx, r) for r in runs]}


def _run(ctx: Context, r: PipelineRun) -> dict:
    out = {k: getattr(r, k) for k in ("id", "status", "trigger", "started_at", "duration_ms", "rows_read", "rows_written", "rows_rejected")}
    if r.status == "failed":
        out["error_kind"] = r.error_category
        if ctx.restricted:  # an error can describe data this person can't see
            out["note"] = "The error's text is only shown to people who can see all the data."
        else:
            out["error"] = redact_error_values(r.error or "")
            nodes = {n["id"]: n for n in (r.graph or {}).get("nodes") or []}
            out["failed_steps"] = [
                {"step": redact_text(str((nodes.get(i, {}).get("data") or {}).get("label") or i)), "error": redact_error_values(s.get("error") or "")}
                for i, s in (r.steps or {}).items() if s.get("status") == "failed"]
    return out


TOOLS = [
    Tool("list_pipelines", "pipelines", f"The {LISTED} most recently changed pipelines, with their schedule and last result.",
         Perm.CONTENT_VIEW, _list_pipelines),
    Tool("pipeline_runs", "pipelines", f"One pipeline's last {RUNS} runs: result, timing, rows, and why a run failed.",
         Perm.CONTENT_VIEW, _pipeline_runs, {"pipeline_id": {"type": "string", "description": "A pipeline id from list_pipelines."}}),
]
