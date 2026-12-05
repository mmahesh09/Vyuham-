# Vyuham

**Analytics for small companies without a dedicated data team.** Upload a spreadsheet, connect a database, or build a SQL pipeline; explore the results in dashboards and ask questions in plain English.

Vyuham is a web application for founders, owners, and operators who need reliable answers from business data without setting up a full BI stack. It combines data ingestion, SQL-based transformations, a sandboxed query engine, dashboards, reports, alerts, and team workflows. Ask currently uses rule-based query interpretation; AI-generated questions, dashboards, and insight wording are planned, not yet available.

## Product capabilities

- **Bring in data:** upload CSV/XLSX files and connect supported PostgreSQL or MySQL/MariaDB databases. Data can be profiled, previewed, and managed in the workspace.
- **Transform data:** create and schedule SQL pipelines, inspect runs, and work with generated datasets and dynamic tables. Pipelines execute SQL; they do not run Python or Spark.
- **Explore and visualize:** ask questions in plain English, build charts, use templates, and arrange dashboards as an insight feed or free-form canvas. SQL Lab provides read-only queries over workspace datasets.
- **Share and report:** share dashboards using read-only links and export dashboards, datasets, and saved queries to PDF, Excel, or CSV.
- **Monitor:** configure threshold and change alerts, scheduled dashboard digests, in-app notifications, and webhooks.
- **Work as a team:** manage organization workspaces, invite members with roles, coordinate tasks, and use team presence and leave calendars.
- **Operate the product:** review usage and workload costs, manage profiles and privacy consent, and use the help centre and support tools.

The public site includes a product overview, sample-data demo, pricing information, blog, help centre, and status page. Paid plans are not open during the beta. See [docs/FEATURES.md](docs/FEATURES.md) for the detailed feature and availability notes.

## Repository layout

```text
websitee/
├── frontend/                 Next.js 15 app (App Router, TypeScript, Tailwind CSS v4)
│   ├── src/app/              Route groups and pages: marketing, auth, app, API, share, print
│   │   ├── (marketing)/      Public website pages
│   │   ├── (auth)/           Sign-in and account flows
│   │   ├── (app)/            Signed-in product screens
│   │   └── api/              Better Auth endpoints and backend proxy routes
│   ├── src/features/         Product areas: dashboards, data, SQL, pipelines, reports, alerts, team, etc.
│   ├── src/components/       Shared app layout, marketing UI, and UI primitives
│   ├── content/blog/         MDX blog posts
│   └── public/                Static assets
├── backend/                  FastAPI API, SQLAlchemy models, Alembic migrations, workers
│   ├── app/routers/          REST endpoints by product area
│   ├── app/reports/          Report generation and storage
│   └── migrations/           Database schema history
├── docs/                     Product feature notes and diagrams
├── my-deck/                  open-slide presentation workspace
├── docker-compose.yml        Local development services
└── docker-compose.prod.yml   Production-oriented services
```

### Architecture at a glance

The browser app is served by Next.js. Better Auth handles `/api/auth/*`; other `/api/*` requests are proxied to FastAPI. The API stores application and authentication data in SQLite for local development or PostgreSQL in Docker. Uploaded tabular data is queried with DuckDB in workspace isolation. Redis and Celery provide background job processing in Docker; local development can run the scheduler without Redis. Report files use local storage by default, with S3-compatible storage available by configuration.

## Run locally (without Docker)

Prerequisites: Node.js, npm, and Python. From the repository root, start the backend in one terminal:

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements-dev.txt
.venv\Scripts\alembic upgrade head
.venv\Scripts\python -m uvicorn app.main:app --port 8000 --reload
```

On macOS/Linux, use `.venv/bin/pip`, `.venv/bin/alembic`, and `.venv/bin/python` in place of the Windows paths.

In a second terminal, start the frontend:

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Set `BETTER_AUTH_SECRET` in `frontend/.env.local`; configure Google or Apple credentials only if using those sign-in providers. Keep `BACKEND_URL=http://127.0.0.1:8000` for local use. Both servers need to be running. Open <http://localhost:3000>.

## Run with Docker

Start Docker Desktop, then run from the repository root:

```bash
docker compose up --build
```

The compose stack includes the database, Redis, API, frontend, and background job services. The worker processes queued jobs; run one beat service to schedule periodic jobs. Flower is available at <http://localhost:5555>; its local default credentials are `admin:admin` and should be changed outside local development.

API health endpoints are `GET /health/live` and `GET /health/ready`. The readiness endpoint checks required dependencies and may return `503` when they are unavailable.

## Authentication and local setup notes

Better Auth runs in Next.js at `/api/auth/*` and uses the shared application database. Alembic owns the database schema. FastAPI reads the session cookie and provisions a workspace on first sign-in. Password reset email is logged to the Next.js console until an email provider is configured. If sign-in succeeds but the API is unavailable, check that the backend is running and that `BACKEND_URL` points to `127.0.0.1`.

## Reports

The Reports area lists saved reports and generated files. Dashboards can be exported as PDF, Excel, or zipped CSV files; datasets and saved SQL queries can be exported to Excel or CSV. PDF export uses headless Chromium and a short-lived signed print link. Files are stored under `DATA_DIR/reports` by default, or in S3-compatible storage when `REPORT_STORAGE=s3` is configured. Retention defaults to 30 days (`REPORT_RETENTION_DAYS`). For local PDF generation, install Chromium with `.venv/Scripts/playwright install chromium` on Windows or the corresponding `.venv/bin/playwright` command on macOS/Linux.

## Blog

Add posts as `frontend/content/blog/<slug>.mdx`; the slug becomes the `/blog/<slug>` URL. Posts use YAML frontmatter with a title, description, and date. Optional fields include `updated`, `author`, `tags`, `draft`, and `image`. Drafts appear in development only. Place post images in `frontend/public/blog/<slug>/`. The site generates the blog pages, sitemap, and RSS feed (`/blog/rss.xml`) at build time. Invalid frontmatter reports the source file during the build.

## Decks

`my-deck/` is an [open-slide](https://github.com/open-slide/open-slide) workspace. Slides live under `my-deck/slides/<id>/index.tsx`.

```bash
cd my-deck
npm install
npm run dev
npm run build:app
```

The development server serves the deck at <http://localhost:5173/decks/>. `build:app` writes build output to `frontend/public/decks`; that generated output is not committed.

## Development commands

Frontend commands run from `frontend/`:

```bash
npm run dev
npm run lint
npm run build
npm run test:unit
```

Backend tests run from `backend/`:

```bash
.venv/Scripts/python -m pytest -q
```

Use `.venv/bin/python` on macOS/Linux.

## Current limitations and roadmap

- Ask and insight text are rule-based; Claude-powered Ask, auto-dashboards, and insight wording remain planned.
- Google Sheets synchronization and email delivery for invites and password resets are not yet available.
- Paid plans are not open during the free beta.
- Data pipelines execute SQL only; there is no Python, Spark, notebook, or machine-learning runtime.
- Database connectors require a database reachable by the service; private network connectivity and change-data capture are not provided.

For configuration, deployment, and detailed product status, see [DEPLOY.md](DEPLOY.md), [docs/FEATURES.md](docs/FEATURES.md), and the compose files.
