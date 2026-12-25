"""The connector framework: one `Connector` per kind of source database, looked up by kind.

Every connector follows the same lifecycle, driven by the shared code in app/connectors/base.py,
introspect.py and extract.py, so adding a database never touches sync or ingestion logic:

    validate(spec)          reject details that can't work, before any network traffic
    resolve(spec)           the checked address to connect to (public addresses only, by default)
    create_engine(...)      a SQLAlchemy engine with TLS, timeouts and keepalives: single-use, or the
                            small interactive pool when `pooled` (pass base.pool_args(pooled) through)
    begin(conn)             the first statements of every transaction: read-only, statement timeout
    list_schemas / row_estimates    the schema browser
    (shared) stream rows in batches, preview, count, read keys — all read-only
    interrupt(raw)          cut a connection whose server stopped answering
    sql_states / error_numbers      the driver's codes, mapped to messages a customer can act on

To add a database: subclass Connector in its own module, call `register(...)`, and import the module
in app/connectors/__init__.py. `capabilities` tells the sync engine and the UI what it can offer.
"""

from __future__ import annotations

import socket
from collections.abc import Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from sqlglot import exp

if TYPE_CHECKING:
    from sqlalchemy import Connection as SAConnection
    from sqlalchemy.engine import Engine

    from app.connectors.base import ConnSpec


@dataclass(frozen=True)
class Capabilities:
    schemas: bool  # several schemas to browse (Postgres); False: the connection's database only (MySQL)
    incremental: bool = True  # can filter on a cursor column (append / upsert syncs)
    delete_detection: bool = True  # can list every primary key cheaply enough to find deleted rows
    cdc: bool = False  # change data capture from the database's log (none yet: needs replication rights)
    ssl_modes: tuple[str, ...] = ("require", "verify-full", "disable")
    client_certificates: bool = False  # takes a CA certificate and a client certificate + key (ConnSpec.ssl_*)

    def as_dict(self) -> dict:
        return {
            "schemas": self.schemas, "incremental": self.incremental, "delete_detection": self.delete_detection,
            "cdc": self.cdc, "ssl_modes": list(self.ssl_modes), "client_certificates": self.client_certificates,
        }


class Connector:
    kind: str
    label: str
    default_port: int
    dialect: str  # sqlglot dialect: queries are checked and regenerated in it
    capabilities: Capabilities
    system_schemas: frozenset[str] = frozenset()
    listed: bool = True  # offered in the connect dialog (test-only connectors set False)
    sql_states: dict[str, str] = {}
    error_numbers: dict[int, str] = {}
    messages: dict[str, str] = {}  # wording for this database, over the shared messages in base.py
    stream_results: bool = True  # read through a server-side cursor
    savepoints: bool = True  # a failed optional query can be rolled back without losing the transaction
    # Added to the shared checks on synced queries (app/connectors/extract.py).
    blocked_schemas: frozenset[str] = frozenset()
    blocked_functions: frozenset[str] = frozenset()
    blocked_prefixes: tuple[str, ...] = ()

    def validate(self, spec: ConnSpec) -> None:
        """Raise ConnectorError for details that can't work with this database."""

    def resolve(self, spec: ConnSpec) -> str:
        from app.connectors.base import resolve_public

        return resolve_public(spec.host)

    def create_engine(self, spec: ConnSpec, address: str, on_connect: Callable, pooled: bool = False) -> Engine:
        raise NotImplementedError

    def begin(self, conn: SAConnection) -> None:
        """Make the transaction that was just opened read-only, with a statement timeout."""
        raise NotImplementedError

    def list_schemas(self, inspector) -> list[str | None]:
        return [None]

    def list_tables(self, conn: SAConnection) -> list[tuple[str | None, str, str]]:
        """(schema, name, "table" | "view") for everything this user can see."""
        from sqlalchemy import inspect

        insp = inspect(conn)
        return [
            (schema, name, kind)
            for schema in self.list_schemas(insp)
            for kind, names in (("table", insp.get_table_names(schema=schema)), ("view", insp.get_view_names(schema=schema)))
            for name in names
        ]

    def list_columns(self, conn: SAConnection, schema: str | None, name: str) -> list[dict]:
        """[{"name", "type", "nullable", "primary_key"}] in table order, with the database's own type names."""
        from sqlalchemy import inspect

        insp = inspect(conn)
        columns = insp.get_columns(name, schema=schema)
        try:
            key = set(insp.get_pk_constraint(name, schema=schema).get("constrained_columns") or [])
        except Exception:  # a view, or no right to read constraints
            key = set()
        out = []
        for c in columns:
            try:
                kind = c["type"].compile(dialect=conn.dialect)
            except Exception:  # a type SQLAlchemy doesn't know
                kind = "other"
            out.append({"name": c["name"], "type": str(kind), "nullable": bool(c.get("nullable", True)), "primary_key": c["name"] in key})
        return out

    def message_key(self, message: str) -> str | None:
        """For drivers whose codes mislead: the kind of failure read off the message, checked before the codes."""
        return None

    def is_system_table(self, table: exp.Table) -> bool:
        """Tables a synced query may not read: the database's own."""
        from app.connectors.introspect import SYSTEM_SCHEMAS

        parts = {table.db.lower(), table.catalog.lower()}
        return bool(parts & (SYSTEM_SCHEMAS | self.blocked_schemas)) or any(p.startswith("pg_") for p in (*parts, table.name.lower()))

    def check_query(self, root: exp.Expression) -> None:
        """Refuse query shapes this database can't run inside our wrapper."""

    def wrap_query(self, sql: str, columns: str = "*", where: str = "", order: str = "", limit: int | None = None) -> str:
        """Select from a checked query. Every argument is built by us; `sql` passed validate_query."""
        out = f"SELECT {columns} FROM ({sql}) AS vyuham_query"  # nosec B608
        out += f" WHERE {where}" if where else ""
        out += f" ORDER BY {order}" if order else ""
        return out + (f" LIMIT {int(limit)}" if limit is not None else "")

    def access(self, conn: SAConnection) -> tuple[bool | None, bool | None]:
        """(can this user change data, is this server a read replica); None where the database can't say."""
        return None, None

    def read_only_user_sql(self, spec: ConnSpec) -> str | None:
        """What an admin runs to create a user that can only read, or None when we have no recipe."""
        return None

    def row_estimates(self, conn: SAConnection) -> dict[str, int]:
        """Row estimates by table key; empty when the database doesn't say. Must not raise for missing rights."""
        return {}

    def quote(self, name: str) -> str:
        return exp.to_identifier(name, quoted=True).sql(dialect=self.dialect)

    def interrupt(self, raw) -> None:
        """Cut a raw DBAPI connection from another thread (the deadline fired)."""
        own = getattr(raw, "_sock", None)  # PyMySQL keeps its socket; psycopg gives a descriptor
        sock = own or socket.fromfd(raw.fileno(), socket.AF_INET, socket.SOCK_STREAM)
        try:
            sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass  # already closed
        finally:
            if own is None:
                sock.close()

    def describe(self) -> dict:
        return {"kind": self.kind, "label": self.label, "default_port": self.default_port, "capabilities": self.capabilities.as_dict()}


_REGISTRY: dict[str, Connector] = {}


def register(connector: Connector) -> Connector:
    _REGISTRY[connector.kind] = connector
    return connector


def unregister(kind: str) -> None:
    _REGISTRY.pop(kind, None)


def kinds() -> tuple[str, ...]:
    return tuple(_REGISTRY)


def all_connectors() -> list[Connector]:
    return list(_REGISTRY.values())


def find(kind: str) -> Connector | None:
    return _REGISTRY.get(kind)


def get(kind: str) -> Connector:
    from app.connectors.base import ConnectorError

    connector = _REGISTRY.get(kind)
    if connector is None:
        labels = [c.label for c in _REGISTRY.values()]
        choices = " or ".join(labels) if len(labels) <= 2 else ", ".join(labels[:-1]) + " or " + labels[-1]
        raise ConnectorError(f"Choose {choices}.")
    return connector
