"""Who changed what, and what ran. Metadata only: never SQL text, values, passwords or tokens."""

from __future__ import annotations

import logging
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


def fingerprint(sql: str) -> str:
    """A short hash of the query's shape (literals and spacing normalised), to spot repeats without keeping the text."""
    import hashlib
    import re

    shape = re.sub(r"'(?:[^']|'')*'", "?", sql.lower())
    shape = re.sub(r"\b\d+(\.\d+)?\b", "?", shape)
    shape = re.sub(r"\s+", " ", shape).strip().rstrip(";")
    return hashlib.sha256(shape.encode()).hexdigest()[:16]


def log_query(
    db: Session, workspace_id: str, user_id: str | None, kind: str, started: float, status: str = "ok", rows: int | None = None,
    *, sql: str | None = None, datasets: list | None = None, ref_kind: str | None = None, ref_id: str | None = None,
    duration_ms: int | None = None,
) -> None:
    """Record one analytics run. Monitoring must never break the request it describes.

    With `sql` and `datasets`, the run also records a fingerprint of the SQL, which datasets it read (the
    data-access log) and their Parquet size (an upper bound on the data scanned).
    """
    from app.engines.router import answered as engine_answered

    answered = engine_answered()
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
            ref_kind=ref_kind, ref_id=ref_id,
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
