"""PostHog Logs: a dedicated logger whose records are exported to PostHog over OTLP.

Only lines written to `posthog_logs` (see `get_logger()`) leave the process this way. The app's own loggers
are not attached to this exporter, and the OpenTelemetry providers set up in app/telemetry.py are left
alone: this module builds its own LoggerProvider and never registers it globally. Off unless
POSTHOG_PROJECT_TOKEN is set. Exporting runs in a background thread; nothing here waits on PostHog except
`shutdown_logs()`, which is bounded by a short timeout.

To route the app's existing loggers into the same exporter too, add one line after the handler is built
in `_build()`:  logging.getLogger().addHandler(handler)
"""

from __future__ import annotations

import atexit
import logging
from typing import Optional

from app.config import get_settings

_NAME = "posthog_logs"
_provider = None
_built = False


def _build() -> None:
    global _provider, _built
    if _built:
        return
    _built = True
    logging.getLogger(_NAME).propagate = False  # never reaches the root logger or its handlers
    s = get_settings()
    token = s.posthog_project_token.strip()
    if not token:
        logging.getLogger(_NAME).addHandler(logging.NullHandler())
        return
    try:
        from opentelemetry.exporter.otlp.proto.http._log_exporter import OTLPLogExporter
        from opentelemetry.sdk._logs import LoggerProvider, LoggingHandler
        from opentelemetry.sdk._logs.export import BatchLogRecordProcessor
        from opentelemetry.sdk.resources import Resource

        host = (s.posthog_host or "https://us.i.posthog.com").rstrip("/")
        provider = LoggerProvider(resource=Resource.create({
            "service.name": "vyuham-api",
            "deployment.environment": s.environment,
        }))
        provider.add_log_record_processor(BatchLogRecordProcessor(OTLPLogExporter(
            endpoint=f"{host}/i/v1/logs",
            headers={"Authorization": f"Bearer {token}"},
            timeout=5,
        )))
        handler = LoggingHandler(level=logging.INFO, logger_provider=provider)
        logger = logging.getLogger(_NAME)
        logger.setLevel(logging.INFO)
        logger.addHandler(handler)
        _provider = provider
        atexit.register(shutdown_logs)
    except Exception:  # log export must never stop the app from starting
        logging.getLogger("app.posthog_logs").warning("PostHog log export setup failed; continuing without it", exc_info=True)


def get_logger() -> logging.Logger:
    """The dedicated PostHog logger. A plain no-op logger (no handlers) when no token is configured."""
    _build()
    return logging.getLogger(_NAME)


def shutdown_logs() -> None:
    """Flush and stop the exporter (API shutdown). Never raises."""
    global _provider
    provider, _provider = _provider, None
    if provider is None:
        return
    try:
        provider.shutdown()
    except Exception:
        logging.getLogger("app.posthog_logs").debug("PostHog log shutdown failed", exc_info=True)
