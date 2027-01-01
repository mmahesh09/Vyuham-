from contextlib import asynccontextmanager

import logging

import duckdb
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse
from posthog.integrations.asgi import PosthogASGIMiddleware
from sqlalchemy.exc import InterfaceError, OperationalError, TimeoutError as PoolTimeout

from app.product_analytics import flush_analytics, posthog_client
from app.posthog_logs import get_logger as get_posthog_logger, shutdown_logs
from app.config import get_settings
from app.csrf import OriginCheckMiddleware
from app.db import PoolGate, get_db
from app.errors import capture
from app.ratelimit import RateLimitMiddleware
from app.request_id import RequestIdMiddleware
from app.errors import setup_error_tracking
from app.files import StorageError
from app.routers import account, ai, ml, ml_jobs, enquiry, alerts, invitations, onboarding, organizations, pilots, ask, connections, connector_store, hub, hub_publish, hub_python, dashboards, data_platform, datasets, dynamic_tables, engineering, governance, health, hooks, kb, me, metrics, notebooks, pipelines, presence, profile, reports, showcase, sql_lab, status_page, support, syncs, team, templates, usage
from app.scheduler import Scheduler
from app.telemetry import configure_logging, count, current_trace_id, record_error, scrub, setup_telemetry


log = logging.getLogger("app.main")
# uvicorn only configures its own loggers; give the app's a handler (with the trace id on every line).
configure_logging()


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    from app.db import check_rls_role, engine

    for warning in settings.production_warnings():
        log.warning("config: %s", warning)

    check_rls_role(engine)
    # With Redis, the Celery worker and beat run jobs; the thread is only for local dev without it.
    scheduler = Scheduler() if settings.scheduler_enabled and not settings.redis_url else None
    if scheduler:
        scheduler.start()
    # PostHog Logs: only lines written to this dedicated logger are exported. Emit and move on.
    get_posthog_logger().info("api_started", extra={"environment": settings.environment, "scheduler_thread": scheduler is not None})
    yield
    if scheduler:
        scheduler.stop()
    get_posthog_logger().info("api_shutting_down")
    shutdown_logs()  # flush queued PostHog logs (bounded by a short timeout)
    flush_analytics()  # send queued PostHog events before the process exits
    engine.dispose()  # close pooled database connections on shutdown instead of letting them time out
    log.info("shutdown complete")


# The Next.js frontend proxies /api/* to this app, so the browser sees one
# origin and no CORS setup is needed.
# In production the interactive docs are off: the API's address is public, and the docs map every route.
_docs = get_settings().environment != "production"
app = FastAPI(
    title="AI Dashboards API", version="0.1.0", lifespan=lifespan,
    docs_url="/docs" if _docs else None, redoc_url="/redoc" if _docs else None, openapi_url="/openapi.json" if _docs else None,
)
# Added first so it sits inside the rate limiter: rejected requests never take a slot.
app.add_middleware(PoolGate)
app.add_middleware(RateLimitMiddleware)
# Outside the rate limiter: a forged cross-site write is refused before it counts against anyone.
app.add_middleware(OriginCheckMiddleware)
# Product analytics (PostHog), only when POSTHOG_PROJECT_TOKEN is set. Captures unhandled request exceptions too.
app.state.posthog = posthog_client
if posthog_client is not None:
    app.add_middleware(PosthogASGIMiddleware, client=posthog_client)
# Added last, so it's the outermost of ours: the id covers time spent queued in PoolGate and the rate limiter.
app.add_middleware(RequestIdMiddleware)
# Tracing (OpenTelemetry), only when OTEL_EXPORTER_OTLP_ENDPOINT is set. celery=True traces the jobs the API queues.
setup_telemetry("vyuham-api", app=app, celery=True)
# Error tracking (Sentry SDK -> self-hosted GlitchTip), only when SENTRY_DSN is set.
setup_error_tracking("vyuham-api")

app.include_router(me.router)
app.include_router(onboarding.router)
app.include_router(organizations.router)
app.include_router(invitations.router)
app.include_router(data_platform.router)  # before datasets: /datasets/derived and /datasets/url aren't dataset ids
app.include_router(datasets.router)
app.include_router(syncs.router)
app.include_router(connections.router)
app.include_router(hooks.router)
app.include_router(hooks.public)
app.include_router(profile.router)
app.include_router(presence.router)
app.include_router(dashboards.router)
app.include_router(dashboards.public)
app.include_router(ask.router)
app.include_router(metrics.router)
app.include_router(templates.router)
app.include_router(team.router)
app.include_router(sql_lab.router)
app.include_router(ai.router)
app.include_router(pipelines.router)
app.include_router(dynamic_tables.router)
app.include_router(engineering.router)
app.include_router(usage.router)
app.include_router(governance.router)
app.include_router(pilots.public)
app.include_router(enquiry.router)
app.include_router(pilots.admin)
app.include_router(showcase.public)
app.include_router(showcase.admin)
app.include_router(alerts.router)
app.include_router(account.router)
app.include_router(health.router)
app.include_router(reports.router)
app.include_router(reports.printer)
app.include_router(support.router)
app.include_router(support.admin)
app.include_router(kb.router)
app.include_router(kb.admin)
app.include_router(status_page.router)
app.include_router(status_page.admin)
app.include_router(ml.router)
app.include_router(ml_jobs.router)
app.include_router(connector_store.router)
app.include_router(connector_store.admin)
app.include_router(hub.router)
app.include_router(hub_python.router)
app.include_router(hub_publish.router)
app.include_router(hub_publish.admin)
app.include_router(notebooks.router)


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    """FastAPI's default 422 repeats what was sent, which can be a password or a key. Say what's wrong only."""
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder([{k: e.get(k) for k in ("type", "loc", "msg")} for e in exc.errors()])})


@app.exception_handler(duckdb.CatalogException)
async def missing_data(request: Request, exc: duckdb.CatalogException):
    """A dataset with no data file (first copy not finished, or failed) has no view to read."""
    if "Table with name ds_" not in str(exc):
        # This handler answers inside the middleware stack, so the exception never reaches PosthogASGIMiddleware; report it here.
        if posthog_client is not None:
            posthog_client.capture_exception(exc)
        return await unhandled_error(request, exc)
    return JSONResponse({"detail": "This dataset has no data yet. Check its status, then refresh it."}, status_code=409)


@app.exception_handler(StorageError)
async def storage_unavailable(request: Request, exc: StorageError):
    """The bucket holding the data files can't be reached. Usually brief, and nothing was changed."""
    logging.getLogger("app.files").error("file storage failed on %s: %s", request.url.path, exc, exc_info=exc)
    return JSONResponse({"detail": "Your data files can't be reached right now. Nothing was changed. Try again in a minute."}, status_code=503)


def _help_for(exc: Exception) -> dict | None:
    try:
        gen = app.dependency_overrides.get(get_db, get_db)()
        db = next(gen)
        try:
            article = support.help_for_title(db, f"{type(exc).__name__}: {exc}")
            return {"slug": article.slug, "title": article.title} if article else None
        finally:
            gen.close()
    except Exception:  # the help lookup must never turn one error into two
        log.exception("help lookup for an unhandled error failed")
        return None


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception) -> JSONResponse:
    """A 500 the person can act on: a reference to quote to support, and the fix when staff have written one up."""
    endpoint = request.scope.get("endpoint")
    module = getattr(endpoint, "__module__", None) or "app"
    # Mark the request's span as failed with a scrubbed exception, and count it by category and module.
    from opentelemetry import trace

    category = record_error(trace.get_current_span(), exc)
    count("vyuham.errors", category=category, module=module)
    ref = capture(exc, module=module)
    # Starlette re-raises this same exception after the response; the OpenTelemetry middleware then records
    # it on the request span. Scrub its message first so emails and credentials never reach telemetry.
    try:
        exc.args = (scrub(str(exc)),)
    except Exception:  # some exception types don't allow it; the Collector scrubs again
        pass
    # When our own database is the problem, asking it for a help article would only wait again.
    help_link = None if isinstance(exc, (OperationalError, InterfaceError, PoolTimeout)) else _help_for(exc)
    # Starlette sends this response from outside the middleware stack, so the request id header is added here.
    request_id = getattr(request.state, "request_id", None)
    return JSONResponse(
        {"detail": "Something went wrong on our side. We have been notified.", "error_ref": ref, "help": help_link,
         "trace_id": current_trace_id(), "request_id": request_id},
        status_code=500,
        headers={"X-Request-ID": request_id} if request_id else None,
    )


@app.get("/", include_in_schema=False)
def root() -> RedirectResponse:
    """This app is an API only; send people who open the bare URL to the interactive docs (dev) or the health check."""
    return RedirectResponse("/docs" if _docs else "/health")
