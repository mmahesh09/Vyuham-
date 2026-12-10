# Vyuham unified Data & AI platform: Phase 0 assessment and roadmap

## Context

The master brief asks to grow Vyuham into one platform for data engineering, lakehouse, data science, ML/MLOps,
generative AI, guardrails, evaluation and governance. Phase 0 (this document) is the read-only audit and plan; no code
changes until approved, then one phase at a time, each shown on localhost, committed straight to `main` and deployed
(CLAUDE.md).

Owner decisions taken for this plan (2026-12-11):
- **Notebooks:** both. Pyodide in the browser by default; sandboxed server kernels later for heavy work.
- **Heavy compute:** the customer's own. Spark/Databricks, MLflow, Trino and Kafka are customer-owned and connected like
  a connection. We run only small services: API, Celery workers, Lakekeeper. Docker Compose is the self-host route.
- **LLM layer:** the full framework stack. LiteLLM, LangChain, LangGraph, LlamaIndex, pgvector (default) and Qdrant
  (adapter).
- **Streaming:** a Kafka source only (the customer's Kafka into micro-batch Bronze tables), late in Phase 2. No Flink.

Earlier approved programs stay in force and become chapters of this roadmap: the Iceberg Lakehouse plan, the DE roadmap
(merge and triggers are done; column lineage next), the data science plan (Phase 1 is built but uncommitted), the ML
module (bring-your-own MLflow, our separate ML worker) and the auth program (role migration still pending).

---

## 1. Existing architecture

```
Browser / Electron (desktop/, vyuham:// sign-in handoff)
        │
Vercel: Next.js 15 / React 19 (frontend/)  ── Better Auth (/api/auth, session in Postgres)
        │  rewrite /api/* → BACKEND_URL
Render: FastAPI monolith (backend/app, ~30.5k lines, 31 routers)
        ├─ DuckDB per request (query.py: locked, memory and time limits, sqlglot validation)
        ├─ Parquet per dataset in DATA_DIR/<workspace>/ (+ .versions/, _pipeline_runs/)
        ├─ Celery + Redis (worker, beat); in-process scheduler when there's no Redis
        ├─ Postgres (Neon) with RLS tenant_isolation on ~46 tables; SQLite dev.db locally
        ├─ Anthropic SDK (ai.ask_json) → Ask, SQL assist, AI Data Engineer, site enquiry chat
        └─ OTel → Tempo/Prometheus/Loki/Grafana (optional), GlitchTip, PostHog
```

## 2. Repository structure (condensed)

- `frontend/`: `src/app/(app)` (23 app routes), `(marketing)`, `(auth)`, `desktop/*`, `s/[token]`; `src/features/*`
  (29 domains); `src/components/ui` (~45 primitives) and `components/app`; `lib/api/client.ts` (`api<T>()` plus
  TanStack Query); sidebar `components/layout/sidebar.tsx` (`NAV_GROUPS`).
- `backend/app/`: flat domain modules (pipelines, quality, governance, rls, ask_ai, forecast, drivers…); `routers/`;
  one `models.py` (63 models); `schemas.py`; `connectors/` (postgres, mysql, sqlserver, redshift, files);
  `migrations/` (44 files, head `c3e7a9b1d520`); `tests/` (71 files, ~713 tests).
- `desktop/` (Electron 45), `docker-compose.yml` (+ uncommitted `lakehouse` and `spark` profiles), `render.yaml`,
  `.github/workflows` (ci, security, zap), `docs/`.

## 3. Feature inventory: reuse, improve, build

| Area | Exists, keep and reuse | Improve | Build new |
|---|---|---|---|
| Sources | PG/MySQL/MariaDB/SQL Server/Redshift connectors, file uploads (CSV/XLSX/JSON/Parquet), URL/Sheets, incremental sync (full/append/upsert), encrypted secrets, schema catalog | Airbyte (customer's) and Trino (customer's) as connectors | Kafka source (micro-batch) |
| Pipelines | DAG engine (15 step types, 4 write modes incl. merge), schedules and cron, run-after triggers, per-step logs, versions and approval, backfill, retries of chosen steps, xyflow canvas | Automatic retry policy; column lineage and contracts; dbt-style models (DE roadmap 2–3) | Node families for Spark, lakehouse, ML, LLM, RAG, guardrail, eval (Phase 7) |
| Quality | 13 custom rule kinds, blocking gates, score, PSI drift, anomaly rule (uncommitted) | Import Great Expectations / Soda check files into our rules | — |
| Lakehouse | Compose services only (MinIO, Lakekeeper, Spark Connect), uncommitted | — | Whole Iceberg module per the approved plan (catalogs, tables, schema evolution, time travel, snapshots, compaction, storage view) |
| Analytics | SQL Lab, dashboards, semantic metrics, Ask (Claude + rules), forecasts, alerts, reports, dynamic tables, share links | "Why did it change" (built, uncommitted) | — |
| Data science | forecast.py, drivers.py | — | Stats explorer, Pyodide notebooks, server kernels (sandbox) |
| ML/MLOps | — | — | ML worker, AutoML (sklearn/XGBoost/LightGBM/CatBoost), BYO-MLflow tracking and registry, SHAP, drift (Evidently), batch and real-time inference, approvals, rollback |
| GenAI | One Anthropic entry point (`ai.ask_json`), AiAction log with tokens, credits and cost rates, PostHog LLM traces | Route every call through a LiteLLM gateway | Providers, prompt registry with versions, knowledge bases (LlamaIndex → pgvector/Qdrant), RAG, LangGraph agents, conversations |
| Guardrails | `redact_text` (5 PII regexes), schema_context hides masked columns, error-value redaction, AI plans checked before running | Becomes one policy engine | Injection/jailbreak/toxicity checks, policies with allow/warn/redact/block/approve/escalate, tool permissions, decision log |
| Evaluation | Ask Yes/No feedback, metric tests | — | Eval datasets with versions, runs, Ragas/DeepEval/MLflow evaluate, gates, audited overrides |
| Governance | 4 roles, 18 perms, RLS, masking, AccessGrant, classification scanner, AuditLog, login history, admin 2FA | Role migration (auth program phase 3); model, prompt and dataset lineage on LineageEdge | Row-level data filters; usage and cost by module |
| Frontend | Design system C, xyflow, Monaco, ECharts, loading/empty/error patterns | Sidebar regrouped into 10 modules | Module screens; Overview health dashboard |
| Desktop | Electron shell, browser sign-in handoff, shared backend | Keep compatible (no change needed) | — |

## 4. Technology stack assessment

Keep: Next.js/React/TS, Better Auth, FastAPI, SQLAlchemy/Alembic, Postgres + RLS, DuckDB + Parquet, Celery/Redis,
xyflow, OTel. All fit the brief.

Add: pyiceberg; boto3 (prod); the Spark Connect client; mlflow (client); scikit-learn, xgboost, lightgbm, catboost,
shap, evidently, scipy, statsmodels; litellm, langchain-core, langgraph, llama-index-core, pgvector, qdrant-client;
ragas, deepeval; Pyodide (frontend).

Heavy packages go into **separate worker images**, not the API image:
- `ml-worker`: training, SHAP, Evidently, inference.
- `ai-worker`: LlamaIndex ingestion, embeddings, Ragas/DeepEval, LangGraph runs.

This keeps the API small and fast to start on Render.

Not adopted: PyTorch/TensorFlow training on our side (the customer's Databricks can train them, and we register and
serve through their MLflow); KServe, Flink and hosted Trino/Spark/MLflow (customer-owned, per decision); Kubernetes
(Compose for self-host; Helm only if an enterprise asks, Phase 8).

## 5. Target architecture

```
                         ┌──────────── Control plane (Render: vyuham-api, FastAPI) ────────────┐
Vercel Next.js ──/api──▶ │ auth/permissions/RLS · catalog & lineage · pipeline/workflow defs    │
Electron       ─────────▶│ GenAI gateway (LiteLLM) ──▶ Guardrail engine (every input/output/tool)│
                         │ eval & gate service · audit/decision logs · usage/cost · secrets      │
                         └───────┬───────────────┬───────────────┬───────────────┬──────────────┘
                                 │ Celery queues (Redis): default · ml · ai · sandbox
                 ┌───────────────▼──┐  ┌─────────▼──────┐  ┌─────▼────────┐  ┌───▼────────────────┐
  Compute plane  │ worker (existing)│  │ ml-worker      │  │ ai-worker    │  │ sandbox (later)    │
                 │ pipelines, syncs │  │ train/infer,   │  │ ingest/embed,│  │ server kernels, no │
                 │ quality, DuckDB  │  │ SHAP, drift    │  │ agents, evals│  │ egress, scoped tok │
                 └────────┬─────────┘  └───────┬────────┘  └──────┬───────┘  └────────────────────┘
                          ▼                    ▼                  ▼
  Storage    Parquet (DATA_DIR) · Iceberg on R2/S3 via Lakekeeper · Postgres (+pgvector) · Qdrant (customer's)
  Customer   Spark/Databricks (Spark Connect) · MLflow · Trino · Kafka · Airbyte · LLM providers (their keys)
```

Rules built into the shape:
- No user code in the API process.
- Every LLM call goes through one gateway function, and the guardrail engine sits inside that gateway, so agents and
  RAG can't route around it.
- Every data read goes through `governance.connect_as`, so masking applies to ML, RAG and notebooks too.

**Backend structure:** new domains are packages, each split into `router.py` (API), `service.py` (business logic),
`models.py`, `schemas.py` and `integrations/`:
- `app/lakehouse/`
- `app/ml/`
- `app/genai/`
- `app/guardrails/`
- `app/evals/`
- `app/workflows/`

Existing flat modules stay as they are (no refactor-for-its-sake). New models live in their package and are imported
into the Alembic env.

## 6. Database and service design (new tables, additive migrations only)

- **Secrets:** `secrets` (generalises `connection_secrets`: kind, owner workspace, Fernet ciphertext, last4, rotated_at).
  Used for LLM keys, MLflow tokens and catalog credentials, and never returned by the API.
- **Lakehouse:** `lakehouse_catalogs`, `lakehouse_storage`; Iceberg tables are `Dataset(source_kind="iceberg")` per the
  approved plan; `lakehouse_maintenance_runs`.
- **ML:** `ml_connections` (the customer's MLflow), `ml_experiments`, `ml_runs` (mirrors MLflow run ids, params,
  metrics, dataset version), `ml_models`, `ml_model_versions` (stage, approval state, SHA, eval gate result),
  `ml_deployments` (batch or endpoint, active version, previous version for rollback), `ml_monitors`,
  `ml_monitor_results`.
- **Notebooks:** `notebooks` (ipynb JSON, owner, workspace), `notebook_versions`.
- **GenAI:**
  - `llm_providers` (kind, base_url, secret_id), `llm_models` (provider, name, limits, prices).
  - `prompts`, `prompt_versions` (template, variables, model, params; immutable).
  - `knowledge_bases`, `kb_documents`, `kb_chunks` (pgvector embedding plus an ACL copied from the source dataset or
    document).
  - `agents` (graph spec, allowed tools), `agent_runs`, `agent_steps`.
  - `conversations`, `messages`.
  - `AiAction` is extended with provider, prompt_version_id and cost.
- **Guardrails:** `guard_policies` (scope: workspace, app, agent, model; checks; action), `guard_decisions`
  (request id, check, score, action, redacted spans; never raw secrets), `approval_requests` (human-in-the-loop for
  guardrail approvals, model promotion and gate overrides).
- **Evals:** `eval_datasets`, `eval_dataset_versions` (immutable, content hash), `eval_cases`, `eval_runs` (pinned
  target version, prompt version, model, dataset version, seed, metrics), `eval_results`, `eval_gates`
  (metric thresholds per target), `gate_overrides` (who, why; also written to the audit log).
- **Workflows:** extend `pipelines.graph` with new node kinds (same table, same versions, runs and approvals).
- **Lineage:** `LineageEdge` gains node kinds model, prompt, knowledge base and eval, so one graph covers data, models
  and prompts.
- **Permissions:** add `ml.write`, `ml.deploy`, `genai.write`, `genai.admin`, `guardrails.manage`, `evals.write`,
  `evals.override`, `lakehouse.manage`. They are mapped onto the migrated roles from the auth program.

## 7. Integration strategy

Each external system is a **connection** with a test button and encrypted secrets. A feature lights up only when its
connection exists, and the screen says so plainly. There are no fake or demo integrations.
- **Spark/Databricks:** Spark Connect pushdown.
- **MLflow:** the customer's tracking server and registry; we mirror ids.
- **Iceberg:** Lakekeeper (ours) or any REST/Glue catalog.
- **Trino:** a SQL connector.
- **Kafka:** a consumer into Bronze.
- **Airbyte:** the API triggers a sync, then we read the destination.
- **LLMs:** LiteLLM providers with their own keys.
- **Vector stores:** pgvector by default, Qdrant as an adapter.

Tests use real local services from Compose profiles (MinIO, Lakekeeper, Spark, MLflow file store, Ollama for LLM tests
without paid keys, Qdrant), never mocks presented as real.

## 8. Security considerations

- Guardrails and permissions are enforced server-side in the gateway and the tool layer. Agent tools call platform
  services as the requesting user (RLS + masking), with per-tool allowlists and approval for writes.
- RAG chunks carry the source ACL and are filtered by the requesting user's access at retrieval time.
- Masked or classified values never reach an LLM.
- Sandbox kernels:
  - Separate container with no network egress, CPU, memory and time limits, and a read-only filesystem.
  - Short-lived scoped token for a narrow data-read API.
  - Never a DB URL or secrets.
- Models are loaded only from registered versions with a SHA check; no pickle from untrusted uploads.
- LLM keys and other secrets are never sent to the frontend, logs, traces or PostHog (redaction filter on the logging
  and OTel exporters).
- Rate limits and quotas per plan: AI credits, training minutes, eval runs.
- Audit log entries for policy changes, gate overrides, deployments, rollbacks and key rotations.
- CI security workflows already exist (gitleaks, pip-audit, bandit, semgrep, trivy, ZAP). The new worker images are
  added to the Trivy scans and SBOMs.

## 9. Phased roadmap (one phase at a time; owner approves each)

**Phase 0.5, housekeeping.** Commit the pending work separately, each with its own check:
- Homepage copy.
- Why-changed + anomaly rule. Fix the TS error in `internal/anomaly-preview/page.tsx`.
- Lakehouse compose profiles.

Also refresh `docs/FEATURES.md` and `PROJECT-STATUS.md`.

**Phase 1, foundation.**
- Sidebar regrouped into the 10 modules (`NAV_GROUPS`, role-filtered); modules without screens are hidden, not "coming
  soon".
- Role migration (auth program phase 3) plus the new permissions.
- Generic `secrets` table.
- Worker queues and images (`ml`, `ai`).
- Package skeleton for the new domains.
- Overview dashboard extended with real health, jobs, storage and AI usage.

**Phase 2, data engineering and lakehouse.**
- Lakehouse plan phases 0–5: spike → catalogs/storage/tenancy → tables, schema evolution, Workbench → time travel and
  snapshots → compaction and storage monitoring → Spark Connect pushdown and pipelines.
- DE roadmap 2–3: column lineage and contracts; dbt-style models.
- Automatic pipeline retry policy.
- GE/Soda check import.
- Trino and Airbyte connectors.
- 2b: Kafka micro-batch source.

**Phase 3, data science and MLOps.**
- Stats explorer.
- Pyodide notebooks (ipynb/.py).
- ML-1 experiments and AutoML on the ML worker (sklearn/XGBoost/LightGBM/CatBoost), tracked in the customer's MLflow.
- ML-2 registry, versions, comparison, SHAP.
- ML-3 batch inference and a real-time endpoint in a small model-serving process; approvals and rollback.
- ML-4 monitoring and drift (Evidently).
- Drishti no-code UI on top.
- 3c: server kernels in the sandbox service, Compose/self-host first.

**Phase 4, generative AI, with the guardrail core first.**
- 4a: LiteLLM gateway; `ai.ask_json` moved onto it, so existing Ask, SQL assist and AI Data Engineer behave the same.
  Provider and model management, token and cost tracking.
- 4b: **guardrail core in the gateway** (PII, injection and jailbreak checks, policy actions, decision log) before any
  RAG or agent ships.
- 4c: prompt registry with versions and a test bench.
- 4d: knowledge bases (LlamaIndex ingestion, pgvector, Qdrant adapter), RAG with ACL filtering.
- 4e: LangGraph agents with permissioned tools, conversations.

**Phase 5, AI governance.**
- The full policy engine: toxicity and harmful content, restricted topics, output validation, hallucination check
  (grounding against retrieved context), tool permissions, human approval and escalation queue.
- Guardrails applied to ML inference inputs and outputs.
- Unified decision and audit views.

**Phase 6, AI evaluation.**
- Versioned eval datasets.
- Reproducible runs (Ragas, DeepEval, MLflow evaluate, reference-based, human review).
- Gates on model and prompt promotion; failed gates block, overrides need `evals.override` and are audited.
- Comparison and reports.

**Phase 7, unified frontend and workflow builder.**
- New node families on the existing xyflow pipeline canvas and engine: source, ingest, Spark, lakehouse table, SQL,
  quality, features, train, infer, LLM, embed, vector search, RAG, agent, guardrail, eval, destination.
  Each node dispatches to its queue, with validation and a per-node result inspector.
- Module dashboards (pipelines, storage, model performance, LLM usage, eval scores, guardrail violations, cost).

**Phase 8, production readiness.**
- Load and perf tests.
- Backups and restore drills (Postgres, Parquet, Iceberg metadata).
- Render services for the workers.
- Prometheus/OTel dashboards per module.
- Compose self-host guide, Helm only on request.
- Docs and the content sync.

## 10. Risks and dependencies

- **Scope:** many months of work. Each phase ships something usable on its own; claims on the site only after a phase
  is shipped and tested.
- **Render:** one web service with a disk today. Workers need their own Render services (cost), and the disk ties
  Parquet to one instance; Iceberg on R2 is the path off the disk. The production backend deploy is still not verified.
- **Heavy dependencies:** LangChain, LlamaIndex, Ragas, DeepEval and CatBoost need Python 3.13 support checks in the
  Phase 0.5/1 spike. Any that lag get pinned or isolated in their worker image.
- **Licences:** the Apache-2.0 policy (docs/open-source-stack.md). Check each new package (LiteLLM: MIT core, skip its
  enterprise folder).
- **Neon pgvector:** must be enabled on the Neon database. SQLite dev has no pgvector, so vector features need Postgres
  locally (Compose).
- **Server sandbox:** Render can't run per-user isolated containers. Hosted server kernels need a container host
  decision later; until then they are self-host only.
- **Pending decisions:** the uncommitted work and the auth role migration are prerequisites for Phase 1.

## 11. Verification (per phase)

- Backend: `python -m pytest -q` on SQLite and on Postgres (`TEST_DATABASE_URL`), plus alembic upgrade → downgrade →
  upgrade, as CI does. New tests per feature against real Compose services: Lakekeeper/MinIO, Spark Connect, an MLflow
  file store, Ollama for LLM calls, Qdrant.
- Guardrails: a red-team test suite (injection, jailbreak and PII leakage cases), which must block or redact; tests
  that agents can't call tools outside their allowlist or read masked columns.
- Evals: a failed gate blocks promotion through the API; an override without permission returns 403, and one with
  permission writes an audit row.
- Frontend: `tsc`, eslint, `next build`, `node --test` units; each new screen checked in the browser on localhost
  (loading, empty, error states, phone width) before the owner review.
- After push: `vercel ls vyuham` shows Production Ready, and `/api/health/ready` is probed on the API.

## 12. Next step after approval

Phase 0.5, then Phase 1. I'll confirm the Phase 1 details (nav grouping, role mapping) on localhost before committing.
