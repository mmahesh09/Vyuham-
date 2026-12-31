"""Every tool an agent can be given. Run them only through app/agents/policy.py, which checks each call first."""

from app.agents.tools import dashboards, database, pipelines, reports, sql
from app.agents.tools.base import Context, Tool, ToolError

TOOLS: dict[str, Tool] = {t.name: t for m in (database, sql, pipelines, dashboards, reports) for t in m.TOOLS}

__all__ = ["TOOLS", "Context", "Tool", "ToolError"]
