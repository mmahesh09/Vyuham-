"""What's in a customer's database: tables and views to pick from, and a preview of one."""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.sql import table as sa_table

from app.connectors.base import ConnSpec, QueryProblem, interactive_session

MAX_TABLES = 500
SYSTEM_SCHEMAS = {"information_schema", "pg_catalog", "mysql", "performance_schema", "sys"}


@dataclass(frozen=True)
class TableInfo:
    schema: str | None
    name: str
    kind: str  # table | view
    rows: int | None  # the database's estimate; None when unknown

    @property
    def key(self) -> str:
        return f"{self.schema}.{self.name}" if self.schema else self.name

    def as_dict(self) -> dict:
        return {"key": self.key, "schema": self.schema, "name": self.name, "kind": self.kind, "rows": self.rows}


def _estimates(conn, spec: ConnSpec) -> dict[str, int]:
    """Row estimates. Zero usually means "not analysed yet", so it is left out rather than shown."""
    if not spec.connector.savepoints:
        return {}
    try:
        with conn.begin_nested():  # a failure here must not abort the surrounding transaction
            return spec.connector.row_estimates(conn)
    except SQLAlchemyError:  # estimates are nice to have; a restricted user may not see the stats views
        return {}


def list_tables(spec: ConnSpec, limit: int | None = MAX_TABLES) -> list[TableInfo]:
    """Tables and views this user can see, sorted; `limit=None` returns all of them."""
    with interactive_session(spec) as conn:
        est = _estimates(conn, spec)
        out: list[TableInfo] = []
        for schema, name, kind in spec.connector.list_tables(conn):
            if "." in name or (schema and "." in schema):
                continue  # can't be referred to unambiguously as schema.table
            key = f"{schema}.{name}" if schema else name
            out.append(TableInfo(schema, name, kind, est.get(key)))
        out.sort(key=lambda t: (t.schema or "", t.name))
        return out if limit is None else out[:limit]


def find_table(spec: ConnSpec, key: str) -> TableInfo:
    for t in list_tables(spec, limit=None):
        if t.key == key:
            return t
    raise QueryProblem(f"There's no table or view called “{key}” that this user can see.")


def table_ref(info: TableInfo):
    return sa_table(info.name, schema=info.schema)


def list_columns(spec: ConnSpec, key: str) -> list[dict]:
    info = find_table(spec, key)
    with interactive_session(spec) as conn:
        return spec.connector.list_columns(conn, info.schema, info.name)


def preview(spec: ConnSpec, key: str, limit: int = 50) -> pd.DataFrame:
    """The first rows exactly as the driver returns them (object columns, so nothing is coerced)."""
    info = find_table(spec, key)
    with interactive_session(spec) as conn:
        result = conn.execute(select(text("*")).select_from(table_ref(info)).limit(limit))
        columns = list(result.keys())
        return pd.DataFrame([tuple(r) for r in result.fetchall()], columns=columns, dtype=object)
