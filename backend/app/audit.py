"""Who changed what, and what ran. Metadata only: never SQL text, values, passwords or tokens."""

from __future__ import annotations

import logging
import sys
import time

from sqlalchemy.orm import Session

from app.models import AuditLog, QueryExecution, WorkspaceMember

log = logging.getLogger("app.audit")


def record_action(db: Session, member: WorkspaceMember, action: str, target_type: str, target_id: str | None = None, detail: dict | None = None) -> None:
    """Add an audit row to the current transaction, so the change and its record commit together."""
    org_id = getattr(member, "organization_id", None)
    db.add(AuditLog(
        organization_id=org_id, workspace_id=member.workspace_id, user_id=member.user_id, action=action,
        target_type=target_type, target_id=target_id, detail=detail or {},
    ))


def record_org_action(
    db: Session, organization_id: str, user_id: str | None, action: str, target_type: str,
    target_id: str | None = None, detail: dict | None = None, workspace_id: str | None = None,
) -> None:
    """An organization-level audit row (invitations, members, ownership, workspaces). Commits with the change."""
    db.add(AuditLog(
        organization_id=organization_id, workspace_id=workspace_id, user_id=user_id, action=action,
        target_type=target_type, target_id=target_id, detail=detail or {},
    ))


def record_staff_view(db: Session, staff_id: str, workspace_id: str, action: str, target_type: str, target_id: str) -> None:
    """That Vyuham staff opened a customer's record, in that workspace's own audit log. Once an hour per record, so a
    page that refreshes itself doesn't fill the log. Commits."""
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import select

    since = datetime.now(timezone.utc) - timedelta(hours=1)
    if db.scalar(select(AuditLog.id).where(AuditLog.workspace_id == workspace_id, AuditLog.user_id == staff_id, AuditLog.action == action,
                                           AuditLog.target_id == target_id, AuditLog.created_at >= since).limit(1)):
        return
    db.add(AuditLog(workspace_id=workspace_id, user_id=staff_id, action=action, target_type=target_type, target_id=target_id,
                    detail={"by": "Vyuham support"}))
    db.commit()


def fingerprint(sql: str) -> str:
    """A short hash of the query's shape (literals and spacing normalised), to spot repeats without keeping the text."""
    import hashlib
    import re

    shape = re.sub(r"'(?:[^']|'')*'", "?", sql.lower())
    shape = re.sub(r"\b\d+(\.\d+)?\b", "?", shape)
    shape = re.sub(r"\s+", " ", shape).strip().rstrip(";")
    return hashlib.sha256(shape.encode()).hexdigest()[:16]


def failure_kind(err: BaseException | None) -> str | None:
    """timeout | resource | definition | data | dependency | internal: a word, never the message, which can quote values."""
    if err is None:
        return None
    if getattr(err, "kind", None) == "timeout":
        return "timeout"
    if getattr(err, "status_code", 500) < 500:  # an HTTPException the person can act on
        return "definition"
    import duckdb

    from app.engines.base import QueryError
    from app.pipelines import error_category

    cause = err.__cause__ if isinstance(err, QueryError) and isinstance(err.__cause__, duckdb.Error) else err
    if isinstance(cause, duckdb.InterruptException):
        return "timeout"
    if isinstance(cause, QueryError) and "busy" in str(cause):
        return "resource"
    if type(cause).__module__.startswith("sqlglot"):
        return "definition"
    return error_category(cause)


def log_query(
    db: Session, workspace_id: str, user_id: str | None, kind: str, started: float, status: str = "ok", rows: int | None = None,
    *, sql: str | None = None, datasets: list | None = None, ref_kind: str | None = None, ref_id: str | None = None,
    duration_ms: int | None = None, error_category: str | None = None,
) -> None:
    """Record one analytics run. Monitoring must never break the request it describes.

    With `sql` and `datasets`, the run also records a fingerprint of the SQL, which datasets it read (the
    data-access log) and their Parquet size (an upper bound on the data scanned). A failed one records what
    kind of failure it was, taken from the exception being handled when the caller doesn't say.
    """
    from app.engines.router import answered as engine_answered

    answered = engine_answered()
    if status == "error" and error_category is None:
        error_category = failure_kind(sys.exc_info()[1])
    try:
        read = datasets or []
        if sql is not None and read:
            from app.materialize import referenced

            read = referenced(sql, read) or []
        db.add(QueryExecution(
            workspace_id=workspace_id, user_id=user_id, kind=kind, status=status, rows=rows,
            duration_ms=duration_ms if duration_ms is not None else int((time.perf_counter() - started) * 1000),
            fingerprint=fingerprint(sql) if sql else None,
            dataset_ids=[d.id for d in read] or None,
            scanned_bytes=sum(d.file_size or 0 for d in read) if read else None,
            ref_kind=ref_kind, ref_id=ref_id, error_category=error_category,
            engine=answered[0] if answered else None, fallback_from=answered[1] if answered else None,
        ))
        from app.analytics.semantic import METRIC_USES
        from app.models import MetricUse

        for ws, metric_id in db.info.pop(METRIC_USES, set()):
            db.add(MetricUse(workspace_id=ws, metric_id=metric_id, source=kind))
        db.commit()
    except Exception:
        db.rollback()
        log.exception("couldn't record a query execution")


def log_failed_start(db: Session, workspace_id: str, user_id: str | None, started: float) -> None:
    """Record a query that failed before it could run (kind "connect"). Saved in a session of its own, for the same
    workspace: the request is failing, and committing its session would keep whatever it had half done."""
    with Session(db.get_bind()) as own:
        own.info.update({k: db.info[k] for k in ("rls_workspace_id", "rls_bypass", "worker") if k in db.info})
        log_query(own, workspace_id, user_id, "connect", started, "error")
