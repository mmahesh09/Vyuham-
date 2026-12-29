"""Workspace secrets: LLM provider keys, MLflow tokens, catalog credentials.

Values are encrypted with app/crypto.py (the same keys as connection passwords) and only `reveal` decrypts them,
for server-side callers that are about to use the value. Nothing here returns a value to the API: `describe` gives
the name, kind, last four characters and dates. Every write and delete goes into the audit log without the value.
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import crypto
from app.audit import record_action
from app.models import Secret, WorkspaceMember

KINDS = ("llm_provider", "mlflow", "kubeflow", "catalog", "storage", "connector", "hub")


def _find(db: Session, workspace_id: str, kind: str, name: str) -> Secret | None:
    return db.scalar(select(Secret).where(Secret.workspace_id == workspace_id, Secret.kind == kind, Secret.name == name))


def put(db: Session, member: WorkspaceMember, kind: str, name: str, value: str) -> Secret:
    """Save or rotate a secret in the member's workspace. The caller checks permission and commits."""
    workspace_id = member.workspace_id
    if kind not in KINDS:
        raise ValueError(f"Unknown secret kind: {kind}")
    if not value:
        raise ValueError("A secret can't be empty.")
    now = datetime.now(UTC)
    row = _find(db, workspace_id, kind, name)
    action = "secret.rotate" if row else "secret.create"
    if row is None:
        row = Secret(workspace_id=workspace_id, kind=kind, name=name, created_by=member.user_id, created_at=now)
        db.add(row)
    row.value_enc = crypto.encrypt(value)
    row.last4 = value[-4:] if len(value) >= 8 else ""
    row.rotated_at = now
    db.flush()
    record_action(db, member, action, "secret", row.id, {"kind": kind, "name": name})
    return row


def reveal(db: Session, workspace_id: str, kind: str, name: str) -> str | None:
    """The plain value, for server-side use only. Never send it to a client or a log."""
    row = _find(db, workspace_id, kind, name)
    return crypto.decrypt(row.value_enc) if row else None


def describe(row: Secret) -> dict:
    return {"id": row.id, "kind": row.kind, "name": row.name, "last4": row.last4,
            "created_at": row.created_at, "rotated_at": row.rotated_at}


def delete(db: Session, member: WorkspaceMember, kind: str, name: str) -> bool:
    row = _find(db, member.workspace_id, kind, name)
    if row is None:
        return False
    db.delete(row)
    record_action(db, member, "secret.delete", "secret", row.id, {"kind": kind, "name": name})
    return True
