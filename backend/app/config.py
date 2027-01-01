import re
from functools import lru_cache
from typing import Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SIGNING_SECRET = "dev-only-signing-secret-change-me-0123456789"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    environment: Literal["development", "production"] = "development"

    # SQLite for quick local dev; docker-compose sets a Postgres URL.
    # The Next.js app (Better Auth) writes users and sessions to the same database.
    database_url: str = "sqlite:///./dev.db"

    @field_validator("database_url")
    @classmethod
    def _psycopg_driver(cls, url: str) -> str:
        """Managed Postgres hands out postgres:// or postgresql:// URLs; SQLAlchemy would read those as
        psycopg2, which isn't installed. Use psycopg 3 (the same URL then works for Vercel and here)."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url

    data_dir: str = "./data"
    # AI (SQL help, the AI Data Engineer). Off when the key is empty: the AI endpoints then say so.
    anthropic_api_key: str = ""
    ai_model: str = "claude-opus-5-6"
    # The data analyst agent (app/ask_agent.py). Off by default: it sends small query results to the model, which the
    # site says AI features don't do, and it charges no AI credits until its cost is measured and priced.
    ask_agent_enabled: bool = False
    # Uploads (beta limits; the browser checks the same size before sending).
    max_upload_bytes: int = 10 * 1024 * 1024
    max_upload_rows: int = 1_000_000
    # Notebooks (app/notebooks.py): one notebook, all of a workspace's, and the rows one can load from a dataset.
    max_notebook_bytes: int = 5 * 1024 * 1024
    max_workspace_notebook_bytes: int = 50 * 1024 * 1024
    notebook_max_rows: int = 500_000
    # Vyuham Hub: the separate service that installs Python packages (hub-runner/). Empty: packages can be searched and
    # checked, not installed. The token is shared with the runner and must be long and random.
    hub_runner_url: str = ""
    hub_runner_token: str = ""
    # What one workspace may keep on the shared data volume, so one customer can't fill it for everyone.
    max_workspace_datasets: int = 200
    max_workspace_bytes: int = 2 * 1024 * 1024 * 1024
    # Earlier versions kept per dataset (time travel, app/versions.py). 0 turns keeping them off.
    dataset_versions_kept: int = 5
    # DuckDB queries running at once in one API process (each may use up to 512 MB). With several
    # processes (WEB_CONCURRENCY), the server-wide limit is processes × this.
    max_concurrent_queries: int = 4
    # Memory one DuckDB query may use. Lower it on small instances (Render free: 512 MB for everything).
    # A number without a unit is megabytes.
    duckdb_memory_limit: str = "512MB"

    @field_validator("duckdb_memory_limit")
    @classmethod
    def _memory_limit_with_unit(cls, value: str) -> str:
        """DuckDB refuses a size without a unit, and only when a query runs: every query then fails on a server that
        looks healthy. Read a bare number as megabytes, and stop at startup on anything that isn't a size."""
        size = re.fullmatch(r"(\d+(?:\.\d+)?)\s*([KMGT](?:i?B)?)?", value.strip(), re.IGNORECASE | re.ASCII)
        if not size or float(size[1]) == 0:
            raise ValueError("DUCKDB_MEMORY_LIMIT must be a size such as 512MB, without quotes")
        return size[0] if size[2] else f"{size[1]}MB"

    # When DuckDB fails with an engine fault (out of memory, internal error), answer from DataFusion with the
    # same masked views (app/engines/router.py). ENGINE_FALLBACK=false turns that off.
    engine_fallback: bool = True
    # Postgres connections per process (the API, each Celery worker and beat each have their own pool).
    # Keep processes × (size + overflow) under the managed database's connection limit.
    db_pool_size: int = 5
    db_max_overflow: int = 10
    # Postgres limits for API requests (app/db.py), set per transaction so they work through Neon's pooler.
    # A slow statement or a transaction left open can't hold a pooled connection forever. The idle limit
    # must stay above the longest non-database wait inside a request that keeps its transaction (an AI
    # call can take minutes). Background workers aren't limited. 0 turns a limit off.
    db_statement_timeout_ms: int = 30_000
    db_idle_in_transaction_timeout_ms: int = 300_000
    # An .xlsx is a zip: a 10 MB file can unpack to gigabytes and take the API down. Refuse workbooks
    # whose contents add up to more than this, before opening them.
    max_xlsx_uncompressed_bytes: int = 150 * 1024 * 1024
    # Per-account / per-address request limits (app/ratelimit.py).
    rate_limit_enabled: bool = True
    # Database connections (app/connectors). Passwords are encrypted with these Fernet keys:
    # comma-separated, newest first, so an old key can stay for decryption while rotating.
    # Generate one with: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    connections_key: str = ""
    # Private and loopback addresses are refused so a connection can't reach our own services.
    # Local development and tests turn this on to reach databases on the same machine.
    connections_allow_private: bool = False
    # Plan limits (app/plans.py) block creating new things only when this is on. Usage is metered and
    # shown either way. Off until paid plans launch, so a deploy never cuts beta users off.
    plan_limits_enforced: bool = False
    # Protecting customers' databases (app/sync.py, app/connectors): one refresh at a time per connection, and never
    # queue for long behind a lock on their side.
    sync_one_per_connection: bool = True
    source_lock_timeout_ms: int = 5_000
    # Shown in the connect dialog so customers can allowlist our outbound address in their firewall.
    public_egress_ip: str = ""
    # Background jobs (alerts, automations, reports) run on a Celery worker fed by Redis.
    # Without REDIS_URL (local dev), the API runs them in a thread instead: one process only.
    redis_url: str = ""
    # Optional separate Redis for the query result cache (app/cache.py), e.g. one with allkeys-lru, so cached
    # results can never fill the job queue's Redis. Empty = use REDIS_URL.
    cache_redis_url: str = ""
    worker_concurrency: int = 2
    # Replace a worker process after this many jobs, or once it holds more than this much memory (checked after
    # each job): pandas, DuckDB and PDF rendering can leave memory behind that a long-lived process never returns.
    worker_max_tasks_per_child: int = 200
    worker_max_memory_per_child_mb: int = 1024
    # The in-process fallback; off in tests and ignored when REDIS_URL is set.
    scheduler_enabled: bool = True
    # Email through Resend; without a key, emails are only logged (local dev).
    resend_api_key: str = ""
    email_from: str = "Vyuham <onboarding@resend.dev>"
    # Public URL of the web app, for links in emails. Its origin is also the one browser origin allowed to
    # send cookie-authenticated writes (app/csrf.py).
    app_url: str = "http://localhost:3000"
    # Extra web origins allowed to send cookie-authenticated writes, comma-separated (e.g. a custom domain
    # next to the Vercel one). `*` matches part of one DNS label, e.g. https://vyuham-*-myteam.vercel.app for
    # preview deployments: only add a pattern whose matches nobody else can register.
    trusted_origins: str = ""
    # Optional: check invite addresses with a self-hosted Reacher (app/email_check.py). Off when empty.
    # Invitations expire after this many days.
    invite_ttl_days: int = 7
    # Postgres row-level security is a second wall behind the app's workspace checks. It only works when
    # the API connects as a role that isn't a superuser and lacks BYPASSRLS; in production the API refuses
    # to start otherwise, unless this is turned off (see DEPLOY.md).
    rls_enforce: bool = True
    reacher_url: str = ""
    reacher_secret: str = ""

    # Signs short-lived links: the print page a PDF report is rendered from, report downloads.
    signing_secret: str = DEV_SIGNING_SECRET
    # Where the report worker's headless browser opens the print page (in Docker: the frontend
    # container, which proxies /api to the backend).
    print_base_url: str = "http://localhost:3000"
    # PDF reports: "forme" (the web app renders them, no browser) or "chromium" (print the page in a
    # headless browser). With the fallback on, a Forme failure retries that report in Chromium.
    pdf_renderer: Literal["forme", "chromium"] = "forme"
    pdf_chromium_fallback: bool = True
    # Generated report files: "local" (under DATA_DIR/reports) or "s3" (any S3-compatible store,
    # e.g. MinIO; needs `pip install boto3`).
    report_storage: Literal["local", "s3"] = "local"
    # Datasets, their versions, original uploads and trained models (app/files.py): "local" (only under DATA_DIR) or
    # "s3" (the S3_* bucket holds the master copy and DATA_DIR is a cache, so losing the disk loses nothing).
    dataset_storage: Literal["local", "s3"] = "local"
    s3_bucket: str = ""
    s3_endpoint_url: str = ""
    s3_region: str = "us-east-1"
    s3_access_key: str = ""
    s3_secret_key: str = ""
    report_retention_days: int = 30
    report_max_rows: int = 1_000_000
    # Predict a column (app/ml): labelled rows a model trains on at most; more are sampled. Sized for a 512 MB API.
    ml_max_train_rows: int = 20_000
    # A pipeline run still going after this long is stopped and says so (app/pipelines.py). Below the worker's own
    # limits (app/worker.py), so the run ends with a reason instead of being killed.
    pipeline_max_seconds: int = 270
    # Rows a model in use predicts at most. Measured 2026-12-25: 250,000 rows peak at about 390 MB, 1,000,000 at 710 MB.
    ml_max_score_rows: int = 250_000
    # The same cap when a model trains in the customer's Kubeflow, which has its own memory (app/ml/kubeflow.py).
    ml_kubeflow_max_train_rows: int = 500_000
    # Where a Kubeflow step reaches this API. Empty uses the web app's proxy, APP_URL + "/api".
    ml_jobs_url: str = ""

    # Support: Vyuham staff who can see every ticket, write help articles and post incidents.
    # Comma-separated emails, matched against the signed-in (Better Auth) address.
    support_staff_emails: str = ""
    # Error tracking with the Sentry SDK, sent to a self-hosted GlitchTip (MIT). Off when empty.
    sentry_dsn: str = ""
    sentry_traces_sample_rate: float = 0.0
    release: str = ""
    # Shared secret GlitchTip sends with its webhook (?secret=... on the webhook URL). Webhook is off when empty.
    glitchtip_webhook_secret: str = ""
    # Product analytics with PostHog (app/product_analytics.py). Off when the token is empty. The token is a public key.
    posthog_project_token: str = ""
    posthog_host: str = "https://us.i.posthog.com"
    # Status page: where the scheduler pings the API's /health/live. Empty = the check runs inside
    # the API process (no-Redis dev), so a finished check already proves the API is up.
    status_api_url: str = ""
    status_retention_days: int = 90

    @property
    def allowed_origins(self) -> list[str]:
        """APP_URL's origin plus TRUSTED_ORIGINS, lowercased, without trailing slashes."""
        from urllib.parse import urlsplit

        p = urlsplit(self.app_url)
        found = [f"{p.scheme}://{p.netloc}".lower()] if p.scheme and p.netloc else []
        return found + [o.strip().rstrip("/").lower() for o in self.trusted_origins.split(",") if o.strip()]

    @property
    def staff_emails(self) -> set[str]:
        return {e.strip().lower() for e in self.support_staff_emails.split(",") if e.strip()}

    def _check_connections_key(self) -> None:
        """A malformed key would otherwise only surface when the first password is saved."""
        from cryptography.fernet import Fernet

        for key in (k.strip() for k in self.connections_key.split(",")):
            if not key:
                continue
            try:
                Fernet(key.encode())
            except ValueError:  # includes binascii.Error; the key itself is never repeated in the message
                raise ValueError("CONNECTIONS_KEY must be one or more Fernet keys, separated by commas") from None

    @model_validator(mode="after")
    def _production_is_safe(self):
        """Fail at startup rather than run production on development defaults."""
        self._check_connections_key()
        if self.dataset_storage == "s3" and not (self.s3_bucket and self.s3_access_key and self.s3_secret_key):
            raise ValueError("DATASET_STORAGE=s3 needs S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY")
        if self.environment == "production":
            if self.database_url.startswith("sqlite"):
                raise ValueError("ENVIRONMENT=production needs DATABASE_URL pointing at Postgres, not SQLite")
            if self.data_dir in ("./data", "data"):
                raise ValueError("ENVIRONMENT=production needs DATA_DIR set to a persistent volume path")
            if self.signing_secret == DEV_SIGNING_SECRET or len(self.signing_secret) < 32:
                raise ValueError("ENVIRONMENT=production needs SIGNING_SECRET set to a random string of 32+ characters")
            if not self.connections_key.strip():
                raise ValueError("ENVIRONMENT=production needs CONNECTIONS_KEY (a Fernet key) to store database passwords")
            if self.connections_allow_private:
                raise ValueError("CONNECTIONS_ALLOW_PRIVATE must stay off in production")
            if not self.app_url.startswith("https://") or "localhost" in self.app_url or "127.0.0.1" in self.app_url:
                raise ValueError("ENVIRONMENT=production needs APP_URL set to the web app's public https:// address (links in emails use it)")
        return self

    def production_warnings(self) -> list[str]:
        """Optional settings whose absence quietly degrades production. Logged at startup, not fatal."""
        if self.environment != "production":
            return []
        warnings = []
        if not self.resend_api_key:
            warnings.append("RESEND_API_KEY is empty: invitation, alert and report emails are only logged, never sent.")
        if not self.sentry_dsn:
            warnings.append("SENTRY_DSN is empty: unhandled errors are only in the logs, nobody is notified.")
        if not self.redis_url:
            warnings.append("REDIS_URL is empty: background jobs run inside the API process. Run one API container only.")
        return warnings


@lru_cache
def get_settings() -> Settings:
    return Settings()
