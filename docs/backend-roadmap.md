# Backend audit and roadmap

*Phase 1 of the enterprise backend program, 2026-12-12. Read-only audit of `main` (after `e22368c`) plus measured
baselines. Earlier audit: [AUDIT-2026-11-21.md](AUDIT-2026-11-21.md). Architecture: [architecture.md](architecture.md).*

## How this was checked

- Read the query, cache, database, security, worker, connector and router code (references below).
- Walked the product as a new user against the local stack: API calls (sign-up, onboarding, upload, rows, profile,
  SQL, saved query, dashboard, PII scan) and a headless Chromium pass over 9 main pages, clicking the primary buttons.
- Measured baselines in-process (commands below). Not measured yet: Postgres latency (local runs use SQLite),
  concurrency under load (T4 load tests), production (the API isn't deployed).

## Baselines

Machine: Intel i5-1335U, 7.7 GB RAM, Windows 11, SQLite, in-process FastAPI TestClient (no network). Compare only on
the same machine.

| Measurement | Result | How |
|---|---|---|
| SQL on one dataset, workspace has 1 dataset | p50 127 ms, p95 162 ms | scratch script: 15 runs of `/sql/run` per size |
| … workspace has 10 datasets | p50 160 ms, p95 207 ms | same |
| … workspace has 50 datasets | **p50 683 ms, p95 825 ms** (5.4×) | same |
| Dashboard, 12 charts, 200k rows, cold cache | median 647 ms | `RATE_LIMIT_ENABLED=false python scripts/bench_dashboard.py --rows 200000 --charts 12 --runs 5` |
| Same, warm cache | median 236 ms | same |
| SQL Lab "Run" in the browser (123 rows, local dev) | 284 ms | headless Chromium |

## Findings

Severity: critical = broken for users now; high = outage or scale risk; medium = security depth or noticeable
latency; low = maintainability.

| # | Sev | Where | Problem | Impact | Fix | Phase |
|---|---|---|---|---|---|---|
| 1 | Critical | `app/routers/datasets.py` `keep_upload` | `relative_to` between an absolute path and a relative `DATA_DIR` (the local default `./data`) raised, so every upload returned 500 | Nothing could be uploaded locally; every screen stayed empty, so the app looked broken | **Fixed in `e22368c`**, with a regression test | done |
| 2 | High | `app/config.py` `data_dir`, `app/scheduler.py`, `render.yaml` | Parquet on one local disk; scheduled jobs in an API thread when Redis is absent; therefore one process, one instance | Single point of failure; deploys and crashes are downtime; can't scale out | Storage interface with R2/S3 for Parquet and uploads (reports already support S3); Redis plus Celery beat in production; 2+ API instances | P2 |
| 3 | High | `app/query.py` `connect` | Each request opens a DuckDB connection and, for **every** dataset in the workspace, `stat`s the file, reads Parquet metadata (`stored_as_text`) and creates a view | Measured: 127 → 683 ms p50 from 1 to 50 datasets for a query on one | **Done** (see [backend-changes.md](backend-changes.md)): SQL builds views only for the tables it names; 50 datasets: 683 → 144 ms p50. Still open: memoize `stored_as_text` by file version | P2 |
| 4 | High | `app/cache.py` `cached_at` | No in-flight coalescing: N identical cold requests run N queries | A team opening the same dashboard queues on 4 query slots → "busy" errors | Single-flight per cache key: Redis `SET NX PX` lease with owner token, waiters wait on the result key, local lock without Redis; same permission-scoped key. Test: 100 concurrent identical requests → 1 execution | P3 |
| 5 | High | `app/db.py` `_make_engine` | No Postgres `statement_timeout` or `idle_in_transaction_session_timeout` | One slow statement or stuck transaction holds a pooled connection; 15 of those and every request fails | **Done** (see [backend-changes.md](backend-changes.md)): per-transaction `SET LOCAL` limits for API sessions (30 s statements, 5 min idle; Neon's pooler drops connection options), none for workers; with #21 | P2 |
| 6 | Medium | `app/routers/datasets.py` `upload_dataset` | Parsing, type inference and the Parquet write run inside the request | A large upload holds an API worker thread for seconds | Keep small files synchronous; above a size threshold, queue a job and show progress | P2 |
| 7 | Medium | `app/rls.py` policy | `app.bypass_rls='on'` is a session setting; any SQL injection on the Postgres path could turn RLS off | Defense in depth (customer SQL never reaches Postgres) | Bypass only through a separate role or SECURITY DEFINER functions | P4 |
| 8 | Medium | — | No API keys or service accounts; only browser sessions | No automation, CI or integrations | Hashed, scoped, expiring keys on `/api/v1`, audited, with rate limits per key | P4 |
| 9 | Medium | `app/security.py` `current_user` | A session and user query on every request | Latency and load on Neon for every call | 30 s cache keyed by token hash; dropped on sign-out, revoke and password reset | P2 |
| 10 | Medium | `app/query.py` `stream_rows` | Exports bypass the engine router | No fallback and no engine record for exports | Route through `engines.router` | P3 |
| 11 | Medium | `app/query.py` `QUERY_SLOTS` | One global pool of 4 slots shared by all workspaces. (Correction: SQL Lab already cancels a running query by `run_id`, `_RUNNING`/`_CANCELLED` in `app/routers/sql_lab.py`; charts and exports can't be cancelled) | One workspace can starve the others | Fair share per workspace; extend cancel to charts and exports; query states in history | P3 |
| 12 | Medium | `app/main.py` | No `X-Request-ID`; metrics only over OTLP | Hard to connect a user report to logs and traces | Request-ID middleware into logs and spans; Prometheus reader on a private port | P7 |
| 13 | Low | `app/routers/*` | Role checks duplicated (`_editor` ×4, `_owner` ×2); routers up to 975 lines mix HTTP and domain logic | Permission checks drift over time | One `require(role)` dependency; extract domain logic when a router is touched | P2 |
| 14 | Low | `app/cache.py` `dataset_version` | Version is file mtime and size | Breaks once files live in object storage | Dataset version id or object ETag (with #2) | P2 |
| 15 | Low | `frontend/src/features/datasets/datasets-table.tsx` | Hydration mismatch: the dataset count renders on the client when React Query already has data, not on the server | "1 Issue" in dev; React re-renders the list (harmless after load) | Render the count only after mount, or prefetch on the server | P2 |
| 16 | Low | SQL Lab editor layout | The Run/AI/Format toolbar overlaps the editor's 5th line | Text under the Run button is unreadable | Give the editor its own height above the toolbar | P2 |
| 17 | Medium | `app/worker.py` `task_routes`, `docker-compose.yml` | Tasks routed to the `sandbox` queue have no consuming worker in any Compose profile | A task sent there waits forever (none is sent today) | Add a `sandbox` worker when the first such task ships, or route to default | P2 |
| 18 | Medium | `docker-compose.yml` redis | The Celery broker runs with persistence off (`--save "" --appendonly no`) | Queued tasks vanish on a Redis restart; `jobs.tick` re-enqueues due jobs and `reap_stuck` clears stale runs, so scheduled work recovers but one-off tasks (exports) are lost | **Done** for Compose: AOF every second on a volume. Still open: persistence on the production Redis when it's chosen | P2 |
| 19 | Low | `app/worker.py` | No `worker_max_tasks_per_child` / `worker_max_memory_per_child` | Memory growth in long-lived workers (pandas, DuckDB) is never reclaimed | **Done**: 200 jobs or 1024 MB per process | P2 |
| 20 | Low | `app/security.py` `current_user`, `current_membership` | 2–3 database round trips before every handler (session, membership, MFA policy) | Latency per request (part of #9) | Cache with #9 | P2 |
| 21 | High | `app/db.py`, `app/routers/sql_lab.py` `run`/`export` | The request's transaction stayed open while DuckDB ran (exports up to 120 s), so #5's idle limit would have killed long exports | Planned fix would break exports | **Done**: `release_connection(db)` ends a read-only transaction before the engine runs (SQL Lab run and export); other routes keep the 5 min idle limit as headroom | P2 |
| 22 | High | `app/ratelimit.py` `RateLimitMiddleware` | Blocking Redis call (no socket timeout) inside async middleware on every request | Event loop blocked per request; a hung Redis stalls the API. Latent until Redis is on | **Done** (see [backend-changes.md](backend-changes.md)): async Redis storage, 0.5 s timeouts, 30 s skip after a failure | P2 |
| 23 | Medium | `app/cache.py` `_client` | 0.5 s timeouts, no circuit breaker | Redis down: ~1 s per cached call | **Done** (see [backend-changes.md](backend-changes.md)): 30 s fallback to the in-process cache after a Redis failure | P2 |
| 24 | Medium | `app/routers/sql_lab.py` `export`, `app/reports/tabular.py` `export_bytes` | Whole file (up to 1M rows) in memory | OOM risk on a 2 GB instance | **Done** (see [backend-changes.md](backend-changes.md)): sent from the temp file; moving big exports to the worker is still open | P2 |
| 25 | Medium | `render.yaml`, `Dockerfile` CMD, `migrations/` | Migrations on every container start; no `lock_timeout` | Races with 2+ instances; lock queues block queries | **Done** (see [backend-changes.md](backend-changes.md)): Render pre-deploy step, advisory lock, 10 s `lock_timeout` | P2 |
| 26 | Low | `app/jobs.py` `_run_job` | `running` set without a conditional claim | Duplicate run possible (e.g. alert email twice) | **Done**: conditional `UPDATE`; abandoned runs (7 min) can be taken over | P2 |
| 27 | Low | `app/routers/support.py` `glitchtip_webhook` | `async def` with blocking DB and email | Stalls the event loop (staff-only, rare) | **Done**: work moved to a thread | P2 |
| 28 | Low | `app/main.py` `unhandled_error` | Help lookup opens a DB session | +10 s on pool-exhaustion 500s | Skip on pool timeouts | P7 |
| 29 | Low | CI, `tests/` | No Redis service, no coverage report | Redis-only bugs unseen | Redis in the Postgres CI job; coverage | P2 |
| 30 | Medium | `docker-compose.prod.yml` redis | One Redis (200 MB, `noeviction`) holds the job queue, the query cache and rate-limit counters | When the cache fills it, Redis refuses writes, including new job messages | **Done** (see [backend-changes.md](backend-changes.md)): `CACHE_REDIS_URL` and a `redis-cache` instance (`allkeys-lru`) in production Compose | P2 |

Checked and **fine**: result-cache isolation (the key includes the role's view SQL), DuckDB sandbox (no external
access, locked config, directory allow-list, 512 MB, no spill), credentials encryption with key rotation, log and
trace scrubbing, Celery reliability settings, pool pre-ping and recycle, upload size caps, RLS role check, tenancy
and RLS tests.

## Deliberately not recommended now

Kubeflow, n8n, Zabbix, a separate API gateway, microservices, and more query engines. None has a workload here that
justifies running it yet; each would add operations work with no measured gain. Revisit with evidence. Trino and
Spark remain customer-owned connections (engines program E3).

## Roadmap

One phase at a time; each ends with tests, benchmarks against the table above, and a review.

- **P2 Foundations:** #2 storage interface plus R2, Redis and beat in production, 2 instances; #5 statement
  timeouts; #3 views only for referenced datasets (target: the 50-dataset query within 20 % of the 1-dataset one);
  #6 queued big uploads; #9 session cache; #13 `require(role)`; #14 versioned cache key; #15, #16 UI fixes.
- **P3 Query intelligence:** #4 single-flight; #11 lifecycle, cancel and fair share; #10 exports through the router;
  query profiles in history.
- **P4 Security and governance:** #8 API keys and service accounts; #7 RLS bypass hardening; cross-tenant tests
  for cache, jobs, exports and connectors; audit coverage.
- **P5 Connectors:** object storage sources and Iceberg (lakehouse program), capability flags, health checks.
- **P6 Data platform:** pipelines, catalog, lineage and quality on the shared metadata.
- **P7 Observability:** #12, dashboards and alerts for latency, errors, pool use, queue depth, cache hit and
  coalescing rates.
- **P8 AI/ML:** the existing ML, GenAI and notebook plans (`docs/ml-platform-plan.md`, program memories).
- **P9 Production readiness:** restore drills, Kubernetes manifests, deployment profiles, runbooks.

## Architecture diagram (current)

```mermaid
flowchart LR
  B[Browser] --> N[Next.js on Vercel<br/>Better Auth]
  N -- "/api/* rewrite" --> A[FastAPI API<br/>one process]
  N --> PG[(Postgres / Neon<br/>RLS)]
  A --> PG
  A --> F[(Parquet on local disk<br/>DATA_DIR)]
  A --> D[DuckDB per request]
  D -. memory/fault .-> DF[DataFusion fallback]
  A --> C[Customer databases<br/>Postgres · MySQL · SQL Server · Redshift]
  A -. optional .-> R[(Redis<br/>cache · rate limits · broker)]
  R --> W[Celery workers<br/>default · ml · ai]
  W --> PG
  W --> F
  A -. OTLP .-> O[OTel collector]
```

## Confirmed defects vs. risks

- **Confirmed (reproduced or measured):** #1 uploads (fixed), #3 query cost growing with dataset count (fixed),
  #15 hydration mismatch, #16 SQL Lab toolbar overlap, #17 sandbox queue without a consumer, #18 non-persistent broker.
- **Risks (by reading the code, not triggered):** #2, #4, #5, #6, #7, #9, #10, #11, #19, #20.

## Scores (1–10, evidence-based, today's code)

| Area | Score | Why |
|---|---|---|
| Architecture | 7 | Clear modules, engine router, queues by workload; limited by state in the process (#2) |
| Backend quality | 7 | 737 tests on SQLite and Postgres, typed models, careful sandboxing; large routers, duplicated role checks (#13) |
| Query performance | 6 | Result cache, slot limits, now scoped views; no coalescing (#4), no fair share (#11) |
| Scalability | 4 | One process, local disk, in-process scheduler without Redis (#2) |
| Security | 7 | RLS with role check, masking in views, CSRF, rate limits, encrypted secrets, scrubbed logs; no API keys (#8), RLS bypass GUC (#7) |
| Multi-tenancy | 7 | RLS plus workspace-scoped files and permission-scoped cache keys; isolation tests exist |
| Data connectivity | 6 | Four databases plus files with TLS options and interrupts; no object storage or table formats yet |
| Observability | 5 | OTel traces and counters, error refs, health checks; no request ID, dashboards or alerts (#12) |
| AI/ML readiness | 4 | Claude API features work; `ml`, `genai`, `guardrails`, `evals` packages are empty placeholders |
| Production readiness | 4 | CI and security scans green; production API not deployed; single instance; broker without persistence |

## Five highest-priority fixes

1. #2 Object storage plus Redis and beat in production: removes the single point of failure.
2. #5 Postgres statement and idle-transaction timeouts: one stuck query can't empty the pool.
3. #4 Request coalescing on the result cache: no thundering herd on shared dashboards.
4. #18 Broker persistence: queued work survives a Redis restart.
5. #8 API keys and service accounts: the first enterprise integration blocker.

## Not run in this audit

Postgres-backed benchmarks and `EXPLAIN ANALYZE` (local runs use SQLite), load tests with concurrent users (T4),
anything against production (not deployed), Celery under load, ML or AI jobs (no implementations yet).
