# Database connectors and incremental sync

## Connector framework (`backend/app/connectors/`)

Each source database is one `Connector` subclass (`registry.py`), registered by kind. The shared code
drives every connector through the same lifecycle, so sync and ingestion never branch on the database:

| Step | Connector method | Shared code |
|---|---|---|
| Validate details | `validate(spec)` | `ConnSpec` (control characters, port, SSL mode) |
| Resolve address | `resolve(spec)` | public addresses only, unless `CONNECTIONS_ALLOW_PRIVATE` |
| Connect | `create_engine(spec, address, on_connect)` | single-use engine, deadline that cuts silent servers |
| Read-only transaction | `begin(conn)` | `base.session()` |
| Browse | `list_schemas`, `row_estimates` | `introspect.list_tables`, `preview` |
| Read | — | `extract.extract` (full), `extract.stream` (batches, cursor filter), `count_rows`, `source_columns` |
| Errors | `sql_states`, `error_numbers` | `friendly_error`, `error_key`, transient flag for retries |
| Cut a hung connection | `interrupt(raw)` | `_Deadline` |

`capabilities` tells the sync engine and the UI what a connector offers (schemas, incremental,
delete detection, CDC, SSL modes). Built in: PostgreSQL and MySQL/MariaDB.

**Adding a database:** write `app/connectors/<name>.py` with a `Connector` subclass, call `register()`,
import it in `app/connectors/__init__.py`, add its driver to `requirements.txt`, and map its error codes.
`tests/sqlite_source.py` is a complete minimal example (test-only: it reads a local file).

## Sync strategies (`backend/app/incremental.py`, `backend/app/sync.py`)

| | Full refresh | Append | Update changed rows (upsert) |
|---|---|---|---|
| Reads | every row | rows with cursor > checkpoint (≥ with a key) | rows with cursor ≥ checkpoint − lookback |
| New rows | yes | yes | yes |
| Updated rows | yes | no | yes, if the cursor moves on update |
| Deleted rows | yes | no | only with *Detect deletes* (reads every key) |
| Late rows | yes | only with a key, at the same cursor value | within the lookback window |
| Needs | — | cursor | cursor + primary key |

CDC (reading the database's change log) is not offered: it needs replication rights a read-only user
doesn't have. A connector would declare it in `Capabilities.cdc`.

**Guarantees**
- Nothing changes until a sync has read everything: batches are staged, merged in DuckDB (512 MB cap,
  spills to disk) into a new file, and the file replaces the old one atomically. Failed and cancelled
  syncs leave the last good data.
- The checkpoint is written into the new file's Parquet metadata before the database commit. If the
  process dies in between, the next sync resumes from the file's checkpoint: no lost or repeated rows.
- Duplicates in one read keep the row with the latest cursor; append with a key skips rows already synced.
- Values that don't fit a column's type become empty and are reported per row (`error_samples`).
- New columns are added (empty for older rows); a removed cursor or key fails the sync with a message.
- Deletes are applied only when the source's keys line up with the dataset's (at most 1 % or 10 keys
  unmatched), and never when the source returns no rows.
- Dropped connections, busy servers and timeouts are retried twice with backoff (2 s, 4 s); other
  problems fail at once. Celery retries crashes on our side.
- Every sync is a `SyncRun`: rows read/added/updated/deleted, duplicates, type errors, checkpoint before
  and after, source vs dataset row count (reconciliation), schema changes, attempts and notes.

**Limitations**
- A cursor that doesn't change on every update (or bulk updates that skip it) hides those changes until a
  backfill. Rows arriving later than the lookback window need a backfill.
- Delete detection reads every primary key on each sync: cost grows with the table.
- Soft deletes (a "deleted" flag) are just updates; the flag is synced, the row stays.
- Datasets stay capped at `MAX_UPLOAD_ROWS`; a first incremental sync is a full read, held in memory like
  a full refresh. Later syncs stream in batches.

**API:** `GET/PUT /datasets/{id}/sync-settings`, `GET /datasets/{id}/source-columns`,
`GET /datasets/{id}/syncs`, `POST /datasets/{id}/syncs/{run}/cancel`, `POST /datasets/{id}/backfill`.
`GET /connections/settings` lists the connectors and the strategies with their limitations.
