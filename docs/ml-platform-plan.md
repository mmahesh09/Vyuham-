# Machine learning, Spark and Iceberg in Vyuham: phased plan

Status: plan, 2026-12-11. Nothing in this document is built yet unless a phase says **Shipped**.

## Decisions

| Area | Decision |
|---|---|
| Experiments and model registry | The customer's own **MLflow** (open-source MLflow or Databricks). Vyuham connects to it; we don't host MLflow. |
| Spark | Jobs run on the customer's **Databricks / Spark** cluster. DuckDB stays Vyuham's default engine. |
| Iceberg | Tables live in the customer's **Iceberg catalog** (AWS Glue, a REST catalog, Databricks Unity). |
| Training compute | A **separate Celery ML worker** (its own queue and Render service, CPU/memory/time limits). It runs Vyuham's training code only, never code a user typed. |
| User Python | Runs in the browser (Pyodide notebooks), never on the API server or the ML worker. |

## Rules for every phase

1. **No simulated results.** A feature, page or pipeline node appears only when a real backend handler runs it. Pages for later phases are not shown as placeholders. Demo data appears only in workspaces labelled as demo.
2. **Bring your own.** ML pages need an MLflow integration, Spark nodes a Spark/Databricks integration, and Iceberg nodes a catalog integration. When one is missing, the page says what to connect, and nothing is faked.
3. **Tenant isolation.** Every new table has `workspace_id`, is in `rls.py`, and gets the tenant policy in its migration. Data is read through `governance.connect_as` (or `access_of_user` in jobs), so masking and hidden columns apply to training data and predictions.
4. **Credentials** for MLflow, Databricks and catalogs are encrypted like `connection_secrets` and never returned by the API.
5. **Model files are code.** Loading an MLflow model unpickles it. Vyuham loads only model versions it trained itself, checked against the SHA-256 recorded at training time, and only inside the ML worker. The FastAPI process never does.
6. **Reproducibility.** Each training run records the dataset id and version (or Iceberg snapshot id), the split seed, the code version and the library versions as MLflow params and tags.
7. **Backward compatibility.** Existing pipeline step kinds, `pipelines.graph` and `/api/*` routes keep working unchanged. New nodes are added, never replaced.

## Phases

### ML-1: Datasets, classification, regression, experiments, registration (start here)
- **Integrations:** a new `integrations` table and screen for external services (kind `mlflow`; later `databricks`, `iceberg_catalog`), with an encrypted token. *Test connection* really calls the MLflow API (`search_experiments`).
- **Dataset selection:** pick a Vyuham dataset, preview it, and see its types, profile, missing values and duplicates (reusing `profile.py`). Choose the target, features and a train/validation/test split (seeded, stratified for classification). The dataset version is pinned.
- **AutoML:**
  - Detects classification or regression from the target column.
  - Candidate models: a linear model, random forest, `HistGradientBoosting`, and XGBoost.
  - Configurable randomised hyperparameter search, with a trial budget and a time limit.
  - Metrics: accuracy, F1 and ROC AUC (with a confusion matrix) for classification; R², MAE and RMSE for regression. Every model is also compared with a naive baseline.
  - Feature importance by permutation.
  - Recommends the best model for the chosen objective.
- **Experiment tracking:** each candidate is an MLflow run in the customer's MLflow, recording params, metrics, duration, artifacts (model, confusion matrix, importances), tags and the dataset version.
- **Registration:** the user picks a run and registers it as a model version in the customer's MLflow registry, with Vyuham tags. The approval stage is recorded.
- **Vyuham tables:** `ml_projects` and `ml_training_jobs` hold job status, who can see what, and pointers to MLflow experiment and run ids. Metrics are read from MLflow, not copied.
- **Frontend:** `/ml` with *Overview*, *Datasets*, *AutoML*, *Experiments* and *Registry*.
- **Tests:** run against a real local MLflow (file store in a temp folder), not a mock. They check that the model learns a planted rule and beats the baseline, that masking is respected, tenant isolation, that a job times out, and that registration works.

### ML-2: Explainability and more problem types
- SHAP (TreeExplainer for tree models, permutation otherwise): global importance and the explanation of one prediction.
- Confidence and limitations shown on the model page.
- Time-series forecasting, reusing `forecast.py` plus lag-feature regression.
- Feature engineering steps (one-hot encoding, binning, date parts, scaling) stored with the run.
- A manual training mode with chosen hyperparameters.

### ML-3: Inference and deployments
- **Batch inference** on the ML worker writes predictions as a Vyuham dataset with lineage `dataset → model version → predictions`. The dataset is then usable in SQL Workbench, dashboards and Ask.
- **Deployments:** pin an approved model version as a workspace prediction endpoint, `POST /api/v1/models/{name}/predict`, with an API key and rate limits. It is served by the ML worker through a queue, with a latency target, plus rollback to the previous version. Low-latency serving can later go to the customer's Databricks Model Serving.
- Each prediction request is logged (count, latency, inputs hashed).

### ML-4: Monitoring and retraining
- Prediction volume and latency.
- Data drift and prediction drift using PSI (reusing `quality.py`).
- Performance tracking once ground truth arrives.
- Alerts through the existing alerts system.
- Retraining triggered by a pipeline or on a schedule; the new version needs approval before it replaces the old one.

### P-5: Iceberg catalogs
- An `iceberg_catalog` integration using PyIceberg (Glue, REST, Unity REST).
- **Read:** sync a table, or a chosen snapshot, into a dataset, with the snapshot id recorded.
- **Write:** append prediction results with schema evolution; each write creates a new snapshot.
- Lineage covers table and snapshot.

### P-6: Spark on the customer's cluster
- A `databricks` integration.
- Spark SQL through the Databricks SQL Statement API; PySpark through the Jobs API (a job on the customer's cluster, with logs and status pulled back).
- Runs distributed feature engineering and Spark batch inference with the registered MLflow model.

### P-7: Workflow builder nodes
- New nodes in the existing pipeline builder: Data Source, Data Validation, Spark Transformation, Iceberg Read and Write, Feature Engineering, ML Training, Model Evaluation, Model Registration, Model Prediction and Dashboard Output.
- Each node gets a typed contract (Pydantic input/output: `DatasetRef`, `TableSnapshot`, `ModelVersion`) checked when the graph is saved.
- Reuses pipeline runs, retries, run-after triggers and run history.
- A node is listed only once its handler exists and the integration it needs is connected.

## Order and acceptance
One phase at a time. Each phase is confirmed, then committed to `main` and deployed. A phase is done when its tests pass against real services (local MLflow; a Databricks or Iceberg sandbox for P-5 and P-6), it has been run in the browser, and these docs are updated.
