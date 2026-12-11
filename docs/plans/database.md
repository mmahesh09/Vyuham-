# Vyuham database design (Postgres)

**Status (2026-12-12):** Part A (DB-0) shipped as migration `f1b7c3e9a2d4_jsonb_indexes_and_fks`. Part B tables are
built when their roadmap phase starts. Differences from the draft below, decided while building DB-0:
- No GIN index on `pipelines.graph` yet: no query filters on it (the app reads graphs whole). Add one with the first
  query that does.
- The unread-notifications index is partial: `(user_id, workspace_id) WHERE read_at IS NULL`.
- `pipelines.published_version_id` closes a cycle with `pipeline_versions`, so its FK is `DEFERRABLE INITIALLY
  DEFERRED` (checked at commit) and `use_alter` in the model.
- On SQLite the four new FKs exist only in the models, not in `dev.db`, so `alembic check` against SQLite reports
  them; Postgres has them. CI runs the full migration cycle and the test suite on Postgres.

## Context

Vyuham already runs on one Postgres database (Neon in prod, `postgres:16` in Compose), owned by Alembic
(`backend/migrations`, 47 revisions) with SQLAlchemy models in `backend/app/models.py` (77 tables incl. Better Auth's
`backend/app/auth_tables.py`). Tenant isolation is Postgres RLS (`app/rls.py` `tenant_isolation` policy on 47 tables,
set per transaction by `app/db.py` `apply_rls`). Analytic data is not in Postgres: Parquet on disk + DuckDB, and later
Iceberg via Lakekeeper (its own `lakekeeper` database).

The approved unified-platform roadmap (Phases 2–7) needs ~35 new tables (lakehouse, ML, notebooks, GenAI, guardrails,
evals), and an audit of today's schema found gaps. This plan is the Postgres design for both, as the owner asked.

Owner decisions (2026-12-11): design in Postgres terms; keep SQLite for local dev/tests, with Postgres-only features
(pgvector, JSONB indexes, RLS) switched off there; convert JSON columns to JSONB.

Audit findings driving Part A:
- RLS coverage is complete: every `workspace_id` table is in `PROTECTED` or `NOT_PROTECTED` (good, keep the rule).
- All ~40 JSON columns are Postgres `json` (no GIN indexes, no equality, re-parsed on every read).
- Missing indexes on FK / lookup columns: `notifications.workspace_id`, `feedback.workspace_id`,
  `alert_events.alert_id|automation_id`, `charts.dataset_id`, `alerts.dataset_id`, `tasks.dashboard_id|dataset_id`,
  `semantic_dimensions.dataset_id`, `report_runs.automation_id`, `automations.dashboard_id`, `user_presence.leave_id`,
  `support_tickets.error_group_id`, `kb_deflections.article_id`.
- Soft references with no FK: `pipelines.published_version_id`, `pipeline_runs.version_id`,
  `pipeline_runs.triggered_by_run_id`, `sql_history.saved_id` (can dangle after deletes).
- New `pipeline_runs.not_before` (retry policy, commit 86d9ddb) has no index for the scheduler's poll.
- Name clash: roadmap's `kb_documents`/`kb_chunks` would collide with the support KB (`kb_articles`, `kb_deflections`).

## Conventions (all new tables)

- PK `id varchar(32)` = uuid4 hex (`_uuid` in models.py); user refs `varchar(64)` → `"user".id`.
- Every tenant row carries `workspace_id varchar(32) NOT NULL REFERENCES workspaces ON DELETE CASCADE`, **child tables
  too** (denormalised on purpose so RLS needs no joins). Add the table to `PROTECTED` + `ADDED_LATER` in `app/rls.py` and
  run `policy_sql(table)` in its migration; `tests/test_rls.py` enforces it.
- `created_by varchar(64) REFERENCES "user" ON DELETE SET NULL` (not indexed: user deletes are rare; deliberate).
- `timestamptz` everywhere; `created_at` default now; `updated_at` where rows change.
- Status/kind columns: `varchar(n)` + `CHECK (col IN (...))` (not PG enums: enums need migrations to extend and SQLite
  ignores them).
- Semi-structured config → `jsonb`; anything we filter/join on → a real column.
- Immutable version tables (`*_versions`): no `updated_at`, `UNIQUE (parent_id, version)`, `content_hash char(64)`.
- Log tables (append-heavy): index `(workspace_id, created_at DESC)`; pruned by `app/jobs.py` `apply_retention` /
  `prune` (add the new keys to `RETENTION_TARGETS`).
- Secrets only via `secrets.id` (`app/secrets_store.py`); never a plaintext column.

## Part A — harden the existing schema (one phase, "DB-0", before roadmap Phase 2)

Migration `db0_jsonb_indexes_fks` (Postgres branches guarded by `op.get_bind().dialect.name == "postgresql"`):

1. **JSONB.** Add `JSONType = JSON().with_variant(JSONB(), "postgresql")` in `app/db.py`; swap `JSON` →
   `JSONType` in `models.py` (mechanical). Migration loops over every json column from the metadata and runs
   `ALTER TABLE t ALTER COLUMN c TYPE jsonb USING c::jsonb`. Downgrade reverses to `json`. Note: jsonb drops duplicate
   keys and reorders object keys — fine for our dicts; arrays keep order.
2. **GIN indexes** only where queried: `datasets.columns` is read whole (skip); add `jsonb_path_ops` GIN on
   `pipelines.graph` (find pipelines using a dataset) and `dashboards.filters` only if a query needs it — start with
   `pipelines.graph` alone.
3. **Missing indexes** (list above) with `CREATE INDEX CONCURRENTLY` inside `op.get_context().autocommit_block()`;
   plain `op.create_index` on SQLite. Plus `notifications (user_id, read_at)` for the unread badge and a partial
   `pipeline_runs (not_before) WHERE status = 'queued' AND not_before IS NOT NULL` for retries.
4. **Soft refs → FKs**, `ON DELETE SET NULL`, added `NOT VALID` then `VALIDATE CONSTRAINT` (no long lock). Null out
   orphans first in the same migration (`UPDATE … WHERE NOT EXISTS`). SQLite: skip (batch mode can't add FKs cheaply).
5. Mirror every index/FK in `models.py` (`index=True` / `ForeignKey(...)`) so autogenerate stays clean.

## Part B — new tables, by roadmap phase (each lands in that phase's migration)

### Phase 2 — Lakehouse
- `lakehouse_storage` (workspace_id, name, kind CHECK in s3|r2|minio, bucket, region, endpoint, prefix,
  secret_id → secrets SET NULL, created_by, created_at; UNIQUE(workspace_id,name)).
- `lakehouse_catalogs` (workspace_id, name, kind CHECK in lakekeeper|rest|glue, uri, warehouse, storage_id →
  lakehouse_storage, secret_id, status, last_checked_at; UNIQUE(workspace_id,name)).
- Iceberg tables are `datasets` rows with `source_kind='iceberg'`; add nullable `datasets.catalog_id` (FK SET NULL,
  indexed), `datasets.iceberg_ident varchar(500)`, `datasets.snapshot_id bigint`.
- `lakehouse_maintenance_runs` (workspace_id, dataset_id CASCADE, op CHECK in compact|expire_snapshots|remove_orphans|
  rewrite_manifests, status, stats jsonb, started_at, finished_at, error; index (dataset_id, started_at DESC)).
- `connections.kind` gains `kafka`, `trino`, `databricks`, `mlflow` values (no new table: reuse connections +
  connection_secrets).

### Phase 3 — Data science and ML
- `notebooks` (workspace_id, project_id → projects SET NULL, name, kernel CHECK in pyodide|server, content jsonb (ipynb),
  created_by, updated_at) and `notebook_versions` (notebook_id CASCADE, workspace_id, version, content jsonb,
  content_hash, created_by, created_at; UNIQUE(notebook_id,version)).
- `ml_experiments` (workspace_id, connection_id → connections (MLflow) SET NULL, mlflow_experiment_id, name,
  dataset_id → datasets SET NULL, task CHECK in classification|regression|forecast, target_column; UNIQUE(workspace_id,name)).
- `ml_runs` (experiment_id CASCADE, workspace_id, mlflow_run_id, status, params jsonb, metrics jsonb,
  dataset_snapshot jsonb {dataset_id, row_count, hash}, worker_job_id, started_at, finished_at, error;
  UNIQUE(experiment_id, mlflow_run_id); index (experiment_id, started_at DESC)).
- `ml_models` (workspace_id, name, description, created_by; UNIQUE(workspace_id,name)) and `ml_model_versions`
  (model_id CASCADE, workspace_id, version, run_id → ml_runs SET NULL, artifact_uri, artifact_sha256 char(64) NOT NULL,
  stage CHECK in none|staging|production|archived, approval CHECK in pending|approved|rejected, gate_result jsonb,
  approved_by, created_at; UNIQUE(model_id,version); partial UNIQUE(model_id) WHERE stage='production').
- `ml_deployments` (workspace_id, model_id, kind CHECK in batch|endpoint, active_version_id, previous_version_id (both →
  ml_model_versions RESTRICT, so a live version can't vanish), schedule, status, updated_at).
- `ml_monitors` (deployment_id CASCADE, workspace_id, kind CHECK in drift|performance, config jsonb, enabled) and
  `ml_monitor_results` (monitor_id CASCADE, workspace_id, score double precision, breached bool, details jsonb,
  created_at; index (monitor_id, created_at DESC)).

### Phase 4 — GenAI (needs `CREATE EXTENSION vector` on Neon; migration runs it as the owner role)
- `llm_providers` (workspace_id, kind CHECK in anthropic|openai|azure|bedrock|ollama|other, name, base_url,
  secret_id, enabled) and `llm_models` (provider_id CASCADE, workspace_id, model_name, context_window,
  input_price_per_mtok numeric(10,4), output_price_per_mtok numeric(10,4), enabled; UNIQUE(provider_id, model_name)).
- `prompts` (workspace_id, name, description, created_by; UNIQUE(workspace_id,name)) and `prompt_versions`
  (prompt_id CASCADE, workspace_id, version, template text, variables jsonb, model_id → llm_models SET NULL, params jsonb,
  content_hash, created_by, created_at; immutable; UNIQUE(prompt_id,version)).
- Knowledge bases (named `knowledge_*` to avoid the support KB clash):
  - `knowledge_bases` (workspace_id, name, embed_model, dims int CHECK (dims IN (384,768,1024,1536,3072)),
    store CHECK in pgvector|qdrant, qdrant_connection_id, chunking jsonb).
  - `knowledge_documents` (kb_id CASCADE, workspace_id, source_kind CHECK in dataset|upload|url, source_id, title,
    content_hash, acl jsonb (copied from source: allowed roles/grants), status, indexed_at;
    UNIQUE(kb_id, content_hash)).
  - `knowledge_chunks` (document_id CASCADE, kb_id, workspace_id, ord int, text text, tokens int,
    embedding vector, metadata jsonb). Untyped `vector` column so one table serves every dimension; one partial HNSW
    index per allowed size, e.g. `CREATE INDEX ON knowledge_chunks USING hnsw ((embedding::vector(1536))
    vector_cosine_ops) WHERE dims = 1536` (store `dims smallint` on the row; queries cast the same way). Plus
    btree (kb_id) and GIN `to_tsvector('simple', text)` for hybrid search. RLS still applies (workspace_id).
    SQLite: column is JSON via a `with_variant`, vector search disabled with a clear message.
- `agents` (workspace_id, name, graph jsonb (LangGraph spec), allowed_tools jsonb, prompt_version_id, model_id,
  created_by) ; `agent_runs` (agent_id CASCADE, workspace_id, conversation_id, status, input_tokens, output_tokens,
  cost_usd numeric(12,6), started_at, finished_at, error) ; `agent_steps` (run_id CASCADE, workspace_id, ord,
  kind CHECK in llm|tool|guard|human, name, input jsonb, output jsonb, duration_ms; UNIQUE(run_id, ord)).
- `conversations` (workspace_id, user_id CASCADE, agent_id SET NULL, kb_id SET NULL, title, created_at, updated_at;
  index (user_id, updated_at DESC)) and `messages` (conversation_id CASCADE, workspace_id, role CHECK in
  user|assistant|tool|system, content text, citations jsonb, ai_action_id → ai_actions SET NULL, created_at;
  index (conversation_id, created_at)).
- `ai_actions` gains nullable `provider_id`, `prompt_version_id`, `cost_usd numeric(12,6)`; widen `kind` to varchar(32).

### Phase 5 — Guardrails and approvals
- `guard_policies` (workspace_id, name, scope CHECK in workspace|agent|model|prompt, scope_id, checks jsonb,
  action CHECK in allow|warn|redact|block|approve|escalate, priority smallint, enabled).
- `guard_decisions` (workspace_id, policy_id SET NULL, request_id varchar(64), subject_kind, subject_id, check_name,
  score real, action, redacted_spans jsonb (offsets only, never raw text), created_at; index (workspace_id,
  created_at DESC), index (request_id)). Retention-pruned.
- `approval_requests` (workspace_id, kind CHECK in guardrail|model_promotion|gate_override|pipeline, target_kind,
  target_id, requested_by, payload jsonb, status CHECK in pending|approved|rejected|expired, decided_by, decided_at,
  reason, expires_at; partial index (workspace_id) WHERE status='pending').

### Phase 6 — Evals
- `eval_datasets` (workspace_id, name, task) ; `eval_dataset_versions` (eval_dataset_id CASCADE, workspace_id, version,
  content_hash, case_count; immutable) ; `eval_cases` (version_id CASCADE, workspace_id, ord, input jsonb,
  expected jsonb, tags text[]).
- `eval_runs` (workspace_id, dataset_version_id RESTRICT, target_kind CHECK in prompt|model|agent|kb,
  target_version_id, model_id, seed int, status, metrics jsonb, started_at, finished_at) ; `eval_results` (run_id
  CASCADE, case_id, workspace_id, output jsonb, scores jsonb, passed bool; UNIQUE(run_id, case_id)).
- `eval_gates` (workspace_id, target_kind, target_id, metric, op CHECK in gte|lte, threshold double precision,
  enabled) ; `gate_overrides` (gate_id CASCADE, workspace_id, run_id, overridden_by, reason text NOT NULL, created_at;
  also written to `audit_logs`).

### Phase 7 and cross-cutting
- Workflows reuse `pipelines` / `pipeline_versions` / `pipeline_runs` (new node kinds live in `graph` jsonb) — no table.
- `lineage_edges.from_kind|to_kind` widen to varchar(24) and gain model, model_version, prompt_version,
  knowledge_base, eval_run, notebook. Add index (workspace_id, to_kind, to_id).
- New permissions are code (`app/permissions.py`), not tables.

## Files

- `backend/app/db.py` — `JSONType`; optional `VectorType` variant helper.
- `backend/app/models.py` — Part A index/FK/type edits; new models live in their packages
  (`app/lakehouse/models.py`, `app/ml/models.py`, `app/genai/models.py`, `app/guardrails/models.py`,
  `app/evals/models.py`) imported by `migrations/env.py` so Alembic sees them.
- `backend/app/rls.py` — every new tenant table in `PROTECTED` + `ADDED_LATER`.
- `backend/app/jobs.py` — `RETENTION_TARGETS` gains guard_decisions, agent_steps, ml_monitor_results, eval_results.
- `backend/migrations/versions/` — `db0_jsonb_indexes_fks` now; one migration per roadmap phase.
- `backend/requirements.txt` — `pgvector` (Phase 4).
- `docker-compose.yml` — `db` image → `pgvector/pgvector:pg16` so local Postgres matches Neon.
- `docs/plans/database.md` — this design, with an ER diagram per domain, committed with DB-0.

## Order

DB-0 (Part A) → Phase 2 tables → 3 → 4 → 5 → 6, one migration per phase, each approved, committed and pushed to `main`
per the roadmap rule. Only Part A ships now; Part B tables are created when their phase starts.

## Verification

- `alembic upgrade head` then `alembic downgrade -1` and back up, on SQLite (`dev.db` copy) and on Compose Postgres
  (`docker compose up db`), and `alembic check` shows no autogenerate drift.
- On Postgres: `\d+ pipelines` shows `jsonb`; `pg_indexes` lists every new index; `SELECT conname, convalidated FROM
  pg_constraint` shows the new FKs validated; `EXPLAIN` on the unread-notifications and retry-poll queries uses the new
  indexes.
- `pytest tests/test_rls.py` against Postgres (`DATABASE_URL=postgresql+psycopg://…`) — new tables covered; a
  cross-workspace read returns nothing.
- Targeted suites on SQLite (`tests/test_pipelines*.py`, `test_notifications*`, `test_dashboards*`) — run only the
  relevant files (full suite gets killed for memory here); CI runs the rest.
- Before running DB-0 on Neon: take a Neon branch, run the migration there first, compare row counts per table.
