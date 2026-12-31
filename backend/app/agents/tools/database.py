"""What's in the workspace: tables, one dataset's details, and its quality checks. Reads Vyuham's own copy only."""

from __future__ import annotations

import json

from sqlalchemy import select

from app.agents.tools.base import Context, Tool
from app.governance import column_method, redact_error_values, redact_text
from app.models import QualityRun
from app.permissions import Perm
from app.quality import redact

SCHEMA_CHARS = 20_000  # past this, tables are listed by name and looked up one at a time
DATASET = {"dataset_id": {"type": "string", "description": "A dataset id from list_tables."}}


def _list_tables(ctx: Context, step: dict) -> dict:
    step["label"] = "Looked at the tables"
    if len(json.dumps(ctx.tables)) <= SCHEMA_CHARS:
        return {"tables": ctx.tables, **ctx.words}
    tables = [{k: t[k] for k in ("table", "dataset_id", "rows")} for t in ctx.tables]
    return {"tables": tables, "note": "There are too many to list their columns. Use dataset_details for one table's.", **ctx.words}


def _dataset_details(ctx: Context, step: dict, dataset_id: str) -> dict:
    ds = ctx.dataset(dataset_id)
    step["label"] = f"Looked at {ds.name}"[:200]
    empty = {c["name"]: c.get("empty_ratio") for c in ds.columns}
    table = next(t for t in ctx.tables if t["dataset_id"] == ds.id)
    out = {
        **{k: table[k] for k in ("table", "rows", "layer")},
        "description": redact_text(ds.description or ""), "source": ds.source_kind,
        "updated_at": ds.updated_at, "refresh": ds.refresh, "last_synced_at": ds.last_synced_at,
        "columns": [{**c, "share_empty": empty.get(c["name"])} for c in table["columns"]],
    }
    if ds.sync_error:
        out["last_refresh_failed"] = True
        if not ctx.restricted:  # the text can describe data this person can't see
            out["refresh_error"] = redact_error_values(ds.sync_error)
    return out


def _quality_results(ctx: Context, step: dict, dataset_id: str) -> dict:
    ds = ctx.dataset(dataset_id)
    step["label"] = f"Read the quality checks on {ds.name}"[:200]
    run = ctx.db.scalar(select(QualityRun).where(QualityRun.workspace_id == ctx.member.workspace_id, QualityRun.dataset_id == ds.id)
                        .order_by(QualityRun.created_at.desc()).limit(1))
    if run is None:
        return {"checked": False, "note": "No quality checks have run on this dataset."}
    checks = [
        # Never "sample": it holds real rows.
        {**{k: r.get(k) for k in ("kind", "column", "severity", "status", "failed")}, "message": redact_error_values(r.get("message") or "")}
        for r in redact(run.results, ds.id, ctx.access)
        if not r.get("column") or column_method(ctx.access, ds.id, r["column"]) != "hide"
    ]
    return {"checked": True, "checked_at": run.created_at, "status": run.status, "score": run.score, "rows": run.row_count, "checks": checks}


TOOLS = [
    Tool("list_tables", "database", "The tables, columns, approved metrics and approved business words this person can use.",
         Perm.CONTENT_VIEW, _list_tables),
    Tool("dataset_details", "database", "One dataset: its columns, how much of each is empty, where it comes from and when it was last refreshed.",
         Perm.CONTENT_VIEW, _dataset_details, DATASET),
    Tool("quality_results", "database", "The latest quality checks on one dataset: what passed, what failed and how many rows.",
         Perm.CONTENT_VIEW, _quality_results, DATASET),
]
