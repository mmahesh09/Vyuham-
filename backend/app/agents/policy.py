"""The one check in front of every tool call. It holds whatever the model was talked into.

A call runs only if the agent was given the tool, the person running the agent may use it, and its inputs are exactly
what the tool expects. A tool that changes something isn't run here at all: it comes back needing approval.
"""

from __future__ import annotations

import json
import logging
import time
from collections.abc import Collection
from dataclasses import dataclass
from typing import Literal

from sqlalchemy.exc import SQLAlchemyError

from app.agents.tools import TOOLS, Context, Tool, ToolError
from app.ask_ai import AskPlanError
from app.governance import redact_error_values
from app.models import WorkspaceMember
from app.permissions import has
from app.query import QueryError

log = logging.getLogger("app.agents")

OUTPUT_CHARS = 60_000  # past this a result is refused, not cut: half a result reads like a whole one
TEXT_CHARS = 20_000
ITEMS = 100


@dataclass(frozen=True)
class Result:
    status: Literal["ok", "failed", "denied", "needs_approval"]
    text: str  # what the model reads
    step: dict  # what the person sees: tool, label, sql, row_count, error, duration_ms


def usable(given: Collection[str], member: WorkspaceMember) -> list[Tool]:
    """The tools to offer the model: those the agent was given that this person may use."""
    return [t for name, t in TOOLS.items() if name in given and has(member, t.perm)]


def call(ctx: Context, given: Collection[str], name: str, args: dict | None) -> Result:
    step = {"tool": name[:64], "label": "", "sql": None, "row_count": None, "error": None, "duration_ms": 0}
    tool = TOOLS.get(name) if name in given else None
    if tool is None:
        return _stop("denied", step, "This agent has no tool with that name.")
    if not has(ctx.member, tool.perm):
        return _stop("denied", step, "The person running this agent isn't allowed to use this tool.")
    problem = "The inputs weren't readable JSON." if args is None else _problem(args, tool.schema())
    if problem:
        return _stop("failed", step, problem)
    if tool.writes:
        return _stop("needs_approval", step, "This changes something, so a person has to approve it first.")
    started = time.perf_counter()
    try:
        text = json.dumps(tool.run(ctx, step, **args), default=lambda v: v.isoformat())
    except (ToolError, AskPlanError) as e:  # our own words, about what the model asked for
        return _stop("failed", step, str(e), started)
    except QueryError as e:  # the database's words, which can quote a value
        return _stop("failed", step, str(e), started, for_model=redact_error_values(str(e)))
    except Exception as e:
        if isinstance(e, SQLAlchemyError):
            ctx.db.rollback()
        log.warning("agent tool %s failed: %s", name, type(e).__name__)  # the message could hold values
        return _stop("failed", step, "Something went wrong while using this tool.", started)
    if len(text) > OUTPUT_CHARS:
        return _stop("failed", step, "The result is too long. Ask for less, for example fewer columns or a total.", started)
    step["duration_ms"] = _ms(started)
    return Result("ok", text, step)


def _ms(started: float) -> int:
    return int((time.perf_counter() - started) * 1000)


def _stop(status, step: dict, message: str, started: float | None = None, for_model: str | None = None) -> Result:
    step["error"] = None if status == "needs_approval" else message
    if started is not None:
        step["duration_ms"] = _ms(started)
    return Result(status, for_model or message, step)


_TYPES = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "array": list, "object": dict}


def _problem(value, schema: dict, where: str = "The input") -> str | None:
    """What's wrong with `value`, or None. Covers the parts of JSON Schema our tools use; anything else is refused."""
    if schema.keys() - {"type", "description", "enum", "properties", "required", "additionalProperties", "items"}:
        raise ValueError(f"_problem can't check this schema: {sorted(schema)}")
    kind = schema["type"]
    if not isinstance(value, _TYPES[kind]) or (kind in ("integer", "number") and isinstance(value, bool)):
        return f"{where} must be of type {kind}."
    if "enum" in schema and value not in schema["enum"]:
        return f"{where} must be one of: {', '.join(repr(v) for v in schema['enum'])}."
    if kind == "string" and len(value) > TEXT_CHARS:
        return f"{where} is too long."
    if kind == "array":
        if len(value) > ITEMS:
            return f"{where} has too many items."
        return next((p for i, v in enumerate(value) if (p := _problem(v, schema["items"], f"{where}[{i}]"))), None)
    if kind == "object":
        known = schema["properties"]
        if value.keys() - known.keys():
            return f"{where} has fields this tool doesn't know. It takes: {', '.join(known) or 'nothing'}."
        missing = [k for k in schema["required"] if k not in value]
        if missing:
            return f"{where} is missing: {', '.join(missing)}."
        return next((p for k, v in value.items() if (p := _problem(v, known[k], k))), None)
    return None
