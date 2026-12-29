"""The plugin lifecycle: the only code that changes what state an installation is in.

    draft -> awaiting_approval -> installing -> installed <-> disabled
                                      |            |-> upgrading -> installed (the new version, or the old one again)
                                      '-> failed   '-> uninstalling -> gone

Requests validate and queue a job; the job (app/jobs.py) does the work and records each step as it goes. `installed` is
written in exactly one place, after the health check has passed. State changes are conditional updates, so two people
pressing two buttons can't both win.

Secrets go to the `secrets` table and only leave it inside a plugin's Context. For a database plugin they move to
`connection_secrets` when the connection is created, and the Hub's copy is deleted.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from packaging.version import Version
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app import secrets_store
from app.audit import record_action
from app.hub import VYUHAM_VERSION, adapters, builtin
from app.hub.manifest import SCOPES, Manifest
from app.hub.sdk import Context, Health, Plugin as Code, PluginError, check_form, guarded
from app.models import (
    Connection, Dataset, Plugin, PluginConfiguration, PluginEvent, PluginInstallation, PluginJob, PluginPermission,
    PluginVersion, Secret, Workspace, WorkspaceMember,
)

log = logging.getLogger("app.hub")
SECRET_KIND = "hub"
KEEP_REVISIONS = 20
STUCK_AFTER = timedelta(minutes=15)  # a lifecycle job takes a minute or two; its worker is gone after this
STOPPED = "It stopped before finishing, probably because the server restarted. Try again."
STEPS = {
    "install": [
        ("compatibility", "Check it works with this Vyuham"),
        ("permissions", "Read the permissions it asks for"),
        ("credentials", "Check the credentials are complete"),
        ("approval", "Confirm someone approved it"),
        ("dependencies", "Check the plugins it needs"),
        ("register", "Set it up"),
        ("health", "Test the connection"),
        ("result", "Record the result"),
        ("configure", "Save its settings"),
        ("list", "Add it to Installed"),
    ],
    "upgrade": [
        ("compatibility", "Check it works with this Vyuham"),
        ("approval", "Confirm any new permissions"),
        ("credentials", "Check your settings still fit"),
        ("health", "Test the new version"),
        ("list", "Switch to it"),
    ],
    "uninstall": [
        ("dependencies", "Check nothing needs it"),
        ("register", "Undo its setup"),
        ("credentials", "Delete its credentials"),
        ("list", "Remove it from Installed"),
    ],
}
STEPS["rollback"] = STEPS["upgrade"]


class LifecycleError(ValueError):
    """Refused. `status` is the HTTP status and `extra` goes to the client next to the message."""

    def __init__(self, message: str, status: int = 409, **extra):
        super().__init__(message)
        self.status, self.extra = status, extra


@dataclass
class Asked:
    """What someone filled in on the install page."""

    config: dict
    secrets: dict
    scopes: set[str]
    approved: bool


def _now() -> datetime:
    return datetime.now(UTC)


# ---------- reading ----------


def manifest_of(db: Session, plugin: Plugin, version: str | None) -> Manifest:
    row = db.scalar(select(PluginVersion).where(PluginVersion.plugin_id == plugin.id, PluginVersion.version == version)) if version else None
    if row is None:
        raise LifecycleError(f"{plugin.name} can't be installed yet.")
    return Manifest.model_validate(row.manifest)


def find(db: Session, workspace_id: str, plugin: Plugin) -> PluginInstallation | None:
    return db.scalar(select(PluginInstallation).where(
        PluginInstallation.workspace_id == workspace_id, PluginInstallation.plugin_id == plugin.id))


def granted(db: Session, inst: PluginInstallation) -> frozenset[str]:
    return frozenset(db.scalars(select(PluginPermission.scope).where(
        PluginPermission.installation_id == inst.id, PluginPermission.approved_at.is_not(None))))


def permissions(db: Session, inst: PluginInstallation) -> list[PluginPermission]:
    return list(db.scalars(select(PluginPermission).where(PluginPermission.installation_id == inst.id)))


def config_of(db: Session, inst: PluginInstallation) -> dict:
    row = db.scalar(select(PluginConfiguration).where(PluginConfiguration.installation_id == inst.id).order_by(PluginConfiguration.revision.desc()).limit(1))
    return dict(row.values) if row else {}


def secret_rows(db: Session, inst: PluginInstallation) -> dict[str, Secret]:
    prefix = f"{inst.id}:"
    rows = db.scalars(select(Secret).where(
        Secret.workspace_id == inst.workspace_id, Secret.kind == SECRET_KIND, Secret.name.startswith(prefix, autoescape=True)))
    return {r.name.removeprefix(prefix): r for r in rows}


def _secrets(db: Session, inst: PluginInstallation) -> dict[str, str]:
    from app.crypto import SecretError

    try:
        return {f: secrets_store.reveal(db, inst.workspace_id, SECRET_KIND, r.name) or "" for f, r in secret_rows(db, inst).items()}
    except SecretError as e:
        raise PluginError(str(e)) from None


def context(db: Session, inst: PluginInstallation) -> Context:
    return Context(config=config_of(db, inst), secrets=_secrets(db, inst), scopes=granted(db, inst))


def usable(db: Session, inst: PluginInstallation | None, plugin: Plugin) -> Code:
    """The plugin ready to run, or LifecycleError. Everything that runs plugin code for a person comes through here."""
    if plugin.blocked_reason:
        raise LifecycleError(f"{plugin.name} has been stopped by Vyuham: {plugin.blocked_reason}")
    if inst is None or inst.state in ("draft", "awaiting_approval", "installing", "failed", "uninstalling"):
        raise LifecycleError(f"{plugin.name} isn't installed in this workspace.")
    if inst.state == "disabled":
        raise LifecycleError(f"{plugin.name} is turned off. Turn it on to use it.")
    ctx = context(db, inst)
    return guarded(ctx, lambda: adapters.load(plugin.slug, inst.version, ctx), "starting the plugin")


def database_connections(db: Session, workspace_id: str, kind: str) -> list[Connection]:
    return list(db.scalars(select(Connection).where(Connection.workspace_id == workspace_id, Connection.kind == kind).order_by(Connection.created_at)))


# ---------- writing ----------


def note(db: Session, workspace_id: str, plugin_id: str, kind: str, message: str, user_id: str | None = None) -> None:
    """One line in the plugin's history. Names and outcomes only, never a setting's value."""
    db.add(PluginEvent(workspace_id=workspace_id, plugin_id=plugin_id, kind=kind, message=message[:500], user_id=user_id))


def _record(db: Session, actor, inst: PluginInstallation, action: str, message: str, **detail) -> None:
    note(db, inst.workspace_id, inst.plugin_id, action, message, actor.user_id)
    record_action(db, actor, f"hub.{action}", "plugin", inst.id, {"plugin": inst.plugin.slug, **detail})


def _move(db: Session, inst: PluginInstallation, to: str, *expected: str, **values) -> None:
    moved = db.execute(
        update(PluginInstallation).where(PluginInstallation.id == inst.id, PluginInstallation.state.in_(expected))
        .values(state=to, updated_at=_now(), **values).execution_options(synchronize_session=False)
    ).rowcount
    if not moved:
        db.rollback()
        raise LifecycleError("Someone else just changed this plugin. Reload the page to see where it is now.")
    db.expire(inst)


def _save_config(db: Session, inst: PluginInstallation, values: dict, user_id: str | None) -> int:
    last = db.scalar(select(func.max(PluginConfiguration.revision)).where(PluginConfiguration.installation_id == inst.id)) or 0
    db.add(PluginConfiguration(workspace_id=inst.workspace_id, installation_id=inst.id, revision=last + 1, values=values, created_by=user_id))
    db.execute(delete(PluginConfiguration).where(PluginConfiguration.installation_id == inst.id, PluginConfiguration.revision <= last + 1 - KEEP_REVISIONS))
    return last + 1


def _save_secrets(db: Session, actor, inst: PluginInstallation, values: dict[str, str]) -> None:
    for name, value in values.items():
        secrets_store.put(db, actor, SECRET_KIND, f"{inst.id}:{name}", value)


def _delete_secrets(db: Session, actor, inst: PluginInstallation) -> int:
    rows = secret_rows(db, inst)
    for r in rows.values():
        secrets_store.delete(db, actor, SECRET_KIND, r.name)
    return len(rows)


def _queue(db: Session, inst: PluginInstallation, action: str, user_id: str | None) -> PluginJob:
    job = PluginJob(
        workspace_id=inst.workspace_id, plugin_id=inst.plugin_id, installation_id=inst.id, action=action, created_by=user_id,
        steps=[{"id": i, "label": label, "status": "waiting", "detail": None} for i, label in STEPS[action]],
    )
    db.add(job)
    db.flush()
    return job


def _checked(plugin: Plugin, m: Manifest, config: dict, secrets: dict, keep: frozenset[str] = frozenset()) -> tuple[dict, dict]:
    clean, errors = check_form(m.configuration_schema, config)
    hidden, more = check_form(m.secrets_schema, secrets, keep)
    if errors or more:
        raise LifecycleError("Some settings need another look.", 422, fields={**errors, **more})
    return clean, hidden


def _compatible(plugin: Plugin, m: Manifest) -> None:
    if plugin.blocked_reason:
        raise LifecycleError(f"{plugin.name} has been stopped by Vyuham: {plugin.blocked_reason}")
    if plugin.status == "planned" or not plugin.builtin:
        raise LifecycleError(f"{plugin.name} can't be installed yet.")
    if not m.works_with(VYUHAM_VERSION):
        raise LifecycleError(f"{plugin.name} {m.version} doesn't work with Vyuham {VYUHAM_VERSION}.")


# ---------- installing ----------


def request_install(db: Session, member: WorkspaceMember, plugin: Plugin, asked: Asked, may_approve: bool) -> tuple[PluginInstallation, PluginJob | None]:
    """Save what was filled in, then start (someone who may approve) or wait for approval (anyone else)."""
    m = manifest_of(db, plugin, plugin.latest_version)
    _compatible(plugin, m)
    wants = {p.scope: p for p in m.permissions}
    if unknown := asked.scopes - set(wants):
        raise LifecycleError(f"{plugin.name} doesn't ask for: {', '.join(sorted(unknown))}.", 422)
    if missing := [s for s, p in wants.items() if not p.optional and s not in asked.scopes]:
        raise LifecycleError(f"{plugin.name} can't work without: {', '.join(SCOPES[s].label for s in missing)}.", 422, scopes=missing)
    config, secrets = _checked(plugin, m, asked.config, asked.secrets)
    ctx = Context(config, secrets, frozenset(asked.scopes))
    try:
        guarded(ctx, lambda: adapters.load(plugin.slug, m.version, ctx).validate_configuration(), "checking the settings")
    except PluginError as e:
        raise LifecycleError(str(e), 422) from None
    if may_approve and not asked.approved:
        raise LifecycleError("Approve what this plugin may do first.", 422, scopes=sorted(asked.scopes))

    inst = find(db, member.workspace_id, plugin)
    state = "installing" if may_approve else "awaiting_approval"
    if inst is None:
        inst = PluginInstallation(workspace_id=member.workspace_id, plugin_id=plugin.id, plugin=plugin, version=m.version, state=state, health="unknown", created_by=member.user_id)
        db.add(inst)
        db.flush()  # a second request for the same plugin fails here on the unique index
    else:
        if inst.state not in ("draft", "awaiting_approval", "failed"):
            raise LifecycleError(f"{plugin.name} is already in this workspace.")
        _move(db, inst, state, "draft", "awaiting_approval", "failed", version=m.version, error=None, created_by=member.user_id)
        _delete_secrets(db, member, inst)
        db.execute(delete(PluginPermission).where(PluginPermission.installation_id == inst.id))
    _save_config(db, inst, config, member.user_id)
    _save_secrets(db, member, inst, secrets)
    now = _now()
    for s in sorted(asked.scopes):
        db.add(PluginPermission(
            workspace_id=inst.workspace_id, installation_id=inst.id, scope=s,
            approved_by=member.user_id if may_approve else None, approved_at=now if may_approve else None))
    if not may_approve:
        _record(db, member, inst, "request", f"Asked to install {plugin.name}", scopes=sorted(asked.scopes))
        return inst, None
    _record(db, member, inst, "approve", f"Approved {plugin.name} and started installing it", scopes=sorted(asked.scopes))
    return inst, _queue(db, inst, "install", member.user_id)


def approve(db: Session, member: WorkspaceMember, inst: PluginInstallation, scopes: set[str]) -> PluginJob:
    """`scopes` is what the approver saw; if the request changed since, they have to look again."""
    rows = permissions(db, inst)
    if {r.scope for r in rows} != scopes:
        raise LifecycleError("This request changed while you were looking at it. Read it again before approving.")
    _move(db, inst, "installing", "awaiting_approval", error=None)
    for r in rows:
        r.approved_by, r.approved_at = member.user_id, _now()
    _record(db, member, inst, "approve", f"Approved {inst.plugin.name}", scopes=sorted(scopes))
    return _queue(db, inst, "install", member.user_id)


def reject(db: Session, member: WorkspaceMember, inst: PluginInstallation, why: str) -> None:
    _move(db, inst, "draft", "awaiting_approval", error=(why or "An admin turned this down.")[:500])
    _delete_secrets(db, member, inst)  # nothing is going to use them
    _record(db, member, inst, "reject", f"Turned down {inst.plugin.name}")


def retry(db: Session, member: WorkspaceMember, inst: PluginInstallation) -> PluginJob:
    """Try a failed install again with the same settings and the approval it already has."""
    if len(granted(db, inst)) < len(permissions(db, inst)) or not permissions(db, inst):
        raise LifecycleError("Start this installation again from the beginning.")
    _move(db, inst, "installing", "failed", error=None)
    _record(db, member, inst, "retry", f"Tried installing {inst.plugin.name} again")
    return _queue(db, inst, "install", member.user_id)


# ---------- after it is installed ----------


def configure(db: Session, member: WorkspaceMember, inst: PluginInstallation, config: dict, secrets: dict) -> Health:
    """Save new settings only if they work. Saved secrets are never sent to an address nobody entered them for."""
    plugin = inst.plugin
    if builtin.database_kind(plugin.slug):
        raise LifecycleError("Change a database's details on the Connections page.")
    if inst.state not in ("installed", "disabled"):
        raise LifecycleError(f"{plugin.name} isn't installed in this workspace.")
    m, saved, before = manifest_of(db, plugin, inst.version), _secrets(db, inst), config_of(db, inst)
    clean, hidden = _checked(plugin, m, config, secrets, frozenset(saved))
    moved = [f for f in adapters.code(plugin.slug).address_fields if clean.get(f) != before.get(f)]
    if moved and (stale := [f for f in saved if f not in hidden]):
        titles = ", ".join(m.secrets_schema.properties[f].title for f in stale if f in m.secrets_schema.properties)
        raise LifecycleError(f"The address changed, so enter this again: {titles}.", 422, fields={f: "Enter this again for the new address." for f in stale})
    ctx = Context(clean, {**saved, **hidden}, granted(db, inst))
    db.commit()  # don't hold our own database while waiting on theirs

    def run() -> Health:
        code = adapters.load(plugin.slug, inst.version, ctx)
        code.validate_configuration()
        return code.test_connection()

    try:
        health = guarded(ctx, run, "testing the new settings")
    except PluginError as e:
        raise LifecycleError(f"Nothing was changed. {e}", 422) from None
    revision = _save_config(db, inst, clean, member.user_id)
    _save_secrets(db, member, inst, hidden)
    _set_health(inst, health)
    changed = sorted([k for k in {*clean, *before} if clean.get(k) != before.get(k)] + list(hidden))
    _record(db, member, inst, "configure", f"Changed {', '.join(changed) or 'nothing'} (revision {revision})", fields=changed)
    return health


def set_scopes(db: Session, member: WorkspaceMember, inst: PluginInstallation, scopes: set[str]) -> None:
    m = manifest_of(db, inst.plugin, inst.version)
    wants = {p.scope: p for p in m.permissions}
    if inst.state not in ("installed", "disabled"):
        raise LifecycleError(f"{inst.plugin.name} isn't installed in this workspace.")
    if scopes - set(wants) or any(not p.optional and s not in scopes for s, p in wants.items()):
        raise LifecycleError("Those permissions don't fit this plugin.", 422)
    have = {r.scope: r for r in permissions(db, inst)}
    on, off = sorted(scopes - set(have)), sorted(set(have) - scopes)
    for s in on:
        db.add(PluginPermission(workspace_id=inst.workspace_id, installation_id=inst.id, scope=s, approved_by=member.user_id, approved_at=_now()))
    for s in off:
        db.delete(have[s])
    if on or off:
        said = [f"allowed “{SCOPES[s].label}”" for s in on] + [f"took back “{SCOPES[s].label}”" for s in off]
        text = ", ".join(said)
        _record(db, member, inst, "permissions", text[0].upper() + text[1:], allowed=on, removed=off)


def disable(db: Session, member: WorkspaceMember, inst: PluginInstallation) -> None:
    _move(db, inst, "disabled", "installed")
    if kind := builtin.database_kind(inst.plugin.slug):
        from app.routers.connections import _forget

        for c in database_connections(db, inst.workspace_id, kind):
            if c.disabled_at is None:
                _forget(c)
                c.disabled_at = _now()
    _record(db, member, inst, "disable", f"Turned off {inst.plugin.name}")


def enable(db: Session, member: WorkspaceMember, inst: PluginInstallation) -> None:
    if inst.plugin.blocked_reason:
        raise LifecycleError(f"{inst.plugin.name} has been stopped by Vyuham: {inst.plugin.blocked_reason}")
    _move(db, inst, "installed", "disabled")
    if kind := builtin.database_kind(inst.plugin.slug):
        for c in database_connections(db, inst.workspace_id, kind):
            c.disabled_at = None
    _record(db, member, inst, "enable", f"Turned on {inst.plugin.name}")


def request_change(db: Session, member: WorkspaceMember, inst: PluginInstallation, action: str, approved: set[str]) -> PluginJob:
    """Upgrade to the newest version, or go back to the one before."""
    plugin = inst.plugin
    if action == "upgrade":
        target = plugin.latest_version
        if not target or Version(target) <= Version(inst.version):
            raise LifecycleError(f"{plugin.name} is already up to date.")
    else:
        target = inst.previous_version
        if not target or target not in adapters.versions(plugin.slug):
            raise LifecycleError("There is no earlier version to go back to.")
    m = manifest_of(db, plugin, target)
    _compatible(plugin, m)
    new = [p.scope for p in m.permissions if not p.optional and p.scope not in granted(db, inst)]
    if waiting := [s for s in new if s not in approved]:
        raise LifecycleError(f"Version {target} needs more permissions. Approve them first.", 409, scopes=waiting)
    _move(db, inst, "upgrading", "installed")
    for s in new:
        db.add(PluginPermission(workspace_id=inst.workspace_id, installation_id=inst.id, scope=s, approved_by=member.user_id, approved_at=_now()))
    _record(db, member, inst, action, f"Started moving {plugin.name} from {inst.version} to {target}", scopes=new, to=target)
    return _queue(db, inst, action, member.user_id)


def dependents(db: Session, inst: PluginInstallation) -> dict:
    """What an uninstall affects: imported data stays, connections and credentials go."""
    slug = inst.plugin.slug
    kind = builtin.database_kind(slug)
    conns = database_connections(db, inst.workspace_id, kind) if kind else []
    ids = {c.id for c in conns}
    datasets = [
        d for d in db.scalars(select(Dataset).where(Dataset.workspace_id == inst.workspace_id))
        if d.connection_id in ids or ((d.origin or {}).get("kind") == "hub" and d.origin.get("plugin") == slug)
    ]
    others = db.scalars(select(PluginInstallation).where(
        PluginInstallation.workspace_id == inst.workspace_id, PluginInstallation.id != inst.id,
        PluginInstallation.state.not_in(("draft", "uninstalling"))))
    needed_by = [o.plugin.name for o in others if any(d.plugin == slug for d in manifest_of(db, o.plugin, o.version).dependencies)]
    return {
        "datasets": len(datasets), "refreshing": sum(d.refresh in ("hourly", "daily") for d in datasets),
        "connections": [c.name for c in conns], "credentials": len(secret_rows(db, inst)) + len(conns), "needed_by": needed_by,
    }


def request_uninstall(db: Session, member: WorkspaceMember, inst: PluginInstallation) -> PluginJob:
    if needed := dependents(db, inst)["needed_by"]:
        raise LifecycleError(f"{', '.join(needed)} needs {inst.plugin.name}. Uninstall that first.")
    _move(db, inst, "uninstalling", "installed", "disabled", "failed", "draft", "awaiting_approval")
    _record(db, member, inst, "uninstall", f"Started uninstalling {inst.plugin.name}")
    return _queue(db, inst, "uninstall", member.user_id)


# ---------- the job ----------


class _Steps:
    """Runs a job's steps in order, saving each one's outcome before the next starts."""

    def __init__(self, db: Session, job: PluginJob):
        self.db, self.job = db, job

    def _set(self, step: str, status: str, detail: str | None = None) -> None:
        self.job.steps = [{**s, "status": status, "detail": detail} if s["id"] == step else s for s in self.job.steps]
        self.db.commit()

    def run(self, step: str, fn: Callable[[], str | None]) -> None:
        self._set(step, "running")
        try:
            detail = fn()
        except (PluginError, LifecycleError) as e:
            self.db.rollback()  # nothing half done is saved with the failure
            self._set(step, "failed", str(e)[:500])
            raise
        self._set(step, "done", detail)


def run_job(db: Session, job_id: str) -> str | None:
    """Do a queued job; returns its error, or None. Safe to call again after a crash: the steps repeat from the start."""
    job = db.get(PluginJob, job_id)
    if job is None or job.status in ("done", "failed"):
        return None
    inst = db.get(PluginInstallation, job.installation_id) if job.installation_id else None
    if inst is None:
        job.status, job.error, job.finished_at = "failed", "The installation is gone.", _now()
        db.commit()
        return job.error
    org = db.scalar(select(Workspace.organization_id).where(Workspace.id == job.workspace_id))
    actor = SimpleNamespace(workspace_id=job.workspace_id, user_id=job.created_by, organization_id=org)
    job.status, job.started_at = "running", _now()
    job.steps = [{**s, "status": "waiting", "detail": None} for s in job.steps]
    db.commit()
    work = {"install": _install, "upgrade": _change, "rollback": _change, "uninstall": _uninstall}[job.action]
    try:
        work(db, _Steps(db, job), inst, job, actor)
    except (PluginError, LifecycleError) as e:
        db.rollback()
        _failed(db, job, inst, actor, str(e)[:500])
        return job.error
    except Exception as e:  # noqa: BLE001 - a bug must not leave the plugin "installing" for good
        db.rollback()
        log.exception("plugin job %s failed: %s", job_id, type(e).__name__)
        _failed(db, job, inst, actor, "Something unexpected went wrong. Nothing was changed.")
        return job.error
    job.status, job.finished_at = "done", _now()
    db.commit()
    return None


def _failed(db: Session, job: PluginJob, inst: PluginInstallation, actor, error: str) -> None:
    """Leave the installation somewhere honest: an install failed; an upgrade is back on the version it had."""
    job.status, job.error, job.finished_at = "failed", error, _now()
    job.steps = [{**s, "status": "failed", "detail": error} if s["status"] == "running" else s for s in job.steps]
    name = inst.plugin.name
    if job.action in ("upgrade", "rollback"):
        inst.state = "installed"
        note(db, inst.workspace_id, inst.plugin_id, "rolled_back", f"Kept {name} on {inst.version}: {error}", actor.user_id)
    else:
        inst.state, inst.error = "failed", error
        note(db, inst.workspace_id, inst.plugin_id, f"{job.action}_failed", f"{name}: {error}", actor.user_id)
    db.commit()


def _approval(db: Session, inst: PluginInstallation, m: Manifest) -> str:
    have = granted(db, inst)
    if missing := [SCOPES[p.scope].label for p in m.permissions if not p.optional and p.scope not in have]:
        raise LifecycleError(f"Nobody approved: {', '.join(missing)}.")
    return f"{len(have)} permission{'' if len(have) == 1 else 's'} approved."


def _dependencies(db: Session, inst: PluginInstallation, m: Manifest) -> str:
    for d in m.dependencies:
        other = db.scalar(select(PluginInstallation).join(Plugin).where(
            PluginInstallation.workspace_id == inst.workspace_id, Plugin.slug == d.plugin, PluginInstallation.state == "installed"))
        if other is None or Version(other.version) < Version(d.minimum_version):
            raise LifecycleError(f"Install {d.plugin} {d.minimum_version} or newer first.")
    return f"{len(m.dependencies)} found." if m.dependencies else "It needs no other plugin."


def _credentials(db: Session, inst: PluginInstallation, m: Manifest) -> str:
    _checked(inst.plugin, m, config_of(db, inst), _secrets(db, inst))
    n = len(secret_rows(db, inst))
    return f"{n} saved, encrypted." if n else "None needed."


def _set_health(inst: PluginInstallation, health: Health) -> None:
    inst.health, inst.health_detail, inst.health_checked_at = "ok" if health.ok else "failing", health.detail[:500], _now()


def _checked_health(ctx: Context, code: Code) -> Health:
    health = guarded(ctx, code.health_check, "testing the connection")
    if not health.ok:
        raise PluginError(health.detail)
    return health


def _install(db: Session, steps: _Steps, inst: PluginInstallation, job: PluginJob, actor) -> None:
    plugin, m = inst.plugin, manifest_of(db, inst.plugin, inst.version)
    kind = builtin.database_kind(plugin.slug)
    box: dict = {}

    def register() -> str:
        ctx = box["ctx"] = context(db, inst)
        code = box["code"] = guarded(ctx, lambda: adapters.load(plugin.slug, inst.version, ctx), "starting the plugin")
        guarded(ctx, code.validate_configuration, "checking the settings")
        db.commit()  # nothing below should hold our database while it waits on theirs
        guarded(ctx, code.install, "setting it up")
        return "Settings accepted."

    def health() -> str:
        box["health"] = _checked_health(box["ctx"], box["code"])
        return box["health"].detail

    def result() -> str:
        _set_health(inst, box["health"])
        return "Working."

    def configure_() -> str:
        if not kind:
            return "Saved. You can change them at any time."
        name = _create_connection(db, inst, kind, box["ctx"], actor)
        return f"Saved as the connection “{name}”."

    def listed() -> str:
        # The only place an installation becomes installed. A database's connection is saved in the same commit.
        _move(db, inst, "installed", "installing", error=None)
        _record(db, actor, inst, "install", f"Installed {plugin.name} {inst.version}", version=inst.version)
        return f"{plugin.name} {inst.version} is installed."

    steps.run("compatibility", lambda: _compatible(plugin, m) or f"Version {m.version} works with Vyuham {VYUHAM_VERSION}.")
    steps.run("permissions", lambda: ", ".join(SCOPES[p.scope].label for p in permissions(db, inst)) + ".")
    steps.run("credentials", lambda: _credentials(db, inst, m))
    steps.run("approval", lambda: _approval(db, inst, m))
    steps.run("dependencies", lambda: _dependencies(db, inst, m))
    steps.run("register", register)
    steps.run("health", health)
    steps.run("result", result)
    if kind:  # these two are one change: the connection must not outlive a failure to finish, nor the other way round
        steps._set("configure", "running")
        said = configure_()
        steps.job.steps = [{**s, "status": "done", "detail": said} if s["id"] == "configure" else s for s in steps.job.steps]
        said = listed()
        steps._set("list", "done", said)
    else:
        steps.run("configure", configure_)
        steps.run("list", listed)


def _create_connection(db: Session, inst: PluginInstallation, kind: str, ctx: Context, actor) -> str:
    """The database plugin's result: an ordinary connection. The Hub's copy of the credentials is deleted."""
    from app.connectors.introspect import check_access
    from app.hub.adapters.database import spec
    from app.routers.connections import _store_secrets

    s = spec(kind, ctx)
    access = check_access(s)
    taken = {c.name for c in db.scalars(select(Connection).where(Connection.workspace_id == inst.workspace_id))}
    base = s.database[:100] or inst.plugin.name
    name, n = base, 1
    while name in taken:
        n += 1
        name = f"{base} ({n})"
    conn = Connection(
        workspace_id=inst.workspace_id, created_by=actor.user_id, name=name, kind=kind, host=s.host, port=s.port, database=s.database,
        username=s.username, secret_enc="", ssl_mode=s.ssl_mode, status="ok", last_checked_at=_now(),
        can_write=access.can_write, on_replica=access.on_replica,
    )
    _store_secrets(conn, s)
    db.add(conn)
    db.flush()
    record_action(db, actor, "connection.create", "connection", conn.id, {"kind": kind, "from": "hub"})
    _delete_secrets(db, actor, inst)
    return name


def _change(db: Session, steps: _Steps, inst: PluginInstallation, job: PluginJob, actor) -> None:
    """Upgrade or roll back. The installation keeps its version until the new one has passed its health check."""
    plugin = inst.plugin
    target = plugin.latest_version if job.action == "upgrade" else inst.previous_version
    m = manifest_of(db, plugin, target)
    kind = builtin.database_kind(plugin.slug)
    box: dict = {}

    def health() -> str:
        if kind:
            ok, detail = _check_connections(db, inst, kind)
            box["health"] = Health(ok=ok, detail=detail)
            return detail
        ctx = context(db, inst)
        db.commit()
        code = guarded(ctx, lambda: adapters.load(plugin.slug, target, ctx), "starting the plugin")
        guarded(ctx, code.validate_configuration, "checking the settings")
        box["health"] = _checked_health(ctx, code)
        return box["health"].detail

    def switch() -> str:
        _set_health(inst, box["health"])
        db.flush()
        before = inst.version
        _move(db, inst, "installed", "upgrading", version=target, previous_version=before)
        _record(db, actor, inst, f"{job.action}d" if job.action == "upgrade" else "rolled_back", f"Moved {plugin.name} from {before} to {target}", version=target)
        return f"Now on {target}."

    steps.run("compatibility", lambda: _compatible(plugin, m) or f"Version {m.version} works with Vyuham {VYUHAM_VERSION}.")
    steps.run("approval", lambda: _approval(db, inst, m))
    steps.run("credentials", lambda: "Kept in Connections." if kind else _credentials(db, inst, m))
    steps.run("health", health)
    steps.run("list", switch)


def _uninstall(db: Session, steps: _Steps, inst: PluginInstallation, job: PluginJob, actor) -> None:
    plugin = inst.plugin
    kind = builtin.database_kind(plugin.slug)

    def needed() -> str:
        if names := dependents(db, inst)["needed_by"]:
            raise LifecycleError(f"{', '.join(names)} needs {plugin.name}. Uninstall that first.")
        return "Nothing does."

    def undo() -> str:
        if kind:
            from app.routers.connections import remove_connection

            conns = database_connections(db, inst.workspace_id, kind)
            for c in conns:
                remove_connection(db, actor, c)
            return f"{len(conns)} connection{'' if len(conns) == 1 else 's'} removed. Imported data stays."
        try:
            ctx = context(db, inst)
            guarded(ctx, lambda: adapters.load(plugin.slug, inst.version, ctx).uninstall(), "undoing its setup")
        except PluginError as e:  # their server may be long gone; that must not keep our copy of the credentials alive
            return f"Couldn't undo everything in the other system: {e}"
        return "Imported data stays."

    def gone() -> str:
        note(db, inst.workspace_id, plugin.id, "uninstalled", f"Uninstalled {plugin.name}", actor.user_id)
        record_action(db, actor, "hub.uninstalled", "plugin", inst.id, {"plugin": plugin.slug})
        _forget(db, inst)
        return f"{plugin.name} is gone from this workspace."

    steps.run("dependencies", needed)
    steps.run("register", undo)
    steps.run("credentials", lambda: f"{_delete_secrets(db, actor, inst)} deleted here." if not kind else "Deleted with the connections.")
    steps.run("list", gone)


def _forget(db: Session, inst: PluginInstallation) -> None:
    """Delete an installation. The foreign keys do this too; spelled out because SQLite doesn't enforce them."""
    db.execute(delete(PluginConfiguration).where(PluginConfiguration.installation_id == inst.id))
    db.execute(delete(PluginPermission).where(PluginPermission.installation_id == inst.id))
    db.execute(update(PluginJob).where(PluginJob.installation_id == inst.id).values(installation_id=None))
    db.delete(inst)


# ---------- health ----------


def _check_connections(db: Session, inst: PluginInstallation, kind: str) -> tuple[bool, str]:
    """Try each of a database plugin's connections and record the result on it."""
    from app.connectors.base import ConnectorError, spec_for
    from app.connectors.introspect import list_tables
    from app.crypto import SecretError

    conns = [c for c in database_connections(db, inst.workspace_id, kind) if c.disabled_at is None]
    bad = 0
    for c in conns:
        error = None
        try:
            s = spec_for(c)
            db.commit()
            list_tables(s)
        except (ConnectorError, SecretError) as e:
            error, bad = str(e)[:500], bad + 1
        c.status, c.last_error, c.last_checked_at = "error" if error else "ok", error, _now()
        db.commit()
    if not conns:
        return True, "No active connections."
    return bad == 0, f"{len(conns) - bad} of {len(conns)} connections working."


def check_health(db: Session, inst: PluginInstallation) -> None:
    """Check now and save what was found. The history gets a line only when the answer changed."""
    if inst.state != "installed":
        return
    before = inst.health
    if kind := builtin.database_kind(inst.plugin.slug):
        ok, detail = _check_connections(db, inst, kind)
        health = Health(ok=ok, detail=detail)
    else:
        try:
            code = usable(db, inst, inst.plugin)
            db.commit()
            health = guarded(code.ctx, code.health_check, "testing the connection")
        except (PluginError, LifecycleError) as e:
            health = Health(ok=False, detail=str(e))
    _set_health(inst, health)
    if inst.health != before and before != "unknown":
        note(db, inst.workspace_id, inst.plugin_id, "health", f"{inst.plugin.name} {'is working again' if health.ok else 'stopped working'}: {health.detail}")
    db.commit()


def health_due(db: Session, now: datetime) -> list[tuple[str, datetime]]:
    """Installations whose next check has come. A database's connections are checked when they are used instead."""
    out = []
    for inst in db.scalars(select(PluginInstallation).where(PluginInstallation.state == "installed")):
        if builtin.database_kind(inst.plugin.slug) or inst.plugin.slug not in builtin.manifests():
            continue
        last = inst.health_checked_at or inst.created_at
        last = last if last.tzinfo else last.replace(tzinfo=UTC)
        at = last + timedelta(minutes=builtin.manifests()[inst.plugin.slug].health_check.interval_minutes)
        if at <= now:
            out.append((inst.id, at))
    return out


# ---------- tidying up ----------


def adopt(db: Session, workspace_id: str) -> None:
    """Keep database plugins in step with the Connections page: a workspace that connects a database there has the
    plugin, and one that deletes its last connection there no longer does."""
    kinds = {builtin.database_kind(s): s for s in builtin.manifests() if builtin.database_kind(s)}
    in_use = set(db.scalars(select(Connection.kind).where(Connection.workspace_id == workspace_id).distinct()))
    have = {i.plugin.slug: i for i in db.scalars(select(PluginInstallation).where(PluginInstallation.workspace_id == workspace_id))}
    new = [slug for kind, slug in kinds.items() if kind in in_use and slug not in have]
    gone = [i for slug, i in have.items() if (k := builtin.database_kind(slug)) and k not in in_use and i.state in ("installed", "disabled")]
    if not new and not gone:
        return
    for p in db.scalars(select(Plugin).where(Plugin.slug.in_(new))):
        m = builtin.manifests()[p.slug]
        inst = PluginInstallation(workspace_id=workspace_id, plugin_id=p.id, version=m.version, state="installed", health="unknown")
        db.add(inst)
        db.flush()
        for r in m.permissions:
            db.add(PluginPermission(workspace_id=workspace_id, installation_id=inst.id, scope=r.scope, approved_at=_now()))
        note(db, workspace_id, p.id, "adopt", f"{p.name} was already connected on the Connections page")
    for inst in gone:
        note(db, workspace_id, inst.plugin_id, "uninstalled", "The last connection was deleted on the Connections page")
        _forget(db, inst)
    from sqlalchemy.exc import IntegrityError

    try:
        db.commit()
    except IntegrityError:  # another request got there first
        db.rollback()


def reap(db: Session, now: datetime) -> int:
    """Fail jobs whose worker is gone, so the plugin can be tried again instead of saying "installing" for good."""
    jobs = db.scalars(select(PluginJob).where(PluginJob.status.in_(("queued", "running")), func.coalesce(PluginJob.started_at, PluginJob.created_at) < now - STUCK_AFTER)).all()
    for job in jobs:
        inst = db.get(PluginInstallation, job.installation_id) if job.installation_id else None
        if inst is None:
            job.status, job.error, job.finished_at = "failed", STOPPED, now
            db.commit()
            continue
        _failed(db, job, inst, SimpleNamespace(user_id=None), STOPPED)
    return len(jobs)
