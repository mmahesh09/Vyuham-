"""The Hub's catalogue in the database: Vyuham's own plugins next to submitted ones.

Vyuham's come from the code (builtin.py). `ensure_synced` writes them once per process and does nothing when the tables
already match, so a deploy needs no extra step and an unchanged start costs one read. Only `builtin` rows are touched.
"""

from __future__ import annotations

import hashlib
import json
import logging
import threading
import weakref
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.hub import builtin
from app.hub.manifest import Manifest
from app.models import Plugin, PluginPublisher, PluginVersion

log = logging.getLogger("app.hub")
_synced: weakref.WeakSet = weakref.WeakSet()  # engines this process has already brought up to date
_lock = threading.Lock()


def checksum(manifest: dict) -> str:
    return hashlib.sha256(json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _set(row, **values) -> None:
    """Assign only what differs, so an unchanged row isn't rewritten."""
    for name, value in values.items():
        if getattr(row, name) != value:
            setattr(row, name, value)


def _sync_version(db: Session, plugin: Plugin, m: Manifest) -> None:
    data = m.model_dump(mode="json")
    digest = checksum(data)
    row = db.scalar(select(PluginVersion).where(PluginVersion.plugin_id == plugin.id, PluginVersion.version == m.version))
    if row is None:
        now = datetime.now(UTC)
        db.add(PluginVersion(plugin_id=plugin.id, version=m.version, manifest=data, checksum=digest, state="published", published_at=now))
    else:
        _set(row, checksum=digest, state="published")
        if row.manifest != data:
            row.manifest = data


def sync(db: Session) -> None:
    """Make the built-in rows match the code. The caller commits."""
    publisher = db.scalar(select(PluginPublisher).where(PluginPublisher.slug == builtin.PUBLISHER))
    if publisher is None:
        publisher = PluginPublisher(slug=builtin.PUBLISHER, name="Vyuham")
        db.add(publisher)
        db.flush()
    rows = {p.slug: p for p in db.scalars(select(Plugin).where(Plugin.builtin.is_(True)))}
    manifests, planned = builtin.manifests(), builtin.planned()
    for slug, entry in {**planned, **manifests}.items():
        m = manifests.get(slug)
        row = rows.pop(slug, None)
        if row is None:
            row = Plugin(slug=slug, builtin=True)
            db.add(row)
        _set(
            row, publisher_id=publisher.id, name=entry.name, description=entry.description, category=entry.category,
            more_categories=list(entry.more_categories), documentation_url=entry.documentation_url,
            status=m.status if m else "planned", today=None if m else entry.today,
            latest_version=m.version if m else None, listed=True,
        )
        if m:
            db.flush()
            _sync_version(db, row, m)
    for gone in rows.values():  # no longer shipped: hidden, never deleted, since workspaces may still point at it
        _set(gone, listed=False)


def ensure_synced(db: Session) -> None:
    engine = db.get_bind()
    engine = getattr(engine, "engine", engine)
    if engine in _synced:
        return
    with _lock:
        if engine in _synced:
            return
        try:
            sync(db)
            db.commit()
        except IntegrityError:  # another process got there first with the same rows
            db.rollback()
        _synced.add(engine)
