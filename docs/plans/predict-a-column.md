# Predict a column

Status: proposal, 2026-12-17. Awaiting approval. Phase 3 of the data science plan; the first user of the `ml` queue.

## What the person gets

On any dataset, a **Predict** tab. They pick the column they want to predict (for example `churned`, `deal_value`,
`delivery_days`). Vyuham:

1. Works out what kind of problem it is: a category (classification) or a number (regression).
2. Shows which columns it will learn from, and which it leaves out and why.
3. Trains a few models on part of the rows, scores them on rows it did not see, and keeps the best.
4. Says in plain words how good it is **compared with guessing** ("right 84% of the time; always guessing *No*
   would be right 71% of the time"), and which columns mattered most.
5. Saves the predictions, on request, as a new dataset: every row, the predicted value, a confidence, and which
   rows were used for training, testing or had no answer yet. Lineage links it back to the source.

The usual reason to do this is the rows where the column is empty: current customers who haven't churned *yet*,
open deals without a final value. Those rows get a prediction too.

No user code runs. No fake results: if no model beats guessing, the page says so and doesn't offer to save.

## Out of scope (later)

- MLflow experiments and registry on the customer's own MLflow: next phase, builds on the stored runs here.
- Scoring a *different* dataset with a saved model, retraining on a schedule, drift monitoring.
- Time series (charts already forecast with `app/forecast.py`), text/image models, deep learning, hyperparameter search.

## How it works

### Engine: `app/ml/predict.py` (pure functions, no web or DB code)

- **Reading data.** Only through `governance.connect_as`, so row filters and masking apply. Masked columns are
  never used as inputs (a hashed email teaches nothing and leaks identity into the model).
- **Task.** Classification when the target is boolean or text, or a whole number with at most 20 distinct values;
  otherwise regression. The person can override it.
- **Inputs left out, with a reason shown:** the target itself; ID-like columns (one distinct value per row);
  constant columns; text with more than 50 distinct values; masked columns; **leaks**, meaning a single column that
  alone predicts the target almost perfectly (for example `churn_date` when predicting `churned`). Dates become
  year, month and weekday.
- **Split.** 80/20 at random, stratified for categories. If the dataset has a date column the person can choose
  "train on older rows, test on newer", which is the honest test for anything that will predict the future.
- **Models.** A baseline (most common class, or the mean), a linear model (logistic regression / ridge) and
  scikit-learn's `HistGradientBoosting` (handles missing values and categories natively). The winner is picked by
  5-fold cross-validation on the training rows; the test rows are scored once, at the end. `random_state` is fixed,
  so the same data gives the same model.
- **Scores.** Classification: accuracy, balanced accuracy, F1, ROC AUC (two classes), confusion matrix.
  Regression: MAE, RMSE, R². Always side by side with the baseline.
- **What mattered.** Permutation importance on the test rows (built into scikit-learn; no SHAP dependency).
- **Limits.** Train on at most `ML_MAX_TRAIN_ROWS` rows (a stratified sample beyond that; the page says so) and at
  most 200 input columns after encoding. Fewer than 50 labelled rows, or a class with fewer than 10 rows: refused
  with a clear message.

### Job, storage, API

- **Table `ml_models`** (additive Alembic migration): workspace, dataset, the dataset's `updated_at` when trained,
  target, task, chosen inputs and the excluded ones with reasons, status (`queued | running | done | failed`),
  error, metrics, baseline metrics, importances, algorithm, row counts, the artifact path, the predictions dataset
  id, created by, created and finished times.
- **Model file.** `joblib` dump in the workspace's data folder. Only files Vyuham wrote are ever loaded; there is
  no upload path for models.
- **Running it.** Celery task `vyuham.ml.train` on the existing `ml` queue (routing already in `app/worker.py`).
  Without Redis it runs in a background thread in the API, one training at a time, the same fallback pipelines use.
  Soft time limit 10 minutes.
- **Endpoints** (`app/routers/ml.py`):
  - `POST /datasets/{id}/predict/preview`: task, usable inputs, excluded inputs with reasons, row counts. Fast; no training.
  - `POST /datasets/{id}/models`: start training. Returns 202 and the model id.
  - `GET /models/{id}`: status and results (the page polls this).
  - `GET /datasets/{id}/models`: earlier runs on this dataset.
  - `POST /models/{id}/predictions`: save predictions as a dataset (derived, with a lineage edge `via="model"`).
  - `DELETE /models/{id}`.
- **Who can do it.** Training needs `Perm.ML_WRITE` (already defined); saving predictions also needs
  `Perm.DATA_WRITE`. Viewers see existing results read-only.
- **Plan.** New feature `ml.predict` in `plans.json`, checked with `plans.require_feature` (402 with the plan name).
- **Audit and analytics.** Audit log entries for train, save and delete. PostHog `ml_model_trained` with task,
  row count, input count, algorithm, duration and whether it beat the baseline. No column names or values,
  as the telemetry rules require.
- **Stale results.** If the dataset changed after training, the page says "trained on an older version" and offers
  to retrain.

### UI: Predict tab on the dataset screen

`frontend/src/features/ml/`, a new tab next to Rows, Columns, Profile and Quality in `dataset-screen.tsx`.

1. **Pick the column**, with the detected task shown ("a category: Yes / No"), changeable.
2. **Review inputs**: a checklist, with the left-out ones greyed out and the reason next to each. Split option.
3. **Train**: progress state, then:
4. **Results**: the plain-words headline against the baseline, the scores, a bar list of what mattered, the
   confusion matrix (categories) or a predicted-vs-actual sample (numbers), and **Save predictions as a dataset**.
5. **History** of earlier runs on this dataset.

Every state is designed: loading, empty (no usable columns), error, refused (too few rows), "didn't beat
guessing", plan upsell (402), viewer read-only. Checked by keyboard and at phone width.

## Tests

Real scikit-learn on generated data; nothing mocked.

- A number that is `3x + noise`: regression, R² above 0.9, `x` is the top input.
- A category driven by two columns: beats the baseline clearly; those two come first.
- Pure noise: "did not beat guessing", saving refused.
- Leak, ID and masked columns are left out, each with the right reason.
- The date-based split puts only newer rows in the test set.
- Same data gives the same scores (fixed seeds).
- Predictions dataset: one row per source row, lineage edge, and unlabelled rows get predictions.
- Viewer gets 403; a plan without the feature gets 402; another workspace's dataset gets 404.
- The no-Redis path runs the job in the API and finishes.

## Delivery, one commit each, you confirm between them

1. **Engine** (`app/ml/predict.py` + tests). Adds `scikit-learn` and `joblib` to `requirements.txt`.
2. **Job, table, API, gating** (migration, router, task, tests).
3. **UI** (Predict tab), checked in the browser.
4. **Copy**: move "Predict a column" from roadmap to "now" in `content/platform.ts` and the AI & ML page; a docs page.

## Decisions for you

1. **Production on Render free (512 MB, no Redis, no ML worker).** Options:
   - **a. (Recommended)** Train inside the API there, capped at `ML_MAX_TRAIN_ROWS=20000`, one at a time.
     scikit-learn adds roughly 40 MB to the image and 60–80 MB of memory while training; tight next to DuckDB's
     160 MB cap, but workable at this size. A worker with its own limits takes over once Redis exists.
   - b. Show the feature only where an ML worker is running; in production it says "not available yet".
2. **Which plans include `ml.predict`?** Your pricing rewrite (`docs/plans/pricing-2027.md`) is still pending.
   Recommended for now: Starter and up, with Free seeing the tab and an upgrade note.
3. **Saving predictions:** only when the person clicks *Save* (recommended, avoids clutter), or automatically
   after every run.
