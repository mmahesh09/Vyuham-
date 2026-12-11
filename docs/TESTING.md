# Testing Vyuham

| Layer | What | Where it runs |
|---|---|---|
| Backend | ~1,000 pytest tests (`backend/tests`) | CI on SQLite and Postgres; locally `python -m pytest tests/<file>.py` |
| Frontend | unit tests (`npm run test:unit`), `tsc`, `eslint`, production build | CI |
| Security | pip-audit, npm audit, Bandit, Semgrep, gitleaks, Trivy (repository and images), ZAP baseline | `security.yml`, `zap.yml` |
| By hand | the walkthrough below | your machine, Docker |

## Try it yourself, locally

### 1. Start the stack

You need Docker Desktop running. On an 8 GB machine, close heavy apps first: the stack below uses about 3–4 GB.

```sh
docker compose up -d --build --wait db redis backend worker frontend
```

Open http://localhost:3000. The first build takes several minutes. Leave out the optional profiles (`ml`, `ai`,
`lakehouse`, `spark`, `observability`, `errors`); none of the steps below need them.

To start again from nothing: `docker compose down -v` (deletes the local database and uploaded files).

### 2. Emails without an email service

With no `RESEND_API_KEY`, no email is sent: each one is printed to the logs instead, link included.

```sh
docker compose logs frontend | grep -A3 "email:log-only"   # sign-up confirmation, password reset
docker compose logs backend  | grep -A3 "email:log-only"   # invitations, alerts, reports
```

Invitation links are also shown on the **Team** page with a **Copy link** button.

### 3. Demo data

`docs/demo/` has three made-up files (the emails use `example.com`, the phone numbers use the reserved 555 range):

| File | Rows | Use it for |
|---|---|---|
| `sales.csv` | 123 | charts, dashboards, quality checks: one row has no region, one an amount of `n/a`, one a negative amount |
| `customers.csv` | 40 | masking: `email` and `phone` are personal data |
| `orders.csv` | 300 | SQL joins with `customers` and pipelines |

### 4. Checklist

Tick each step. If what you see differs from **Expect**, note the step number and what happened.

| # | Do | Expect |
|---|---|---|
| 1 | Sign up at `/signup`, finish onboarding | You land on **Home** with a workspace named after your company. The confirmation email is in the frontend log (step 2). |
| 2 | **Data** → upload `sales.csv` | 123 rows, 6 columns; Date as a date, Units and Amount as numbers. |
| 3 | Open the dataset → its profile | Region shows 1 empty value; Amount shows 1 value that isn't a number. |
| 4 | Upload `customers.csv` and `orders.csv`, then **Governance** → scan for personal data | Both listed under **Data**; the scan flags `customers.email` and `customers.phone`. |
| 5 | **Dashboards** → new → chart: sum of Amount by Region | Four bars: North, South, East, West (the row with no region is left out). |
| 6 | Add a date filter to the dashboard (e.g. March 2026) | The chart's numbers change. |
| 7 | **SQL** → `SELECT c.region, SUM(o.amount) AS total FROM orders o JOIN customers c USING (customer_id) GROUP BY 1 ORDER BY 2 DESC` | Four rows. The line under the results shows rows and time. |
| 8 | Save that query, then run it again from history | It's listed under saved queries and in history. |
| 9 | **Pipelines** → new: `orders` → filter `amount > 500` → output dataset → run | Run status **success**; a new dataset with only the large orders. |
| 10 | On `sales`, add a quality rule "Amount is a number" → run | The rule fails and shows the `n/a` row. |
| 11 | **Governance** → mask `customers.email` for viewers; **Team** → invite a second email as viewer, open the invite link in a private window and sign up | The viewer sees `a***@example.com` style values in the dataset preview and in SQL; the owner still sees full emails. |
| 12 | **Alerts** → alert when sum of Amount over 7 days is above 1 → run it | An in-app notification (the bell); the email is in the backend log. |
| 13 | Export the dashboard (CSV or PDF) | The file downloads and opens. |
| 14 | Sign out, sign back in | You return to the same workspace. |

### 5. Engine failover (optional, technical)

Queries that make DuckDB run out of memory are answered by DataFusion instead (docs/plans/engines-e0-spike.md). In SQL,
a note under the results says "answered by DataFusion because DuckDB couldn't". It's hard to trigger by hand with demo
data; the backend tests (`tests/test_engine_fallback.py`) and the load test cover it. `ENGINE_FALLBACK=false` turns it off.
