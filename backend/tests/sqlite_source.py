"""A test-only connector: a SQLite file as the "customer's database".

It goes through the same connector contract as PostgreSQL and MySQL (app/connectors/registry.py), so the
sync engine's real SQL path — cursor filters, ordering, batching, key reads, counts — runs against a real
database in tests, without a server. It is never registered outside tests: reading a file on the API's
own disk is exactly what customer connections must not be able to do.
"""

from __future__ import annotations

import sqlite3
from datetime import datetime

from sqlalchemy import create_engine

from app.connectors.base import pool_args
from app.connectors.registry import Capabilities, Connector

KIND = "sqlite_test"

# Typed datetimes, as a real database driver returns them (columns declared TIMESTAMP).
sqlite3.register_adapter(datetime, lambda d: d.isoformat(" "))
sqlite3.register_converter("TIMESTAMP", lambda b: datetime.fromisoformat(b.decode()))


class SQLiteSource(Connector):
    kind = KIND
    label = "SQLite (tests)"
    default_port = 1
    dialect = "sqlite"
    listed = False
    capabilities = Capabilities(schemas=False)

    def resolve(self, spec) -> str:
        return spec.database  # the file path; no network

    def create_engine(self, spec, address, on_connect, pooled=False):
        def connect():
            return on_connect(sqlite3.connect(address, check_same_thread=False, detect_types=sqlite3.PARSE_DECLTYPES))

        return create_engine("sqlite://", **pool_args(pooled), creator=connect)

    def begin(self, conn) -> None:
        conn.exec_driver_sql("PRAGMA query_only = ON")  # read-only, like every other connector

    def interrupt(self, raw) -> None:
        raw.interrupt()
