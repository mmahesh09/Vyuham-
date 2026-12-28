# Deploying Vyuham

The web app (Next.js + Better Auth) runs on **Vercel**. The API, background jobs and Redis run on **one
VPS** with Docker Compose behind Caddy, which handles HTTPS. **Managed Postgres** is shared by both:
Better Auth writes sessions there and the API reads them.

```
Browser ──> Vercel (Next.js, Better Auth) ──/api/*──> https://api.<domain> (Caddy → API)
               │                                            │
               └──────────── managed Postgres ──────────────┤
                                                   VPS: API, worker, beat, Redis,
                                                        data volume (datasets)
```

Why one VPS: uploaded datasets are Parquet files on disk, and the API and the worker both read them.
Platforms that give each service its own disk can't share them.

## 1. Postgres
Create a database with a managed provider (for example Neon or Supabase) in the region nearest your users.
Copy its connection URL. `postgres://`, `postgresql://` and `postgresql+psycopg://` all work.

## 2. The VPS
About 2 vCPU and 4 GB of memory. DuckDB can use up to 512 MB per query, and the worker keeps Chromium
as the PDF fallback. Install Ubuntu and Docker.

1. Point a DNS A record, for example `api.example.com`, at the server.
2. On the server:
   ```sh
   git clone https://github.com/mmahesh09/Vyuham-.git /opt/vyuham && cd /opt/vyuham
   cp deploy/.env.prod.example .env.prod   # fill in every value; never commit it
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```
   The API runs `alembic upgrade head` on start, and Caddy fetches the HTTPS certificate.
3. Check it: `curl https://api.example.com/health/ready` should report `"status":"ok"`.
4. Back up the data volume every night. It's the only copy of uploaded datasets:
   ```sh
   chmod +x deploy/backup-data.sh
   (crontab -l; echo "15 2 * * * cd /opt/vyuham && ./deploy/backup-data.sh >> /var/log/vyuham-backup.log 2>&1") | crontab -
   ```

## 3. Vercel
In the `vyuham` project, set these **Production** environment variables, then redeploy:

| Variable | Value |
|---|---|
| `BACKEND_URL` | `https://api.example.com` |
| `DATABASE_URL` | the same Postgres URL as the API |
| `BETTER_AUTH_URL` | the site's address, for example `https://vyuham-six.vercel.app` |
| `BETTER_AUTH_SECRET` | already set (random) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional, for Google sign-in |

`frontend/vercel.json` runs the functions in Mumbai (`bom1`), close to the API and the database. Reconnect
GitHub under Project → Settings → Git with **Root Directory `frontend`**, so pushes to `main` deploy.

## 4. Email
Verify your sending domain in Resend, then set `RESEND_API_KEY` and `EMAIL_FROM` in `.env.prod` and
restart: `docker compose -f docker-compose.prod.yml --env-file .env.prod up -d`. Until then, emails
(invites, alerts, resets) are only logged.

## 5. Check it end to end
1. Sign up on the Vercel site, then confirm your email.
2. Upload a CSV and build a dashboard.
3. Export a PDF. The worker log shows it rendered by Forme, not the Chromium fallback.
4. Create an alert. It runs on the next one-minute tick (`docker compose -f docker-compose.prod.yml logs -f worker`).

## 6. Support, help center, errors and status
- **Staff:** set `SUPPORT_STAFF_EMAILS=you@example.com` in `.env.prod` (comma-separated). Those people see
  the support inbox at `/support/admin`, the help-article editor and the incident tools. Their email must be
  confirmed in production.
- **Status page:** `/status` is public. The beat checks the API, database, jobs and storage every minute,
  and it keeps 90 days of history. Post incidents at `/support/admin/status`. Also point an outside uptime
  monitor (for example Uptime Kuma) at `https://api.<domain>/health/ready`, which catches the whole server
  being down.
- **Error tracking (optional): GlitchTip (MIT, Sentry-SDK compatible).** Run it on the VPS or anywhere:
  1. Use the `glitchtip` and `glitchtip-db` services in `docker-compose.yml` (`--profile errors`), or
     GlitchTip's own compose file. Give it an HTTPS domain, and set `GLITCHTIP_DOMAIN` and `GLITCHTIP_SECRET_KEY`.
  2. Create an organisation and a project, then copy the project's DSN.
  3. Set `SENTRY_DSN` in `.env.prod` (API and worker), and set `SENTRY_DSN` + `NEXT_PUBLIC_SENTRY_DSN` in Vercel.
  4. Pick a random `GLITCHTIP_WEBHOOK_SECRET` and set it in `.env.prod`. In GlitchTip, go to Project →
     Alerts, add a **webhook** to `https://api.<domain>/support/webhooks/glitchtip?secret=<that value>`.
  5. Each new issue then appears at `/support/admin/errors`. Link it to a help article, and anyone who hits
     that error sees the fix on the error screen.
  Without a DSN, nothing is sent anywhere and the app behaves exactly as before.

## 7. Observability (optional): OpenTelemetry + Grafana
Traces, metrics and logs go to a self-hosted Grafana stack (Collector, Tempo, Prometheus, Loki, Grafana),
all on this server under the compose profile `observability`. It's off until you turn it on. The stack
needs about 1–2 GB of memory, so use an 8 GB server. Full guide: [docs/observability.md](docs/observability.md).

1. In `.env.prod`: `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318`, `OTEL_COLLECTOR_TOKEN=<random>`,
   `GRAFANA_ADMIN_PASSWORD=<random>`.
2. `docker compose -f docker-compose.prod.yml --env-file .env.prod --profile observability up -d --build`
3. Sign in at `https://<API_DOMAIN>/grafana`.
4. In Vercel, set `OTEL_EXPORTER_OTLP_ENDPOINT=https://<API_DOMAIN>/otel`,
   `OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer <OTEL_COLLECTOR_TOKEN>` and `OTEL_SERVICE_NAME=vyuham-web`,
   then redeploy.

## 8. Database connections
Customers can connect their own PostgreSQL or MySQL database on the Data page. Vyuham copies the tables
they pick into its own storage and refreshes them hourly or daily (the worker's normal scheduler pass).

- **`CONNECTIONS_KEY` is required.** It encrypts the saved database passwords, and the API won't start in
  production without it. Generate one and keep it with your other secrets:
  `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.
  Losing it means customers have to re-enter every password. To rotate, put the new key first
  (`CONNECTIONS_KEY=new,old`); old passwords stay readable until they are re-saved.
- **`PUBLIC_EGRESS_IP`**: the VPS's public IP (`curl -4 ifconfig.me` on the server). It is shown in the connect
  dialog so customers can allowlist it in their database firewall.
- Connections to private, loopback and cloud-metadata addresses are refused, so nobody can point a
  connection at this server's own Postgres or Redis. Every session is read-only with a 60-second statement limit.
- One refresh runs at a time per connection (`SYNC_ONE_PER_CONNECTION=false` turns that off), and a session waits at
  most `SOURCE_LOCK_TIMEOUT_MS` (default `5000`) for a lock on PostgreSQL and MySQL.

### Training in a customer's Kubeflow

A workspace admin connects their own Kubeflow Pipelines (v2) on the Connections page; Vyuham hosts none. Each training is
one pipeline run there. Its step needs outbound access to PyPI (it installs scikit-learn, pandas, numpy and pyarrow) and to
this API. Set `ML_JOBS_URL` to the API's own https address so rows and predictions don't pass through the web app's proxy.

The step gets a signed link that opens only that run's rows, for at most six hours and only while the run is going. Anyone
who can read the run in Kubeflow can see the link and the code. The model file stays in the customer's artifact store.

## 9. Sizing the API
- **`WEB_CONCURRENCY`** (default `2`): API processes. One per CPU core is a good start. Each process can
  run `MAX_CONCURRENT_QUERIES` (default `4`) DuckDB queries at once, each capped at 512 MB, so keep
  processes × queries × 512 MB within the server's memory.
- **`DB_POOL_SIZE`** / **`DB_MAX_OVERFLOW`** (defaults `5` / `10`): Postgres connections per process. Keep
  (API processes + Celery worker + beat) × (size + overflow) under your managed database's connection limit.

## 10. Production requirements and checks
The API refuses to start in production (`ENVIRONMENT=production`) until these are right, and names the
setting that's wrong. Secrets are never echoed in the error.

| Setting | Required value |
|---|---|
| `DATABASE_URL` | Postgres (not SQLite), connecting as a role without `SUPERUSER`/`BYPASSRLS` (section 8) |
| `DATA_DIR` | a persistent volume path (Compose uses `/data`) |
| `SIGNING_SECRET` | 32+ random characters |
| `CONNECTIONS_KEY` | one or more Fernet keys |
| `APP_URL` | the web app's public `https://` address, not localhost. Its origin is the only browser origin allowed to send signed-in writes (`app/csrf.py`): with a wrong value every save answers 403 `csrf_blocked` |
| `CONNECTIONS_ALLOW_PRIVATE` | off |

`TRUSTED_ORIGINS` (optional) adds more web origins allowed to send signed-in writes, comma-separated, e.g. a custom
domain served next to the Vercel one. `*` matches part of one DNS label (`https://vyuham-*-myteam.vercel.app` for
preview deployments); only add a pattern nobody else can register a match for.

Missing but optional settings are logged as `config:` warnings at startup: `RESEND_API_KEY` (emails are
only logged), `SENTRY_DSN` (no one is told about errors) and `REDIS_URL` (jobs run inside the API, so run
one API container only). On Vercel, a production build without `BACKEND_URL` prints a warning: every
`/api/*` call would fail.

**Health.** `/health/live` answers while the process serves requests (restart it if not). `/health/ready`
answers 200 only when the database, the data folder and Redis (when set) all work, and 503 naming the
failed check otherwise; the reason is in the logs, never in the response. Point uptime monitors and load
balancers at `/health/ready`.

**Errors.** Unexpected errors return 500 with `error_ref` and `trace_id` to quote to support, never the
exception or a stack trace. The details go to the logs and, with `SENTRY_DSN`, to GlitchTip. Failures of
background refreshes the customer can't fix show "failed on our side" and are retried automatically.

**Logs.** Compose sets `LOG_FORMAT=json`: one JSON object per line (`ts`, `level`, `logger`, `message`,
`trace_id`, and `traceback` for errors), with emails and credentials scrubbed. Read them with
`docker compose -f docker-compose.prod.yml logs -f backend worker`. Leave `LOG_FORMAT` unset for plain text.

**Shutdown and limits.** On `docker compose stop` or a redeploy, the API stops taking connections and gives
requests in flight 25 s (`GRACEFUL_TIMEOUT`) before Docker stops it at 30 s; the worker finishes running
jobs for up to 2 minutes, and a job cut off after that is re-delivered. Memory caps: API `API_MEM_LIMIT`
(default `3g`), worker `WORKER_MEM_LIMIT` (`2g`), beat and Redis `256m`. Raise `API_MEM_LIMIT` along with
`WEB_CONCURRENCY` (section 9). Containers run as an unprivileged user (uid 10001).

**Backup and restore.** `deploy/backup-data.sh` (section 2) checks every archive can be read back and
otherwise deletes it, writes `ERROR` to `/var/log/vyuham-backup.log` and exits non-zero. Watch that log. To restore, first restore Postgres to the
same time with your provider, then:
```sh
./deploy/restore-data.sh /var/backups/vyuham/data-2026-11-30T0215Z.tar.gz
```
It stops the API, worker and beat, saves the current data as `pre-restore-<time>.tar.gz`, unpacks the
backup and starts them again. Test a restore on a spare server before you need one.

`deploy/backup-db.sh` does the same for Postgres every night, so one provider's outage or mistake can't take the
accounts with it. Set `MIGRATIONS_DATABASE_URL` in `.env.prod` and schedule it a few minutes before `backup-data.sh`.
Set `BACKUP_S3_URI` for both: a backup on the same server isn't one.

**Restore drill (monthly, and before any risky migration).** Never restore over the live database.
1. Take a dump with `deploy/backup-db.sh`, or by hand with `pg_dump -Fc --no-owner --no-privileges`.
2. Create an empty database `restore_test` on a branch or a spare server, then
   `pg_restore --no-owner --no-privileges --exit-on-error -d "$RESTORED_URL" db-<time>.dump`.
3. `SOURCE_URL=... RESTORED_URL=... python database/tools/verify_restore.py` must end with `RESTORE VERIFIED`.
4. Check that you can still find `CONNECTIONS_KEY` outside this server. Without it, every customer has to enter their
   database password again.
5. Write down the date and how long it took, then delete `restore_test`.

**Known limit: rate limits by address.** Caddy replaces `X-Forwarded-For` with the connecting address, which
for proxied calls is Vercel's. Signed-in calls are limited per account, so they're unaffected, but calls
without a session (public dashboards, refresh hooks) share Vercel's addresses' limits.

## Render (no server of your own)
One web service from `render.yaml`, in the same region as the Neon database. No Redis: the API runs the
scheduled jobs itself, so keep one instance with one process (`WEB_CONCURRENCY=1`).

`render.yaml` is set to Render's **free plan** (no card): 512 MB, asleep after 15 idle minutes, and no disk,
so uploaded datasets sit in `/tmp` and are lost on every restart or deploy; migrations run at start. To keep
data, switch to `plan: standard`, add back a `disk` (`mountPath: /data`, `DATA_DIR=/data`), move
`alembic upgrade head` to `preDeployCommand`, and drop the free-plan memory caps (`MAX_CONCURRENT_QUERIES`,
`DUCKDB_MEMORY_LIMIT`, `PDF_CHROMIUM_FALLBACK`). Steps 4 and 6 below assume the paid setup.

1. **Back up Neon.** In the Neon console, create a branch of the production branch (a restore point).
2. **A role for the API.** Row-level security only applies to a role without `BYPASSRLS`, and the API refuses to
   start in production as one that has it. In the Neon SQL editor, as the owner (replace the password):
   ```sql
   CREATE ROLE vyuham_api LOGIN PASSWORD 'change-me' NOBYPASSRLS;
   GRANT USAGE ON SCHEMA public TO vyuham_api;
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO vyuham_api;
   GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO vyuham_api;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vyuham_api;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO vyuham_api;
   ```
   Run the `ALTER DEFAULT PRIVILEGES` lines as the role that runs migrations, so new tables are granted too.
3. **Create the service:** Render → New → Blueprint → this repository. Fill in:
   - `DATABASE_URL`: Neon's *pooled* URL with `vyuham_api` and its password.
   - `MIGRATIONS_DATABASE_URL`: Neon's *unpooled* URL as the owner (`DATABASE_URL_UNPOOLED` in Vercel).
   - `CONNECTIONS_KEY`: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.
     Keep a copy somewhere safe.
   - `RESEND_API_KEY`, `EMAIL_FROM`; optionally `ANTHROPIC_API_KEY`, `SENTRY_DSN`, `SUPPORT_STAFF_EMAILS`.
     `ANTHROPIC_API_KEY` turns on the AI features: SQL help, pipeline help, and Ask reading questions
     (1 AI credit per question, plus 1 if its first reading needs a repair). Without it, Ask answers by keyword matching.
4. **First deploy:** migrations run once per deploy as Render's pre-deploy command, before any new instance starts;
   if one fails (for example it can't get a table lock within `MIGRATION_LOCK_TIMEOUT`, default 10 s), the deploy
   stops and the previous version keeps serving. Check `https://<service>.onrender.com/health/ready`
   says `"status":"ok"`. If it reports `data_dir: fail`, the disk isn't writable by the API's user (uid 10001):
   open the service's Shell and run `ls -ld /data` and tell us what it shows.
5. **Connect Vercel:** set `BACKEND_URL=https://<service>.onrender.com` for Production in the Vercel project, and
   `RESEND_API_KEY` / `EMAIL_FROM` too (sign-in emails are sent by the web app), then redeploy.
   `https://vyuham-six.vercel.app/api/health/ready` should now answer 200.
   For Preview deployments, set `BACKEND_URL` and `BETTER_AUTH_URL` for Preview as well; without `BETTER_AUTH_URL`,
   sign-in on a preview URL uses the wrong origin. Check with `vercel env ls` (run from `frontend/`).
6. **Disk snapshots:** Render keeps daily snapshots of the disk; restore from the disk's page. Postgres has
   Neon's point-in-time restore.

### Keeping data files in a bucket
With `DATASET_STORAGE=s3`, datasets, their versions, original uploads and trained models live in an S3-compatible
bucket and the server's disk is only a cache, so a restart or deploy loses none of them (`backend/app/files.py`).

1. Create a **private** bucket (Neon Object Storage and Cloudflare R2 both work) and a key that can only read and write
   files. On Neon, create both on the branch `DATABASE_URL` uses: each branch has its own storage address and keys.
2. Set `DATASET_STORAGE=s3`, `REPORT_STORAGE=s3` (exported reports and support attachments), `S3_BUCKET`,
   `S3_ENDPOINT_URL` (Neon: the branch's storage address; R2: `https://<account id>.r2.cloudflarestorage.com`),
   `S3_REGION` (Neon: the project's region, such as `ap-southeast-1`; R2: `auto`), `S3_ACCESS_KEY` and `S3_SECRET_KEY`.
3. `/health/ready` should list `"file_storage": "ok"`. Upload a small dataset, restart the service, and open it again.

**Existing files aren't copied.** A dataset goes to the bucket the next time it is written. On Render's free plan,
saving the settings restarts the service and clears `/tmp`, so export the data first and upload it again afterwards.

**Going back:** `DATASET_STORAGE=local` reads only the local disk. Copy the bucket's `data/` folder into `DATA_DIR`
first, or anything not cached there will look empty.

**What this isn't:** a backup against mistakes. Deleting a dataset deletes it from the bucket too, and neither Neon nor R2
keeps old versions of a file. Keep separate copies as well.

Preview deployments on Vercel use the same `DATABASE_URL` as Production unless you give Preview a Neon branch of
its own; do that so previews never touch real data.

## Updating
```sh
cd /opt/vyuham && git pull && docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```
With the observability stack on, add `--profile observability` to that command.

Upgrading a server first deployed before the API ran as an unprivileged user: give it the data volume once,
or `/health/ready` reports `data_dir: fail`:
```sh
docker run --rm -v vyuham_appdata:/data alpine:3.20 chown -R 10001 /data
```
