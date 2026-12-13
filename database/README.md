# database/

Everything around Vyuham's Postgres database that isn't the schema itself. The schema lives with the backend:
models in `backend/app/models.py` (plus Better Auth's tables in `backend/app/auth_tables.py`) and migrations in
`backend/migrations` (Alembic). This folder sets up the server, the roles, demo data and the docs.

```
database/
  dbctl.py             one CLI: up, init, migrate, seed, reset, psql, docs
  init/                SQL applied on every `up` (idempotent)
    01-extensions.sql  pgvector
    02-roles.sql       vyuham_api: the role the API connects as (no SUPERUSER, no BYPASSRLS) + grants
  seed/demo.py         demo organization, workspace, the docs/demo datasets and a dashboard
  tools/gen_docs.py    regenerates docs/ from the models
  docs/schema.md       every table: columns, types, keys, indexes, RLS status (generated)
  docs/erd.mmd         Mermaid ER diagram (generated)
```

## Quick start

Run `dbctl.py` with the backend's Python (it has SQLAlchemy, psycopg and Alembic):

```sh
# Windows
backend\.venv\Scripts\python database\dbctl.py up
# macOS / Linux
backend/.venv/bin/python database/dbctl.py up
```

`up` starts Postgres and Redis (Docker), applies `init/`, and migrates to head. If a native Postgres already
uses port 5432, set `DB_PORT=5433` (any free port) for both `docker compose` and `dbctl.py`. Then:

1. Start the app (`docker compose up`, or the backend and frontend yourself) and sign up at http://localhost:3000.
2. Load the demo data for that account:

   ```sh
   backend/.venv/bin/python database/dbctl.py seed --email you@example.com
   ```

   You get a "Demo Company" organization with a "Demo workspace", three datasets (Sales, Orders, Customers from
   `docs/demo`) and a "Sales overview" dashboard. Running it again changes nothing.

Plain `uvicorn` without `DATABASE_URL` still uses SQLite (`backend/dev.db`); Postgres is opt-in. To point a
backend you run yourself at this database:

```sh
DATABASE_URL=postgresql+psycopg://vyuham_api:vyuham_api@localhost:5432/app
MIGRATIONS_DATABASE_URL=postgresql+psycopg://app:app@localhost:5432/app
```

## Roles: why the API isn't the owner

Tenant isolation is Postgres row-level security (`backend/app/rls.py`, set per transaction by `apply_rls` in
`backend/app/db.py`). A superuser or a `BYPASSRLS` role skips every policy, so:

| Role | Used by | Can |
|---|---|---|
| `app` (owner) | migrations (`MIGRATIONS_DATABASE_URL`), Better Auth in the frontend, `dbctl` | everything |
| `vyuham_api` | API, worker, beat (`DATABASE_URL`) | read/write rows; RLS applies |

In Docker the `db-init` service applies `init/` before the backend starts, on every `up`, so an older `pgdata`
volume gets the role too. The passwords here are for local use only. Production roles are set up as described
in `DEPLOY.md`.

## Docker or native Postgres

`dbctl.py` uses the compose `db` service when Docker is running. Otherwise (or with `--native`) it uses any
Postgres you point it at:

```sh
DB_ADMIN_URL=postgresql://postgres:<password>@localhost:5432/vyuham \
DB_API_URL=postgresql://vyuham_api:vyuham_api@localhost:5432/vyuham \
backend/.venv/bin/python database/dbctl.py up --native
```

Create the database first (`createdb vyuham`). The owner in `DB_ADMIN_URL` must be able to create roles. In
Docker mode the seed runs inside the backend container, so its Parquet files land in the app's data volume. In
native mode they go to the backend's `DATA_DIR`.

## Other commands

| Command | Does |
|---|---|
| `init` | apply `init/*.sql` only |
| `migrate` | `alembic upgrade head` as the owner |
| `reset` | drop every table and migrate again (localhost only; asks for the database name). Dataset files in the data folder aren't removed. |
| `psql` | open psql as the owner |
| `docs` | regenerate `docs/schema.md` and `docs/erd.mmd` |

## Schema docs

`docs/` is generated from the models. After a migration that changes the models, run
`python database/dbctl.py docs` and commit the result: `backend/tests/test_schema_docs.py` fails while it's stale.
GitHub renders `erd.mmd` as a diagram when opened; with 75 tables it's large, so `schema.md` is the place to
look up a single table.
