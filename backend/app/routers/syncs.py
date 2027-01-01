"""Sync settings and history for datasets synced from a database (app/sync.py, app/incremental.py).

    GET  /datasets/{id}/sync-settings     strategy, its settings, the checkpoint, what each strategy can't do
    GET  /datasets/{id}/source-columns    the source's columns, to pick a cursor, a key or a subset
    PUT  /datasets/{id}/sync-settings     change how it syncs (checked against the source first)
    GET  /datasets/{id}/syncs             sync history, newest first, with statistics
    POST /datasets/{id}/syncs/{run}/cancel
    POST /datasets/{id}/backfill          read everything again on the next sync, and start it now
"""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import record_action
from app.connectors import registry
from app.connectors.base import ConnectorError, spec_for
from app.connectors.extract import source_columns
from app.crypto import SecretError
from app.db import get_db
from app.governance import error_for, member_access
from app.incremental import LIMITATIONS, IncrementalError, Plan, validate_plan
from app.ingest import clean_headers
from app.models import Connection, Dataset, SyncRun, WorkspaceMember
from app.routers.connections import connector_slot
from app.routers.datasets import governed_out, owned_dataset, queue_sync, require_editor
from app.schemas import DatasetOut, SyncRunOut, SyncSettingsIn
from app.security import current_membership
from app.sync import MAX_SYNC_DURATION

router = APIRouter(prefix="/datasets", tags=["syncs"])
HISTORY_LIMIT = 50


def _connected(db: Session, member: WorkspaceMember, dataset_id: str) -> tuple[Dataset, Connection]:
    ds = owned_dataset(db, member, dataset_id)
    if ds.connection_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Only data synced from a database has sync settings.")
    conn = db.get(Connection, ds.connection_id)
    if conn is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Its database connection was deleted. Reconnect the database first.")
    return ds, conn


def _source(db: Session, ds: Dataset, conn: Connection) -> list[str]:
    try:
        spec = spec_for(conn)
        db.commit()  # nothing stays open on our database while the customer's answers
        return source_columns(spec, table=ds.source_table, query=ds.source_query)
    except (ConnectorError, SecretError) as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e


@router.get("/{dataset_id}/sync-settings")
def sync_settings(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    ds, conn = _connected(db, member, dataset_id)
    connector = registry.get(conn.kind)
    return {
        "strategy": ds.sync_strategy or "full",
        "config": ds.sync_config or {},
        "watermark": ds.sync_watermark,
        "capabilities": connector.capabilities.as_dict(),
        "strategies": LIMITATIONS,
    }


@router.get("/{dataset_id}/source-columns", dependencies=[Depends(connector_slot)])
def dataset_source_columns(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """The source's columns now, with the matching dataset column and its type (cursor candidates are numbers and dates)."""
    ds, conn = _connected(db, member, dataset_id)
    names = _source(db, ds, conn)
    types = {c["name"]: c["type"] for c in ds.columns or []}
    return [{"name": n, "dataset_column": c, "type": types.get(c)} for n, c in zip(names, clean_headers(names))]


@router.put("/{dataset_id}/sync-settings", response_model=DatasetOut, dependencies=[Depends(connector_slot)])
def update_sync_settings(
    dataset_id: str, body: SyncSettingsIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)
):
    require_editor(member)
    ds, conn = _connected(db, member, dataset_id)
    caps = registry.get(conn.kind).capabilities
    if body.strategy != "full" and not caps.incremental:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "This database only supports full refresh.")
    if body.detect_deletes and not caps.delete_detection:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Delete detection isn't available for this database.")
    plan = Plan(
        strategy=body.strategy, cursor=body.cursor if body.strategy != "full" else None,
        primary_key=tuple(dict.fromkeys(body.primary_key)), detect_deletes=body.detect_deletes,
        lookback_minutes=body.lookback_minutes, columns=tuple(dict.fromkeys(body.columns)),
    )
    source = _source(db, ds, conn)
    try:
        validate_plan(plan, source, {c["name"]: c["type"] for c in ds.columns or []})
    except IncrementalError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    before = Plan.for_dataset(ds)
    config = {
        "cursor": plan.cursor, "primary_key": list(plan.primary_key), "detect_deletes": plan.detect_deletes,
        "lookback_minutes": plan.lookback_minutes, "columns": list(plan.columns),
    }
    # A different way of reading starts from scratch: the old checkpoint means nothing for a new cursor.
    if (before.strategy, before.cursor, before.primary_key, before.columns) != (plan.strategy, plan.cursor, plan.primary_key, plan.columns):
        ds.sync_state = {"backfill": True}
    ds.sync_strategy = None if plan.strategy == "full" and not plan.columns else plan.strategy
    ds.sync_config = config
    record_action(db, member, "dataset.sync_settings", "dataset", ds.id, {"strategy": plan.strategy})
    db.commit()
    db.refresh(ds)
    return governed_out(ds, member_access(db, member))


def _run_out(run: SyncRun, restricted: bool) -> SyncRunOut:
    """Errors, samples, notes and watermarks hold values, and a schema change names columns, from the whole source."""
    out = SyncRunOut.model_validate(run)
    if not restricted:
        return out
    return out.model_copy(update={
        "error": error_for(out.error, True), "error_samples": None, "notes": None, "schema_change": None,
        "watermark_before": None, "watermark_after": None})


@router.get("/{dataset_id}/syncs", response_model=list[SyncRunOut])
def sync_history(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    ds = owned_dataset(db, member, dataset_id)
    restricted = ds.id in member_access(db, member)
    runs = db.scalars(select(SyncRun).where(SyncRun.dataset_id == ds.id).order_by(SyncRun.started_at.desc()).limit(HISTORY_LIMIT))
    return [_run_out(r, restricted) for r in runs]


@router.post("/{dataset_id}/syncs/{run_id}/cancel", response_model=SyncRunOut)
def cancel_sync(dataset_id: str, run_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Ask a running sync to stop after its current batch. Nothing it read is kept."""
    require_editor(member)
    ds = owned_dataset(db, member, dataset_id)
    run = db.get(SyncRun, run_id)
    if run is None or run.dataset_id != ds.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sync not found")
    if run.status != "running":
        raise HTTPException(status.HTTP_409_CONFLICT, "This sync has already finished.")
    now = datetime.now(timezone.utc)
    started = run.started_at if run.started_at.tzinfo else run.started_at.replace(tzinfo=timezone.utc)
    if now - started > MAX_SYNC_DURATION:  # its worker is gone; nothing will see the request
        run.status, run.finished_at, run.error = "cancelled", now, "Cancelled. It had already stopped responding."
    run.cancel_requested = True
    record_action(db, member, "dataset.sync_cancel", "dataset", ds.id)
    db.commit()
    db.refresh(run)
    return _run_out(run, ds.id in member_access(db, member))


@router.post("/{dataset_id}/backfill", response_model=DatasetOut, status_code=status.HTTP_202_ACCEPTED)
def backfill(
    dataset_id: str, background: BackgroundTasks, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)
):
    """Read the whole source again (catches anything an incremental sync missed), then carry on incrementally."""
    require_editor(member)
    ds, _conn = _connected(db, member, dataset_id)
    ds.sync_state = {**(ds.sync_state or {}), "backfill": True}
    record_action(db, member, "dataset.backfill", "dataset", ds.id)
    db.commit()
    queue_sync(db, ds, background)
    db.refresh(ds)
    return governed_out(ds, member_access(db, member))
