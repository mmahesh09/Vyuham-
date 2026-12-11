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
| 3 | High | `app/query.py` `connect` | Each request opens a DuckDB connection and, for **every** dataset in the workspace, `stat`s the file, reads Parquet metadata (`stored_as_text`) and creates a view | Measured: 127 → 683 ms p50 from 1 to 50 datasets for a query on one | Create views only for the datasets a query references (charts know theirs; SQL via sqlglot table extraction, keeping friendly names); memoize `stored_as_text` by file version | P2 |
| 4 | High | `app/cache.py` `cached_at` | No in-flight coalescing: N identical cold requests run N queries | A team opening the same dashboard queues on 4 query slots → "busy" errors | Single-flight per cache key: Redis `SET NX PX` lease with owner token, waiters wait on the result key, local lock without Redis; same permission-scoped key. Test: 100 concurrent identical requests → 1 execution | P3 |
| 5 | High | `app/db.py` `_make_engine` | No Postgres `statement_timeout` or `idle_in_transaction_session_timeout` | One slow statement or stuck transaction holds a pooled connection; 15 of those and every request fails | `connect_args={"options": "-c statement_timeout=15000 -c idle_in_transaction_session_timeout=30000"}`, longer for workers | P2 |
| 6 | Medium | `app/routers/datasets.py` `upload_dataset` | Parsing, type inference and the Parquet write run inside the request | A large upload holds an API worker thread for seconds | Keep small files synchronous; above a size threshold, queue a job and show progress | P2 |
| 7 | Medium | `app/rls.py` policy | `app.bypass_rls='on'` is a session setting; any SQL injection on the Postgres path could turn RLS off | Defense in depth (customer SQL never reaches Postgres) | Bypass only through a separate role or SECURITY DEFINER functions | P4 |
| 8 | Medium | — | No API keys or service accounts; only browser sessions | No automation, CI or integrations | Hashed, scoped, expiring keys on `/api/v1`, audited, with rate limits per key | P4 |
| 9 | Medium | `app/security.py` `current_user` | A session and user query on every request | Latency and load on Neon for every call | 30 s cache keyed by token hash; dropped on sign-out, revoke and password reset | P2 |
| 10 | Medium | `app/query.py` `stream_rows` | Exports bypass the engine router | No fallback and no engine record for exports | Route through `engines.router` | P3 |
| 11 | Medium | `app/query.py` `QUERY_SLOTS` | One global pool of 4 slots, no query ids, no cancel | One workspace can starve the others; users can't stop a long query | Query states (queued, running, done, cancelled), `POST /sql/{id}/cancel` via `interrupt()`, fair share per workspace | P3 |
| 12 | Medium | `app/main.py` | No `X-Request-ID`; metrics only over OTLP | Hard to connect a user report to logs and traces | Request-ID middleware into logs and spans; Prometheus reader on a private port | P7 |
| 13 | Low | `app/routers/*` | Role checks duplicated (`_editor` ×4, `_owner` ×2); routers up to 975 lines mix HTTP and domain logic | Permission checks drift over time | One `require(role)` dependency; extract domain logic when a router is touched | P2 |
| 14 | Low | `app/cache.py` `dataset_version` | Version is file mtime and size | Breaks once files live in object storage | Dataset version id or object ETag (with #2) | P2 |
| 15 | Low | `frontend/src/features/datasets/datasets-table.tsx` | Hydration mismatch: the dataset count renders on the client when React Query already has data, not on the server | "1 Issue" in dev; React re-renders the list (harmless after load) | Render the count only after mount, or prefetch on the server | P2 |
| 16 | Low | SQL Lab editor layout | The Run/AI/Format toolbar overlaps the editor's 5th line | Text under the Run button is unreadable | Give the editor its own height above the toolbar | P2 |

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
