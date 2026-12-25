"""Amazon Redshift, over the Postgres protocol with psycopg.

Redshift answers like PostgreSQL 8.0.2, so the parts of SQLAlchemy and psycopg that expect a newer
server are switched off, and tables and columns are read from information_schema. Results are not
streamed through a server-side cursor (single-node clusters limit those); the sync row limit bounds
how much is read.
"""

from __future__ import annotations

from sqlalchemy import create_engine, event, text
from sqlalchemy.dialects import registry as dialects
from sqlalchemy.dialects.postgresql.psycopg import PGDialect_psycopg
from sqlalchemy.engine import URL

from app.connectors.base import CONNECT_TIMEOUT, STATEMENT_TIMEOUT_MS, ca_file, pool_args
from app.connectors.postgres import Postgres
from app.connectors.registry import Capabilities, register


class RedshiftDialect(PGDialect_psycopg):
    supports_statement_cache = True

    def __init__(self, **kwargs):
        kwargs["use_native_hstore"] = False  # looking hstore up needs functions Redshift lacks
        super().__init__(**kwargs)

    def _set_backslash_escapes(self, connection):  # Redshift has no standard_conforming_strings to ask about
        self._backslash_escapes = False

    def get_default_isolation_level(self, dbapi_conn):
        return "SERIALIZABLE"


dialects.register("postgresql.vyuhamredshift", __name__, "RedshiftDialect")


class Redshift(Postgres):
    kind = "redshift"
    label = "Amazon Redshift"
    default_port = 5439
    dialect = "redshift"
    capabilities = Capabilities(schemas=True)
    stream_results = False
    savepoints = False
    blocked_prefixes = ("stl_", "stv_", "svl_", "svv_")  # system views, where other people's query text lives

    def create_engine(self, spec, address, on_connect, pooled=False):
        url = URL.create(
            "postgresql+vyuhamredshift", username=spec.username, password=spec.password,
            host=spec.host, port=spec.port, database=spec.database,
        )
        args: dict = {
            "connect_timeout": CONNECT_TIMEOUT, "hostaddr": address, "sslmode": spec.ssl_mode,
            "application_name": "vyuham-sync", "client_encoding": "utf8",  # Redshift reports a name psycopg doesn't know
            "keepalives": 1, "keepalives_idle": 30, "keepalives_interval": 10, "keepalives_count": 3,
        }
        if spec.ssl_mode == "verify-full" and (ca := ca_file()):
            args["sslrootcert"] = ca
        engine = create_engine(url, **pool_args(pooled), connect_args=args)

        @event.listens_for(engine, "do_connect")
        def _watch(dialect, _record, cargs, cparams):
            raw = dialect.connect(*cargs, **cparams)
            raw.read_only = True  # psycopg then opens every transaction with BEGIN READ ONLY
            return on_connect(raw)

        return engine

    def begin(self, conn):
        conn.exec_driver_sql(f"SET statement_timeout TO {STATEMENT_TIMEOUT_MS}")

    def access(self, conn):
        return None, None  # not Postgres's catalogs: no recovery mode, and its own privilege functions

    def read_only_user_sql(self, spec):
        return None

    def list_tables(self, conn):
        rows = conn.execute(text(
            "SELECT table_schema, table_name, table_type FROM information_schema.tables "
            "WHERE table_schema <> 'information_schema' AND table_schema NOT LIKE 'pg\\_%'"
        )).all()
        return [(s, t, "view" if kind == "VIEW" else "table") for s, t, kind in rows]

    def list_columns(self, conn, schema, name):
        where = {"s": schema, "t": name}
        columns = conn.execute(text(
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
            "WHERE table_schema = :s AND table_name = :t ORDER BY ordinal_position"
        ), where).all()
        key = {r[0] for r in conn.execute(text(
            "SELECT k.column_name FROM information_schema.table_constraints c "
            "JOIN information_schema.key_column_usage k ON k.constraint_name = c.constraint_name "
            "AND k.table_schema = c.table_schema AND k.table_name = c.table_name "
            "WHERE c.constraint_type = 'PRIMARY KEY' AND c.table_schema = :s AND c.table_name = :t"
        ), where)}
        return [{"name": n, "type": kind, "nullable": nullable == "YES", "primary_key": n in key} for n, kind, nullable in columns]

    def row_estimates(self, conn):
        return {}


register(Redshift())
