"""The integration grid on the website (integrations.json): 43 tools, and how far along each one honestly is.

Nobody types a status in. It is worked out from evidence:

  integrated      the connector is `available` in catalog.json (open to users, and CI runs its test on a real server)
                  and `last_verified_at` says when that test last passed
  testing         people can connect it in beta, or its `code` exists
  not_integrated  neither
  unverified      the evidence named in the file isn't there, so nothing is claimed

Staff can set a status by hand (IntegrationStatusChange), but never `integrated` without the evidence.

The website keeps a copy, for when this API can't be reached. After a change, from backend/:

  python -m app.connectors.integrations
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.connectors import catalog

Status = Literal["integrated", "testing", "not_integrated", "unverified"]
ORDER: tuple[Status, ...] = ("integrated", "testing", "unverified", "not_integrated")
APP = Path(__file__).resolve().parents[1]
COPY = APP.parents[1] / "frontend/src/config/integrations.generated.json"


class Integration(BaseModel, extra="forbid"):
    integration_id: str
    name: str
    category: str
    logo: str | None  # a file in frontend/public; null shows the name instead
    description: str
    connector_type: str | None
    documentation_url: str
    supported_features: list[str]
    requirements: list[str]
    auth_methods: list[str]
    operations: list[str]
    note: str  # where it stands, in one or two sentences
    connector: str | None  # its id in catalog.json
    code: str | None  # where its code is, under app/
    last_verified_at: date | None  # the last pass of the test on a real server


_raw = json.loads(Path(__file__).with_name("integrations.json").read_text(encoding="utf-8"))
ENTRIES = {i["integration_id"]: Integration(**i) for i in _raw["integrations"]}


def evidence(entry: Integration) -> Status:
    """What the code can prove about this integration."""
    if entry.connector:
        found = catalog.ENTRIES.get(entry.connector)
        if found is None:
            return "unverified"
        if found.status == "available" and found.live_test and entry.last_verified_at:
            return "integrated"
        return "testing" if found.connectable else "not_integrated"
    if entry.code:
        return "testing" if (APP / entry.code).exists() else "unverified"
    return "not_integrated"


def latest_changes(db: Session) -> dict:
    """The newest staff change of each integration, by id."""
    from app.models import IntegrationStatusChange as Change

    newest = select(func.max(Change.id)).group_by(Change.integration_id)
    return {c.integration_id: c for c in db.scalars(select(Change).where(Change.id.in_(newest)))}


def effective(entry: Integration, change) -> Status:
    """The status to show: staff's, if they set one. Theirs can't say `integrated` once the evidence doesn't."""
    proven = evidence(entry)
    if change is None or change.status is None or (change.status == "integrated" and proven != "integrated"):
        return proven
    return change.status


def site_copy() -> dict:
    """What the website keeps: working integrations first, each with the status its evidence gives."""
    rows = [{**e.model_dump(mode="json", exclude={"connector", "code"}), "status": evidence(e)} for e in ENTRIES.values()]
    return {"categories": _raw["categories"], "integrations": sorted(rows, key=lambda r: ORDER.index(r["status"]))}


if __name__ == "__main__":
    COPY.write_text(json.dumps(site_copy(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"integrations: {len(ENTRIES)} copied to {COPY.name}")
