"""Product analytics with the PostHog Python SDK. Off unless POSTHOG_PROJECT_TOKEN is set.

One client per process, built when this module is first imported (which is when the app is built, so
app/main.py can add PosthogASGIMiddleware before the app starts). Call sites import `posthog_client`
and guard on `if posthog_client:`; it is None when no token is configured.

This is not `app/analytics/` (the formula / semantic layer package): that name is taken.
"""

from __future__ import annotations

import atexit
import logging
from typing import Any, Optional

from posthog import Posthog, identify_context

from app.config import get_settings

log = logging.getLogger("app.product_analytics")


def _build_client() -> Optional[Posthog]:
    s = get_settings()
    token = s.posthog_project_token.strip()
    if not token:
        # Production stays a no-op; elsewhere say so, since events are silently missed otherwise.
        if s.environment != "production":
            log.warning(
                "POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, "
                "this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured"
            )
        return None
    client = Posthog(
        token,
        host=s.posthog_host or None,
        enable_exception_autocapture=True,
    )
    atexit.register(client.shutdown)
    return client


posthog_client: Optional[Posthog] = _build_client()


def identify_request(user_id: str) -> None:
    """Attribute everything this request reports (events and captured errors) to the signed-in user.

    Binds the opaque user id to the context PosthogASGIMiddleware opened for the request. Never raises.
    """
    if posthog_client is None or not user_id:
        return
    try:
        identify_context(str(user_id))
    except Exception:
        log.exception("posthog identify failed")


def track(event: str, properties: dict[str, Any] | None = None) -> None:
    """Capture an event for the signed-in user of this request (identity comes from the request context).

    Never raises: analytics must not break the action it describes. Properties must never hold PII.
    """
    if posthog_client is None:
        return
    try:
        posthog_client.capture(event, properties=properties or {})
    except Exception:
        log.exception("posthog capture failed")


# Privacy mode for LLM calls: False (default) sends metadata only (model, tokens, latency, errors); True also sends prompt and completion text, which hold workspace schemas and user requests.
# https://posthog.com/docs/ai-observability/privacy-mode
LLM_CAPTURE_CONTENT = False


def capture_generation(
    *,
    distinct_id: str | None,
    trace_id: str,
    span_name: str,
    model: str | None,
    system: str,
    prompt: str,
    output_text: str | None = None,
    input_tokens: int | None = None,
    output_tokens: int | None = None,
    cache_read_tokens: int | None = None,
    cache_creation_tokens: int | None = None,
    latency_s: float | None = None,
    stop_reason: str | None = None,
    max_tokens: int | None = None,
    error: str | None = None,
    http_status: int | None = None,
) -> None:
    """Report one LLM call as a PostHog `$ai_generation` event (AI Observability, manual capture).

    The Anthropic call in app/ai.py goes through `client.beta.messages`, which PostHog's wrapper client does
    not cover, so the call is reported by hand. Never raises and never waits: the SDK sends in the background.
    Metadata only by default; prompt and completion text is sent only when LLM_CAPTURE_CONTENT is True.
    """
    if posthog_client is None:
        return
    try:
        props: dict[str, Any] = {
            "$ai_trace_id": trace_id,
            "$ai_session_id": None,  # one-shot requests, not a conversation
            "$ai_span_name": span_name,
            "$ai_model": model,
            "$ai_provider": "anthropic",
            "$ai_input_tokens": input_tokens,
            "$ai_output_tokens": output_tokens,
            "$ai_latency": latency_s,
            "$ai_stream": False,
            "$ai_max_tokens": max_tokens,
            "$ai_stop_reason": stop_reason,
        }
        if cache_read_tokens is not None:
            props["$ai_cache_read_input_tokens"] = cache_read_tokens
        if cache_creation_tokens is not None:
            props["$ai_cache_creation_input_tokens"] = cache_creation_tokens
        if http_status is not None:
            props["$ai_http_status"] = http_status
        if LLM_CAPTURE_CONTENT:
            props["$ai_input"] = [{"role": "system", "content": system}, {"role": "user", "content": prompt}]
            if output_text is not None:
                props["$ai_output_choices"] = [{"role": "assistant", "content": [{"type": "text", "text": output_text}]}]
        if error is not None:
            props["$ai_is_error"] = True
            props["$ai_error"] = error
        kwargs: dict[str, Any] = {"distinct_id": str(distinct_id)} if distinct_id else {}
        posthog_client.capture_ai("$ai_generation", properties=props, **kwargs)
    except Exception:
        log.exception("posthog ai capture failed")


def flush_analytics() -> None:
    """Send queued events (API shutdown). Never raises: analytics must not break shutdown."""
    if posthog_client is None:
        return
    try:
        posthog_client.flush()
    except Exception:
        log.exception("posthog flush failed")
