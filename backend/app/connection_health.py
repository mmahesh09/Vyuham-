"""Whether a saved connection still works: checked by hand, by every sync, and once a day when nothing else has.

The first failure after a success tells the workspace's owners and admins, once. The reason shown is the
connector's own message, which never holds credentials (app/connectors/base.py).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.connectors.base import ConnectorError, ConnSpec, spec_for
from app.connectors.introspect import check_access, list_tables
from app.crypto import SecretError
from app.models import Connection, Notification, WorkspaceMember

log = logging.getLogger("app.connection_health")

CHECK_EVERY = timedelta(days=1)
CHECKS_PER_PASS = 3


def mark_failing(db: Session, conn: Connection, message: str, at: datetime, notify: bool = True) -> None:
    """Record why it failed. The caller commits."""
    started_failing = conn.status != "error"
    conn.status, conn.last_error, conn.last_checked_at = "error", message[:500], at
    if not (started_failing and notify):
        return
    admins = db.scalars(select(WorkspaceMember.user_id).where(
        WorkspaceMember.workspace_id == conn.workspace_id, WorkspaceMember.role.in_(("owner", "admin")))).all()
    for user_id in admins:
        db.add(Notification(workspace_id=conn.workspace_id, user_id=user_id, kind="alert", link="/connections",
                            title=f"“{conn.name}” stopped connecting"[:300],
                            body=f"{message[:400]} Data that refreshes from it stays as it was until this is fixed."))


def check_spec(db: Session, conn: Connection, spec: ConnSpec, notify: bool) -> str | None:
    """Try the details now and record the result. Returns why it failed, or None."""
    conn_id, error, access = conn.id, None, None
    db.commit()  # don't hold a connection to our own database while waiting on theirs
    try:
        list_tables(spec)
        access = check_access(spec)
    except ConnectorError as e:
        error = str(e)[:500]
    conn = db.get(Connection, conn_id, populate_existing=True)
    if conn is None:  # deleted meanwhile
        return None
    at = datetime.now(timezone.utc)
    if error:
        mark_failing(db, conn, error, at, notify)
    else:
        conn.status, conn.last_error, conn.last_checked_at = "ok", None, at
        conn.can_write, conn.on_replica = access.can_write, access.on_replica
    db.commit()
    return error


def check_saved(db: Session, conn: Connection, notify: bool) -> str | None:
    """The same with the saved credentials; credentials that can't be read count as a failure."""
    try:
        spec = spec_for(conn)
    except (ConnectorError, SecretError) as e:
        mark_failing(db, conn, str(e), datetime.now(timezone.utc), notify)
        db.commit()
        return str(e)[:500]
    return check_spec(db, conn, spec, notify)
