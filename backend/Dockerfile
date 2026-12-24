# API (also used for beat and flower): no browser needed.
FROM python:3.14-slim AS api
# Logs straight to stdout (no buffering), no .pyc writes into the read-only app folder, and one shared
# place for the worker's Chromium so the non-root user can find it.
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
# Debian security fixes newer than the base image (glibc, openssl, zstd, zlib, ...): image scans flag them otherwise.
# The image's own setuptools (CVE-2025-47273) is handled below.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir --upgrade "setuptools>=78.1.1"
COPY requirements.txt .
# pip is only needed to build the image. It carries its own old copies of msgpack, setuptools and urllib3
# (pip/_vendor) that image scans flag, and nothing runs it at runtime, so it is removed afterwards.
RUN pip install --no-cache-dir -r requirements.txt && python -m pip uninstall -y pip
COPY . .
# Run as an unprivileged user: a bug in a parser or a dependency then can't touch the rest of the container.
# /data is created here so a new named volume inherits this ownership.
RUN useradd --system --uid 10001 --no-create-home --home-dir /app vyuham && mkdir -p /data && chown vyuham /data
USER vyuham
EXPOSE 8000
# WEB_CONCURRENCY API processes (default 2): one Python process uses one core, so a heavy upload or
# dashboard no longer slows every other request. Scheduled jobs are claimed in the database, so
# several processes never run the same one. On SIGTERM, uvicorn stops accepting connections and gives
# requests in flight GRACEFUL_TIMEOUT seconds to finish (keep it under the platform's stop grace period).
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers ${WEB_CONCURRENCY:-2} --timeout-graceful-shutdown ${GRACEFUL_TIMEOUT:-25}"]

# Worker: the same app plus headless Chromium, which renders PDF reports from the print page.
FROM api AS worker
USER root
RUN playwright install --with-deps chromium && rm -rf /var/lib/apt/lists/*
USER vyuham
# Celery's warm shutdown on SIGTERM: finish running jobs, take no new ones. A job cut off by the platform's
# kill is re-delivered (task_acks_late), so nothing is lost.
CMD ["celery", "-A", "app.worker", "worker", "--loglevel=info"]

# Render builds the last stage and can't pick a target. This one is the API image only: Docker skips the
# worker stage and its Chromium install. Render's free setup runs jobs in the API process, with
# PDF_CHROMIUM_FALLBACK=false (render.yaml). Compose and CI name their targets, so they're unaffected.
FROM api AS render
# Migrations, then the API on Render's $PORT, so the service needs no Docker Command set in the dashboard.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers ${WEB_CONCURRENCY:-1} --timeout-graceful-shutdown ${GRACEFUL_TIMEOUT:-25}"]
