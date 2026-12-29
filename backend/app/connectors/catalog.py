"""The connector catalog (catalog.json): every connector people can see, and how far along it is.

The one list behind the store in the app, the staff request counts and the website's integrations pages, which read
a copy (`npm run connectors:sync` in frontend/). `kind` names the registered Connector that does the work.

`available` is earned: the connector is registered and `live_test` passes against a real server in CI
(tests/test_connector_catalog.py). Until then it is `beta`, which people can connect. People can't connect the
other two, only ask for them: `coming_soon` is planned next, `on_request` isn't built and has no date.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

Status = Literal["available", "beta", "coming_soon", "on_request"]
Capability = Literal["schemas", "scheduled_refresh", "incremental", "delete_detection", "client_certificates"]


class Category(BaseModel):
    id: str
    label: str


class Entry(BaseModel, extra="forbid"):
    id: str  # also its page on the website, /integrations/<id>, once people can connect it
    name: str
    category: str
    status: Status
    description: str
    kind: str | None
    setup: list[str]
    permissions: list[str]
    capabilities: list[Capability]
    docs: str | None
    live_test: str | None

    @property
    def connectable(self) -> bool:
        return self.status in ("available", "beta")


_raw = json.loads((Path(__file__).with_name("catalog.json")).read_text(encoding="utf-8"))
CATEGORIES = [Category(**c) for c in _raw["categories"]]
ENTRIES = {c["id"]: Entry(**c) for c in _raw["connectors"]}


def status_of(kind: str) -> Status | None:
    """The status of a registered connector, for the connect dialog."""
    return next((e.status for e in ENTRIES.values() if e.kind == kind and e.connectable), None)
