"""Claude for SQL and pipeline help. One entry point (`ask_json`) that every AI feature uses.

- The model only ever sees the workspace's real metadata (table names, column names and types, row
  counts), built by `schema_context` for the person asking: hidden datasets and columns are left out,
  and no example values are sent for any column that is classified or masked. Free text that goes in
  (error messages, questions) passes through `governance.redact_text` first.
- Every request is recorded as an AiAction: kind, model, tokens, timing and what it proposed. The
  prompt is not stored.
- Without ANTHROPIC_API_KEY the AI features answer 503 with a clear message; nothing is faked.
"""

from __future__ import annotations

import json
import logging
import time
import uuid
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app import plans
from app.config import get_settings
from app.models import AiAction, Dataset, WorkspaceMember
from app.posthog_logs import get_logger as get_posthog_logger
from app.product_analytics import capture_generation

log = logging.getLogger("app.ai")


class AiUnavailable(RuntimeError):
    """AI isn't configured on this server."""


class AiError(RuntimeError):
    """The model couldn't produce a usable answer; the message is shown as-is."""


@dataclass
class AiResult:
    data: dict
    action: AiAction


_client = None


def _get_client():
    global _client
    s = get_settings()
    if not s.anthropic_api_key:
        raise AiUnavailable("AI isn't set up on this server yet. An administrator needs to set ANTHROPIC_API_KEY.")
    if _client is None:
        import anthropic

        _client = anthropic.Anthropic(api_key=s.anthropic_api_key, timeout=120.0, max_retries=2)
    return _client


def ai_enabled() -> bool:
    return bool(get_settings().anthropic_api_key)


def ask_json(
    db: Session, member: WorkspaceMember, kind: str, system: str, prompt: str, schema: dict,
    *, effort: str = "medium", max_tokens: int = 16000, ref_kind: str | None = None, ref_id: str | None = None, trace_id: str | None = None,
) -> AiResult:
    """One structured-output request. Returns the parsed JSON and its AiAction (already committed).

    `trace_id` groups the calls of one request in PostHog AI Observability (pass the same id to a repair retry).
    """
    trace_id = trace_id or str(uuid.uuid4())
    s = get_settings()
    _get_client()  # AiUnavailable before any credits are held
    started = time.perf_counter()
    action = AiAction(workspace_id=member.workspace_id, user_id=member.user_id, kind=kind, model=s.ai_model,
                      ref_kind=ref_kind, ref_id=ref_id, outcome="proposed")
    # Holds this request's AI credits (402 when the plan's allowance is spent) before anything is sent.
    plans.reserve_ai_credits(db, member, action)
    response = send(
        db, member, action, trace_id, started, system, prompt, max_tokens, messages=[{"role": "user", "content": prompt}],
        output_config={"effort": effort, "format": {"type": "json_schema", "schema": schema}},
    )

    usage = getattr(response, "usage", None)
    action.input_tokens = getattr(usage, "input_tokens", None)
    action.output_tokens = getattr(usage, "output_tokens", None)
    action.model = getattr(response, "model", None) or s.ai_model
    action.duration_ms = int((time.perf_counter() - started) * 1000)
    observe(member, trace_id, kind, action.model, system, prompt, started, max_tokens, response=response)
    if response.stop_reason == "refusal":
        action.status, action.outcome, action.credits = "refused", None, 0
        db.add(action)
        db.commit()
        raise AiError("The AI declined this request. Try rephrasing it.")
    if response.stop_reason == "max_tokens":
        action.status, action.outcome, action.credits = "error", None, 0
        db.add(action)
        db.commit()
        raise AiError("The answer was too long. Try a smaller request.")
    if response.stop_reason == "schema_enforcement_failed":  # the output can still be valid JSON, so check before parsing
        action.status, action.outcome, action.credits = "error", None, 0
        db.add(action)
        db.commit()
        raise AiError("The AI's answer couldn't be read. Try again.")
    text = next((b.text for b in response.content if getattr(b, "type", None) == "text"), "")
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        action.status, action.outcome, action.credits = "error", None, 0
        db.add(action)
        db.commit()
        raise AiError("The AI's answer couldn't be read. Try again.") from e
    action.output = data
    action.status = "ok"  # the held credits are kept
    db.add(action)
    db.commit()
    db.refresh(action)
    return AiResult(data, action)


def send(db: Session, member: WorkspaceMember, action: AiAction, trace_id: str, started: float, system: str, prompt: str,
         max_tokens: int, **request):
    """One model call for an action whose credits are held. A failure is recorded, uncharged and raised as AiError."""
    import anthropic

    s = get_settings()
    client = _get_client()
    try:
        return client.beta.messages.create(
            model=s.ai_model,
            max_tokens=max_tokens,
            system=system,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            **request,
        )
    except anthropic.RateLimitError as e:
        observe(member, trace_id, action.kind, s.ai_model, system, prompt, started, max_tokens, error=e, http_status=429)
        fail_action(db, action, started, "error")
        raise AiError("The AI service is busy right now. Try again in a minute.") from e
    except anthropic.APIStatusError as e:
        observe(member, trace_id, action.kind, s.ai_model, system, prompt, started, max_tokens, error=e,
                http_status=getattr(e, "status_code", None))
        fail_action(db, action, started, "error")
        log.warning("AI request failed: %s %s", e.status_code, type(e).__name__)
        get_posthog_logger().warning("ai request failed", extra={"kind": action.kind, "status_code": e.status_code, "error_type": type(e).__name__})
        raise AiError("The AI service couldn't answer just now. Try again.") from e
    except anthropic.APIConnectionError as e:
        observe(member, trace_id, action.kind, s.ai_model, system, prompt, started, max_tokens, error=e)
        fail_action(db, action, started, "error")
        raise AiError("Couldn't reach the AI service. Try again.") from e
    except Exception as e:
        observe(member, trace_id, action.kind, s.ai_model, system, prompt, started, max_tokens, error=e)
        fail_action(db, action, started, "error")  # never leave credits held on a request that didn't finish
        raise


def observe(member: WorkspaceMember, trace_id: str, kind: str, model: str | None, system: str, prompt: str,
            started: float, max_tokens: int, *, response=None, error: BaseException | None = None,
            http_status: int | None = None) -> None:
    """Report this model call to PostHog AI Observability. Never raises, never waits on PostHog."""
    try:
        usage = getattr(response, "usage", None)
        text = None
        if response is not None:
            text = next((b.text for b in response.content if getattr(b, "type", None) == "text"), "")
        capture_generation(
            distinct_id=member.user_id, trace_id=trace_id, span_name=kind, model=model, system=system, prompt=prompt,
            output_text=text,
            input_tokens=getattr(usage, "input_tokens", None), output_tokens=getattr(usage, "output_tokens", None),
            cache_read_tokens=getattr(usage, "cache_read_input_tokens", None),
            cache_creation_tokens=getattr(usage, "cache_creation_input_tokens", None),
            latency_s=round(time.perf_counter() - started, 3),
            stop_reason=getattr(response, "stop_reason", None), max_tokens=max_tokens,
            error=(f"{type(error).__name__}: {error}" if error is not None else None), http_status=http_status,
        )
    except Exception:
        log.debug("AI observability capture skipped", exc_info=True)


def fail_action(db: Session, action: AiAction, started: float, status: str) -> None:
    """The provider never produced an answer: no credits are charged."""
    action.status, action.outcome, action.credits = status, None, 0
    action.duration_ms = int((time.perf_counter() - started) * 1000)
    db.add(action)
    db.commit()


def update_output(db: Session, action: AiAction, data: dict) -> None:
    """Store the checked version of what the AI proposed (after validation and repair)."""
    action.output = data
    db.commit()


# ---------- workspace context ----------


def schema_context(
    db: Session, member: WorkspaceMember, datasets: list[Dataset], access: dict | None = None,
) -> tuple[str, list[dict]]:
    """The tables this member can see (or `access` allows), as text for the prompt and as data (for checking AI output)."""
    from sqlalchemy import select

    from app.governance import column_method, member_access, redact_text, visible_datasets
    from app.models import ColumnClassification
    from app.query import table_names

    access = member_access(db, member) if access is None else access
    visible = visible_datasets(db, member, datasets, access)
    names = table_names(visible)
    classified = {
        (c.dataset_id, c.column)
        for c in db.scalars(select(ColumnClassification).where(
            ColumnClassification.workspace_id == member.workspace_id, ColumnClassification.status == "active"
        )).all()
    }
    lines: list[str] = []
    tables: list[dict] = []
    for d in visible:
        cols = []
        for c in d.columns:
            method = column_method(access, d.id, c["name"])
            if method == "hide":
                continue
            entry = {"name": c["name"], "type": c.get("type", "text")}
            if method:
                entry["masked"] = method
            safe = not method and (d.id, c["name"]) not in classified and c.get("type") == "category"
            if safe and c.get("examples"):
                entry["examples"] = [redact_text(str(v))[:40] for v in c["examples"][:3]]
            cols.append(entry)
        tables.append({"table": names[d.id], "dataset_id": d.id, "name": d.name, "rows": d.row_count, "layer": d.layer, "columns": cols})
        col_text = ", ".join(
            f'{json.dumps(c["name"])} {c["type"]}'
            + (f" (masked: {c['masked']})" if c.get("masked") else "")
            + (f" e.g. {', '.join(c['examples'])}" if c.get("examples") else "")
            for c in cols
        )
        layer = f", layer {d.layer}" if d.layer else ""
        lines.append(f"- {names[d.id]} ({d.row_count} rows{layer}; dataset {json.dumps(d.name)}): {col_text}")
    text = "\n".join(lines) if lines else "(The workspace has no datasets yet.)"
    return text, tables


# For prompts whose written explanations people rely on instead of reading the SQL or logs themselves.
FULL_DETAIL = (
    "In the written explanations, do not set yourself a word or item target. Keep each point tight, but never shorten "
    "the work by leaving points out: the reader uses it as the full record, so anything omitted is lost to them. "
    "Where a field has its own length limit, keep to that limit."
)
ENGINE_NOTES = (
    "The engine is DuckDB. Queries are read-only: one SELECT (WITH ... SELECT is fine). "
    "Quote column names that aren't plain lowercase identifiers with double quotes. "
    "Use only the tables and columns listed; never invent a table or a column. If the data needed "
    "isn't there, say so in the explanation and return an empty sql string. "
    "Parameters written as {{name}} are placeholders the person fills in; keep any that are present."
)
