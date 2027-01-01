# Vyuham architecture (as built)

*Current state at 2027-01-01 (`main` after `c98c1c0`). Describes what exists, not plans. How the modules connect, and
what doesn't connect yet, is in [platform-integration.md](platform-integration.md). Decisions are recorded in
[architecture-decisions/](architecture-decisions/).*

## Shape

One modular monolith (FastAPI) behind a Next.js frontend that also runs authentication. Celery workers join when
`REDIS_URL` is set; production has none today.

```mermaid
flowchart TB
  browser["Browser"]
  subgraph vercel["Vercel"]
    next["Next.js web app<br/>Better Auth, /api/* rewrite"]
  end
  subgraph render["Render: one process, 512 MB"]
    api["FastAPI<br/>39 router modules"]
    sched["Scheduler thread<br/>jobs.tick every minute"]
    duck["DuckDB, one per request<br/>DataFusion as fallback"]
  end
  workers["Celery workers (only with Redis)<br/>default, ml, ai, sandbox"]
  pg[("Postgres on Neon<br/>row-level security")]
  files[("Parquet, models, originals<br/>bucket or disk, app/files.py")]
  ext["Customer systems<br/>databases, Trino, MLflow, Kubeflow, S3"]

  browser --> next --> api
  next --> pg
  api --> pg
  api --> duck --> files
  sched --> api
  api -. Redis .-> workers
  workers --> pg
  workers --> files
  api --> ext
```

Without `REDIS_URL` the API runs scheduled work in an in-process thread (`app/scheduler.py`) and keeps cache and rate
limits in memory. That's why production runs **one process** (`WEB_CONCURRENCY=1`, `render.yaml`).

## Modules

All modules share one API, one database and one permission list. None has its own service, sign-in or job engine.

| Module | In the web app | Code | State |
|---|---|---|---|
| Data Engineering | Datasets, Connections, Pipelines, Dynamic tables, SQL Workbench, Lineage | `connectors/`, `sync.py`, `ingest.py`, `pipelines.py`, `pipeline_steps.py`, `dynamic_tables.py`, `materialize.py` | Working |
| Analytics and BI | Dashboards, Metrics, Alerts, Reports, Ask | `query.py`, `engines/`, `analytics/`, `alerts.py`, `reports/`, `ask*.py` | Working |
| Machine learning | Predict a column (on a dataset), ML Studio notebooks | `ml/`, `notebooks.py` | Training, predictions and notebooks work. Experiments, model versions and a prediction API don't exist |
| Governance | Governance, quality checks | `governance.py`, `column_rules.py`, `quality.py`, `audit.py` | Working |
| Hub | Hub | `hub/` | Working |
| Administration | Team, Workload & cost, Billing, Workspace settings | `routers/organizations.py`, `team.py`, `usage.py`, `plans.py` | Working. No operations dashboard for staff |
| Agents | none | `agents/` | Tools, rules and four ready-made agents, tested. No route, table or run engine uses them |
| AI Studio | none | `genai/`, `guardrails/`, `evals/` are empty packages | Not built |

`lakehouse/` and `workflows/` are empty packages too. Workflows are pipelines: there is one engine for them.

## Shared services

One of each. Extend these; don't add a second.

| Service | Owner | Use it through |
|---|---|---|
| Identity | `security.py` | `current_user`, `current_membership`, `require_staff`. Reads the Better Auth session from Postgres on each request |
| Workspaces | `tenancy.py`, `db.py`, `rls.py` | `tenancy.bind`. Postgres policy `tenant_isolation` on every table listed in `rls.PROTECTED` |
| Roles and permissions | `permissions.py` | `require(member, Perm.X)`. Owner, admin, data engineer, viewer |
| Private items | `sharing.py` | `visible_clause`, `can_see` |
| Data access rules | `governance.py`, `column_rules.py` | `connect_as`, `member_access`, `visible_datasets`; `carry_rules` for anything made from a dataset |
| Datasets | `models.Dataset`, `materialize.py` | Every module writes its tables as datasets, so each of the others can read them |
| Files | `files.py` | Parquet, models and originals, on disk or in a bucket. Report files use `reports/storage.py` |
| Projects | `models.Project`, routes in `routers/sql_lab.py` | Group saved queries, pipelines, dynamic tables, notebooks and Python environments |
| Jobs and schedules | `jobs.py`, `scheduler.py`, `worker.py` | A `JobRun` per scheduled slot; `dispatch`, `run_job`, `reap_stuck` |
| Notifications | `notify.py` | `deliver`: in the app, by email or to a webhook |
| Audit log | `audit.py` | `record_action`, `record_org_action`, `log_query` |
| Secrets | `secrets_store.py`, `crypto.py` | Encrypted; the API returns the last four characters at most |
| Result cache, rate limits | `cache.py`, `ratelimit.py` | In memory, or Redis when set |
| Plans | `plans.py`, `plans.json` | `require_feature` |
| Errors and tracing | `errors.py`, `telemetry.py` | `error_ref` on 500s, OpenTelemetry, `/health/live`, `/health/ready` |
| Schema | `models.py` (83 tables), `auth_tables.py`, `migrations/` | Alembic owns every table, including Better Auth's; CI runs up, down and up on Postgres |

Some work keeps its own run table next to `job_runs`, because each needs different columns: `sync_runs`,
`pipeline_runs`, `dynamic_refreshes`, `quality_runs`, `report_runs`, `plugin_jobs`, `python_builds`. Model training is
the exception: the `ml_models` row is its own job and `ml/service.py` starts and recovers it.

## Request path of a chart

1. A request passes the request id, PostHog, origin check (CSRF), rate limit and then `PoolGate`, which admits it when
   a database connection is free.
2. `current_user` loads the session; `current_membership` checks the workspace and binds row-level security to it.
3. The router loads the dataset and the role's access rules, then calls `governance.connect_as`, which creates a new
   DuckDB connection with masked views.
4. `cache.cached_at` returns a cached result or runs the query through `engines.router.run` inside `QUERY_SLOTS`
   (4 at a time by default, 1 in production; 10 s timeout). The cache key includes the role's views, so results never cross roles.
5. The execution is logged to `query_executions` with the engine that answered.

## Limits that shape the design today

- One API process, no Redis in production: no horizontal scaling.
- 512 MB of memory: model training and large files share it with every request.
- The free server sleeps after 15 minutes without traffic, so schedules run only while it is awake.
- Customer SQL only runs in DuckDB/DataFusion over Parquet, or in the customer's own database. Never in Vyuham's Postgres.
