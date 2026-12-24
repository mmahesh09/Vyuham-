"""X-Request-ID on every request (backend roadmap finding #12), so a person's report can be matched to the
API's log lines and trace.

An incoming X-Request-ID is kept when it looks like an id (a proxy or the frontend made it); anything else is
replaced, so a client can't put arbitrary text into our logs. The id is:
- returned in the X-Request-ID response header (the 500 handler in app/main.py adds it to its own response,
  which Starlette sends from outside this middleware);
- on the request's span as `vyuham.request_id`;
- on every log line written while the request runs (`request=<id>`, app/telemetry.py).
"""

from __future__ import annotations

import re
import uuid
from contextvars import ContextVar

from opentelemetry import trace

HEADER = "X-Request-ID"
_VALID = re.compile(r"[A-Za-z0-9._-]{8,64}")
_current: ContextVar[str | None] = ContextVar("request_id", default=None)


def current_request_id() -> str | None:
    return _current.get()


def _incoming(scope) -> str | None:
    for name, value in scope.get("headers") or ():
        if name == b"x-request-id":
            text = value.decode("latin-1")
            return text if _VALID.fullmatch(text) else None
    return None


class RequestIdMiddleware:
    """Pure ASGI, so it adds nothing to streamed responses beyond one header."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        rid = _incoming(scope) or uuid.uuid4().hex
        scope.setdefault("state", {})["request_id"] = rid  # request.state.request_id, for the 500 handler
        trace.get_current_span().set_attribute("vyuham.request_id", rid)

        async def send_with_id(message):
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() != b"x-request-id"]
                message["headers"] = [*headers, (b"x-request-id", rid.encode())]
            await send(message)

        token = _current.set(rid)
        try:
            await self.app(scope, receive, send_with_id)
        finally:
            _current.reset(token)
