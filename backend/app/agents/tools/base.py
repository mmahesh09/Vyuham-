"""What a tool is, and what it may work with during a run."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import schema_context
from app.analytics.semantic import ask_vocabulary
from app.ask import phrase_words
from app.ask_agent import _model_access
from app.ask_ai import vocabulary_text
from app.governance import member_access
from app.models import Dataset, WorkspaceMember
from app.permissions import Perm
from app.query import connect


class ToolError(ValueError):
    """The call can't be done; the message says why, and goes back to the model so it can correct itself."""


@dataclass(frozen=True)
class Tool:
    name: str
    group: Literal["database", "sql", "pipelines", "dashboards", "reports"]
    description: str
    perm: Perm  # what the person running the agent needs, whatever the agent was given
    run: Callable[..., dict]  # run(context, step, **args); fills in step's label, sql and row_count
    args: dict = field(default_factory=dict)  # JSON Schema of each argument; all are required
    writes: bool = False  # a person approves each call

    def schema(self) -> dict:
        return {"type": "object", "properties": self.args, "required": list(self.args), "additionalProperties": False}

    def for_model(self) -> dict:
        return {"name": self.name, "description": self.description, "input_schema": self.schema()}


class Context:
    """One person's data during one run. Everything is read with their access, and columns classified as sensitive
    are hashed on top of that, even for owners: what a tool returns goes to the model.

    Every query names the workspace, because a background job's database session isn't limited to one.
    """

    def __init__(self, db: Session, member: WorkspaceMember):
        self.db, self.member = db, member
        rows = list(db.scalars(select(Dataset).where(Dataset.workspace_id == member.workspace_id).order_by(Dataset.created_at, Dataset.id)))
        self.access = _model_access(db, member, rows)
        self.restricted = bool(member_access(db, member))
        _, self.tables = schema_context(db, member, rows, self.access)
        visible = {t["dataset_id"] for t in self.tables}
        self.datasets = [d for d in rows if d.id in visible]
        self.vocabulary = ask_vocabulary(db, member.workspace_id, phrase_words)
        self.words = json.loads(vocabulary_text(self.vocabulary, visible))
        self.charts: list[dict] = []
        self._con = None

    @property
    def con(self):
        if self._con is None:
            self._con = connect(self.member.workspace_id, self.datasets, access=self.access)
        return self._con

    def close(self) -> None:
        if self._con is not None:
            self._con.close()
            self._con = None

    def dataset(self, dataset_id: str) -> Dataset:
        """Missing, another workspace's and hidden all read the same, so ids can't be probed."""
        ds = next((d for d in self.datasets if d.id == dataset_id), None)
        if ds is None:
            raise ToolError(f"There's no dataset with id {dataset_id!r}.")
        return ds
