"""Vyuham Hub: the plugin catalogue, and each workspace's requests for what isn't built yet.

Versioned on its own (/hub/v1) because plugin tooling will call it from outside the web app.
"""

from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from packaging.version import Version
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import get_db
from app import jobs, tenancy
from app.auth_tables import user_table
from app.hub import VYUHAM_VERSION, adapters, builtin, lifecycle, registry
from app.hub.lifecycle import Asked, LifecycleError
from app.hub.manifest import CAPABILITIES, CATEGORIES, SCOPES, Manifest, Scope, Stability
from app.hub.sdk import Done, Fetched, PluginError, Table, guarded
from app.models import (
    Connection, ConnectorRequest, Dataset, Plugin, PluginEvent, PluginInstallation, PluginJob, PluginVersion, RefreshHook, WorkspaceMember,
)
from app.permissions import Perm, has, require
from app.routers.connections import connector_slot, require_sources
from app.schemas import UtcDatetime
from app.security import current_membership

router = APIRouter(prefix="/hub/v1", tags=["hub"])


class CategoryOut(BaseModel):
    id: str
    label: str


class InstallOut(BaseModel):
    """What this workspace has: the installation's own state, and its connections when it is a database plugin."""

    state: str  # draft | awaiting_approval | installing | installed | failed | disabled | upgrading | uninstalling
    version: str
    health: str  # unknown | ok | failing
    update: str | None  # a newer version it can move to
    connections: int
    failing: int
    paused: int


class PluginOut(BaseModel):
    slug: str
    name: str
    description: str
    category: str
    more_categories: list[str]
    keywords: list[str]
    publisher: str
    builtin: bool
    blocked: str | None  # why Vyuham stopped it for everyone
    status: Stability
    version: str | None
    license: str | None
    compatible: bool | None  # with this Vyuham; null when there is nothing to install
    released: str | None  # the date of its first version
    documentation_url: str | None
    today: str | None
    requested: bool  # by anyone in this workspace
    kind: str | None  # a database plugin: the connector kind the connect dialog opens
    install: InstallOut | None


class MostRequestedOut(BaseModel):
    slug: str
    workspaces: int


class RecommendedOut(BaseModel):
    slug: str
    reason: str  # the fact about this workspace that it follows from


class CatalogOut(BaseModel):
    vyuham_version: str
    can_manage: bool
    categories: list[CategoryOut]
    plugins: list[PluginOut]
    most_requested: list[MostRequestedOut]
    recommended: list[RecommendedOut]


class PermissionOut(Scope):
    scope: str
    reason: str
    optional: bool


class CapabilityOut(BaseModel):
    id: str
    label: str
    supported: bool


class PluginDetailOut(PluginOut):
    manifest: Manifest | None
    permissions: list[PermissionOut]
    capabilities: list[CapabilityOut]


def _viewer(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)) -> WorkspaceMember:
    require(member, Perm.HUB_VIEW)
    registry.ensure_synced(db)
    return member


def _update(p: Plugin, inst: PluginInstallation) -> str | None:
    newest = p.latest_version
    if inst.state != "installed" or not newest or p.blocked_reason or newest not in adapters.versions(p.slug):
        return None
    return newest if Version(newest) > Version(inst.version) else None


def _installs(db: Session, workspace_id: str) -> dict[str, InstallOut]:
    """By plugin slug."""
    lifecycle.adopt(db, workspace_id)
    rows = db.execute(
        select(
            Connection.kind, func.count(),
            func.count().filter(Connection.status == "error", Connection.disabled_at.is_(None)),
            func.count().filter(Connection.disabled_at.is_not(None)),
        ).where(Connection.workspace_id == workspace_id).group_by(Connection.kind)
    )
    conns = {kind: (n, failing, paused) for kind, n, failing, paused in rows}
    out = {}
    for i in db.scalars(select(PluginInstallation).where(PluginInstallation.workspace_id == workspace_id)):
        n, failing, paused = conns.get(builtin.database_kind(i.plugin.slug), (0, 0, 0))
        out[i.plugin.slug] = InstallOut(
            state=i.state, version=i.version, health="failing" if failing else i.health, update=_update(i.plugin, i),
            connections=n, failing=failing, paused=paused)
    return out


_wanted: dict[Any, tuple[float, list[dict]]] = {}


def _most_requested(db: Session) -> list[dict]:
    """How many workspaces asked for each planned plugin. Counts only, from two workspaces up, worked out every ten
    minutes; it reads across workspaces, so it uses its own session and no names leave it."""
    bind = db.get_bind()
    key = getattr(bind, "engine", bind)
    hit = _wanted.get(key)
    if hit and time.monotonic() - hit[0] < 600:
        return hit[1]
    with Session(bind) as own:
        tenancy.bypass(own)
        n = func.count(ConnectorRequest.workspace_id.distinct())
        rows = own.execute(select(ConnectorRequest.connector_id, n).group_by(ConnectorRequest.connector_id).having(n >= 2).order_by(n.desc(), ConnectorRequest.connector_id).limit(8)).all()
    out = [{"slug": slug, "workspaces": count} for slug, count in rows if slug in builtin.planned()]
    _wanted[key] = (time.monotonic(), out)
    return out


def _recommended(db: Session, workspace_id: str, installs: dict[str, InstallOut]) -> list[dict]:
    """A few plain rules about this workspace, each shown with its reason."""
    out = []
    if not any(builtin.database_kind(slug) for slug in installs):
        out.append({"slug": "postgresql", "reason": "No database is connected to this workspace yet."})
    uploads = db.scalar(select(func.count(Dataset.id)).where(
        Dataset.workspace_id == workspace_id, Dataset.source_kind.in_(("csv", "xlsx", "json", "jsonl", "ndjson", "parquet")), Dataset.origin.is_(None)))
    if uploads and uploads >= 3:
        out.append({"slug": "aws-s3", "reason": f"{uploads} datasets here came from uploaded files."})
    if db.scalar(select(RefreshHook.id).where(RefreshHook.workspace_id == workspace_id).limit(1)):
        out.append({"slug": "airflow", "reason": "Something outside Vyuham already refreshes your data through a hook."})
    return [r for r in out if r["slug"] not in installs]


def _manifests(db: Session, plugins: list[Plugin]) -> dict[str, Manifest]:
    """The latest published manifest of each plugin that has one, by plugin id."""
    latest = {p.id: p.latest_version for p in plugins if p.latest_version}
    rows = db.scalars(select(PluginVersion).where(PluginVersion.plugin_id.in_(latest), PluginVersion.state == "published"))
    return {r.plugin_id: Manifest.model_validate(r.manifest) for r in rows if r.version == latest[r.plugin_id]}


def _out(p: Plugin, m: Manifest | None, requested: set[str], installs: dict[str, InstallOut]) -> dict:
    kind = builtin.database_kind(p.slug) if p.builtin else None
    return {
        "slug": p.slug, "name": p.name, "description": p.description, "category": p.category,
        "more_categories": p.more_categories, "keywords": m.keywords if m else [], "publisher": p.publisher.name,
        "builtin": p.builtin, "blocked": p.blocked_reason, "status": p.status, "version": m.version if m else None, "license": m.license if m else None,
        "compatible": m.works_with(VYUHAM_VERSION) if m else None,
        "released": min(c.date for c in m.changelog).isoformat() if m else None,
        "documentation_url": p.documentation_url, "today": p.today, "requested": p.slug in requested,
        "kind": kind, "install": installs.get(p.slug),
    }


def _requested(db: Session, workspace_id: str) -> set[str]:
    return set(db.scalars(select(ConnectorRequest.connector_id).where(ConnectorRequest.workspace_id == workspace_id)))


def _plugin(db: Session, slug: str) -> Plugin:
    plugin = db.scalar(select(Plugin).where(Plugin.slug == slug, Plugin.listed.is_(True)))
    if plugin is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Plugin not found")
    return plugin


@router.get("/plugins", response_model=CatalogOut)
def catalog(member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    """Every listed plugin, with what this workspace has and has asked for."""
    plugins = list(db.scalars(select(Plugin).where(Plugin.listed.is_(True)).order_by(func.lower(Plugin.name))))
    manifests = _manifests(db, plugins)
    requested, installs = _requested(db, member.workspace_id), _installs(db, member.workspace_id)
    return {
        "vyuham_version": VYUHAM_VERSION,
        "can_manage": has(member, Perm.HUB_MANAGE),
        "most_requested": _most_requested(db),
        "recommended": _recommended(db, member.workspace_id, installs),
        "categories": [{"id": k, "label": v} for k, v in CATEGORIES.items()],
        "plugins": [_out(p, manifests.get(p.id), requested, installs) for p in plugins],
    }


@router.get("/plugins/{slug}", response_model=PluginDetailOut)
def plugin_detail(slug: str, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    p = _plugin(db, slug)
    m = _manifests(db, [p]).get(p.id)
    return {
        **_out(p, m, _requested(db, member.workspace_id), _installs(db, member.workspace_id)),
        "manifest": m,
        "permissions": [{**SCOPES[r.scope].model_dump(), "scope": r.scope, "reason": r.reason, "optional": r.optional} for r in m.permissions] if m else [],
        "capabilities": [{"id": k, "label": CAPABILITIES[k], "supported": on} for k, on in m.capabilities.items()] if m else [],
    }


@router.put("/plugins/{slug}/request", status_code=status.HTTP_204_NO_CONTENT)
def request_plugin(slug: str, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    """Ask for a planned plugin. Once per workspace: asking again changes nothing."""
    p = _plugin(db, slug)
    if p.status != "planned":
        raise HTTPException(status.HTTP_409_CONFLICT, f"You can already use {p.name}.")
    if slug not in _requested(db, member.workspace_id):
        db.add(ConnectorRequest(workspace_id=member.workspace_id, connector_id=slug, requested_by=member.user_id))
        try:
            db.commit()
        except IntegrityError:  # a teammate asked at the same moment
            db.rollback()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/plugins/{slug}/request", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_request(slug: str, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    p = _plugin(db, slug)
    db.execute(delete(ConnectorRequest).where(
        ConnectorRequest.workspace_id == member.workspace_id, ConnectorRequest.connector_id == p.slug))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/manifest-schema")
def manifest_schema(_: WorkspaceMember = Depends(_viewer)) -> dict:
    """The plugin.json standard as JSON Schema."""
    return Manifest.model_json_schema()


# ---------- installations ----------


class StepOut(BaseModel):
    id: str
    label: str
    status: str  # waiting | running | done | failed
    detail: str | None


class JobOut(BaseModel):
    id: str
    action: str
    status: str
    steps: list[StepOut]
    error: str | None
    created_at: UtcDatetime
    finished_at: UtcDatetime | None


class GrantOut(Scope):
    scope: str
    reason: str
    optional: bool
    requested: bool
    approved: bool
    approved_by: str | None
    approved_at: UtcDatetime | None


class SecretOut(BaseModel):
    """Which secrets are saved. Their values never leave the server."""

    field: str
    last4: str
    changed_at: UtcDatetime | None


class EventOut(BaseModel):
    kind: str
    message: str
    by: str | None
    created_at: UtcDatetime


class ActionOut(BaseModel):
    name: str
    label: str
    scope: str
    allowed: bool
    opens: bool  # a place to start browsing from: it needs nothing chosen first


class InstallationOut(BaseModel):
    slug: str
    name: str
    category: str
    kind: str | None
    state: str
    version: str
    update: str | None
    new_scopes: list[str]  # what that update would need approved
    rollback_to: str | None
    error: str | None
    blocked: str | None
    health: str
    health_detail: str | None
    health_checked_at: UtcDatetime | None
    requested_by: str | None
    created_at: UtcDatetime
    connections: int
    job: JobOut | None


class InstallationDetailOut(InstallationOut):
    can_manage: bool
    config: dict[str, Any]
    secrets: list[SecretOut]
    permissions: list[GrantOut]
    actions: list[ActionOut]
    home: str | None
    events: list[EventOut]


class InstallIn(BaseModel):
    config: dict[str, Any] = Field(default_factory=dict, max_length=30)
    secrets: dict[str, str] = Field(default_factory=dict, max_length=30, repr=False)
    scopes: list[str] = Field(max_length=20)
    approved: bool = False  # someone who may approve has read the list and agreed


class ScopesIn(BaseModel):
    scopes: list[str] = Field(default_factory=list, max_length=20)


class RejectIn(BaseModel):
    reason: str = Field("", max_length=300)


class ConfigureIn(BaseModel):
    config: dict[str, Any] = Field(max_length=30)
    secrets: dict[str, str] = Field(default_factory=dict, max_length=30, repr=False)


class RunIn(BaseModel):
    action: str = Field(max_length=40)
    params: dict[str, Any] = Field(default_factory=dict, max_length=20)


class RunOut(BaseModel):
    table: Table | None = None
    message: str | None = None


class UninstallPreviewOut(BaseModel):
    datasets: int
    refreshing: int
    connections: list[str]
    credentials: int
    needed_by: list[str]


class ImportedOut(BaseModel):
    dataset_id: str
    name: str
    rows: int
    truncated: bool


def _refused(e: Exception) -> HTTPException:
    if isinstance(e, LifecycleError):
        return HTTPException(e.status, {"message": str(e), **e.extra} if e.extra else str(e))
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e))


def _installation(db: Session, member: WorkspaceMember, slug: str) -> PluginInstallation:
    inst = lifecycle.find(db, member.workspace_id, _plugin(db, slug))
    if inst is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This plugin isn't installed here.")
    return inst


def _manager(member: WorkspaceMember = Depends(_viewer)) -> WorkspaceMember:
    require(member, Perm.HUB_MANAGE, "Only admins can manage plugins.")
    return member


def _names(db: Session, ids: set[str | None]) -> dict[str, str]:
    ids.discard(None)
    return dict(db.execute(select(user_table.c.id, user_table.c.name).where(user_table.c.id.in_(ids))).all()) if ids else {}


def _job(db: Session, inst: PluginInstallation) -> PluginJob | None:
    return db.scalar(select(PluginJob).where(PluginJob.installation_id == inst.id).order_by(PluginJob.created_at.desc()).limit(1))


def _summary(db: Session, inst: PluginInstallation, connections: int) -> dict:
    p, update = inst.plugin, _update(inst.plugin, inst)
    new = []
    if update:
        have = lifecycle.granted(db, inst)
        new = [r.scope for r in lifecycle.manifest_of(db, p, update).permissions if not r.optional and r.scope not in have]
    back = inst.previous_version if inst.previous_version in adapters.versions(p.slug) and inst.state == "installed" else None
    job = _job(db, inst)
    return {
        "slug": p.slug, "name": p.name, "category": p.category, "kind": builtin.database_kind(p.slug), "state": inst.state, "version": inst.version,
        "update": update, "new_scopes": new, "rollback_to": back, "error": inst.error, "blocked": p.blocked_reason, "health": inst.health,
        "health_detail": inst.health_detail, "health_checked_at": inst.health_checked_at,
        "requested_by": _names(db, {inst.created_by}).get(inst.created_by), "created_at": inst.created_at, "connections": connections,
        "job": JobOut.model_validate(job, from_attributes=True) if job else None,
    }


def _detail(db: Session, member: WorkspaceMember, slug: str) -> dict:
    inst = _installation(db, member, slug)
    m = lifecycle.manifest_of(db, inst.plugin, inst.version)
    rows = {r.scope: r for r in lifecycle.permissions(db, inst)}
    events = list(db.scalars(select(PluginEvent).where(
        PluginEvent.workspace_id == member.workspace_id, PluginEvent.plugin_id == inst.plugin_id).order_by(PluginEvent.created_at.desc()).limit(50)))
    names = _names(db, {e.user_id for e in events} | {r.approved_by for r in rows.values()})
    code, manage = adapters.code(slug), has(member, Perm.HUB_MANAGE)
    ok = lifecycle.granted(db, inst)
    kind = builtin.database_kind(slug)
    conns = lifecycle.database_connections(db, member.workspace_id, kind) if kind else []
    return {
        **_summary(db, inst, len(conns)),
        "can_manage": manage,
        # Settings name servers and accounts, so only the people who manage plugins see them.
        "config": lifecycle.config_of(db, inst) if manage else {},
        "secrets": [{"field": f, "last4": r.last4, "changed_at": r.rotated_at} for f, r in lifecycle.secret_rows(db, inst).items()] if manage else [],
        "permissions": [{
            **SCOPES[p.scope].model_dump(), "scope": p.scope, "reason": p.reason, "optional": p.optional, "requested": p.scope in rows,
            "approved": p.scope in ok, "approved_by": names.get(rows[p.scope].approved_by) if p.scope in rows else None,
            "approved_at": rows[p.scope].approved_at if p.scope in rows else None,
        } for p in m.permissions],
        "actions": [{"name": a.name, "label": a.label, "scope": a.scope, "allowed": a.scope in ok, "opens": a.name == code.home or (a.params is None and not a.changes)} for a in code.actions.values()],
        "home": code.home,
        "events": [{"kind": e.kind, "message": e.message, "by": names.get(e.user_id), "created_at": e.created_at} for e in events],
    }


def _start(db: Session, job: PluginJob | None, background: BackgroundTasks) -> None:
    db.commit()
    if job is not None:
        jobs.dispatch(db, jobs.Due(jobs.HUB_JOB, job.id, datetime.now(timezone.utc).replace(microsecond=0)), background)


@router.get("/installed", response_model=list[InstallationOut])
def installed(member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    """This workspace's plugins, including requests waiting for approval and installs that failed."""
    lifecycle.adopt(db, member.workspace_id)
    counts = dict(db.execute(select(Connection.kind, func.count()).where(Connection.workspace_id == member.workspace_id).group_by(Connection.kind)).all())
    rows = db.scalars(select(PluginInstallation).where(PluginInstallation.workspace_id == member.workspace_id).order_by(PluginInstallation.created_at.desc()))
    return [_summary(db, i, counts.get(builtin.database_kind(i.plugin.slug), 0)) for i in rows]


@router.get("/plugins/{slug}/installation", response_model=InstallationDetailOut)
def installation(slug: str, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    lifecycle.adopt(db, member.workspace_id)
    return _detail(db, member, slug)


@router.post("/plugins/{slug}/installation", response_model=InstallationDetailOut, status_code=status.HTTP_202_ACCEPTED)
def install(slug: str, body: InstallIn, background: BackgroundTasks, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    """Install a plugin (admins), or ask an admin to (anyone who can add data). Follow `job` for the steps."""
    require(member, Perm.DATA_WRITE, "Viewers can't install plugins. Ask an admin.")
    p = _plugin(db, slug)
    if builtin.database_kind(slug):
        from app import plans

        require_sources(member)
        plans.require_feature(db, member, "engineering.database_connectors")
    asked = Asked(body.config, {k: v for k, v in body.secrets.items() if v}, set(body.scopes), body.approved)
    try:
        _, job = lifecycle.request_install(db, member, p, asked, may_approve=has(member, Perm.HUB_MANAGE))
        _start(db, job, background)
    except LifecycleError as e:
        db.rollback()
        raise _refused(e) from None
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, f"Someone else is already installing {p.name}.") from None
    return _detail(db, member, slug)


def _job_route(path: str, change):
    """The routes that start a job share everything but which one."""

    def run(slug: str, background: BackgroundTasks, body: ScopesIn | None = None, member: WorkspaceMember = Depends(_manager), db: Session = Depends(get_db)):
        try:
            _start(db, change(db, member, _installation(db, member, slug), set((body or ScopesIn()).scopes)), background)
        except LifecycleError as e:
            db.rollback()
            raise _refused(e) from None
        return _detail(db, member, slug)

    run.__name__, run.__doc__ = path.replace("-", "_") + "_plugin", change.__doc__
    router.post(f"/plugins/{{slug}}/installation/{path}", response_model=InstallationDetailOut, status_code=status.HTTP_202_ACCEPTED)(run)


def _upgrade(db, member, inst, scopes):
    """Move to the newest version. `scopes`: any new permissions being approved."""
    return lifecycle.request_change(db, member, inst, "upgrade", scopes)


def _rollback(db, member, inst, scopes):
    """Go back to the version before."""
    return lifecycle.request_change(db, member, inst, "rollback", scopes)


def _retry(db, member, inst, scopes):
    """Try a failed install again with the same settings."""
    return lifecycle.retry(db, member, inst)


_job_route("approve", lifecycle.approve)
_job_route("retry", _retry)
_job_route("upgrade", _upgrade)
_job_route("rollback", _rollback)


@router.post("/plugins/{slug}/installation/reject", response_model=InstallationDetailOut)
def reject_plugin(slug: str, body: RejectIn, member: WorkspaceMember = Depends(_manager), db: Session = Depends(get_db)):
    """Turn a request down. The credentials entered with it are deleted."""
    return _change_now(db, member, slug, lambda i: lifecycle.reject(db, member, i, body.reason.strip()))


@router.post("/plugins/{slug}/installation/disable", response_model=InstallationDetailOut)
def disable_plugin(slug: str, member: WorkspaceMember = Depends(_manager), db: Session = Depends(get_db)):
    return _change_now(db, member, slug, lambda i: lifecycle.disable(db, member, i))


@router.post("/plugins/{slug}/installation/enable", response_model=InstallationDetailOut)
def enable_plugin(slug: str, member: WorkspaceMember = Depends(_manager), db: Session = Depends(get_db)):
    return _change_now(db, member, slug, lambda i: lifecycle.enable(db, member, i))


@router.put("/plugins/{slug}/installation/permissions", response_model=InstallationDetailOut)
def change_permissions(slug: str, body: ScopesIn, member: WorkspaceMember = Depends(_manager), db: Session = Depends(get_db)):
    """Allow or take back the optional permissions."""
    return _change_now(db, member, slug, lambda i: lifecycle.set_scopes(db, member, i, set(body.scopes)))


@router.put("/plugins/{slug}/installation/configuration", response_model=InstallationDetailOut, dependencies=[Depends(connector_slot)])
def configure_plugin(slug: str, body: ConfigureIn, member: WorkspaceMember = Depends(_manager), db: Session = Depends(get_db)):
    """Save new settings, after they have been tried. Leave a secret out to keep the saved one."""
    return _change_now(db, member, slug, lambda i: lifecycle.configure(db, member, i, body.config, {k: v for k, v in body.secrets.items() if v}))


def _change_now(db: Session, member: WorkspaceMember, slug: str, change) -> dict:
    try:
        change(_installation(db, member, slug))
        db.commit()
    except (LifecycleError, PluginError) as e:
        db.rollback()
        raise _refused(e) from None
    return _detail(db, member, slug)


@router.post("/plugins/{slug}/installation/test", response_model=InstallationDetailOut, dependencies=[Depends(connector_slot)])
def test_plugin(slug: str, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    """Check the connection now. A connection that fails is an answer, not an error."""
    require(member, Perm.DATA_WRITE)
    return _change_now(db, member, slug, lambda i: lifecycle.check_health(db, i))


@router.get("/plugins/{slug}/installation/uninstall", response_model=UninstallPreviewOut)
def uninstall_preview(slug: str, member: WorkspaceMember = Depends(_manager), db: Session = Depends(get_db)):
    """What uninstalling would remove, and what it would keep."""
    return lifecycle.dependents(db, _installation(db, member, slug))


@router.delete("/plugins/{slug}/installation", response_model=InstallationDetailOut | None, status_code=status.HTTP_202_ACCEPTED)
def uninstall_plugin(slug: str, background: BackgroundTasks, member: WorkspaceMember = Depends(_manager), db: Session = Depends(get_db)):
    inst = _installation(db, member, slug)
    if builtin.database_kind(slug):
        require_sources(member)
    try:
        _start(db, lifecycle.request_uninstall(db, member, inst), background)
    except LifecycleError as e:
        db.rollback()
        raise _refused(e) from None
    return _detail(db, member, slug)


def _execute(db: Session, member: WorkspaceMember, slug: str, body: RunIn) -> Table | Done | Fetched:
    p = _plugin(db, slug)
    try:
        code = lifecycle.usable(db, lifecycle.find(db, member.workspace_id, p), p)
        act = code.actions.get(body.action)
        if act and act.changes:
            require(member, Perm.DATA_WRITE, "Viewers can't start work in other systems.")
        db.commit()  # don't hold our own database while waiting on theirs
        return guarded(code.ctx, lambda: code.execute(body.action, body.params), "reading from the other system")
    except (LifecycleError, PluginError) as e:
        db.rollback()
        raise _refused(e) from None


@router.post("/plugins/{slug}/run", response_model=RunOut, dependencies=[Depends(connector_slot)])
def run_action(slug: str, body: RunIn, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    """Browse what the plugin can see, or start something in the other system."""
    require(member, Perm.DATA_WRITE, "Viewers can't open other systems through plugins.")
    act = adapters.code(slug).actions.get(body.action) if _plugin(db, slug).builtin and slug in builtin.manifests() else None
    if act and act.name == "fetch":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Use import for that.")
    out = _execute(db, member, slug, body)
    if isinstance(out, Done):
        from app.audit import record_action

        p = _plugin(db, slug)
        lifecycle.note(db, member.workspace_id, p.id, "action", out.message, member.user_id)
        record_action(db, member, "hub.action", "plugin", None, {"plugin": slug, "action": body.action})
        db.commit()
        return RunOut(message=out.message)
    return RunOut(table=out)


@router.post("/plugins/{slug}/import", response_model=ImportedOut, status_code=status.HTTP_201_CREATED, dependencies=[Depends(connector_slot)])
def import_data(slug: str, body: RunIn, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    """Copy a file or table into a new dataset, with the same limits as an upload."""
    from app.config import get_settings
    from app.hub.adapters import frames
    from app.ingest import IngestError, profile_frame
    from app.routers.datasets import check_quota, store_dataset

    require(member, Perm.DATA_WRITE, "Viewers can't add data. Ask an admin for data engineer access.")
    if body.action != "fetch":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That isn't something to import.")
    check_quota(db, member.workspace_id, new_datasets=1)
    got = _execute(db, member, slug, body)
    try:
        if got.raw is not None:
            check_quota(db, member.workspace_id, new_bytes=len(got.raw))
            db.commit()
            result = frames.parse(got.raw, got.filename)
        else:
            check_quota(db, member.workspace_id, new_bytes=int(got.frame.memory_usage(deep=False).sum()))
            db.commit()
            result = profile_frame(got.frame, max_rows=get_settings().max_upload_rows)
    except (PluginError, IngestError) as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from None
    ds = store_dataset(db, member, result, got.name.strip()[:150] or "Untitled", got.filename, got.raw, origin={"kind": "hub", "plugin": slug, "source": got.source[:1000]})
    lifecycle.note(db, member.workspace_id, _plugin(db, slug).id, "import", f"Imported {got.filename[:200]} as “{ds.name}”", member.user_id)
    db.commit()
    return {"dataset_id": ds.id, "name": ds.name, "rows": ds.row_count, "truncated": got.truncated}
