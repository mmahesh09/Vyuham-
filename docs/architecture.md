# Vyuham architecture (as built)

*Current state at 2026-12-12 (`main` after `e22368c`). Describes what exists, not plans; the plan is in
[backend-roadmap.md](backend-roadmap.md). Decisions are recorded in [architecture-decisions/](architecture-decisions/).*

## Shape

One modular monolith (FastAPI) plus Celery workers, behind a Next.js frontend that also runs authentication.

```
Browser ──> Next.js (Vercel)  ── /api/* rewrite ──>  FastAPI API (Render)  ──> Postgres (Neon, RLS)
              │  Better Auth (sessions in Postgres)        │                     ──> Parquet files (DATA_DIR disk)
              │                                            ├─ DuckDB per request (DataFusion fallback)
              │                                            ├─ connectors: customer Postgres / MySQL / SQL Server / Redshift
              │                                            └─ Redis (optional): cache, rate limits, Celery broker
              └─ print pages for PDF reports               Celery workers: default · ml · ai · sandbox queues (when Redis is set)
```

Without `REDIS_URL` the API runs scheduled work in an in-process thread (`app/scheduler.py`) and keeps cache and
rate limits in memory. That's why production runs **one process** (`WEB_CONCURRENCY=1`, `render.yaml`).

## Components and owners

| Responsibility | Code | Notes |
|---|---|---|
| HTTP layer | `app/main.py`, 31 routers in `app/routers/` | Middleware order: `PoolGate` → `RateLimitMiddleware` → `OriginCheckMiddleware` (CSRF) → PostHog |
| Identity | `app/security.py` `current_user` | Validates the Better Auth session cookie against `session`/`user` tables (one query per request) |
| Tenancy | `app/tenancy.py`, `app/db.py` `apply_rls`, `app/rls.py` | Transaction-local `app.workspace_id`; Postgres policy `tenant_isolation`; API role must lack BYPASSRLS (`check_rls_role`) |
| Permissions | `app/permissions.py`, per-router `_editor`/`_owner` helpers | Roles: owner, admin, data engineer, editor, viewer |
| Governance | `app/governance.py` | Masking and hidden columns compiled into DuckDB views; PII scan; classifications |
| Datasets | `app/ingest.py`, `app/routers/datasets.py` | Upload → parse and type inference → Parquet at `DATA_DIR/<workspace>/<dataset>.parquet`; originals kept under `_uploads` |
| Query | `app/query.py` | `connect()` builds a sandboxed in-memory DuckDB with one typed, masked view per dataset; `run_spec`, `run_sql`, `page_rows`, `stream_rows` |
| Engines | `app/engines/` | `router.run`: DuckDB first; DataFusion on memory or fault errors; circuit breakers; engine recorded per query |
| Result cache | `app/cache.py` | Redis or in-process LRU; key = query + data version + `view_signature` (role-specific view SQL), so results are permission-scoped; 10 min TTL, results ≤ 2,000 rows |
| Pipelines | `app/pipelines.py`, `app/pipeline_steps.py` | Step graph compiled to DuckDB; runs, versions, retries |
| Quality, lineage, metrics | `app/quality.py`, `app/routers/lineage.py`, `app/routers/metrics.py` | |
| Connectors | `app/connectors/` | Registry with test, introspect, extract and `interrupt`; credentials encrypted with MultiFernet (`app/crypto.py`) |
| Jobs | `app/jobs.py`, `app/worker.py`, `app/scheduler.py` | Celery with `acks_late`, `reject_on_worker_lost`, prefetch 1, transient autoretry, soft time limits |
| AI and ML | `app/ai.py`, `app/genai/`, `app/ml/`, `app/guardrails/` | Anthropic API behind `ANTHROPIC_API_KEY`; ML on the `ml` queue |
| Observability | `app/telemetry.py`, `app/errors.py` | OTel traces and counters over OTLP, scrubbed structured logs, `error_ref` on 500s, `/health/live` and `/health/ready` |
| Schema | `app/models.py` (68 tables), `migrations/` | Alembic owns every table, including Better Auth's; CI runs up/down/up on Postgres |

## Request path of a chart

1. `PoolGate` admits the request if a DB connection slot is free; the rate limiter checks the account and route.
2. `current_user` loads the session; the workspace is set for RLS.
3. The router loads the dataset and the role's access map, then calls `query.connect()`, which creates a new
   DuckDB connection and a view for **every** dataset in the workspace.
4. `cache.cached_at` returns a cached result or runs the query through `engines.router.run` inside `QUERY_SLOTS`
   (4 at a time, 10 s timeout).
5. The execution is logged to `query_executions` with the engine that answered.

## Limits that shape the design today

- One API process; datasets on one disk; no Redis in production → no horizontal scaling (roadmap finding #2).
- Per-request DuckDB setup cost grows with the workspace's dataset count (finding #3, measured).
- Customer SQL only ever runs in DuckDB/DataFusion over Parquet or in the customer's own database, never in Vyuham's Postgres.
