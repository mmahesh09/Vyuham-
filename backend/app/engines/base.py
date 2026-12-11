"""What every query engine shares: the user-facing error, how failures are classified, and how a session was built.

The engine router (app/engines/router.py) moves a query to another engine only for an engine fault, never for
a mistake in the SQL, which would fail on every engine (docs/plans/engines-e0-spike.md).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

# user: the request is wrong (bad SQL, unknown column). timeout / memory: the engine's limits. fault: the engine
# itself broke (internal error, crash, unreachable).
Kind = Literal["user", "timeout", "memory", "fault"]


class QueryError(ValueError):
    """A problem with the request the user can fix; the message is shown as-is.

    `kind` tells the engine router why it failed; anything raised without one is the user's to fix.
    """

    def __init__(self, message: str = "", kind: Kind = "user"):
        super().__init__(message)
        self.kind: Kind = kind


@dataclass(frozen=True)
class BuildContext:
    """How an engine session was built, so another engine can build the same masked views from scratch."""

    workspace_id: str
    dataset_ids: tuple[str, ...]
    access: Any  # app.governance.Access (per-dataset hide/mask rules), or None for full access
    # The DuckDB CREATE VIEW statements, masking included, in order, and the Parquet file each dataset view
    # reads (`read_parquet('<path>')` in its statement). Another engine translates these, so it can't see more.
    views: tuple[str, ...] = ()
    sources: tuple[str, ...] = ()
