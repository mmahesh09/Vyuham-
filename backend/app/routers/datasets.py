import json
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from app import plans
from app.governance import connect_as
from app.analytics.semantic import refresh_calculated
from app.config import get_settings
from app.db import get_db
from app.ingest import IngestError, ingest, write_parquet
from app.models import Alert, Dataset, LineageEdge, SyncRun, WorkspaceMember
from app.posthog_logs import get_logger as get_posthog_logger
from app.product_analytics import track
from app.query import QueryError, column_readability, connect, distinct_values, page_rows
from app.schemas import DatasetOut, DatasetPatch, RowsOut
from app.security import current_membership

router = APIRouter(prefix="/datasets", tags=["datasets"])

from app.permissions import WRITERS as CAN_UPLOAD  # noqa: E402  (kept for importers)
from app.permissions import Perm, require  # noqa: E402


def parquet_path(workspace_id: str, dataset_id: str) -> Path:
    return Path(get_settings().data_dir) / workspace_id / f"{dataset_id}.parquet"


def _read_capped(file: UploadFile, limit: int) -> bytes:
    """Read the upload without ever holding more than limit + 1 chunk in memory."""
    chunks, size = [], 0
    while chunk := file.file.read(1024 * 1024):
        size += len(chunk)
        if size > limit:
            raise HTTPException(
                status.HTTP_413_CONTENT_TOO_LARGE,
                f"This file is over {limit // (1024 * 1024)} MB. The beta limit is {limit // (1024 * 1024)} MB.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def check_quota(db: Session, workspace_id: str, new_datasets: int = 0, new_bytes: int = 0) -> None:
    """Stop one workspace from filling the disk every customer shares, then apply the plan's limits."""
    s = get_settings()
    datasets, used = db.execute(
        select(func.count(Dataset.id), func.coalesce(func.sum(Dataset.file_size), 0)).where(Dataset.workspace_id == workspace_id)
    ).one()
    if datasets + new_datasets > s.max_workspace_datasets:
        raise HTTPException(status.HTTP_409_CONFLICT, f"This workspace has reached its limit of {s.max_workspace_datasets} datasets. Delete one first.")
    if used + new_bytes > s.max_workspace_bytes:
        raise HTTPException(status.HTTP_409_CONFLICT, "This workspace has reached its storage limit. Delete a dataset first.")
    # Then the organization's plan (app/plans.py), which spans all its workspaces.
    org = plans.org_for_workspace(db, workspace_id)
    if new_datasets:
        plans.check_quota(db, org, "datasets", new_datasets)
    if new_bytes:
        plans.check_quota(db, org, "storage_bytes", new_bytes)


def _unique_name(db: Session, workspace_id: str, base: str) -> str:
    taken = set(db.scalars(select(Dataset.name).where(Dataset.workspace_id == workspace_id)))
    name, n = base, 1
    while name in taken:
        n += 1
        name = f"{base} ({n})"
    return name


@router.post("", response_model=DatasetOut, status_code=status.HTTP_201_CREATED)
def upload_dataset(
    file: UploadFile = File(...),
    sheet: str | None = Form(None),
    member: WorkspaceMember = Depends(current_membership),
    db: Session = Depends(get_db),
):
    require(member, Perm.DATA_WRITE, "Viewers can't add data. Ask an admin for analyst access.")
    s = get_settings()
    check_quota(db, member.workspace_id, new_datasets=1)
    filename = Path(file.filename or "").name  # never trust a client path
    raw = _read_capped(file, s.max_upload_bytes)
    check_quota(db, member.workspace_id, new_bytes=len(raw))
    # Parsing a big file takes seconds: give the database connection back to the pool meanwhile.
    # The session opens a new one when it's next used; `member` keeps its loaded fields.
    db.close()
    try:
        result = ingest(raw, filename, sheet=sheet or None, max_rows=s.max_upload_rows)
    except IngestError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e

    base = Path(filename).stem.strip()[:150] or "Untitled"
    if result.sheet and len(result.sheets) > 1:
        base = f"{base} · {result.sheet}"[:190]
    dataset = Dataset(
        workspace_id=member.workspace_id,
        created_by=member.user_id,
        name=_unique_name(db, member.workspace_id, base),
        source_filename=filename[:255],
        source_kind=Path(filename).suffix.lower().lstrip("."),
        sheet=result.sheet,
        row_count=len(result.frame),
        columns=[c.as_dict() for c in result.columns],
        file_size=0,
    )
    db.add(dataset)
    db.flush()  # assigns the id
    path = parquet_path(member.workspace_id, dataset.id)
    try:
        dataset.file_size = write_parquet(result.frame, path)
        from app.audit import record_action

        record_action(db, member, "dataset.upload", "dataset", dataset.id, {"rows": dataset.row_count, "kind": dataset.source_kind})
        db.commit()
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise
    get_posthog_logger().info("dataset upload ingested", extra={"source_kind": Path(filename).suffix.lower().lstrip("."), "row_count": len(result.frame)})
    track("dataset_uploaded", {"source_kind": Path(filename).suffix.lower().lstrip("."), "row_count": len(result.frame), "file_size_bytes": len(raw)})
    return dataset


@router.get("", response_model=list[DatasetOut])
def list_datasets(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    from app.governance import member_access

    stmt = select(Dataset).where(Dataset.workspace_id == member.workspace_id).order_by(Dataset.created_at.desc())
    access = member_access(db, member)
    return [governed_out(d, access) for d in db.scalars(stmt).all() if not (access.get(d.id) and access[d.id].hidden)]


def governed_out(ds: Dataset, access: dict) -> DatasetOut:
    """The dataset as this member may see it: hidden columns removed, masked columns without example values."""
    from app.governance import column_method

    out = DatasetOut.model_validate(ds)
    if not access or ds.id not in access:
        return out
    cols = []
    for c in out.columns:
        method = column_method(access, ds.id, c.name)
        if method == "hide":
            continue
        cols.append(c.model_copy(update={"examples": [], "unreadable_examples": []}) if method else c)
    return out.model_copy(update={"columns": cols, "source_query": None if access else out.source_query})


def _governed(db: Session, member: WorkspaceMember, ds: Dataset) -> DatasetOut:
    from app.governance import member_access

    return governed_out(ds, member_access(db, member))


def owned_dataset(db: Session, member: WorkspaceMember, dataset_id: str) -> Dataset:
    from app.governance import member_access

    dataset = db.get(Dataset, dataset_id)
    # Same 404 for "missing", "another workspace's" and "not visible to your role", so ids can't be probed.
    if dataset is None or dataset.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dataset not found")
    if member.role != "owner":
        acc = member_access(db, member).get(dataset.id)
        if acc is not None and acc.hidden:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Dataset not found")
    return dataset


def require_editor(member: WorkspaceMember) -> None:
    """Analysts, admins and owners: changing data, metrics, pipelines (app/permissions.py)."""
    require(member, Perm.DATA_WRITE)


def require_sources(member: WorkspaceMember) -> None:
    """Connecting, changing or removing a data source: admins and owners, or analysts when the workspace allows."""
    require(member, Perm.SOURCES_MANAGE)


@router.get("/{dataset_id}", response_model=DatasetOut)
def get_dataset(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    from app.governance import member_access

    return governed_out(owned_dataset(db, member, dataset_id), member_access(db, member))


@router.get("/{dataset_id}/rows", response_model=RowsOut)
def dataset_rows(
    dataset_id: str,
    page: int = Query(0, ge=0),
    size: int = Query(50, ge=1, le=500),
    sort: str | None = None,
    direction: Literal["asc", "desc"] = "asc",
    filters: str | None = Query(None, description='JSON list of {"field","op","value"}'),
    q: str | None = Query(None, max_length=200),
    member: WorkspaceMember = Depends(current_membership),
    db: Session = Depends(get_db),
):
    dataset = owned_dataset(db, member, dataset_id)
    try:
        parsed = json.loads(filters) if filters else []
        if not isinstance(parsed, list):
            raise ValueError
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Filters must be a JSON list") from None
    con = connect_as(db, member, [dataset])
    try:
        rows, total = page_rows(con, dataset, page, size, sort, direction, parsed, q)
    except QueryError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        con.close()
    return RowsOut(rows=rows, total=total, page=page, size=size)


@router.get("/{dataset_id}/values/{column}", response_model=list[str])
def column_values(dataset_id: str, column: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    dataset = owned_dataset(db, member, dataset_id)
    con = connect_as(db, member, [dataset])
    try:
        return distinct_values(con, dataset, column)
    except QueryError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e
    finally:
        con.close()


@router.patch("/{dataset_id}", response_model=DatasetOut)
def update_dataset(
    dataset_id: str, body: DatasetPatch, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)
):
    require_editor(member)
    dataset = owned_dataset(db, member, dataset_id)
    if body.name is not None:
        name = body.name.strip()
        if name != dataset.name:
            dataset.name = _unique_name(db, member.workspace_id, name)
    if body.column_types:
        known = {c["name"] for c in dataset.columns}
        unknown = set(body.column_types) - known
        if unknown:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Unknown column: {sorted(unknown)[0]}")
        if any(c.get("calculated") and c["name"] in body.column_types for c in dataset.columns):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "A calculated column's type comes from its formula.")
        # New list so SQLAlchemy sees the JSON change. A retype resets what we knew about reading the old type.
        reset = ("format", "unreadable", "unreadable_examples")
        dataset.columns = [
            {k: v for k, v in c.items() if k not in reset} | {"type": body.column_types[c["name"]]}
            if c["name"] in body.column_types
            else c
            for c in dataset.columns
        ]
        # Text values marked as numbers or dates are read with the upload's rules; record what still can't be read.
        found = column_readability(dataset, list(body.column_types))
        dataset.columns = [{**c, **{k: v for k, v in found[c["name"]].items() if v}} if c["name"] in found else c for c in dataset.columns]
        refresh_calculated(db, dataset)
    if body.refresh is not None:
        from app.sync import refreshable

        if not refreshable(dataset):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Only data from a database, a query or a link refreshes on a schedule.")
        dataset.refresh = body.refresh
    if body.layer is not None:
        dataset.layer = body.layer or None
    if body.description is not None:
        dataset.description = body.description.strip() or None
    db.commit()
    db.refresh(dataset)
    return _governed(db, member, dataset)


@router.delete("/{dataset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dataset(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    dataset = owned_dataset(db, member, dataset_id)
    path = parquet_path(member.workspace_id, dataset.id)
    # Keep alerts on this data (they'll report the dataset as deleted) instead of relying on the
    # database cascade, which SQLite and Postgres treat differently.
    db.execute(update(Alert).where(Alert.dataset_id == dataset.id).values(dataset_id=None, state="error"))
    # Lineage points at ids, not foreign keys: drop the edges into and out of this dataset.
    db.execute(delete(LineageEdge).where(or_(LineageEdge.from_id == dataset.id, LineageEdge.to_id == dataset.id)))
    db.execute(delete(SyncRun).where(SyncRun.dataset_id == dataset.id))  # SQLite doesn't cascade
    from app.audit import record_action

    record_action(db, member, "dataset.delete", "dataset", dataset.id, {"name": dataset.name})
    db.delete(dataset)
    db.commit()
    path.unlink(missing_ok=True)
    from app.versions import remove_all

    remove_all(path)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{dataset_id}/file", response_model=DatasetOut)
def replace_file(
    dataset_id: str,
    file: UploadFile = File(...),
    sheet: str | None = Form(None),
    member: WorkspaceMember = Depends(current_membership),
    db: Session = Depends(get_db),
):
    """New data, same dataset: dashboards built on it keep working if the columns still match."""
    require_editor(member)
    dataset = owned_dataset(db, member, dataset_id)
    if dataset.connection_id is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This data comes from a connected database. Use Refresh now instead.")
    if (dataset.origin or {}).get("kind") == "pipeline":
        raise HTTPException(status.HTTP_409_CONFLICT, "A pipeline makes this dataset. Run the pipeline to update it; an upload would be overwritten on its next run.")
    s = get_settings()
    filename = Path(file.filename or "").name
    raw = _read_capped(file, s.max_upload_bytes)
    check_quota(db, member.workspace_id, new_bytes=max(0, len(raw) - (dataset.file_size or 0)))
    db.close()  # don't hold a pooled connection while the file is parsed
    try:
        result = ingest(raw, filename, sheet=sheet or None, max_rows=s.max_upload_rows)
    except IngestError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    dataset = owned_dataset(db, member, dataset_id)  # closing the session detached it
    dataset.file_size = write_parquet(result.frame, parquet_path(member.workspace_id, dataset.id))
    dataset.source_filename = filename[:255]
    dataset.source_kind = Path(filename).suffix.lower().lstrip(".")
    dataset.sheet = result.sheet
    dataset.row_count = len(result.frame)
    dataset.columns = [c.as_dict() for c in result.columns]
    refresh_calculated(db, dataset)
    db.commit()
    db.refresh(dataset)
    from app.quality import run_checks

    run_checks(db, dataset, "refresh")
    db.refresh(dataset)
    return _governed(db, member, dataset)


def _run_job_inline(bind, job_id: str) -> None:
    """Without Redis (local dev): run a claimed job in this process, after the response is sent."""
    from sqlalchemy.orm import Session as _Session

    from app import jobs

    db = _Session(bind)
    db.info["rls_bypass"] = True  # background job: trusted, like the worker
    try:
        jobs.run_job(db, job_id)
    except Exception as e:
        jobs.mark_failed(db, job_id, e)
    finally:
        db.close()


@router.post("/{dataset_id}/sync", response_model=DatasetOut, status_code=status.HTTP_202_ACCEPTED)
def sync_now(
    dataset_id: str, background: BackgroundTasks,
    member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db),
):
    """Refresh a database-backed dataset now. Runs in the background; poll the dataset for `last_synced_at`."""
    require_editor(member)
    dataset = owned_dataset(db, member, dataset_id)
    from app.sync import refreshable

    if not refreshable(dataset):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Only data from a database, a query or a link can be refreshed.")
    if _connection_off(db, dataset):
        raise HTTPException(status.HTTP_409_CONFLICT, "Its database connection is turned off. Turn it on to refresh this data.")
    queue_sync(db, dataset, background)
    return _governed(db, member, dataset)


def _connection_off(db: Session, dataset: Dataset) -> bool:
    from app.models import Connection

    conn = db.get(Connection, dataset.connection_id) if dataset.connection_id else None
    return conn is not None and conn.disabled_at is not None


def queue_sync(db: Session, dataset: Dataset, background: BackgroundTasks, first: bool = False) -> bool:
    """Start a refresh of a connected dataset unless one is already running. True when one was queued.

    Shared by "Refresh now" and refresh hooks, so both claim the job slot the same way.
    """
    from app import jobs
    from app.sync import sync_in_progress

    run = None if sync_in_progress(dataset) or _connection_off(db, dataset) else (jobs.first_sync if first else jobs.sync_now)(db, dataset)
    if run is None:
        return False
    if get_settings().redis_url:
        from app.worker import run_job  # Celery only where it's configured

        run_job.delay(run.id)
    else:
        background.add_task(_run_job_inline, db.get_bind(), run.id)
    return True


# ---------- versions (time travel) and clones ----------


def _version_columns(db: Session, member: WorkspaceMember, ds: Dataset, versions: list[dict]) -> list[dict]:
    """Leave out columns this member's role may not see, as everywhere else."""
    from app.governance import member_access

    access = member_access(db, member).get(ds.id)
    hide = {c for c, how in access.columns.items() if how == "hide"} if access else set()
    return [{**v, "columns": [c for c in v["columns"] if c not in hide]} for v in versions]


@router.get("/{dataset_id}/versions")
def list_dataset_versions(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """The current data and the earlier versions kept of it (app/versions.py), newest first."""
    from app.versions import list_versions

    require_editor(member)
    dataset = owned_dataset(db, member, dataset_id)
    return _version_columns(db, member, dataset, list_versions(parquet_path(member.workspace_id, dataset.id)))


def _columns_for(ds: Dataset, f: Path) -> tuple[list[dict], int]:
    """Column profiles for the data in file `f`, keeping the dataset's settings (types) for columns it still has."""
    import pandas as pd

    from app.ingest import profile_frame

    frame = pd.read_parquet(f)
    existing = {c["name"]: c for c in ds.columns or []}
    profiled = [c.as_dict() for c in profile_frame(frame, max_rows=max(len(frame), 1)).columns]
    cols = [
        {**existing[c["name"]], "empty_ratio": c["empty_ratio"], "examples": c["examples"]} if c["name"] in existing else c
        for c in profiled
    ]
    return cols, len(frame)


def _link(src: Path, dst: Path) -> None:
    """Make `dst` the same file as `src` without copying where the filesystem allows."""
    import os
    import shutil

    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


@router.post("/{dataset_id}/versions/{version_id}/restore", response_model=DatasetOut)
def restore_version(
    dataset_id: str, version_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db),
):
    """Make an earlier version the current data. The data it replaces is kept as a version, so this can be undone."""
    import uuid

    from app.audit import record_action
    from app.incremental import file_checkpoint
    from app.versions import replace, version_file

    require_editor(member)
    dataset = owned_dataset(db, member, dataset_id)
    path = parquet_path(member.workspace_id, dataset.id)
    f = version_file(path, version_id)
    if f is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That version isn't kept any more.")
    from app.sync import sync_in_progress

    if sync_in_progress(dataset):
        raise HTTPException(status.HTTP_409_CONFLICT, "A refresh is running. Restore when it has finished.")
    columns, rows = _columns_for(dataset, f)
    tmp = path.with_suffix(f".{uuid.uuid4().hex}.tmp")
    try:
        _link(f, tmp)
        replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    dataset.columns, dataset.row_count, dataset.file_size = columns, rows, path.stat().st_size
    if dataset.sync_strategy and dataset.sync_strategy != "full" and not file_checkpoint(path):
        # The restored file holds no sync checkpoint: the next sync re-reads everything rather than skip rows.
        dataset.sync_state = {**(dataset.sync_state or {}), "backfill": True}
    refresh_calculated(db, dataset)
    record_action(db, member, "dataset.restore", "dataset", dataset.id, {"version": version_id, "rows": rows})
    db.commit()
    db.refresh(dataset)
    from app.quality import run_checks

    run_checks(db, dataset, "refresh")
    db.refresh(dataset)
    return _governed(db, member, dataset)


@router.post("/{dataset_id}/clone", response_model=DatasetOut, status_code=status.HTTP_201_CREATED)
def clone_dataset(
    dataset_id: str, version: str | None = Query(None, max_length=40),
    member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db),
):
    """A new dataset with the same data (or an earlier version's), for trying changes safely.

    It shares the file instead of copying it where the filesystem allows. Column classifications and access
    rules come along, so a clone never shows anyone more than the original does. It doesn't refresh.
    """
    from app.audit import record_action
    from app.materialize import record_lineage
    from app.models import AccessGrant, ColumnClassification
    from app.versions import version_file

    require_editor(member)
    src = owned_dataset(db, member, dataset_id)
    path = parquet_path(member.workspace_id, src.id)
    f = version_file(path, version) if version else (path if path.exists() else None)
    if f is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That version isn't kept any more." if version else "This dataset has no data yet.")
    check_quota(db, member.workspace_id, new_datasets=1, new_bytes=f.stat().st_size)
    columns, rows = _columns_for(src, f) if version else (list(src.columns or []), src.row_count)
    clone = Dataset(
        workspace_id=member.workspace_id, created_by=member.user_id,
        name=_unique_name(db, member.workspace_id, f"{src.name} (copy)"[:190]),
        source_filename=src.source_filename, source_kind=src.source_kind, sheet=src.sheet,
        row_count=rows, columns=columns, file_size=f.stat().st_size, layer=src.layer, description=src.description,
        origin={"kind": "clone", "from": src.id, **({"version": version} if version else {})},
    )
    db.add(clone)
    db.flush()
    for c in db.scalars(select(ColumnClassification).where(ColumnClassification.dataset_id == src.id)):
        db.add(ColumnClassification(
            workspace_id=c.workspace_id, dataset_id=clone.id, column=c.column, label=c.label, pii_type=c.pii_type,
            source=c.source, confidence=c.confidence, matched=c.matched, sampled=c.sampled, status=c.status, updated_by=c.updated_by,
        ))
    for g in db.scalars(select(AccessGrant).where(AccessGrant.dataset_id == src.id)):
        db.add(AccessGrant(workspace_id=g.workspace_id, dataset_id=clone.id, column=g.column, role=g.role, access=g.access, created_by=member.user_id))
    record_lineage(db, clone, [src], "clone")
    target = parquet_path(member.workspace_id, clone.id)
    try:
        _link(f, target)
        record_action(db, member, "dataset.clone", "dataset", clone.id, {"from": src.id, "version": version})
        db.commit()
    except Exception:
        db.rollback()
        target.unlink(missing_ok=True)
        raise
    db.refresh(clone)
    return _governed(db, member, clone)
