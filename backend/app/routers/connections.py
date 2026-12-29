"""Customer database connections (app/connectors) and the datasets synced from them.

Connections are managed by admins and owners (and analysts when the workspace allows); analysts can import from them: viewers see the datasets, not the database behind them. The
password and certificates are write-only, and saved ones are only ever sent to the server they were
entered for: changing the host, port or type, or lowering the SSL protection, needs the password again.
Discovery (`/discover`) records the schemas and tables it finds in connection_schemas and
connection_tables, so the schema explorer opens without waiting on the database. Creating datasets
checks each table or query can be read, then copies the data in the background (poll the dataset for
`last_synced_at` or `sync_error`).
"""

from __future__ import annotations

import logging
import math
import threading
import time
from collections.abc import Iterator
from datetime import date, datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import plans
from app.audit import record_action
from app.config import get_settings
from app.connectors import catalog, registry
from app.connectors.base import ConnectorError, ConnSpec, forget, spec_for
from app.connectors.extract import source_columns, validate_query
from app.connectors.introspect import check_access, list_columns, list_tables, preview
from app.connectors.source import DatabaseSource
from app.crypto import SecretError, encrypt
from app.product_analytics import track
from app.db import get_db
from app.models import Connection, ConnectionSchema, ConnectionSecret, ConnectionTable, Dataset, WorkspaceMember
from app.routers.datasets import _unique_name, check_quota, queue_sync, require_editor, require_sources
from app.schemas import (
    CatalogOut,
    CatalogSchemaOut,
    CatalogTableOut,
    ColumnInfoOut,
    ConnectionIn,
    ConnectionOut,
    ConnectionPatch,
    ConnectionTestIn,
    ConnectionTestOut,
    TablePreviewOut,
    SyncCreatedOut,
    SyncDatasetsIn,
    TableOut,
)
from app.security import current_membership

router = APIRouter(prefix="/connections", tags=["connections"])
log = logging.getLogger("app.connections")

SSL_STRENGTH = {"disable": 0, "require": 1, "verify-ca": 2, "verify-full": 3}
CERT_FIELDS = ("ssl_ca", "ssl_cert", "ssl_key")
MAX_CATALOG_TABLES = 5_000
# Requests that wait on a customer's database. They can be slow through no fault of ours, so one workspace
# (or a database built to stall) must not tie up the threads every other customer needs.
PER_WORKSPACE_CONNECTOR_CALLS = 2
_ALL_CONNECTOR_CALLS = threading.BoundedSemaphore(12)
_slots: dict[str, threading.BoundedSemaphore] = {}
_slots_lock = threading.Lock()
DISABLED = "This connection is turned off. Turn it on to use it."
PASSWORD_NEEDED = "Enter the password again to use it with a different host, port, database type or a lower SSL setting."


def workspace_slot(workspace_id: str) -> threading.BoundedSemaphore:
    with _slots_lock:
        return _slots.setdefault(workspace_id, threading.BoundedSemaphore(PER_WORKSPACE_CONNECTOR_CALLS))


def connector_slot(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)) -> Iterator[None]:
    """Held while a request talks to a customer's database. Our own database connection is released first."""
    workspace_id = member.workspace_id
    db.commit()
    busy = HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many database requests are running. Try again in a moment.")
    slot = workspace_slot(workspace_id)
    if not slot.acquire(blocking=False):
        raise busy
    try:
        if not _ALL_CONNECTOR_CALLS.acquire(blocking=False):
            raise busy
        try:
            yield
        finally:
            _ALL_CONNECTOR_CALLS.release()
    finally:
        slot.release()


def _may_reuse_password(saved: Connection, kind: str, host: str, port: int, ssl_mode: str) -> bool:
    """A stored password must not be sent anywhere the person who typed it didn't send it."""
    return (
        saved.kind == kind and saved.host.strip().lower() == host.strip().lower() and saved.port == port
        and SSL_STRENGTH[ssl_mode] >= SSL_STRENGTH.get(saved.ssl_mode, 0)
    )


def _owned(db: Session, member: WorkspaceMember, connection_id: str) -> Connection:
    conn = db.get(Connection, connection_id)
    if conn is None or conn.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Connection not found")
    return conn


def _read_only_sql(target: Connection | ConnSpec) -> str | None:
    return registry.get(target.kind).read_only_user_sql(target)


def _out(db: Session, conn: Connection) -> ConnectionOut:
    count = db.scalar(select(func.count()).select_from(Dataset).where(Dataset.connection_id == conn.id)) or 0
    secret = conn.secret
    return ConnectionOut.model_validate(conn).model_copy(update={
        "dataset_count": count,
        "has_ssl_ca": bool(secret and secret.ssl_ca_enc),
        "has_client_cert": bool(secret and secret.ssl_cert_enc),
        "read_only_sql": _read_only_sql(conn) if conn.can_write else None,
    })


def _store_secrets(conn: Connection, spec: ConnSpec) -> None:
    """Encrypt the password and certificates into connection_secrets.

    The password is also written to the old column (connections.secret_enc) while the previous release
    may still be running; see migration b2c6d8e0f413.
    """
    conn.secret_enc = encrypt(spec.password)
    if conn.secret is None:
        conn.secret = ConnectionSecret(workspace_id=conn.workspace_id, password_enc=conn.secret_enc)
    secret = conn.secret
    secret.password_enc = conn.secret_enc
    secret.ssl_ca_enc = encrypt(spec.ssl_ca) if spec.ssl_ca else None
    secret.ssl_cert_enc = encrypt(spec.ssl_cert) if spec.ssl_cert else None
    secret.ssl_key_enc = encrypt(spec.ssl_key) if spec.ssl_key else None


def _forget(conn: Connection) -> None:
    """Close the interactive pool for this connection's current details (they're changing or going away)."""
    try:
        forget(spec_for(conn))
    except (ConnectorError, SecretError):
        pass  # details that never worked have no pool


def _fail(e: Exception) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e))


def _spec(db: Session, member: WorkspaceMember, conn_id: str) -> tuple[Connection, ConnSpec]:
    conn = _owned(db, member, conn_id)
    if conn.disabled_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, DISABLED)
    try:
        spec = spec_for(conn)
    except (ConnectorError, SecretError) as e:
        raise _fail(e) from e
    db.commit()  # don't hold a connection to our own database while waiting on theirs
    return conn, spec


@router.get("/settings")
def connection_settings(member: WorkspaceMember = Depends(current_membership)):
    """What the connect dialog shows: the address customers should allowlist."""
    from app.incremental import LIMITATIONS

    return {
        "egress_ip": get_settings().public_egress_ip or None,
        "databases": [c.describe() | {"status": catalog.status_of(c.kind)} for c in registry.all_connectors() if c.listed],
        "sync_strategies": LIMITATIONS,
    }


@router.post("/test", response_model=ConnectionTestOut, dependencies=[Depends(connector_slot)])
def test_connection(body: ConnectionTestIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_sources(member)
    password = body.password
    certs = {k: getattr(body, k) or None for k in CERT_FIELDS}
    if not password and not body.connection_id:
        return ConnectionTestOut(ok=False, message="Enter the password.")
    if body.connection_id:
        saved = _owned(db, member, body.connection_id)
        reusable = _may_reuse_password(saved, body.kind, body.host, body.port, body.ssl_mode)
        if not password and not reusable:
            return ConnectionTestOut(ok=False, message=PASSWORD_NEEDED)
        if reusable:
            try:
                stored = spec_for(saved)
            except SecretError as e:
                return ConnectionTestOut(ok=False, message=str(e))
            password = password or stored.password
            certs = {k: certs[k] or getattr(stored, k) for k in CERT_FIELDS}
    db.commit()
    started = time.monotonic()
    try:
        spec = ConnSpec(body.kind, body.host, body.port, body.database, body.username, password, body.ssl_mode, **certs)
        tables = list_tables(spec)
    except ConnectorError as e:
        return ConnectionTestOut(ok=False, message=str(e))
    access = check_access(spec)
    views = sum(t.kind == "view" for t in tables)
    return ConnectionTestOut(
        ok=True, message=f"Connected. {len(tables)} tables and views found.", table_count=len(tables),
        view_count=views, schema_count=len({t.schema or "" for t in tables}),
        latency_ms=int((time.monotonic() - started) * 1000), can_write=access.can_write, on_replica=access.on_replica,
        read_only_sql=_read_only_sql(spec) if access.can_write else None,
    )


@router.get("", response_model=list[ConnectionOut])
def list_connections(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    conns = db.scalars(
        select(Connection).where(Connection.workspace_id == member.workspace_id).order_by(Connection.created_at)
    ).all()
    return [_out(db, c) for c in conns]


@router.post("", response_model=ConnectionOut, status_code=status.HTTP_201_CREATED, dependencies=[Depends(connector_slot)])
def create_connection(body: ConnectionIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_sources(member)
    plans.require_feature(db, member, "engineering.database_connectors")
    try:
        certs = {k: getattr(body, k) or None for k in CERT_FIELDS}
        spec = ConnSpec(body.kind, body.host, body.port, body.database, body.username, body.password, body.ssl_mode, **certs)
        list_tables(spec)  # only save connections that work
        access = check_access(spec)
    except ConnectorError as e:
        raise _fail(e) from e
    conn = Connection(
        workspace_id=member.workspace_id, created_by=member.user_id, name=body.name.strip(), kind=body.kind,
        host=body.host, port=body.port, database=body.database, username=body.username,
        secret_enc="", ssl_mode=body.ssl_mode, status="ok", last_checked_at=datetime.now(timezone.utc),
        can_write=access.can_write, on_replica=access.on_replica,
    )
    _store_secrets(conn, spec)
    db.add(conn)
    try:
        db.flush()  # for its id
        record_action(db, member, "connection.create", "connection", conn.id, {"kind": body.kind, "certificates": any(certs.values())})
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "A connection with this name already exists.") from e
    log.info("connection created id=%s kind=%s workspace=%s", conn.id, conn.kind, conn.workspace_id)
    track("connection_created", {"kind": body.kind})
    return _out(db, conn)


@router.patch("/{connection_id}", response_model=ConnectionOut, dependencies=[Depends(connector_slot)])
def update_connection(
    connection_id: str, body: ConnectionPatch, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)
):
    require_sources(member)
    conn = _owned(db, member, connection_id)
    fields = body.model_dump(exclude_unset=True, exclude={"password", "name"})
    try:
        # A field sent as null means "leave it as it is"; a certificate sent as "" means "remove it".
        changes = {k: v for k, v in fields.items() if v is not None}
        changes.update({k: changes[k] or None for k in CERT_FIELDS if k in changes})
        current = spec_for(conn, password=body.password) if body.password else spec_for(conn)
        spec = ConnSpec(**{**current.__dict__, **changes})
        if not body.password and not _may_reuse_password(conn, spec.kind, spec.host, spec.port, spec.ssl_mode):
            raise ConnectorError(PASSWORD_NEEDED)
        if changes or body.password:
            db.commit()
            list_tables(spec)  # check new details before saving them
            access = check_access(spec)
    except (ConnectorError, SecretError) as e:
        raise _fail(e) from e
    if changes or body.password:
        forget(current)  # the old details' pool must not be reused
    for k in ("host", "port", "database", "username", "ssl_mode"):
        setattr(conn, k, getattr(spec, k))
    if body.password or any(k in changes for k in CERT_FIELDS) or conn.secret is None:
        _store_secrets(conn, spec)
    if body.name is not None:
        conn.name = body.name.strip()
    if changes or body.password:
        conn.status, conn.last_error, conn.last_checked_at = "ok", None, datetime.now(timezone.utc)
        conn.can_write, conn.on_replica = access.can_write, access.on_replica
    changed = sorted([*changes, *(["password"] if body.password else []), *(["name"] if body.name is not None else [])])
    record_action(db, member, "connection.update", "connection", conn.id, {"fields": changed})  # names, never values
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "A connection with this name already exists.") from e
    return _out(db, conn)


def _switch(db: Session, member: WorkspaceMember, connection_id: str, off: bool) -> ConnectionOut:
    require_sources(member)
    conn = _owned(db, member, connection_id)
    if (conn.disabled_at is not None) != off:
        if off:
            _forget(conn)
        conn.disabled_at = datetime.now(timezone.utc) if off else None
        record_action(db, member, "connection.disable" if off else "connection.enable", "connection", conn.id)
        db.commit()
    return _out(db, conn)


@router.post("/{connection_id}/disable", response_model=ConnectionOut)
def disable_connection(connection_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Stop using it without losing it: no syncs, previews or imports until it's turned on again."""
    return _switch(db, member, connection_id, True)


@router.post("/{connection_id}/enable", response_model=ConnectionOut)
def enable_connection(connection_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    return _switch(db, member, connection_id, False)


@router.post("/{connection_id}/check", response_model=ConnectionOut, dependencies=[Depends(connector_slot)])
def check_connection(connection_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Try the saved details now and record the result on the connection."""
    require_sources(member)
    conn, spec = _spec(db, member, connection_id)
    error = access = None
    try:
        list_tables(spec)
        access = check_access(spec)
    except ConnectorError as e:
        error = str(e)[:500]
    conn = _owned(db, member, connection_id)
    conn.status, conn.last_error, conn.last_checked_at = "error" if error else "ok", error, datetime.now(timezone.utc)
    if access is not None:
        conn.can_write, conn.on_replica = access.can_write, access.on_replica
    db.commit()
    return _out(db, conn)


@router.get("/{connection_id}/columns", response_model=list[ColumnInfoOut], dependencies=[Depends(connector_slot)])
def connection_columns(
    connection_id: str, table: str = Query(min_length=1, max_length=255),
    member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db),
):
    require_editor(member)
    conn, spec = _spec(db, member, connection_id)
    try:
        columns = list_columns(spec, table)
    except ConnectorError as e:
        raise _fail(e) from e
    _remember_columns(db, conn.id, table, columns)
    return columns


def _remember_columns(db: Session, connection_id: str, key: str, columns: list[dict]) -> None:
    """Keep the columns on the discovered table, so the explorer shows them next time without asking."""
    schema, _, name = key.rpartition(".")
    row = db.scalar(select(ConnectionTable).where(
        ConnectionTable.connection_id == connection_id, ConnectionTable.schema_name == schema, ConnectionTable.name == name,
    ))
    if row is not None:
        row.columns, row.columns_at = columns, datetime.now(timezone.utc)
        db.commit()


def remove_connection(db: Session, member, conn: Connection) -> None:
    """Delete a connection and its credentials; its datasets stay as they are. The caller commits."""
    for ds in db.scalars(select(Dataset).where(Dataset.connection_id == conn.id)).all():
        ds.connection_id, ds.refresh = None, "manual"
    _forget(conn)
    for model in (ConnectionTable, ConnectionSchema):  # the foreign keys cascade too; this covers SQLite
        for row in db.scalars(select(model).where(model.connection_id == conn.id)).all():
            db.delete(row)
    record_action(db, member, "connection.delete", "connection", conn.id)
    db.delete(conn)


@router.delete("/{connection_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_connection(connection_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Its datasets stay as snapshots of the last sync (they stop refreshing)."""
    require_sources(member)
    remove_connection(db, member, _owned(db, member, connection_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{connection_id}/tables", response_model=list[TableOut], dependencies=[Depends(connector_slot)])
def connection_tables(connection_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    _, spec = _spec(db, member, connection_id)
    try:
        return [TableOut(**t.as_dict()) for t in list_tables(spec)]
    except ConnectorError as e:
        raise _fail(e) from e


def _cell(v):
    if isinstance(v, Decimal):
        v = float(v)
    if v is None or (isinstance(v, float) and not math.isfinite(v)):  # NaN and Infinity aren't valid JSON
        return None
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, (bytes, bytearray, memoryview)):
        return "(binary)"
    if isinstance(v, (int, float, str, bool)):
        return v
    return str(v)


@router.get("/{connection_id}/preview", response_model=TablePreviewOut, dependencies=[Depends(connector_slot)])
def connection_preview(
    connection_id: str, table: str = Query(min_length=1, max_length=255),
    member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db),
):
    require_editor(member)
    _, spec = _spec(db, member, connection_id)
    try:
        frame = preview(spec, table)
    except ConnectorError as e:
        raise _fail(e) from e
    return TablePreviewOut(columns=[str(c) for c in frame.columns], rows=[[_cell(v) for v in row] for row in frame.itertuples(index=False)])


@router.post("/{connection_id}/datasets", response_model=SyncCreatedOut, status_code=status.HTTP_201_CREATED, dependencies=[Depends(connector_slot)])
def create_synced_datasets(
    connection_id: str, body: SyncDatasetsIn, background: BackgroundTasks,
    member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db),
):
    """One dataset per table (or one for the query). Each is checked now with a read of no rows; the ones that
    fail are reported, not created. The data itself is copied in the background."""
    require_editor(member)
    conn, spec = _spec(db, member, connection_id)
    if body.query:
        try:
            validate_query(body.query, conn.kind)
        except ConnectorError as e:
            raise _fail(e) from e
        sources = [(body.name or "Query", None, body.query)]
    else:
        sources = [(t.split(".")[-1].replace("_", " ").strip().capitalize() or t, t, None) for t in dict.fromkeys(body.tables)]
    check_quota(db, member.workspace_id, new_datasets=len(sources))
    db.commit()  # nothing stays open on our database while we wait on theirs

    readable, errors = [], {}
    for base, table, query in sources:
        try:
            source_columns(spec, table=table, query=query)
        except ConnectorError as e:
            errors[table or base] = str(e)
        else:
            readable.append((base, table, query))
    if not readable and errors:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, next(iter(errors.values())))

    created: list[Dataset] = []
    for base, table, query in readable:
        ds = Dataset(
            workspace_id=member.workspace_id, created_by=member.user_id,
            name=_unique_name(db, member.workspace_id, base[:190]),
            source_filename=(table or f"{conn.name} query")[:255], source_kind=conn.kind, sheet=None,
            row_count=0, columns=[], file_size=0,
            connection_id=conn.id, source_table=table, source_query=query, refresh=body.refresh,
        )
        db.add(ds)
        db.flush()
        record_action(db, member, "dataset.create", "dataset", ds.id, {"source": conn.kind, "connection": conn.id})
        db.commit()
        created.append(ds)
    result = SyncCreatedOut(datasets=created, errors=errors)  # read before the copies start changing them
    for ds in created:
        queue_sync(db, ds, background, first=True)
    return result


def _catalog(db: Session, conn: Connection) -> CatalogOut:
    schemas = db.scalars(select(ConnectionSchema).where(ConnectionSchema.connection_id == conn.id).order_by(ConnectionSchema.name)).all()
    tables = db.scalars(
        select(ConnectionTable).where(ConnectionTable.connection_id == conn.id).order_by(ConnectionTable.schema_name, ConnectionTable.name)
    ).all()
    discovered = max((s.discovered_at for s in schemas), default=None)
    return CatalogOut(
        connection_id=conn.id,
        discovered_at=discovered,
        schemas=[CatalogSchemaOut(name=s.name, table_count=s.table_count, view_count=s.view_count) for s in schemas],
        tables=[
            CatalogTableOut(
                key=t.key, schema_name=t.schema_name, name=t.name, kind=t.kind, rows=t.row_estimate,
                columns=t.columns, columns_at=t.columns_at,
            )
            for t in tables
        ],
    )


@router.get("/{connection_id}/catalog", response_model=CatalogOut)
def connection_catalog(connection_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """What the last discovery found, without contacting the database."""
    require_editor(member)
    return _catalog(db, _owned(db, member, connection_id))


@router.post("/{connection_id}/discover", response_model=CatalogOut, dependencies=[Depends(connector_slot)])
def discover_connection(connection_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Read the database's schemas, tables and views now and record them. Columns already looked at are
    kept for tables that are still there; tables that are gone are removed."""
    require_editor(member)
    conn, spec = _spec(db, member, connection_id)
    try:
        with DatabaseSource(spec) as src:
            schema_names = src.discover_schemas()
            found = src.discover_tables()
    except ConnectorError as e:
        raise _fail(e) from e
    if len(found) > MAX_CATALOG_TABLES:
        found = found[:MAX_CATALOG_TABLES]
    conn = _owned(db, member, connection_id)
    now = datetime.now(timezone.utc)

    existing = {(t.schema_name, t.name): t for t in db.scalars(select(ConnectionTable).where(ConnectionTable.connection_id == conn.id))}
    seen = set()
    counts: dict[str, list[int]] = {n: [0, 0] for n in schema_names}
    for t in found:
        key = (t.schema or "", t.name)
        seen.add(key)
        counts.setdefault(key[0], [0, 0])[0 if t.kind == "table" else 1] += 1
        row = existing.get(key)
        if row is None:
            db.add(ConnectionTable(
                workspace_id=conn.workspace_id, connection_id=conn.id, schema_name=key[0], name=t.name,
                kind=t.kind, row_estimate=t.rows, discovered_at=now,
            ))
        else:
            if row.kind != t.kind:
                row.columns, row.columns_at = None, None  # a table became a view (or back): look again
            row.kind, row.row_estimate, row.discovered_at = t.kind, t.rows, now
    for key, row in existing.items():
        if key not in seen:
            db.delete(row)

    old_schemas = {s.name: s for s in db.scalars(select(ConnectionSchema).where(ConnectionSchema.connection_id == conn.id))}
    for name, (n_tables, n_views) in counts.items():
        row = old_schemas.pop(name, None)
        if row is None:
            db.add(ConnectionSchema(
                workspace_id=conn.workspace_id, connection_id=conn.id, name=name,
                table_count=n_tables, view_count=n_views, discovered_at=now,
            ))
        else:
            row.table_count, row.view_count, row.discovered_at = n_tables, n_views, now
    for row in old_schemas.values():
        db.delete(row)
    conn.status, conn.last_error, conn.last_checked_at = "ok", None, now
    record_action(db, member, "connection.discover", "connection", conn.id, {"tables": len(found)})
    db.commit()
    return _catalog(db, conn)
