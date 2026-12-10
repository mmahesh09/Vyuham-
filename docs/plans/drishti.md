# Drishti: the ML engineering product (postponed plan)

Status: approved direction, **postponed on 2026-12-11** so the Iceberg Lakehouse could be built first. When Drishti resumes, it can also train on Iceberg tables, because those are registered as ordinary `Dataset` rows.

## Context
Vyuham has two products: Kaveri (data engineering) and Vyuham (analytics). The owner wants a third, for ML engineering, built for real and not just described on the website. Decisions: the name is **Drishti** ("foresight"); the first version is **no-code**, covering **classification, regression and forecasting**. The only ML in the product today is chart forecasts and anomaly flags (`backend/app/forecast.py`, Holt's method). Drishti trains on the tables Kaveri already writes, under the same masking rules, and writes its predictions back as a managed table. Vyuham dashboards and Ask can then read those predictions like any other table.

Product loop: **pick a table and the column to predict → Drishti trains, checks against a baseline and explains → publish a version → predictions table refreshed on a schedule → drift flags a retrain.**

## Phase 1: Backend core (no HTTP yet)

**Dependency.** Add `scikit-learn` (latest version compatible with Python and numpy in `.venv`) to `backend/requirements.txt`, and pin `numpy` explicitly. joblib comes with scikit-learn.

**Tables** (`backend/app/models.py`, plus a migration after the current head):
- `MlModel`: workspace_id, name, task (`classification|regression|forecast`), source_dataset_id, target, key_columns (JSON, passed through to predictions), date_column, forecast settings (bucket, horizon, optional series column, at most 50 series), current_version_id, output_dataset_id, score_interval_minutes, next_score_at, paused, failures, created_by, timestamps.
- `MlModelVersion` (one row per training run): model_id, workspace_id, number, status (`queued|training|ready|rejected|failed`), metrics, baseline, drivers, dropped (column and reason), features_used, rows_used, data_hash, sklearn_version, seed, artifact_path, artifact_hmac, profile (feature distributions, used for drift), error, duration_ms.
- `MlScoreRun`: model_id, version_id, workspace_id, status, trigger (`manual|schedule`), rows, drift (PSI per feature), error, duration_ms.
- Add all three tables to `app/rls.py` `PROTECTED`, with the row-level policy in the migration.

**`backend/app/drishti.py`** holds pure functions with no database or HTTP code:
- `prepare(df, target, task, date_col, access)` chooses the features and records a reason for every dropped column: the target; masked or fully masked columns (`governance.column_method`); ID-like columns (more than 95% unique); constant columns; columns more than 60% empty; **leaks** (columns that predict the target almost perfectly on their own: correlation or single-feature AUC above 0.98). Date columns are expanded into month, day of week and so on.
- `split`: with a date column, the test rows are the most recent 20%; otherwise a stratified 80/20 split with a fixed seed.
- `train`: a `ColumnTransformer` (median imputation for numbers, ordinal encoding of the top 50 categories for text) feeding `HistGradientBoostingClassifier` (`class_weight="balanced"`) or `HistGradientBoostingRegressor`. Training data capped at 200k rows using a DuckDB sample.
- `evaluate`:
  - Classification: accuracy, balanced accuracy, ROC AUC (two classes), precision, recall, F1, confusion matrix, against predicting the most common class.
  - Regression: MAE, RMSE, R², against predicting the average.
  - Publish gate: `rejected` unless it beats the baseline (classification: higher balanced accuracy and AUC ≥ 0.55; regression: MAE at least 5% lower).
- `drivers`: permutation importance on the test rows, normalised to percentage shares.
- `profile` / `psi`: training-time distributions and PSI at scoring time; PSI > 0.2 on a top driver marks "needs retrain".
- `forecast_model`: reuses `forecast.forecast_series` per series; backtests on the last *k* buckets against "same as last period"; stores alpha and beta.
- `predict(pipeline, df)`: key columns, `prediction`, `probability` (classification), `model_version`, `scored_at`.
- Artifacts: `joblib.dump` to `DATA_DIR/<ws>/models/<version_id>.joblib`, signed with HMAC-SHA256 from the app's existing secret; `load_artifact` verifies the HMAC before `joblib.load`. Uploaded models are never accepted (loading a pickle can run code).

**Shared write path.** Pull a `write_frame(db, ds, frame, sources, via, run_as)` helper out of the end of `materialize.build` (`ingest.profile_frame`, `check_quota(new_bytes)`, `ingest.write_parquet`, column/count/sync fields, `record_lineage`) so `build` and Drishti share it.

**Masked reads.** Training and scoring read through `query.connect(ws, [ds], access=governance.access_of_user(db, ws, model.created_by))` and `materialize._frame`, like `materialize.build`.

## Phase 2: Jobs, API, limits, audit
- **Jobs** (`app/jobs.py`): kinds `ML_TRAIN`, `ML_SCORE`; `_ml_due`; branches in `_run_platform_job`; training always as a job; `queue_train` / `queue_score` like `dynamic_tables.queue_refresh`; retry with backoff (2^failures minutes); Celery soft time limit 10 minutes.
- **Router** `app/routers/drishti.py` (`/drishti`), registered in `app/main.py`:
  - `POST /suggest {dataset_id, target}`: inferred task, row count, dropped columns with reasons, warnings.
  - `GET/POST /models`, `GET/PATCH/DELETE /models/{id}` (delete removes artifacts, keeps the predictions table detached).
  - `POST /models/{id}/train`, `GET /models/{id}/versions`, `POST /models/{id}/versions/{v}/publish` (ready versions only; creates the predictions dataset on first publish), `POST /models/{id}/score`, `GET /models/{id}/runs`.
  - Predictions dataset: like `dynamic_tables.create()`, `source_kind="prediction"`, `origin={"kind":"drishti","model_id":…}`, `layer="gold"`; key columns copy their classification from the source.
  - Guards: `current_membership`; writes need `Perm.DATA_WRITE`, reads `CONTENT_VIEW`; `routers.datasets.owned_dataset`; target visible and unmasked for the creator; 404 on workspace mismatch.
  - Audit: `audit.record_action` for `drishti.model.create|update|delete|train|publish|score`; scoring also via `audit.log_query`. After scoring: `quality.run_checks(db, ds, "refresh")`.
- **Plans**: feature key `drishti`; metric `ml_trainings_per_day` (numbers to confirm with the owner), wired through `plans.json` / `plans.py` like the existing metrics, enforced with `check_member_quota` on train.

## Phase 3: App screens (`frontend/src/`)
- `features/drishti/api.ts` (React Query, `api<T>()`), `models-list.tsx` (DataTable + EmptyState), `new-model.tsx` (table and target → review features and dropped columns → train), `model-screen.tsx` (Overview metrics vs baseline + drivers chart + confusion/error summary; Versions; Predictions; Runs with drift; Settings), `format.ts` + `format.test.ts`.
- Routes `app/(app)/models/`, `models/new/`, `models/[id]/`. Sidebar "Models" in the Build group (`BrainCircuit`). Label `source_kind: "prediction"` as "Predictions (Drishti)". Edit actions hidden for viewers.

## Phase 4: Website and release notes (only what ships)
- `/product/machine-learning` via `ProductPage` (turn `other` into `others[]`); site nav and footer ledger entry 03 Drishti; sitemap; homepage how-it-works step "03 · Drishti"; real screenshot `public/product/drishti.webp`; release notes entry.

## Verification
- `tests/test_drishti.py`: synthetic signal → beats baseline and right top drivers; target copy dropped as a leak; ID dropped; masked email never in features or artifact; tampered artifact refused; publish creates predictions with lineage; scheduled score via `jobs.tick`; drift flag; viewer 403; other workspace 404; quota 402; forecast backtest vs baseline. Then the full suite.
- Frontend: `tsc`, `eslint`, `npm run test:unit`; end-to-end on localhost with screenshots at 1440px and 390px.

## Out of scope for v1
Notebooks, experiment tracking, cross-workspace model registry, real-time prediction endpoints, uploaded models, hyperparameter UI, deep learning.
