"""Request rate limits for the API, so one account or one link can't flood it.

Built on `limits` (the engine behind slowapi) as one middleware with a table of path rules, so the
routers don't need a `request` argument for each limited endpoint. Counters are kept in Redis when
REDIS_URL is set (shared by every API process) and in memory otherwise (local dev, tests).

Who is counted:
- signed-in requests: the Better Auth session (hashed), so people behind one office IP don't share a budget;
- routes that work without signing in, and everyone else: the first X-Forwarded-For address, else the
  connecting address. A session cookie isn't checked here, so on these routes it can't earn a fresh budget. Browsers reach the API
  through the Next.js proxy, so the connecting address is the proxy's; X-Forwarded-For carries the
  visitor's. That header can be forged by a client that calls the API directly, which only lets them
  spread their own requests over more budgets, so anonymous limits are a speed bump, not a wall.

If Redis is down, requests are let through (and logged) rather than taking the whole API down with it.
The middleware talks to Redis with the async client and short timeouts, so a slow or hung Redis never
blocks the event loop that serves every request; after a failure it stops asking for SKIP_AFTER_FAILURE
seconds instead of paying the timeout on each request.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import time
from functools import lru_cache

from limits import RateLimitItem, parse
from limits.aio.storage import RedisStorage as AsyncRedisStorage
from limits.aio.strategies import MovingWindowRateLimiter as AsyncMovingWindowRateLimiter
from limits.storage import MemoryStorage, Storage, storage_from_string
from limits.strategies import MovingWindowRateLimiter
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.config import get_settings
from app.security import session_token

log = logging.getLogger("app.ratelimit")

# (method or "*", path prefix, limit). The first match wins; DEFAULT applies to everything else.
RULES: list[tuple[str, str, str]] = [
    ("*", "/health", ""),  # never limited: Docker and uptime checks
    ("POST", "/pilot-requests", "5/hour"),  # public pilot form, no sign-in
    ("POST", "/enquiry", "30/hour"),  # website chat, no sign-in; each question is a model call (daily cap in app/enquiry.py)
    ("POST", "/datasets/url", "5/minute"),  # the server downloads the link
    ("POST", "/datasets", "10/minute"),  # uploads
    ("PUT", "/datasets/", "10/minute"),  # replace a dataset's file
    ("POST", "/exports", "10/minute"),
    ("GET", "/account/export", "5/minute"),
    ("*", "/public/", "60/minute"),  # share links, no sign-in
    ("*", "/report-files/", "60/minute"),  # signed download links, no sign-in
    ("*", "/print/", "120/minute"),  # print token pages (the PDF renderer loads a few per report)
    ("POST", "/invitations/accept", "30/minute"),
    ("GET", "/invitations/lookup/", "30/minute"),  # public invite page, no sign-in needed
    ("POST", "/invitations", "30/hour"),  # each invitation (and resend) sends an email
    ("POST", "/onboarding/organization", "10/hour"),
    ("POST", "/workspaces", "30/hour"),
    ("POST", "/notebooks", "60/minute"),
    ("GET", "/notebooks/data/", "30/minute"),  # a whole dataset, for a notebook
    ("POST", "/sql/", "60/minute"),
    # Expensive work (from the rate-limit review in PR #4): AI answers, chart previews, new dashboards.
    ("POST", "/formulas/", "120/minute"),  # validation runs as people type
    ("POST", "/metrics", "60/minute"),
    ("POST", "/ask/agent", "5/minute"),  # several model calls each (app/ask_agent.py)
    ("POST", "/ask", "30/minute"),  # each question parses the text and runs DuckDB queries
    ("POST", "/charts/preview", "120/minute"),
    ("POST", "/templates/", "30/hour"),  # applying a template builds a whole dashboard
    ("POST", "/reports/", "30/hour"),  # report runs render PDFs in the worker
    # Database connections: each request opens a connection to the customer's database.
    ("POST", "/connections/", "20/minute"),  # test, create, first sync
    ("GET", "/connections/", "60/minute"),  # table lists and previews
    # The Hub: installs, tests and browsing open connections to customers' systems; package lookups call PyPI.
    ("POST", "/hub/v1/plugins/", "40/minute"),
    ("PUT", "/hub/v1/plugins/", "30/minute"),
    ("GET", "/hub/v1/python/search", "120/minute"),  # search-as-you-type, answered from a local file
    ("GET", "/hub/v1/python/", "90/minute"),
    ("*", "/hub/v1/python/", "40/minute"),
    ("POST", "/hub/v1/manifests/", "30/minute"),
    ("*", "/hub/v1/publisher", "30/minute"),
    ("POST", "/support/webhooks/", "120/minute"),  # GlitchTip; checked by shared secret
    ("POST", "/hooks/", "30/minute"),  # refresh hooks from customers' pipelines, no sign-in
    ("POST", "/support/attachments", "30/minute"),  # files on requests and replies (10 MB each)
    ("POST", "/support/", "20/minute"),  # new tickets and replies
    ("GET", "/support/errors/", "60/minute"),  # error-screen help lookup, no sign-in
    ("POST", "/kb/", "30/minute"),  # helpful votes, deflections
    ("GET", "/kb/", "120/minute"),  # public help center and search-as-you-type
    ("GET", "/status", "60/minute"),  # public status page
    ("GET", "/showcase/", "120/minute"),  # the website's "Trusted by" companies and their logos
    ("GET", "/connectors/status", "60/minute"),  # the website's integration grid
]
DEFAULT = "300/minute"
ANONYMOUS_ROUTES = ("/enquiry", "/pilot-requests", "/invitations/lookup/", "/public/", "/report-files/", "/print/", "/support/errors/", "/support/webhooks/", "/hooks/", "/kb/", "/status", "/connectors/status", "/showcase/")


def _rule(method: str, path: str) -> tuple[str, str] | None:
    """(bucket name, limit) for this request, or None when it isn't limited."""
    method = "GET" if method == "HEAD" else method  # FastAPI answers HEAD by running the GET endpoint
    for m, prefix, limit in RULES:
        if (m == "*" or m == method) and (path == prefix.rstrip("/") or path.startswith(prefix)):
            return (f"{m}:{prefix}", limit) if limit else None
    return ("default", DEFAULT)


def client_key(request: Request) -> str:
    token = None if request.url.path.startswith(ANONYMOUS_ROUTES) else session_token(request)
    if token:
        return "s:" + hashlib.sha256(token.encode()).hexdigest()[:24]
    forwarded = request.headers.get("x-forwarded-for", "")
    ip = forwarded.split(",")[0].strip() or (request.client.host if request.client else "unknown")
    return "ip:" + ip


@lru_cache
def _parsed(limit: str) -> RateLimitItem:
    return parse(limit)


REDIS_TIMEOUT = 0.5  # seconds per Redis call; a counter isn't worth making anyone wait longer
SKIP_AFTER_FAILURE = 30.0  # after a Redis failure, let requests through unchecked for this long

_storage: Storage | None = None
_async_storage: AsyncRedisStorage | None = None
_redis_down_until = 0.0


def storage() -> Storage:
    """Blocking storage, for `hit` from sync code (it runs on a worker thread) and the in-memory middleware."""
    global _storage
    if _storage is None:
        url = get_settings().redis_url
        _storage = (
            storage_from_string(url, socket_timeout=REDIS_TIMEOUT, socket_connect_timeout=REDIS_TIMEOUT) if url else MemoryStorage()
        )
    return _storage


def _async_redis() -> AsyncRedisStorage:
    """Async Redis storage for the middleware. Same keys as `storage()`, so both count against one budget.
    Created on first use, inside the server's event loop."""
    global _async_storage
    if _async_storage is None:
        _async_storage = AsyncRedisStorage(
            "async+" + get_settings().redis_url, implementation="redispy",
            socket_timeout=REDIS_TIMEOUT, socket_connect_timeout=REDIS_TIMEOUT,
        )
    return _async_storage


async def _allowed(item: RateLimitItem, bucket: str, key: str) -> bool:
    """Count this request. Never blocks the event loop on Redis; any Redis trouble lets it through."""
    global _redis_down_until
    if not get_settings().redis_url:
        return MovingWindowRateLimiter(storage()).hit(item, bucket, key)  # in memory: no I/O
    if time.monotonic() < _redis_down_until:
        return True
    try:
        return await asyncio.wait_for(AsyncMovingWindowRateLimiter(_async_redis()).hit(item, bucket, key), REDIS_TIMEOUT * 2)
    except Exception:
        _redis_down_until = time.monotonic() + SKIP_AFTER_FAILURE
        log.exception("rate limit check failed; letting requests through for %.0f s", SKIP_AFTER_FAILURE)
        return True


def hit(limit: str, bucket: str, key: str) -> bool:
    """Count one hit against a limit outside the path rules (e.g. a site-wide cap). False when it's spent."""
    return MovingWindowRateLimiter(storage()).hit(_parsed(limit), bucket, key)


def reset() -> None:
    """Forget every counter (tests)."""
    global _storage, _async_storage, _redis_down_until
    _storage, _async_storage, _redis_down_until = None, None, 0.0


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not get_settings().rate_limit_enabled:
            await self.app(scope, receive, send)
            return
        request = Request(scope)
        rule = _rule(request.method, request.url.path)
        if rule is None:
            await self.app(scope, receive, send)
            return
        bucket, limit = rule
        item = _parsed(limit)
        key = client_key(request)
        if not await _allowed(item, bucket, key):
            retry = item.get_expiry()
            response = JSONResponse(
                {"detail": "Too many requests. Wait a minute and try again."},
                status_code=429,
                headers={"Retry-After": str(retry)},
            )
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)
