# Backend changes, December 2026

What changed in `backend/` in the database, engines, testing and backend-program work (2026-12-11 → 2026-12-12),
newest first. Each entry says what changed, why, how it was checked, and how to undo it. Findings referenced as
"#n" are in [backend-roadmap.md](backend-roadmap.md).

## Cached results can't fill the job queue's Redis (finding #30)

**Problem.** In `docker-compose.prod.yml` one Redis (200 MB, `noeviction`) held the job queue, the query cache
and the rate-limit counters. `noeviction` is right for job messages, but once cached results filled it, Redis
would refuse every write, including new job messages.

**Change.**
- `app/config.py` `CACHE_REDIS_URL` (optional): when set, `app/cache.py` keeps query results there; otherwise in
  `REDIS_URL` as before.
- `docker-compose.prod.yml`: a `redis-cache` service (100 MB, `allkeys-lru`, no persistence) used through
  `CACHE_REDIS_URL`; the queue's Redis keeps `noeviction` and its append-only file. If the cache Redis is down,
  the API uses its in-process cache (finding #23). Local Compose is unchanged (one Redis, no memory cap).
- For a managed production Redis: a second, evicting instance for `CACHE_REDIS_URL`, or one instance with
  `allkeys-lru` reserved for the cache.

**Tests.** `tests/test_cache_redis.py`: the cache uses `CACHE_REDIS_URL` when set and `REDIS_URL` otherwise.
`tests/test_worker_reliability.py`: the production Compose file keeps the queue at `noeviction` and the cache at
`allkeys-lru`, wired through `CACHE_REDIS_URL`.

**Undo.** Unset `CACHE_REDIS_URL`; no data change.

## Background jobs: run once, recycled workers, queue kept on disk (findings #18, #19, #26, #27)

**Problems.**
- #26: `_run_job` marked a job running without checking that nobody else had, so two copies of one message
  could both run it (an alert email sent twice).
- #19: worker processes lived forever; memory left behind by pandas, DuckDB or PDF rendering was never returned.
- #18: Redis ran without persistence, so a Redis restart lost queued one-off jobs (exports, report runs).
- #27: the GlitchTip webhook was `async def` but did blocking database work and sent emails on the event loop.

**Change.**
- `app/jobs.py`: a job is taken with one conditional `UPDATE`: only when queued or retrying, or when it has been
  "running" longer than `RUNNING_ABANDONED_AFTER` (7 min; Celery kills `run_job` at 360 s, so its worker is gone).
  A second copy of the message finds nothing to take and leaves it alone.
- `app/worker.py`, `app/config.py`: `worker_max_tasks_per_child` (200) and `worker_max_memory_per_child`
  (1024 MB, checked after each job), from `WORKER_MAX_TASKS_PER_CHILD` and `WORKER_MAX_MEMORY_PER_CHILD_MB`.
- `docker-compose.yml`, `docker-compose.prod.yml`: Redis writes an append-only file once a second to a
  `redisdata` volume. A managed Redis in production must have persistence on too.
- `app/routers/support.py`: the webhook reads the body asynchronously, then records issues and emails staff in
  a worker thread (`_record_glitchtip`). Responses unchanged.

**Tests.** `tests/test_worker_reliability.py`: a job running elsewhere isn't run again and sends nothing; an
abandoned one is taken over; a retrying one runs; worker recycling settings; both Compose files keep Redis on
disk. Job, sync, alert, tenancy and support suites pass (559 tests).

**Undo.** Revert the commit; no schema change. Recycling can be loosened with the two variables.

## Migrations: one at a time, never queueing on locks (finding #25)

**Problem.** Every API container ran `alembic upgrade head` when it started, and no migration set a
`lock_timeout`. With two or more instances (a goal of this phase) migrations would race, and a migration waiting
for a table lock makes every query on that table queue behind it, which is an outage.

**Change.**
- `migrations/env.py`: on Postgres, the migrator takes a session advisory lock first (other migrators wait, then
  find nothing to do), then sets `lock_timeout` for the session (`MIGRATION_LOCK_TIMEOUT`, default `10s`), which
  also covers the `CONCURRENTLY` steps run outside the transaction. Requires a direct connection, which
  `MIGRATIONS_DATABASE_URL` (Neon's unpooled URL) already is.
- `render.yaml`: migrations run as `preDeployCommand`, once per deploy, before new instances start; the start
  command only starts uvicorn. A failed migration stops the deploy and the old version keeps serving.
- The Docker image's own start command still migrates first (Compose, self-hosted), now safe with replicas.
- `DEPLOY.md`, "Render" step 4 updated.

**Tests.** CI's Postgres job runs `alembic upgrade head && alembic downgrade base && alembic upgrade head`
through this `env.py`. Not tested: Render's pre-deploy step itself (the service isn't live yet).

**Undo.** Revert the commit. `MIGRATION_LOCK_TIMEOUT=0` turns the lock timeout off.

## SQL Lab exports are sent from disk (finding #24)

**Problem.** `export_bytes` wrote the CSV or Excel file to a temporary folder, then read the whole file into
memory to send it. With `REPORT_MAX_ROWS` at 1,000,000, one export could hold 100 MB+ in the API process; a few
at once next to four 512 MB DuckDB queries risked running a 2 GB instance out of memory.

**Change.** `app/reports/tabular.py`: `export_file` returns the temporary file's path; `remove_export` deletes it.
`app/routers/sql_lab.py` `export` answers with a `FileResponse` (sent in chunks) and deletes the file after
sending, or straight away if recording the export fails. Same filename and content type as before; the response
now also carries `Content-Length`.

**Tests.** In `tests/test_db_limits.py`: the file is sent and then deleted; a failure while writing leaves no
folder behind. Existing export tests (SQL IDE, reliability, platform) pass.

**Undo.** Revert the commit; no data change.

## A down Redis no longer slows every chart (finding #23)

**Problem.** The query cache's Redis client had 0.5 s timeouts but no memory of failures: with Redis down, every
cached call paid up to two timeouts (read and write), about 1 s per chart, 12 s for a 12-chart dashboard.

**Change.** `app/cache.py`: after a Redis read or write fails, the in-process LRU stands in for 30 s
(`SKIP_AFTER_FAILURE`), then Redis is tried again. Failures are counted (`vyuham.cache.redis_errors`) and
logged once per pause. Keys are unchanged, so results stay scoped to each role's view and data version.

**Tests.** `tests/test_cache_redis.py`: an unreachable Redis falls back to the local cache and the next call
doesn't wait; Redis is retried after the pause; with real Redis (CI), results are stored in and read from Redis.
Existing cache and tenancy tests pass.

**Undo.** Revert the commit; no data change.

## The rate limiter can't stall the API on Redis (finding #22)

**Problem.** `RateLimitMiddleware` called the blocking Redis client from async middleware on every request, with
no socket timeout. Each request blocked the event loop (which serves all requests) for a Redis round trip, and a
Redis that accepted connections but never answered would have stalled the whole API. Latent today (production
has no Redis), but switching Redis on in this phase would have made it live.

**Change.**
- `app/ratelimit.py`: with Redis, the middleware uses `limits`' async Redis storage (redis-py's asyncio client)
  with 0.5 s timeouts and an overall 1 s cap. After a failure it lets requests through unchecked for 30 s
  (logged) instead of paying the timeout on each one. Without Redis nothing changes: the in-memory counter
  does no I/O.
- The blocking storage, still used by `hit()` from sync code (the site-wide enquiry cap), got the same timeouts.
  Both use the same Redis keys, so they share one budget.
- `.github/workflows/ci.yml`: a Redis service; `TEST_REDIS_URL` set in the Postgres job.

**Tests.** `tests/test_ratelimit_redis.py`: an unreachable Redis lets requests through and the next request
doesn't wait again; a Redis that accepts and never answers costs at most the timeout; `hit()` times out too.
With real Redis (CI): the pilot form's 5/hour limit still answers 429 on the 6th request; sync and async paths
share one budget. Existing rate-limit tests (pilots, enquiry, invitations) pass.

**Undo.** Revert the commit; no data change.

## Postgres time limits for API requests (findings #5 and #21)

**Problem.** Nothing stopped a slow statement or a transaction left open from holding a pooled Postgres
connection indefinitely (#5). The planned fix, a 30 s idle-in-transaction limit, would have broken SQL Lab
exports: a request keeps its transaction open from sign-in to response, including the up to 120 s DuckDB spends
on an export, so Postgres would have closed the connection before the export was recorded (#21).

**Change.**
- `app/db.py`: each API transaction now sets `statement_timeout` and `idle_in_transaction_session_timeout`
  with `set_config(..., true)` in the same statement as the RLS settings (no extra round trip). Transaction-local
  because Neon's pooled endpoint doesn't pass connection options through. Worker sessions (`worker_session()`,
  and the in-process job and report runners used without Redis) get no limits: syncs and pipelines run long.
- `app/db.py` `release_connection(db)`: ends a read-only transaction so its connection goes back to the pool
  during slow work; the next call opens a new transaction with the same workspace (RLS) and limits. It leaves a
  transaction alone if it has pending, flushed or raw writes (tracked by session events), so writes still commit
  or roll back together.
- `app/routers/sql_lab.py`: run and export call it after the DuckDB connection is built.
- `app/config.py`: `DB_STATEMENT_TIMEOUT_MS` (default 30 000) and `DB_IDLE_IN_TRANSACTION_TIMEOUT_MS`
  (default 300 000); 0 turns either off. The idle limit is 5 min, not 30 s, because other routes still keep their
  transaction across slow non-database calls (an AI answer can take minutes with retries).

**Tests.** `tests/test_db_limits.py`: release ends read-only transactions and keeps ones with pending, flushed or
raw writes; SQL Lab still records history and exports. Postgres only (CI): API transactions show the limits,
worker sessions don't; `pg_sleep(2)` is stopped at a 200 ms limit; an export slower than a 500 ms idle limit still
succeeds.

**Undo.** Set both variables to 0 (no deploy of code), or revert the commit; no schema change.

## Queries only set up the datasets they use (finding #3)

**Problem.** Every SQL request built a DuckDB view for *every* dataset in the workspace (a file `stat`, a Parquet
metadata read and a `CREATE VIEW` each), even when the query read one table. Queries got slower as a workspace grew.

**Change.**
- `app/query.py`: new `tables_in(sql)` (sqlglot: the tables a query reads, CTE names left out, `None` if it can't
  be parsed). `connect()` takes an optional `sql=`: when given, only the datasets that query names get views.
  Friendly names (`sales`, `sales_2`, …) are still worked out over **all** datasets, so a name never changes
  meaning. If the query can't be parsed or names no known table, every view is built as before.
- `app/governance.py`: `connect_as(..., sql=)` passes it through. Access rules and masking are unchanged: the
  views that are built are built exactly as before.
- `app/routers/sql_lab.py`: run, export, explain and advise pass the query (with `{{params}}` bound first, via
  `_scope`). `app/routers/dashboards.py`: SQL charts pass their SQL.
- Not scoped (unchanged, every dataset): AI SQL checks, Ask, compare-two-queries.

**Measured** (same laptop, SQL on one dataset, 15 runs each; noisy machine, so read as indicative):

| Datasets in workspace | Before p50 / p95 | After p50 / p95 |
|---|---|---|
| 1 | 127 / 162 ms | 214 / 338 ms (machine busier on that run) |
| 10 | 160 / 207 ms | 208 / 243 ms |
| 50 | **683 / 825 ms** | **144 / 206 ms** |

The point is the shape: before, time grew with the workspace; after, it doesn't.

**Tests.** `tests/test_query_scoping.py`: name extraction and CTEs; `sales` and `sales_2` give the same rows with
7 datasets present; joins through a CTE; `SELECT 1` with no views; an unknown table is still a clear error; column
rules still hide a column for a data engineer. The SQL, masking, dashboard and engine suites were run as regression.

**Undo.** Revert the commit; no data or schema change.

## Uploads failed with a relative `DATA_DIR` (`e22368c`, finding #1)

**Problem.** `keep_upload` in `app/routers/datasets.py` called `relative_to` on the absolute upload path against
`DATA_DIR` as written. With the local default `./data` it raised, so **every upload returned 500**. Nothing could
be loaded, which is why the app looked broken ("data not loading", "buttons do nothing"). Tests and production use
absolute paths, so nothing caught it.

**Change.** Both paths are resolved before comparing. **Test:** `test_upload_works_with_a_relative_data_dir` in
`tests/test_demo_data.py` (fails without the fix). **Undo:** revert; no data change.

## Demo data test (`3a57c31`)

`tests/test_demo_data.py` keeps `docs/TESTING.md` honest: the files in `docs/demo/` load with the documented row
counts and types, the PII scan flags `email` and `phone`, and the walkthrough's join query returns four regions.

## Security workflow findings (`a335381`)

- `app/drivers.py` `candidate_columns`: the SQL Bandit flagged (B608) is built from a server-generated view name;
  marked `# nosec B608` with the reason, like the rest of `app/query.py`.
- `backend/Dockerfile`: the API image applies all Debian security updates (`apt-get upgrade`) instead of upgrading
  zlib only, clearing the image scan's glibc, OpenSSL and zstd findings.

CI and Security workflows are green on that commit.

## Engines E2: DataFusion takes over from DuckDB on engine faults (`50bb254`)

- `app/engines/datafusion_engine.py`, `app/engines/datafusion_dialect.py`: Apache DataFusion 55 runs the same
  workspace views, translated from DuckDB SQL with sqlglot (custom dialect for `TRY_CAST`, `strftime`, quarters,
  approximate functions, placeholders) plus `vy_num` / `vy_strptime` functions that match DuckDB's macros.
  Same 512 MB limit, no spill; DDL, DML, `COPY` and file reads refused.
- `app/engines/router.py`: switches only on **memory** or **fault** errors (never on a user's SQL mistake or a
  timeout); circuit breakers (3 faults in 60 s → 30 s open); if both engines fail, DuckDB's error is shown.
- `app/config.py`: `ENGINE_FALLBACK` (default on). `requirements.txt`: `datafusion==55.0.0`.
- `app/routers/sql_lab.py`: responses carry `engine` and `fallback_from`.
- Tests: `tests/test_engine_fallback.py` (20 tests, including result parity across all five mask methods).
- **Undo:** `ENGINE_FALLBACK=false` turns it off without a deploy of code.

## Engines E1: engine router, engine recorded per query (`6b7dca6`)

- `app/engines/base.py` (`QueryError` with a kind: user, timeout, memory, fault; `BuildContext`),
  `app/engines/duckdb_engine.py` (the former `_execute`), `app/engines/router.py`.
- `app/models.py` + migration `a8d2f6c1e3b5`: `query_executions.engine` and `fallback_from` (nullable, additive).
- `app/audit.py` records which engine answered. Tests: `tests/test_engines.py`.

## Test fix (`42882bf`)

`tests/test_roles_and_secrets.py` created organizations whose owner didn't exist; Postgres' foreign key rejected it.
The tests now create the owner first. This made the Postgres CI job green again.

## DB-0: jsonb, missing indexes, foreign keys (`daf4a9b`)

- `app/db.py`: `JSONType`, jsonb on Postgres and JSON on SQLite. All 57 JSON columns use it.
- Indexes on 14 foreign-key columns that had none, plus partial indexes for unread notifications and due retries.
- Foreign keys for four soft references (published pipeline version, run version, triggering run, saved query),
  added `NOT VALID` then validated, after orphans were cleared.
- Migration `f1b7c3e9a2d4`: retypes json → jsonb in place on Postgres; builds indexes `CONCURRENTLY`.
- Design and later tables: `docs/plans/database.md`. **Undo:** `alembic downgrade e5a1c7d3f204`.

## Pipeline retry columns (`86d9ddb`)

`pipelines.retry_policy` and `pipeline_runs.not_before` (migration `e5a1c7d3f204`, additive), for automatic retries.

## Not changed

The API contract (only additive response fields), authentication, row-level security, masking rules, and the
cache keys (still scoped to each role's view of the data).
