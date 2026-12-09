"""Refuse cross-site writes that carry the session cookie (cross-site request forgery).

The browser reaches this API through the web app's /api proxy, so every legitimate write comes from the
web app's own origin. Better Auth's cookie is SameSite=Lax, which already keeps it off cross-site POSTs;
this is the second wall, for older browsers and for sibling subdomains (which count as "same site").

Only requests that carry a session cookie are checked: webhooks and server-to-server calls send none, and
without the cookie a forged request has no one to act as.
"""

from __future__ import annotations

import re
from functools import lru_cache

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.config import get_settings
from app.security import SESSION_COOKIES

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
_LOCAL = re.compile(r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$")
_REFUSED = {"detail": {"code": "csrf_blocked", "message": "This request came from another site, so it was blocked. Reload the page and try again."}}


@lru_cache(maxsize=64)
def _pattern(allowed: str) -> re.Pattern[str]:
    # `*` stands for part of one DNS label: letters, digits and hyphens, never a dot.
    return re.compile("^" + "[a-z0-9-]+".join(re.escape(p) for p in allowed.split("*")) + "$")


def origin_allowed(origin: str) -> bool:
    s = get_settings()
    origin = origin.strip().rstrip("/").lower()
    if s.environment != "production" and _LOCAL.match(origin):
        return True  # local dev on any port, via localhost or 127.0.0.1
    return any(_pattern(a).match(origin) if "*" in a else origin == a for a in s.allowed_origins)


def forged(headers: dict[str, str]) -> bool:
    """True when a browser says the request came from another site."""
    if headers.get("sec-fetch-site") == "cross-site":
        return True
    origin = headers.get("origin")
    if origin is None:
        return False  # not sent by a browser (old browsers fall back on SameSite)
    return origin == "null" or not origin_allowed(origin)


def _has_session_cookie(cookie_header: str) -> bool:
    names = {part.split("=", 1)[0].strip() for part in cookie_header.split(";")}
    return any(n in names for n in SESSION_COOKIES)


class OriginCheckMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] not in SAFE_METHODS:
            headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
            if _has_session_cookie(headers.get("cookie", "")) and forged(headers):
                await JSONResponse(_REFUSED, status_code=403)(scope, receive, send)
                return
        await self.app(scope, receive, send)
