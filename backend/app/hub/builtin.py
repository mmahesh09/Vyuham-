"""The plugins Vyuham ships, as manifests, and the list of what people can ask for (planned.json).

A database plugin's manifest is built from the connector that does the work and its entry in
app/connectors/catalog.json, so the Hub, the connect dialog and the website can't disagree. Anything else has its own
folder under plugins/ with a plugin.json.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path

from app.connectors import catalog, registry
from app.hub.manifest import Manifest, Planned

HERE = Path(__file__).parent
PUBLISHER = "vyuham"
_CATEGORY = {"database": "databases", "warehouse": "warehouses", "engine": "databases"}
_STATUS = {"available": "production", "beta": "beta"}
_MORE = {"redshift": ["cloud"]}
# When each connector first shipped, from the git history.
_SHIPPED = {"postgresql": "2026-11-30", "mysql": "2026-11-30", "sql-server": "2026-12-04", "redshift": "2026-12-04"}
# Services that are this same database under another name: someone searching for one should find the plugin that reads it.
_KEYWORDS = {
    "postgresql": ["postgres", "rds", "aurora", "cloud sql", "neon", "supabase"],
    "mysql": ["mariadb", "rds", "aurora", "cloud sql"],
    "sql-server": ["mssql", "azure sql", "microsoft"],
    "redshift": ["aws", "amazon"],
}
_SSL = {
    "require": "encrypted", "verify-ca": "encrypted, and checks who issued the certificate",
    "verify-full": "encrypted, and checks it is really that server", "disable": "not encrypted",
}


def _database(entry: catalog.Entry) -> Manifest:
    c = registry.get(entry.kind)
    caps = c.capabilities
    text = lambda title, description=None: {"type": "string", "title": title, "description": description}  # noqa: E731
    secrets = {"password": text("Password")}
    if caps.client_certificates:
        secrets |= {
            "ssl_ca": {**text("Server CA certificate"), "multiline": True},
            "ssl_cert": {**text("Client certificate"), "multiline": True},
            "ssl_key": {**text("Client key"), "multiline": True},
        }
    return Manifest.model_validate({
        "id": f"app.vyuham.{entry.id}",
        "name": entry.name,
        "slug": entry.id,
        "description": entry.description,
        "publisher": PUBLISHER,
        "version": "1.0.0",
        "category": _CATEGORY[entry.category],
        "more_categories": _MORE.get(entry.id, []),
        "keywords": _KEYWORDS.get(entry.id, []),
        "icon": entry.id,
        "license": "Apache-2.0",
        "runtime": "builtin",
        "entrypoint": f"{type(c).__module__}:{type(c).__name__}",
        "minimum_vyuham_version": "0.1.0",
        "permissions": [
            {"scope": "network.connect", "reason": f"To reach your {entry.name} server."},
            {"scope": "credentials.use", "reason": "To sign in with the user you create for Vyuham."},
            {"scope": "metadata.read", "reason": "To list the tables and views that user can see."},
            {"scope": "data.read", "reason": "To copy the tables you choose into Vyuham."},
        ],
        "capabilities": {
            "test_connection": True, "browse": True, "preview": True, "import": True, "scheduled_refresh": True,
            "schemas": caps.schemas, "incremental": caps.incremental, "delete_detection": caps.delete_detection,
            "client_certificates": caps.client_certificates, "cdc": caps.cdc,
        },
        "configuration_schema": {
            "properties": {
                "host": text("Host", "The server's address, without the port."),
                "port": {"type": "integer", "title": "Port", "default": c.default_port, "minimum": 1, "maximum": 65535},
                "database": text("Database"),
                "username": text("Username", "Use one that can only read."),
                "ssl_mode": {
                    "type": "string", "title": "Encryption", "enum": list(caps.ssl_modes), "default": caps.ssl_modes[0],
                    "description": " ".join(f"{m}: {_SSL[m]}." for m in caps.ssl_modes if m in _SSL),
                },
            },
            "required": ["host", "port", "database", "username"],
        },
        "secrets_schema": {"properties": secrets, "required": ["password"]},
        "installation_instructions": entry.setup,
        "changelog": [{"version": "1.0.0", "date": _SHIPPED[entry.id], "changes": ["First release."]}],
        "status": _STATUS[entry.status],
    })


@cache
def manifests() -> dict[str, Manifest]:
    out = {e.id: _database(e) for e in catalog.ENTRIES.values() if e.connectable}
    for path in sorted((HERE / "plugins").glob("*/plugin.json")):
        m = Manifest.model_validate_json(path.read_text(encoding="utf-8"))
        if m.slug != path.parent.name or m.slug in out:
            raise ValueError(f"{path}: the slug must match its folder and be unique")
        out[m.slug] = m
    return out


@cache
def planned() -> dict[str, Planned]:
    entries = [Planned.model_validate(e) for e in json.loads((HERE / "planned.json").read_text(encoding="utf-8"))]
    return {e.slug: e for e in entries}


def database_kind(slug: str) -> str | None:
    """The connector kind behind a database plugin, whose connections live in the `connections` table."""
    entry = catalog.ENTRIES.get(slug)
    return entry.kind if entry and entry.connectable else None
