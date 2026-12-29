"""Plugins from outside Vyuham: an organization registers as a publisher and submits manifests; staff review them.

A submission is data. It is checked against the standard and stored, never imported or run, and publishing one lists it
in the catalogue as Planned. There is no way to upload code.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from packaging.version import Version
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.hub import VYUHAM_VERSION, builtin, registry
from app.hub.manifest import SCOPES, Manifest
from app.models import Plugin, PluginPublisher, PluginVersion

RESERVED = {"vyuham", "official", "verified", "admin", "staff"}
MAX_WAITING = 10


class PublishError(ValueError):
    """Refused, with a message for people."""


def check(data: Any) -> tuple[Manifest | None, list[dict], list[str]]:
    """(manifest, errors by field, advice). Errors stop a submission; advice doesn't."""
    try:
        m = Manifest.model_validate(data)
    except ValidationError as e:
        said = lambda x: x["msg"].removeprefix("Value error, ")  # noqa: E731
        return None, [{"where": ".".join(str(p) for p in x["loc"]) or "manifest", "message": said(x)} for x in e.errors(include_url=False, include_input=False)[:50]], []
    advice = []
    if not m.works_with(VYUHAM_VERSION):
        advice.append(f"It doesn't work with the current Vyuham, {VYUHAM_VERSION}.")
    if not m.documentation_url:
        advice.append("Add documentation_url, so people can read more before they install it.")
    for p in m.permissions:
        if SCOPES[p.scope].sensitive and not p.optional:
            advice.append(f"“{SCOPES[p.scope].label}” is sensitive. Make it optional if the plugin has any use without it.")
    if m.secrets_schema.properties and "credentials.use" not in {p.scope for p in m.permissions}:
        advice.append("It asks for secrets but not for the credentials.use permission.")
    if not any(m.capabilities.values()):
        advice.append("It declares no capabilities, so its page has nothing to say it can do.")
    return m, [], advice


def publisher_of(db: Session, organization_id: str) -> PluginPublisher | None:
    return db.scalar(select(PluginPublisher).where(PluginPublisher.organization_id == organization_id))


def register(db: Session, organization_id: str, slug: str, name: str, website: str | None) -> PluginPublisher:
    row = publisher_of(db, organization_id)
    if slug in RESERVED or "vyuham" in name.lower():
        raise PublishError("That name is reserved.")
    if (taken := db.scalar(select(PluginPublisher).where(PluginPublisher.slug == slug))) and taken is not row:
        raise PublishError("Another publisher already uses that short name.")
    if row is None:
        row = PluginPublisher(organization_id=organization_id, slug=slug, name=name, website=website)
        db.add(row)
    elif (row.slug, row.name, row.website) != (slug, name, website):
        if row.slug != slug and db.scalar(select(Plugin.id).where(Plugin.publisher_id == row.id).limit(1)):
            raise PublishError("The short name can't change once you have submitted a plugin.")
        row.slug, row.name, row.website, row.approved_at = slug, name, website, None  # staff approved the old details
    db.flush()
    return row


def submissions(db: Session, publisher: PluginPublisher) -> list[PluginVersion]:
    return list(db.scalars(select(PluginVersion).join(Plugin, Plugin.id == PluginVersion.plugin_id).where(
        Plugin.publisher_id == publisher.id).order_by(PluginVersion.created_at.desc()).limit(100)))


def submit(db: Session, publisher: PluginPublisher, user_id: str, data: Any) -> PluginVersion:
    m, errors, _ = check(data)
    if m is None:
        raise PublishError(f"{errors[0]['where']}: {errors[0]['message']}")
    if publisher.suspended_at:
        raise PublishError("This publisher is suspended.")
    if m.publisher != publisher.slug:
        raise PublishError(f"publisher must be “{publisher.slug}”, your registered short name.")
    if m.runtime != "python":
        raise PublishError("runtime must be “python”. “builtin” is for plugins that ship with Vyuham.")
    if sum(v.state == "in_review" for v in submissions(db, publisher)) >= MAX_WAITING:
        raise PublishError(f"You already have {MAX_WAITING} versions waiting for review.")
    if m.slug in builtin.manifests() or m.slug in builtin.planned():
        raise PublishError(f"The Hub already has a plugin called “{m.slug}”.")
    plugin = db.scalar(select(Plugin).where(Plugin.slug == m.slug))
    if plugin is None:
        plugin = Plugin(
            slug=m.slug, publisher_id=publisher.id, name=m.name, description=m.description, category=m.category, more_categories=list(m.more_categories),
            documentation_url=m.documentation_url, status="planned", builtin=False, listed=False)
        db.add(plugin)
        db.flush()
    elif plugin.publisher_id != publisher.id or plugin.builtin:
        raise PublishError(f"The Hub already has a plugin called “{m.slug}”.")
    known = db.scalars(select(PluginVersion.version).where(PluginVersion.plugin_id == plugin.id)).all()
    if known and Version(m.version) <= max(map(Version, known)):
        raise PublishError(f"The version must be higher than {max(known, key=Version)}.")
    stored = m.model_dump(mode="json")
    row = PluginVersion(plugin_id=plugin.id, version=m.version, manifest=stored, checksum=registry.checksum(stored), state="in_review", submitted_by=user_id)
    db.add(row)
    db.flush()
    return row


def review(db: Session, row: PluginVersion, approve: bool, note: str) -> None:
    """Staff only. Publishing lists the plugin as Planned: there is no code of it here to install."""
    plugin = db.get(Plugin, row.plugin_id)
    if row.state != "in_review":
        raise PublishError("That version has already been reviewed.")
    if not approve:
        if not note:
            raise PublishError("Say what has to change.")
        row.state, row.review_note = "rejected", note
        return
    if plugin.publisher.approved_at is None or plugin.publisher.suspended_at:
        raise PublishError("Approve the publisher first.")
    if plugin.blocked_reason:
        raise PublishError("This plugin is blocked. Unblock it first.")
    m = Manifest.model_validate(row.manifest)
    row.state, row.review_note, row.published_at = "published", note or None, datetime.now(UTC)
    if plugin.latest_version is None or Version(m.version) > Version(plugin.latest_version):
        plugin.name, plugin.description, plugin.category, plugin.more_categories = m.name, m.description, m.category, list(m.more_categories)
        plugin.documentation_url, plugin.latest_version = m.documentation_url, m.version
    plugin.status, plugin.listed = "planned", True


def deprecate(db: Session, plugin: Plugin, version: str) -> None:
    """Take a published version out of the catalogue. The newest one left takes its place; with none, it is unlisted."""
    row = db.scalar(select(PluginVersion).where(PluginVersion.plugin_id == plugin.id, PluginVersion.version == version, PluginVersion.state == "published"))
    if row is None:
        raise PublishError("There is no published version like that.")
    row.state = "deprecated"
    db.flush()
    left = db.scalars(select(PluginVersion).where(PluginVersion.plugin_id == plugin.id, PluginVersion.state == "published")).all()
    plugin.latest_version = max((r.version for r in left), key=Version, default=None)
    plugin.listed = bool(left)


TEMPLATE = {
    "id": "com.example.my-plugin", "name": "My plugin", "slug": "my-plugin", "description": "What it connects to, and what it does there, in one sentence.",
    "publisher": "example", "version": "1.0.0", "category": "apis", "license": "Apache-2.0", "runtime": "python", "entrypoint": "my_plugin:MyPlugin",
    "minimum_vyuham_version": VYUHAM_VERSION, "documentation_url": "https://example.com/docs",
    "permissions": [
        {"scope": "network.connect", "reason": "To reach your server."}, {"scope": "credentials.use", "reason": "To sign in with your token."},
        {"scope": "metadata.read", "reason": "To list what is there."},
    ],
    "capabilities": {"test_connection": True, "browse": True, "import": False},
    "configuration_schema": {"properties": {"url": {"type": "string", "title": "Address", "description": "Such as https://api.example.com."}}, "required": ["url"]},
    "secrets_schema": {"properties": {"token": {"type": "string", "title": "Access token"}}, "required": ["token"]},
    "health_check": {"interval_minutes": 60},
    "installation_instructions": ["Create a token that can only read."],
    "changelog": [{"version": "1.0.0", "date": "2027-01-04", "changes": ["First release."]}], "status": "experimental",
}
