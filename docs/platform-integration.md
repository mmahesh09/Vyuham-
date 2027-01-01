# How Vyuham's modules connect

*Started 2027-01-01. The modules themselves are described in [architecture.md](architecture.md).*

A connection is **complete** only when an automated test runs it from start to finish through the API. Complete here
means complete on `main`: the live backend is deployed separately and can be behind.

## The rule that makes it work

Every module reads and writes **datasets**. A pipeline's output, a database copy, a Hub import, a saved query and a
model's predictions are all rows in the `datasets` table with a Parquet file behind them. So a module doesn't need to
know which one came before it, and access rules are applied in one place (`governance.connect_as`).

```mermaid
flowchart LR
  conn["Connections"] --> ds
  hub["Hub plugins"] --> ds
  up["Uploads"] --> ds
  ds[("Datasets")] --> pipe["Pipelines"] --> ds
  ds --> dyn["Dynamic tables"] --> ds
  ds --> model["Trained models"] -->|"predictions"| ds
  ds --> dash["Dashboards"] --> rep["Reports"]
  ds --> metric["Metrics"] --> dash
  ds --> alert["Alerts"] --> note["Notifications"]
  ds --> ask["Ask"]
  ds --> nb["Notebooks"]
  qc["Quality checks"] -. "can hold back" .-> pipe
  qc -. "can hold back" .-> dyn
  qc -. "can hold back" .-> model
  agents["Agents"]:::todo -.-> pipe
  agents -.-> model
  kb["AI Studio"]:::todo
  ds -.-> kb
  classDef todo stroke-dasharray: 4 4
```

Dashed boxes are not built.

## State of each connection

| Connection | State | Proof or what is missing |
|---|---|---|
| Database → dataset → dashboard | Complete | `test_connectors_live.py` (real databases, runs on GitHub) |
| Hub plugin → dataset | Complete | `test_hub_plugins.py::test_an_import_becomes_a_dataset` |
| Pipeline → dataset → dashboard | Complete | `test_pipeline_end_to_end.py::test_csv_to_dashboard` |
| Pipeline → dataset → model training → predictions → dashboard | Complete | `test_cross_module.py::test_pipeline_to_model_to_dashboard`. New source rows reach the dashboard after the next pipeline run, and another workspace sees none of it |
| A hidden column along that whole path | Complete | `test_cross_module.py::test_a_hidden_column_stays_hidden_all_the_way_to_the_dashboard` |
| Pipeline → another pipeline | Complete | `test_pipeline_merge_triggers.py::test_a_pipeline_runs_once_after_its_upstream_succeeds` |
| Failed quality check → pipelines, rebuilds, dynamic tables, predictions wait | Complete | `test_quality_platform.py::test_a_blocking_failure_stops_pipelines_rebuilds_and_dynamic_tables`, `test_ml_api.py::test_a_failed_quality_gate_holds_the_refresh_back` |
| Approved metric → dashboards, alerts, SQL | Complete | `test_semantic_layer.py::test_alerts_and_sql_lab_use_the_approved_definition` |
| Dashboard → report file | Complete | `test_reports.py`. PDFs also need a browser, which the live server doesn't have |
| Dataset → notebook | Complete | `test_notebooks.py::test_loaded_data_is_masked_and_hidden_like_everywhere_else` |
| Outside tool → refresh data | Complete | Refresh hooks, `test_refresh_hooks.py` |
| One pipeline that also refreshes predictions or makes a report | Not built | Needs two new pipeline steps |
| Model → prediction API | Not built | Needs API keys and a versioned address |
| Everything that uses a resource, in one place | Not built | Lineage covers datasets and dashboards; metrics have their own "used by" |
| One job list | In progress | Syncs, pipelines, refreshes and quality checks first; training, predictions, reports and Hub jobs next |
| Agent → pipelines | Not built | Read-only pipeline tools exist. Nothing runs an agent, and no tool can start a pipeline |
| Agent → model training and evaluation | Not built | No ML tools, no run engine |
| Dataset → AI Studio → knowledge base | Not supported | No screens, tables, embeddings or plan yet |

## API contracts between modules

The web app calls these under `/api`; the proxy removes that prefix. All need a session, and all act on the workspace
in the `X-Workspace-Id` header, or on the last one the person used.

| Step | Request | Gives the next module |
|---|---|---|
| Copy a database table | `POST /connections/{id}/datasets` → 201 | the new datasets |
| Run a pipeline | `POST /pipelines/{id}/runs` → 202, then `GET /pipelines/{id}/runs/{run_id}` | `steps.*.status`, and the dataset named in each destination step |
| Train | `POST /datasets/{id}/models` `{"target"}` → 202, then `GET /models/{id}` | `status`, `result`, `not_usable` |
| Put a model in use | `POST /models/{id}/use` → 202 | `predictions_dataset_id`, kept up to date when the source changes |
| Score another dataset | `POST /models/{id}/score` `{"dataset_id"}` → 201 | `dataset_id` of the predictions |
| Chart it | `POST /dashboards/{id}/charts` `{"spec": {"dataset": …}}` → 201 | `GET /dashboards/{id}/view` |
| Report on it | `POST /reports/{id}/run` | a report run with a file |

Rules every contract follows:

- **Errors:** `{"detail": "a sentence"}`, or `{"detail": {"code", "message", …}}` when the web app must act on it. Invalid
  input is 422. A 500 adds `error_ref`, never the cause.
- **Not found, hidden and another workspace's** all answer 404 with the same words, so ids can't be probed.
- **Not allowed for this role** is 403, **not in this plan** is 402.
- **Long work** answers 202 with an id to ask about.
- **Versions:** these routes have none, because the web app and API ship together. Outside tools get versioned routes.
