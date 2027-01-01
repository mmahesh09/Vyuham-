"""The connector store: what Vyuham can connect to, and each workspace's requests for what it can't yet. Also the
statuses behind the website's integration grid, which are public to read and set by staff."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.connectors import catalog, integrations
from app.db import get_db
from app.models import ConnectorRequest, IntegrationStatusChange, WorkspaceMember
from app.schemas import UtcDatetime
from app.security import AuthUser, current_membership, require_staff

router = APIRouter(prefix="/connectors", tags=["connectors"])
admin = APIRouter(prefix="/support/admin/connectors", tags=["connectors"], dependencies=[Depends(require_staff)])


class ConnectorOut(catalog.Entry):
    requested: bool  # by anyone in this workspace


class StoreOut(BaseModel):
    categories: list[catalog.Category]
    connectors: list[ConnectorOut]


class RequestCountOut(BaseModel):
    id: str
    name: str
    status: catalog.Status
    workspaces: int
    last_requested_at: UtcDatetime | None


class IntegrationOut(BaseModel):
    integration_id: str
    name: str
    category: str
    status: integrations.Status  # what the website shows
    evidence: integrations.Status  # what the code can prove
    note: str | None  # staff's reason, while their status is the one shown
    changed_at: UtcDatetime | None


class IntegrationPatch(BaseModel):
    status: integrations.Status | None  # null goes back to the evidence
    note: str = Field(min_length=3, max_length=500)

    @field_validator("note", mode="before")
    @classmethod
    def _strip(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v


@router.get("/status", response_model=dict[str, integrations.Status])
def integration_statuses(db: Session = Depends(get_db)):
    """Public, no sign-in: the status of every integration on the website's grid, by id. Nothing else about it."""
    changes = integrations.latest_changes(db)
    return {i: integrations.effective(e, changes.get(i)) for i, e in integrations.ENTRIES.items()}


@router.get("", response_model=StoreOut)
def store(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    asked = set(db.scalars(select(ConnectorRequest.connector_id).where(ConnectorRequest.workspace_id == member.workspace_id)))
    return {
        "categories": catalog.CATEGORIES,
        "connectors": [{**e.model_dump(), "requested": e.id in asked} for e in catalog.ENTRIES.values()],
    }


def _requestable(connector_id: str) -> catalog.Entry:
    entry = catalog.ENTRIES.get(connector_id)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Connector not found")
    return entry


@router.put("/{connector_id}/request", status_code=status.HTTP_204_NO_CONTENT)
def request_connector(connector_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Ask for a connector. Once per workspace: asking again changes nothing."""
    entry = _requestable(connector_id)
    if entry.connectable:
        raise HTTPException(status.HTTP_409_CONFLICT, f"You can already connect {entry.name}.")
    mine = select(ConnectorRequest.id).where(ConnectorRequest.workspace_id == member.workspace_id, ConnectorRequest.connector_id == entry.id)
    if db.scalar(mine) is None:
        db.add(ConnectorRequest(workspace_id=member.workspace_id, connector_id=entry.id, requested_by=member.user_id))
        try:
            db.commit()
        except IntegrityError:  # a teammate asked at the same moment
            db.rollback()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{connector_id}/request", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_request(connector_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _requestable(connector_id)
    db.execute(delete(ConnectorRequest).where(
        ConnectorRequest.workspace_id == member.workspace_id, ConnectorRequest.connector_id == connector_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin.get("", response_model=list[RequestCountOut])
def request_counts(db: Session = Depends(get_db)):
    """How many workspaces asked for each connector, most wanted first. Counts only: not who asked."""
    counts = {r[0]: r[1:] for r in db.execute(
        select(ConnectorRequest.connector_id, func.count(), func.max(ConnectorRequest.created_at)).group_by(ConnectorRequest.connector_id))}
    rows = [
        {"id": e.id, "name": e.name, "status": e.status, "workspaces": counts.get(e.id, (0, None))[0], "last_requested_at": counts.get(e.id, (0, None))[1]}
        for e in catalog.ENTRIES.values() if not e.connectable or e.id in counts
    ]
    return sorted(rows, key=lambda r: (-r["workspaces"], r["name"]))


def _integration(entry: integrations.Integration, change: IntegrationStatusChange | None) -> dict:
    set_by_hand = change is not None and change.status is not None
    return {
        "integration_id": entry.integration_id, "name": entry.name, "category": entry.category,
        "status": integrations.effective(entry, change), "evidence": integrations.evidence(entry),
        "note": change.note if set_by_hand else None, "changed_at": change.created_at if set_by_hand else None,
    }


@admin.get("/integrations", response_model=list[IntegrationOut])
def staff_integrations(db: Session = Depends(get_db)):
    changes = integrations.latest_changes(db)
    return [_integration(e, changes.get(i)) for i, e in integrations.ENTRIES.items()]


@admin.put("/integrations/{integration_id}", response_model=IntegrationOut)
def set_integration_status(integration_id: str, body: IntegrationPatch, user: AuthUser = Depends(require_staff), db: Session = Depends(get_db)):
    """Set what the website shows, with a reason. `integrated` needs the evidence, whoever asks."""
    entry = integrations.ENTRIES.get(integration_id)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Integration not found")
    proven = integrations.evidence(entry)
    if body.status == "integrated" and proven != "integrated":
        raise HTTPException(status.HTTP_409_CONFLICT, (
            f"{entry.name} can't be shown as integrated yet. People must be able to connect it, and its test must pass on a real server."))
    change = IntegrationStatusChange(integration_id=integration_id, status=None if body.status == proven else body.status,
                                     note=body.note, changed_by=user.id)
    db.add(change)
    db.commit()
    return _integration(entry, change)
