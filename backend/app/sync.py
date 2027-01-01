"""Sync a database-backed dataset: read its table or query, type it, write the dataset's Parquet file.

The Parquet file is replaced atomically and only after a successful read, so a failed sync leaves the
last good data in place (dashboards keep working) and records why it failed in `sync_error`.

`last_synced_at` only moves on success. `sync_started_at` and `sync_finished_at` record every attempt:
the schedule uses them to wait before retrying, and the UI uses them to see that a refresh has ended.

How rows are read (full refresh, append, update by key) is app/incremental.py; every attempt is a SyncRun
with what it read and changed. A dropped connection or a busy server is retried a couple of times with
backoff inside the attempt; other customer-fixable problems fail the sync straight away.
"""

from __future__ import annotations

import logging
import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import files
from app.analytics.semantic import refresh_calculated
from app.config import get_settings
from app.connectors.base import ConnectorError, QueryProblem, spec_for
from app.connectors import registry
from app.connectors.extract import BATCH_HOOK, count_rows, extract, source_columns, stream
from app.crypto import SecretError
from app.incremental import (
    IncrementalError, Plan, Staging, SyncCancelled, checkpoint_metadata, later, merge, recover_checkpoint,
    schema_change, validate_plan, watermark_of, watermark_text, watermark_value,
)
from app.ingest import IngestError, clean_headers, profile_frame, write_parquet
from app.models import Connection, Dataset, SyncRun
from app.telemetry import count, span
from app.versions import replace as replace_file

log = logging.getLogger("app.sync")

REFRESH_EVERY = {"hourly": timedelta(hours=1), "daily": timedelta(days=1)}
REFRESH_CHOICES = ("manual", "hourly", "daily")
RETRY_AFTER = timedelta(hours=1)  # after a failed or interrupted attempt; also how long a claimed slot lasts
MAX_SYNC_DURATION = timedelta(minutes=6)  # the worker's hard limit for a job
INTERNAL_FAILURE = "The refresh failed on our side. We'll try again automatically."
INTERRUPTED = "This sync stopped before it finished (the server restarted). The next sync resumes from the last checkpoint."
# Transient connection problems (dropped, busy, no answer) are retried inside one attempt: 2 s, then 4 s.
MAX_ATTEMPTS = 3
RETRY_BASE_SECONDS = 2.0
RETRY_WINDOW_SECONDS = 90  # only retry while there's time left inside the worker's job limit
PROGRESS_EVERY_SECONDS = 1.0


class SyncError(ValueError):
    """A sync failed for a reason the customer can fix (shown as-is, not retried)."""


class SyncBusy(Exception):
    """Another refresh is reading from this connection; try this one again shortly."""


# Longer than any refresh can take, so a turn is only ever taken over from a process that died.
TURN_LIMIT = timedelta(minutes=15)
TURN_POLL_SECONDS = 2.0


@contextmanager
def connection_turn(db: Session, connection_id: str | None, wait: float = 0) -> Iterator[None]:
    """One refresh at a time per connection, across every process, so we never load a customer's database twice over.

    Kept as a row on the connection, not a lock: a refresh commits many times, and a pooler may hand each
    transaction to a different session. Raises SyncBusy when it isn't free within `wait` seconds.
    """
    if connection_id is None or not get_settings().sync_one_per_connection:
        yield
        return
    token, give_up = uuid.uuid4().hex, time.monotonic() + wait
    while True:
        now = datetime.now(timezone.utc)
        taken = db.execute(
            update(Connection)
            .where(Connection.id == connection_id, or_(Connection.sync_until.is_(None), Connection.sync_until < now))
            .values(sync_token=token, sync_until=now + TURN_LIMIT).execution_options(synchronize_session=False)
        ).rowcount
        db.commit()
        if taken or db.scalar(select(Connection.id).where(Connection.id == connection_id)) is None:
            break  # ours, or the connection is gone and sync_dataset says so
        if time.monotonic() >= give_up:
            raise SyncBusy()
        db.commit()
        time.sleep(TURN_POLL_SECONDS)
    try:
        yield
    finally:
        try:
            db.rollback()
            db.execute(
                update(Connection).where(Connection.id == connection_id, Connection.sync_token == token)
                .values(sync_token=None, sync_until=None).execution_options(synchronize_session=False)
            )
            db.commit()
        except SQLAlchemyError:  # it runs out by itself; don't hide how the refresh ended
            log.warning("couldn't give back the turn on connection=%s", connection_id, exc_info=True)
            db.rollback()


def is_synced(ds: Dataset) -> bool:
    return registry.find(ds.source_kind) is not None


def rebuilt(ds: Dataset) -> bool:
    """Built from a query or a link: refreshed by re-running it (app/materialize.py), not by a connector."""
    return (ds.origin or {}).get("kind") in ("sql", "url")


def refreshable(ds: Dataset) -> bool:
    return ds.connection_id is not None or rebuilt(ds)


def _aware(dt: datetime | None) -> datetime | None:
    return dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt


def sync_in_progress(ds: Dataset, now: datetime | None = None) -> bool:
    """True while an attempt has started and not finished. A crashed attempt stops counting after the job limit."""
    started, finished = _aware(ds.sync_started_at), _aware(ds.sync_finished_at)
    if started is None or (finished is not None and finished >= started):
        return False
    return (now or datetime.now(timezone.utc)) - started < MAX_SYNC_DURATION


def next_sync_at(ds: Dataset) -> datetime | None:
    """When a scheduled sync is next due, or None for manual refresh / no connection."""
    every = REFRESH_EVERY.get(ds.refresh or "")
    if every is None or not refreshable(ds):
        return None
    last = _aware(ds.last_synced_at) or _aware(ds.created_at) or datetime.now(timezone.utc)
    started = _aware(ds.sync_started_at)
    if started is not None and started > last:  # the latest attempt failed or never finished
        return started + min(every, RETRY_AFTER)
    return last + every


def sync_slot(due_at: datetime, now: datetime) -> datetime:
    """The job slot for an overdue sync. It moves on every RETRY_AFTER, so a lost job can't block the dataset forever."""
    return due_at + RETRY_AFTER * max(0, (now - due_at) // RETRY_AFTER)


def _record_failure(
    db: Session, dataset_id: str, connection_id: str | None, message: str, at: datetime, connection_failed: bool
) -> None:
    db.rollback()
    ds = db.get(Dataset, dataset_id, populate_existing=True)
    if ds is not None:
        ds.sync_error, ds.sync_finished_at = message[:500], at
    conn = db.get(Connection, connection_id, populate_existing=True) if connection_id else None
    if conn is not None and connection_failed:
        from app.connection_health import mark_failing

        mark_failing(db, conn, message, at)
    db.commit()


@dataclass
class _Outcome:
    columns: list[dict]
    rows: int
    watermark: dict | None
    source_rows: int | None
    write: object  # callable(path) -> size: puts the new file in place; None when nothing changed
    file_run: str | None = None  # without a write: the run whose checkpoint the file still carries
    stats: dict = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)
    error_samples: list[dict] = field(default_factory=list)


def _hook(db: Session, run_id: str, track: bool = True):
    """Records progress at most once a second, and raises SyncCancelled once someone asks to stop."""
    last = [float("-inf")]

    def hook(total: int) -> None:
        now = time.monotonic()
        if now - last[0] < PROGRESS_EVERY_SECONDS:
            return
        last[0] = now
        if track:
            db.execute(update(SyncRun).where(SyncRun.id == run_id).values(rows_read=total))
        db.commit()
        if db.scalar(select(SyncRun.cancel_requested).where(SyncRun.id == run_id)):
            raise SyncCancelled()

    return hook


def _full(db, spec, plan: Plan, table, query, max_rows, path: Path, run: SyncRun) -> _Outcome:
    """Read everything (full refresh, a backfill, or the first sync of an incremental dataset)."""
    extra = {"columns": plan.needed()} if plan.columns else {}
    token = BATCH_HOOK.set(_hook(db, run.id))
    try:
        frame = extract(spec, table=table, query=query, max_rows=max_rows, **extra)
    finally:
        BATCH_HOOK.reset(token)
    rows_read = len(frame)
    watermark = None
    if plan.cursor:
        if plan.cursor not in frame.columns:
            raise IncrementalError(f"The source has no column called “{plan.cursor}” any more. Pick a new cursor in the sync settings.")
        watermark = watermark_of(frame[plan.cursor])
    duplicates = 0
    if plan.primary_key and plan.strategy != "full":
        missing = [k for k in plan.primary_key if k not in frame.columns]
        if missing:
            raise IncrementalError(f"The source has no column called “{missing[0]}” any more. Pick a new primary key in the sync settings.")
        if plan.cursor:
            frame = frame.sort_values(plan.cursor, kind="stable", na_position="first")
        before = len(frame)
        frame = frame.drop_duplicates(subset=list(plan.primary_key), keep="last")
        duplicates = before - len(frame)
    result = profile_frame(frame, max_rows=max_rows)
    meta = checkpoint_metadata(watermark, run.id) if plan.strategy != "full" else None
    notes = [f"{duplicates:,} rows repeated a primary key; the latest of each was kept."] if duplicates else []
    if plan.strategy != "full":
        notes.append("Read every row to set the starting checkpoint; later syncs read only changes.")

    def write(target: Path) -> int:
        return write_parquet(result.frame, target, metadata=meta) if meta else write_parquet(result.frame, target)

    return _Outcome(
        columns=[c.as_dict() for c in result.columns], rows=len(result.frame), watermark=watermark, source_rows=rows_read,
        write=write, stats={"rows_read": rows_read, "rows_inserted": len(result.frame), "duplicates_skipped": duplicates},
        notes=notes,
    )


def _incremental(db, ds_columns: list[dict], spec, plan: Plan, state: dict, table, query, max_rows, path: Path, run: SyncRun, workspace_id: str, dataset_id: str) -> _Outcome:
    """Read only what changed since the checkpoint and merge it into the dataset's file."""
    source = source_columns(spec, table=table, query=query)
    validate_plan(plan, source)
    names = dict(zip(source, clean_headers(source)))
    picked = plan.picked(source)
    lookback = plan.lookback_minutes if plan.primary_key else 0
    after = watermark_value(state.get("watermark"), lookback)
    text = frozenset(c["name"] for c in ds_columns if c["type"] in ("text", "category"))
    staging = Staging(Path(get_settings().data_dir), workspace_id, dataset_id, run.id, text)
    try:
        watermark, read = state.get("watermark"), 0
        token = BATCH_HOOK.set(_hook(db, run.id))
        try:
            for raw in stream(spec, table=table, query=query, columns=picked, cursor=plan.cursor, after=after, inclusive=bool(plan.primary_key)):
                read += len(raw)
                if read > max_rows:
                    raise SyncError(f"More than {max_rows:,} rows changed since the last sync, the beta limit. Run a backfill, or sync more often.")
                watermark = later(watermark, watermark_of(raw[plan.cursor]))
                staging.add(raw, names, max_rows)
        finally:
            BATCH_HOOK.reset(token)
        keys = None
        if plan.detect_deletes:
            token = BATCH_HOOK.set(_hook(db, run.id, track=False))
            try:
                key_rows = 0
                for raw in stream(spec, table=table, query=query, columns=list(plan.primary_key)):
                    key_rows += len(raw)
                    staging.add_keys(raw, names)
            finally:
                BATCH_HOOK.reset(token)
            keys, source_rows = staging.key_parts, key_rows
        else:
            source_rows = count_rows(spec, table=table, query=query)
        if not staging.parts and keys is None:  # nothing changed: the file stays as it is
            return _Outcome(
                columns=ds_columns, rows=0, watermark=watermark, source_rows=source_rows, write=None, file_run=state.get("run_id"),
                stats={"rows_read": 0}, notes=["No rows changed since the last sync."],
            )
        clean = Plan(
            strategy=plan.strategy, cursor=names[plan.cursor] if plan.cursor else None,
            primary_key=tuple(names[k] for k in plan.primary_key), detect_deletes=plan.detect_deletes,
        )
        out = path.with_suffix(f".{run.id}.tmp")
        merged = merge(
            base=path, parts=staging.parts, key_parts=keys, out=out, workdir=staging.dir, plan_names=clean,
            metadata=checkpoint_metadata(watermark, run.id),
        )
    finally:
        staging.close()
    if merged.rows > max_rows:
        out.unlink(missing_ok=True)
        raise SyncError(f"The dataset would have more than {max_rows:,} rows, the beta limit. Pick fewer columns or filter the source with a query.")
    existing = {c["name"]: c for c in ds_columns}
    columns = []
    for name, (empty_ratio, examples) in merged.column_stats.items():
        base = existing.get(name)
        if base is None:
            profile = staging.profiles.get(name)
            base = profile.as_dict() if profile else {"name": name, "type": "text"}
        columns.append({**base, "empty_ratio": empty_ratio, "examples": examples or base.get("examples", [])})

    def write(target: Path) -> int:
        replace_file(out, target)  # keeps the old file as a version (app/versions.py)
        return target.stat().st_size

    return _Outcome(
        columns=columns, rows=merged.rows, watermark=watermark, source_rows=source_rows, write=write,
        stats={
            "rows_read": read, "rows_inserted": merged.inserted, "rows_updated": merged.updated, "rows_deleted": merged.deleted,
            "duplicates_skipped": merged.duplicates, "rows_with_errors": merged.rows_with_errors,
        },
        notes=merged.notes, error_samples=merged.error_samples,
    )


def _reconcile(run: SyncRun, plan: Plan, outcome_source: int | None, target: int) -> None:
    run.source_rows, run.target_rows = outcome_source, target
    if outcome_source is None:
        run.reconciliation = "not_checked"
        return
    run.reconciliation = "match" if outcome_source == target else "mismatch"
    if run.reconciliation == "mismatch":
        notes = list(run.notes or [])
        if target > outcome_source and not plan.detect_deletes and plan.strategy != "full":
            notes.append(f"The dataset has {target - outcome_source:,} more rows than the source: rows deleted there stay here with this strategy.")
        else:
            notes.append(
                f"The source has {outcome_source:,} rows and the dataset {target:,}. Rows may have changed during the sync, "
                "or changed without moving the cursor; a backfill rebuilds the dataset."
            )
        run.notes = notes


def _finish_run(db: Session, run_id: str, status: str, error: str | None, at: datetime) -> None:
    run = db.get(SyncRun, run_id, populate_existing=True)
    if run is None:
        return
    run.status, run.error, run.finished_at = status, error[:500] if error else None, at
    started = run.started_at.replace(tzinfo=timezone.utc) if run.started_at.tzinfo is None else run.started_at
    run.duration_ms = max(0, int((at - started).total_seconds() * 1000))
    db.commit()


def sync_dataset(db: Session, ds: Dataset, now: datetime | None = None, trigger: str = "schedule") -> Dataset:
    """Refresh one dataset from its database. Raises SyncError (recorded on the dataset) on a fixable problem."""
    from app.routers.datasets import parquet_path  # the router owns the path; imported late to avoid a cycle

    started = now or datetime.now(timezone.utc)
    dataset_id, workspace_id, connection_id = ds.id, ds.workspace_id, ds.connection_id
    kind, table, query = ds.source_kind, ds.source_table, ds.source_query
    max_rows = get_settings().max_upload_rows
    plan = Plan.for_dataset(ds)
    path = files.local(parquet_path(workspace_id, dataset_id), fresh=True)  # the checkpoint and the merge read this file
    state = dict(ds.sync_state or {})
    backfill = bool(state.pop("backfill", False))
    state, recovered = recover_checkpoint(state, path)
    incremental = plan.strategy != "full" and not backfill and bool(state.get("watermark")) and path.exists()

    # A run still marked running belongs to an attempt that died; this one resumes from the checkpoint.
    db.execute(
        update(SyncRun).where(SyncRun.dataset_id == dataset_id, SyncRun.status == "running")
        .values(status="failed", error=INTERRUPTED, finished_at=started)
    )
    run = SyncRun(
        workspace_id=workspace_id, dataset_id=dataset_id, strategy=plan.strategy,
        trigger="backfill" if backfill else trigger, status="running", started_at=started,
        watermark_before=watermark_text(state.get("watermark")) if incremental else None,
        notes=["Resumed from the checkpoint saved in the data file; the previous sync was interrupted."] if recovered else None,
    )
    db.add(run)
    ds.sync_started_at = started
    db.commit()  # recorded first, so an attempt that dies here still counts for the schedule
    run_id = run.id

    with span("vyuham.sync") as s:
        s.set_attribute("vyuham.sync.kind", kind)
        s.set_attribute("vyuham.sync.source", "table" if table else "query")
        s.set_attribute("vyuham.sync.strategy", plan.strategy if incremental else "full")
        try:
            conn = db.get(Connection, connection_id) if connection_id else None
            if conn is None:
                raise SyncError("Its database connection was deleted. Reconnect the database to refresh this data.")
            if conn.disabled_at is not None:
                raise SyncError("Its database connection is turned off. Turn it on to refresh this data.")
            if not table and not query:
                raise SyncError("Nothing to sync: this dataset has no table or query.")
            used = db.scalar(select(func.coalesce(func.sum(Dataset.file_size), 0)).where(Dataset.workspace_id == workspace_id))
            if used > get_settings().max_workspace_bytes:
                raise SyncError("This workspace has reached its storage limit. Delete a dataset, then refresh again.")
            spec = spec_for(conn)
            old_columns = list(ds.columns or [])
            db.commit()  # no transaction stays open on our database during a long read
            attempt_started = time.monotonic()
            for attempt in range(1, MAX_ATTEMPTS + 1):
                try:
                    if incremental:
                        outcome = _incremental(db, old_columns, spec, plan, state, table, query, max_rows, path, run, workspace_id, dataset_id)
                    else:
                        outcome = _full(db, spec, plan, table, query, max_rows, path, run)
                    break
                except ConnectorError as e:
                    if not e.transient or attempt == MAX_ATTEMPTS or time.monotonic() - attempt_started > RETRY_WINDOW_SECONDS:
                        raise
                    log.warning("sync retry dataset=%s attempt=%d reason=%s", dataset_id, attempt, type(e).__name__)
                    db.execute(update(SyncRun).where(SyncRun.id == run_id).values(attempts=attempt + 1))
                    db.commit()
                    time.sleep(RETRY_BASE_SECONDS * 2 ** (attempt - 1))
            if db.scalar(select(Dataset.id).where(Dataset.id == dataset_id)) is None:
                raise SyncError("This dataset was deleted during the refresh.")
            size = outcome.write(path) if outcome.write else ds.file_size
        except SyncCancelled:
            db.rollback()
            at = now or datetime.now(timezone.utc)
            ds = db.get(Dataset, dataset_id, populate_existing=True) or ds
            ds.sync_finished_at = at
            db.commit()
            _finish_run(db, run_id, "cancelled", "Cancelled. The dataset wasn't changed.", at)
            count("vyuham.syncs", kind=kind, status="cancelled")
            log.info("sync cancelled dataset=%s", dataset_id)
            return ds
        except (ConnectorError, IngestError, SecretError, SyncError, IncrementalError) as e:
            connection_failed = isinstance(e, (ConnectorError, SecretError)) and not isinstance(e, QueryProblem)
            at = now or datetime.now(timezone.utc)
            _record_failure(db, dataset_id, connection_id, str(e), at, connection_failed)
            _finish_run(db, run_id, "failed", str(e), at)
            s.set_attribute("vyuham.sync.status", "failed")
            count("vyuham.syncs", kind=kind, status="failed")
            log.warning("sync failed dataset=%s connection=%s kind=%s reason=%s", dataset_id, connection_id, kind, type(e).__name__)
            raise SyncError(str(e)) from e
        except Exception:  # ours, not the customer's: recorded for them, re-raised so the worker retries
            at = now or datetime.now(timezone.utc)
            _record_failure(db, dataset_id, connection_id, INTERNAL_FAILURE, at, False)
            _finish_run(db, run_id, "failed", INTERNAL_FAILURE, at)
            count("vyuham.syncs", kind=kind, status="error")
            log.exception("sync crashed dataset=%s connection=%s kind=%s", dataset_id, connection_id, kind)
            raise

        try:
            return _commit(db, ds, conn, run_id, plan, incremental, outcome, size, old_columns, started, now, s, kind)
        except Exception:  # the new file is in place with its checkpoint; the next sync resumes from it
            at = now or datetime.now(timezone.utc)
            _record_failure(db, dataset_id, connection_id, INTERNAL_FAILURE, at, False)
            _finish_run(db, run_id, "failed", INTERNAL_FAILURE, at)
            log.exception("sync crashed while saving dataset=%s", dataset_id)
            raise


def _commit(db, ds, conn, run_id, plan, incremental, outcome, size, old_columns, started, now, s, kind) -> Dataset:
    """Record a finished sync: the dataset's new shape, its checkpoint and the run's statistics."""
    if True:
        finished = now or datetime.now(timezone.utc)
        run = db.get(SyncRun, run_id, populate_existing=True)
        # Someone may have changed the settings or asked for a backfill while this sync was reading.
        db.refresh(ds, ["sync_state", "sync_strategy", "sync_config"], with_for_update=True)
        read_again = bool((ds.sync_state or {}).get("backfill")) and (run.trigger != "backfill" or Plan.for_dataset(ds) != plan)
        if outcome.write:
            ds.file_size, ds.row_count = size, outcome.rows
            run.schema_change = schema_change(old_columns, outcome.columns) if old_columns else None
            ds.columns = outcome.columns
            refresh_calculated(db, ds)
        new_state = {"run_id": run_id if outcome.write else outcome.file_run}
        if plan.cursor:
            new_state["watermark"] = outcome.watermark
        ds.sync_state = {"backfill": True} if read_again else new_state
        ds.last_synced_at, ds.sync_finished_at, ds.sync_error = started, finished, None
        conn.status, conn.last_error, conn.last_checked_at = "ok", None, finished
        for k, v in outcome.stats.items():
            setattr(run, k, v)
        run.notes = [*(run.notes or []), *outcome.notes] or None
        run.error_samples = outcome.error_samples or None
        run.watermark_after = watermark_text(outcome.watermark)
        run.strategy = plan.strategy if incremental else ("full" if plan.strategy == "full" else plan.strategy)
        _reconcile(run, plan, outcome.source_rows, ds.row_count)
        run.status, run.finished_at = "success", finished
        run.duration_ms = max(0, int((finished - started).total_seconds() * 1000))
        db.commit()
        db.refresh(ds)
        s.set_attribute("vyuham.sync.status", "ok")
        s.set_attribute("vyuham.sync.rows", ds.row_count)
        count("vyuham.syncs", kind=kind, status="ok")
        log.info("synced dataset=%s kind=%s strategy=%s rows=%d", ds.id, kind, run.strategy, ds.row_count)
        return ds
