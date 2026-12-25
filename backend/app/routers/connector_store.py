"""The connector store: what Vyuham can connect to, and each workspace's requests for what it can't yet."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.connectors import catalog
from app.db import get_db
from app.models import ConnectorRequest, WorkspaceMember
from app.schemas import UtcDatetime
from app.security import current_membership, require_staff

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
