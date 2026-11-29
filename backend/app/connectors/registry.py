"""The connector framework: one `Connector` per kind of source database, looked up by kind.

Every connector follows the same lifecycle, driven by the shared code in app/connectors/base.py,
introspect.py and extract.py, so adding a database never touches sync or ingestion logic:

    validate(spec)          reject details that can't work, before any network traffic
    resolve(spec)           the checked address to connect to (public addresses only, by default)
    create_engine(...)      a single-use SQLAlchemy engine with TLS, timeouts and keepalives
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

    def as_dict(self) -> dict:
        return {
            "schemas": self.schemas, "incremental": self.incremental, "delete_detection": self.delete_detection,
            "cdc": self.cdc, "ssl_modes": list(self.ssl_modes),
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

    def validate(self, spec: ConnSpec) -> None:
        """Raise ConnectorError for details that can't work with this database."""

    def resolve(self, spec: ConnSpec) -> str:
        from app.connectors.base import resolve_public

        return resolve_public(spec.host)

    def create_engine(self, spec: ConnSpec, address: str, on_connect: Callable) -> Engine:
        raise NotImplementedError

    def begin(self, conn: SAConnection) -> None:
        """Make the transaction that was just opened read-only, with a statement timeout."""
        raise NotImplementedError

    def list_schemas(self, inspector) -> list[str | None]:
        return [None]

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
