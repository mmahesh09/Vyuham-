# Vyuham: features

*Checked against the code on `main` on 2026-11-29. The production backend isn't deployed yet, so these work locally
and will work on the live site once the API is hosted.*

## Bring in data

- **Uploads:** Excel, CSV, JSON, JSONL and Parquet files, up to 10 MB and 1 million rows. Column types (number, date,
  category, text) are detected automatically, and you can correct them.
- **Import from a link:** a public file, or a Google Sheet shared with "Anyone with the link", refreshed hourly or daily.
- **Database connections:** PostgreSQL and MySQL/MariaDB. Read-only sessions, encrypted passwords, SSL by default, and
  chosen tables synced hourly or daily. Each database is a plug-in connector (`backend/app/connectors/registry.py`).
- **Incremental sync:** full refresh, append new rows (cursor column), or update changed rows by primary key with
  optional delete detection and a lookback window for late rows. Checkpoints survive crashes, dropped connections are
  retried, syncs can be cancelled or backfilled, and every sync records rows read, added, updated and deleted, type
  errors, schema changes and a source-to-dataset row-count check. The Sync tab explains what each strategy can't see.
- **Refresh hooks:** secret URLs that Airflow, Airbyte or cron call to refresh connected datasets.
- **Dataset tools:** profiling, quality checks, lineage, and Bronze/Silver/Gold layer labels.
- **Data quality:** checks for blanks, uniqueness, duplicate rows, valid data types (number, date, yes/no, email),
  allowed values, ranges, patterns, references to another dataset, freshness, row counts, distribution drift (PSI
  against a recorded baseline) and custom SQL. A rule wizard tests a check before saving it. Each run gets a quality
  score (errors weigh 3, warnings 1, only checks that ran count) for the dataset and each column, with a trend over
  time, failed-row samples, a CSV report and notifications. A check marked *blocking* stops pipelines, derived
  datasets and dynamic tables that read the dataset until it passes again.

## Data engineering

- **Pipelines on a visual canvas:**
  - Steps: read data, filter, join, union, aggregate, sort, rename columns, change types, calculated columns, branch,
    remove duplicates, quality checks, SQL transforms, write a table.
  - Canvas: drag and drop, zoom and pan, minimap, box select, copy and paste, undo and redo, auto-layout, step search,
    connection checks, problem badges on steps, keyboard shortcuts.
  - Writes can replace, append, or add only new rows (incremental).
  - Runs on demand, or hourly, daily or weekly in the pipeline's time zone.
  - Run the whole pipeline, one step, or a step and everything after it (unchanged inputs are reused); cancel a run;
    retry failed steps; backfill a date range by day, week or month and rerun only the failed windows.
  - Versions: drafts and published versions, change summaries, a diff between versions, restore. Each run records the
    version it ran, so editing never changes a run in progress.
  - Every run records rows read, written and rejected, data read, peak memory, time in the queue, per-step timing and an
    error category; runs can be compared, and a performance view shows trends, slow steps, the bottleneck and retry
    advice, all from recorded runs.
  - Each step keeps a log, and a failed run notifies the workspace in the app and emails the person who built it
    (success notices are optional).
- **AI Data Engineer:** drafts a pipeline from one sentence using your real tables, checks every step against your data,
  and needs a person's approval before it runs. It also debugs failed runs.
- **Pipeline optimiser:** points out repeated scans and steps that lead nowhere.
- **Dynamic tables:** saved queries that refresh themselves, upstream tables first, with retries, schema-change detection
  and refresh history.
- **SQL Workbench:**
  - Read-only queries with a time limit and a cancel button; errors point at the exact line and column.
  - Tabs, autocomplete, parameters, and query plans drawn as a tree with DuckDB's row estimates.
  - Results: sort and filter each column, load the next 5,000 rows, download CSV or Excel (exports are audited).
  - Saved queries with projects, folders, tags, comments, personal bookmarks, owner and last change, and
    scheduled SQL reports.
  - Query history kept on the server, searchable, visible only to you and deleted by the workspace's
    retention policy.
  - Performance advisor: explains issues in the query and its plan (SELECT *, repeated subqueries, needless
    sorts, functions on filtered columns, joins without conditions, UNION vs UNION ALL, exact distinct counts on
    large tables, queries run often enough to materialise), proposes the rewrite where it's mechanical, and can
    run the original and the rewrite on your data to compare measured times and check they return the same
    rows. It doesn't promise speed-ups it hasn't measured, and gives no index advice (DuckDB over Parquet has
    no indexes).
  - Can join an uploaded file to a database table.
  - Uses VS Code's editor (Monaco) on desktop.
- **AI help for SQL:** write, explain, fix or optimise a query, or turn it into Python.
- **Semantic layer:** metrics with versions and tests, dimensions and calculated columns.
  - Metrics catalog: search by name, meaning, alternative name or tag; filter by status (draft, approved,
    change pending, deprecated); personal favorites.
  - Usage: how many recorded runs (dashboard views, chart queries) computed each metric in the last 30 days,
    and when it was last used. Counted from real runs, cleared by the query-history retention policy.
  - Lineage: the dataset, columns and metrics a metric is built from, and the charts (with dashboards),
    alerts and metrics that use it.
  - Deprecation with a reason and an optional replacement: existing charts and alerts keep working, Ask
    stops answering with it, and pickers mark it.
  - Duplicate guard: a new metric that computes the same as an existing one, or whose name is already
    another metric's name or alternative name, is refused (a duplicate calculation can be saved on purpose).

## Analysis and sharing

- **Dashboards:** pages, filters, cross-filtering, starter dashboards, and a one-line insight on each chart.
- **Templates:** ready-made dashboards that map onto your columns.
- **Ask:** plain-English questions such as "revenue by month". This follows rules, not an AI model.
- **Alerts and digests:** threshold alerts and scheduled digests by in-app notice, email or webhook.
- **Sharing:** read-only share links you can switch off; PDF, CSV and Excel reports; slide decks.

## Governance and security

- **Personal-data scanner:** finds emails, phone numbers, names, addresses, card numbers and government IDs.
- **Labels and masking:** sensitivity labels (public, internal, confidential, restricted) and per-role masking: partial,
  hashed, redacted, fully masked or hidden. Masking runs in the query engine, so it applies to charts, exports, share
  links and AI requests.
- **Audit log:** records who read, exported or changed what.
- **Sign-in security:** two-factor sign-in, passkeys, a check against breached passwords, a list of signed-in devices,
  and rate limits.
- **Data separation:** each company's data is kept separate down to the database level, using Postgres row-level
  security.
- **Data rights (India's DPDP Act):** export your data, delete your account, leave an organisation, delete a workspace.

## Teams and accounts

- **Structure:** organisations with several workspaces, email invitations, and four roles: owner, admin, analyst,
  viewer.
- **Collaboration:** tasks, a team calendar, and presence status (Available, Busy, Do not disturb, Out of office and
  more).
- **Plans and usage:** usage limits, AI credits, and a workload and cost report built from measured usage.

## Plans

Prices in Indian rupees, before taxes. Vyuham is free during the beta; paid plans aren't open yet.

| Plan | Price a month | Users | Workspaces | Datasets | Pipeline runs a day |
| --- | --- | --- | --- | --- | --- |
| Free | ₹0 | 1 | 1 | 3 | 2 |
| Starter | ₹999 | 1 | 1 | 5 | 10 |
| Pro | ₹2,999 | 5 | 3 | 25 | 50 |
| Business | ₹7,999 | 15 | 10 | 100 | 200 |
| Enterprise | Custom | Custom | Custom | Custom | Custom |

Annual billing is 20% off. Source: `backend/app/plans.json`.

## Help and the public site

- Help centre, support tickets, a public status page, first-run setup and a product tour.
- Website: landing page, blog, pricing, a `/try` demo with sample data, and an about page.

## Not available yet

- Notebooks, Spark, Python execution and machine learning; pipelines run SQL only.
- AI behind Ask; it follows rules.
- Live Google Sheets sync (it refreshes hourly or daily), and imports of private sheets.
- Connections to databases that aren't reachable from the internet.
- Change data capture (reading a database's change log); incremental syncs re-read changed rows instead.
- Connectors beyond PostgreSQL and MySQL/MariaDB.
- Paid plans; it's free during the beta.
