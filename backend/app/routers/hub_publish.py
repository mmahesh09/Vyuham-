"""The Hub's developer area (check and submit manifests) and Vyuham's staff area (review, block, watch failures)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record_action, record_org_action
from app.db import get_db
from app.hub import publish, registry
from app.hub.manifest import Link, Slug
from app.models import ConnectorRequest, Plugin, PluginInstallation, PluginJob, PluginPublisher, PluginVersion, PythonBuild, WorkspaceMember
from app.permissions import Perm, has, require
from app.routers.hub import _viewer
from app.schemas import UtcDatetime
from app.security import AuthUser, require_staff

router = APIRouter(prefix="/hub/v1", tags=["hub"])
admin = APIRouter(prefix="/support/admin/hub", tags=["hub"], dependencies=[Depends(require_staff)])


class ManifestIn(BaseModel):
    manifest: dict[str, Any] = Field(max_length=60)


class ProblemOut(BaseModel):
    where: str
    message: str


class CheckOut(BaseModel):
    valid: bool
    errors: list[ProblemOut]
    advice: list[str]


class PublisherIn(BaseModel):
    slug: Slug
    name: str = Field(min_length=2, max_length=120)
    website: Link | None = None


class SubmissionOut(BaseModel):
    id: str
    slug: str
    name: str
    version: str
    state: str
    note: str | None
    created_at: UtcDatetime
    published_at: UtcDatetime | None


class PublisherOut(BaseModel):
    slug: str
    name: str
    website: str | None
    approved: bool
    suspended: bool
    submissions: list[SubmissionOut]


class DeveloperOut(BaseModel):
    can_manage: bool
    publisher: PublisherOut | None
    template: dict[str, Any]


class DeprecateIn(BaseModel):
    slug: Slug
    version: str = Field(max_length=32)


def _submission(db: Session, v: PluginVersion) -> dict:
    p = db.get(Plugin, v.plugin_id)
    return {"id": v.id, "slug": p.slug, "name": v.manifest.get("name", p.name), "version": v.version, "state": v.state, "note": v.review_note,
            "created_at": v.created_at, "published_at": v.published_at}


def _publisher(db: Session, p: PluginPublisher) -> dict:
    return {"slug": p.slug, "name": p.name, "website": p.website, "approved": p.approved_at is not None, "suspended": p.suspended_at is not None,
            "submissions": [_submission(db, v) for v in publish.submissions(db, p)]}


def _developer(member: WorkspaceMember = Depends(_viewer)) -> WorkspaceMember:
    require(member, Perm.HUB_MANAGE, "Only admins can publish for your organization.")
    if not member.organization_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "Finish setting up your organization first.")
    return member


@router.post("/manifests/validate", response_model=CheckOut)
def validate(body: ManifestIn, _: WorkspaceMember = Depends(_viewer)):
    """Check a plugin.json against the standard. Nothing is saved, and nothing it names is run."""
    m, errors, advice = publish.check(body.manifest)
    return {"valid": m is not None, "errors": errors, "advice": advice}


@router.get("/publisher", response_model=DeveloperOut)
def developer(member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    mine = publish.publisher_of(db, member.organization_id) if member.organization_id and has(member, Perm.HUB_MANAGE) else None
    return {"can_manage": has(member, Perm.HUB_MANAGE), "publisher": _publisher(db, mine) if mine else None, "template": publish.TEMPLATE}


@router.put("/publisher", response_model=PublisherOut)
def register(body: PublisherIn, member: WorkspaceMember = Depends(_developer), db: Session = Depends(get_db)):
    """Register your organization as a publisher, or change its details. Vyuham checks it before anything is published."""
    try:
        p = publish.register(db, member.organization_id, body.slug, body.name.strip(), body.website)
        record_action(db, member, "hub.publisher", "plugin_publisher", p.id, {"slug": p.slug})
        db.commit()
    except publish.PublishError as e:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from None
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Another publisher already uses that short name.") from None
    return _publisher(db, p)


def _mine(db: Session, member: WorkspaceMember) -> PluginPublisher:
    p = publish.publisher_of(db, member.organization_id)
    if p is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Register as a publisher first.")
    return p


@router.post("/publisher/versions", response_model=SubmissionOut, status_code=status.HTTP_201_CREATED)
def submit(body: ManifestIn, member: WorkspaceMember = Depends(_developer), db: Session = Depends(get_db)):
    """Submit a version for review."""
    p = _mine(db, member)
    try:
        v = publish.submit(db, p, member.user_id, body.manifest)
        record_action(db, member, "hub.submit", "plugin_version", v.id, {"version": v.version})
        db.commit()
    except publish.PublishError as e:
        db.rollback()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from None
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "That version was already submitted.") from None
    return _submission(db, v)


@router.post("/publisher/deprecate", response_model=PublisherOut)
def deprecate(body: DeprecateIn, member: WorkspaceMember = Depends(_developer), db: Session = Depends(get_db)):
    p = _mine(db, member)
    plugin = db.scalar(select(Plugin).where(Plugin.slug == body.slug, Plugin.publisher_id == p.id))
    if plugin is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Plugin not found")
    _refuse(db, lambda: publish.deprecate(db, plugin, body.version))
    record_action(db, member, "hub.deprecate", "plugin", plugin.id, {"version": body.version})
    db.commit()
    return _publisher(db, p)


def _refuse(db: Session, fn) -> None:
    try:
        fn()
    except publish.PublishError as e:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from None


# ---------- staff ----------


class StaffPublisherOut(BaseModel):
    id: str
    slug: str
    name: str
    website: str | None
    approved: bool
    suspended: bool
    created_at: UtcDatetime


class StaffSubmissionOut(SubmissionOut):
    publisher: str
    publisher_approved: bool
    manifest: dict[str, Any]
    advice: list[str]


class StaffPluginOut(BaseModel):
    slug: str
    name: str
    publisher: str
    builtin: bool
    status: str
    listed: bool
    version: str | None
    blocked: str | None
    installed: int  # workspaces
    failed: int
    requests: int


class FailureOut(BaseModel):
    """What went wrong, without saying in whose workspace or with which settings."""

    plugin: str
    action: str
    step: str | None
    error: str | None
    created_at: UtcDatetime


class StaffOut(BaseModel):
    submissions: list[StaffSubmissionOut]
    publishers: list[StaffPublisherOut]
    plugins: list[StaffPluginOut]
    failures: list[FailureOut]


class ReviewIn(BaseModel):
    approve: bool
    note: str = Field("", max_length=500)


class PublisherStateIn(BaseModel):
    approved: bool | None = None
    suspended: bool | None = None


class BlockIn(BaseModel):
    reason: str | None = Field(None, max_length=300)  # null: unblock


@admin.get("", response_model=StaffOut)
def staff_overview(db: Session = Depends(get_db)):
    registry.ensure_synced(db)
    waiting = db.scalars(select(PluginVersion).where(PluginVersion.state == "in_review").order_by(PluginVersion.created_at).limit(100)).all()
    subs = []
    for v in waiting:
        p = db.get(Plugin, v.plugin_id)
        subs.append({**_submission(db, v), "publisher": p.publisher.name, "publisher_approved": p.publisher.approved_at is not None, "manifest": v.manifest,
                     "advice": publish.check(v.manifest)[2]})
    counts = {}
    for plugin_id, state, n in db.execute(select(PluginInstallation.plugin_id, PluginInstallation.state, func.count()).group_by(PluginInstallation.plugin_id, PluginInstallation.state)):
        counts.setdefault(plugin_id, {})[state] = n
    asked = dict(db.execute(select(ConnectorRequest.connector_id, func.count(ConnectorRequest.workspace_id.distinct())).group_by(ConnectorRequest.connector_id)).all())
    plugins = [{
        "slug": p.slug, "name": p.name, "publisher": p.publisher.name, "builtin": p.builtin, "status": p.status, "listed": p.listed, "version": p.latest_version,
        "blocked": p.blocked_reason, "installed": sum(counts.get(p.id, {}).get(s, 0) for s in ("installed", "disabled", "upgrading")),
        "failed": counts.get(p.id, {}).get("failed", 0), "requests": asked.get(p.slug, 0),
    } for p in db.scalars(select(Plugin).order_by(func.lower(Plugin.name)))]
    names = {p.id: p.name for p in db.scalars(select(Plugin))}
    failures = [{
        "plugin": names.get(j.plugin_id, "?"), "action": j.action, "step": next((s["label"] for s in j.steps if s["status"] == "failed"), None),
        "error": j.error, "created_at": j.created_at,
    } for j in db.scalars(select(PluginJob).where(PluginJob.status == "failed").order_by(PluginJob.created_at.desc()).limit(50))]
    failures += [{"plugin": "Python environment", "action": "install", "step": None, "error": b.error, "created_at": b.created_at}
                 for b in db.scalars(select(PythonBuild).where(PythonBuild.status == "failed").order_by(PythonBuild.created_at.desc()).limit(20))]
    publishers = db.scalars(select(PluginPublisher).where(PluginPublisher.organization_id.is_not(None)).order_by(PluginPublisher.created_at.desc()).limit(200))
    return {
        "submissions": subs, "plugins": plugins, "failures": sorted(failures, key=lambda f: f["created_at"], reverse=True)[:50],
        "publishers": [{"id": p.id, "slug": p.slug, "name": p.name, "website": p.website, "approved": p.approved_at is not None,
                        "suspended": p.suspended_at is not None, "created_at": p.created_at} for p in publishers],
    }


@admin.post("/versions/{version_id}/review", response_model=SubmissionOut)
def staff_review(version_id: str, body: ReviewIn, staff: AuthUser = Depends(require_staff), db: Session = Depends(get_db)):
    v = db.get(PluginVersion, version_id)
    if v is None or db.get(Plugin, v.plugin_id).builtin:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")
    _refuse(db, lambda: publish.review(db, v, body.approve, body.note.strip()))
    org = db.get(Plugin, v.plugin_id).publisher.organization_id
    record_org_action(db, org, staff.id, "hub.review", "plugin_version", v.id, {"approved": body.approve, "version": v.version})
    db.commit()
    return _submission(db, v)


@admin.patch("/publishers/{publisher_id}", response_model=StaffPublisherOut)
def staff_publisher(publisher_id: str, body: PublisherStateIn, staff: AuthUser = Depends(require_staff), db: Session = Depends(get_db)):
    p = db.get(PluginPublisher, publisher_id)
    if p is None or p.organization_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Publisher not found")
    now = datetime.now(UTC)
    if body.approved is not None:
        p.approved_at = now if body.approved else None
    if body.suspended is not None:
        p.suspended_at = now if body.suspended else None
        for plugin in db.scalars(select(Plugin).where(Plugin.publisher_id == p.id)):  # its plugins leave the catalogue with it
            plugin.listed = plugin.latest_version is not None and not body.suspended
    record_org_action(db, p.organization_id, staff.id, "hub.publisher_review", "plugin_publisher", p.id, body.model_dump(exclude_none=True))
    db.commit()
    return {"id": p.id, "slug": p.slug, "name": p.name, "website": p.website, "approved": p.approved_at is not None, "suspended": p.suspended_at is not None, "created_at": p.created_at}


@admin.put("/plugins/{slug}/block", status_code=status.HTTP_204_NO_CONTENT)
def staff_block(slug: str, body: BlockIn, db: Session = Depends(get_db), staff: AuthUser = Depends(require_staff)):
    """Stop a plugin everywhere at once: nothing installs or runs it until it is unblocked. Its data is kept."""
    p = db.scalar(select(Plugin).where(Plugin.slug == slug))
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Plugin not found")
    p.blocked_reason = (body.reason or "").strip() or None
    if p.publisher.organization_id:
        record_org_action(db, p.publisher.organization_id, staff.id, "hub.block", "plugin", p.id, {"blocked": p.blocked_reason is not None})
    import logging

    logging.getLogger("app.hub").warning("plugin %s %s by staff %s", slug, "blocked" if p.blocked_reason else "unblocked", staff.id)
    db.commit()
