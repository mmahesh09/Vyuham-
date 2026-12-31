"""The saved reports."""

from __future__ import annotations

from sqlalchemy import select

from app.agents.tools.base import Context, Tool
from app.governance import redact_text
from app.models import Report
from app.permissions import Perm
from app.sharing import visible_clause

LISTED = 50


def _list_reports(ctx: Context, step: dict) -> dict:
    step["label"] = "Looked at the reports"
    rows = ctx.db.scalars(select(Report).where(Report.workspace_id == ctx.member.workspace_id, visible_clause(Report, ctx.member))
                          .order_by(Report.updated_at.desc()).limit(LISTED)).all()
    step["row_count"] = len(rows)
    return {"reports": [{"id": r.id, "name": redact_text(r.name), "made_from": r.source, "format": r.format, "updated_at": r.updated_at}
                        for r in rows]}


TOOLS = [Tool("list_reports", "reports", f"The {LISTED} most recently changed saved reports this person can open.", Perm.CONTENT_VIEW, _list_reports)]
