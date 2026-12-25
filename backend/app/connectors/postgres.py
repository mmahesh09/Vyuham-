"""PostgreSQL (and compatible servers reached over the Postgres protocol)."""

from __future__ import annotations

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import URL
from app.config import get_settings
from app.connectors.base import CONNECT_TIMEOUT, STATEMENT_TIMEOUT_MS, ca_file, pem_file, pool_args
from app.connectors.registry import Capabilities, Connector, register


class Postgres(Connector):
    kind = "postgres"
    label = "PostgreSQL"
    default_port = 5432
    dialect = "postgres"
    capabilities = Capabilities(schemas=True, ssl_modes=("require", "verify-ca", "verify-full", "disable"), client_certificates=True)
    system_schemas = frozenset({"information_schema", "pg_catalog"})
    sql_states = {
        "28P01": "auth", "3D000": "no_database", "57014": "slow", "25006": "read_only", "42501": "denied",
        "55P03": "locked", "42P01": "no_table", "42703": "no_column", "42601": "syntax", "42702": "duplicate", "53300": "busy",
        "57P01": "lost", "57P02": "lost", "57P03": "lost",
    }

    def create_engine(self, spec, address, on_connect, pooled=False):
        url = URL.create(
            "postgresql+psycopg", username=spec.username, password=spec.password,
            host=spec.host, port=spec.port, database=spec.database,
        )
        args: dict = {
            "connect_timeout": CONNECT_TIMEOUT, "hostaddr": address, "sslmode": spec.ssl_mode,
            "application_name": "vyuham-sync",
            # The statement timeout needs a responsive server; these notice one that has gone silent.
            "keepalives": 1, "keepalives_idle": 30, "keepalives_interval": 10, "keepalives_count": 3,
            "tcp_user_timeout": 60_000,
        }
        if spec.ssl_ca:  # the customer's own CA: verify-ca checks the chain, verify-full the host name too
            args["sslrootcert"] = pem_file(spec.ssl_ca)
        elif spec.ssl_mode == "verify-full" and (ca := ca_file()):
            args["sslrootcert"] = ca
        if spec.ssl_cert and spec.ssl_key:
            args["sslcert"], args["sslkey"] = pem_file(spec.ssl_cert), pem_file(spec.ssl_key)
        engine = create_engine(url, connect_args=args, **pool_args(pooled))

        @event.listens_for(engine, "do_connect")
        def _watch(dialect, _record, cargs, cparams):  # before SQLAlchemy's own first queries
            return on_connect(dialect.connect(*cargs, **cparams))

        return engine

    def begin(self, conn):
        # First statements of the transaction; works through PgBouncer in transaction mode too.
        conn.exec_driver_sql("SET TRANSACTION READ ONLY")
        conn.exec_driver_sql(f"SET LOCAL statement_timeout = {STATEMENT_TIMEOUT_MS}")
        conn.exec_driver_sql(f"SET LOCAL lock_timeout = {int(get_settings().source_lock_timeout_ms)}")
        conn.exec_driver_sql("SET LOCAL standard_conforming_strings = on")

    def access(self, conn):
        return tuple(conn.execute(text(
            "SELECT coalesce((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false) OR EXISTS ("
            "SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE c.relkind IN ('r', 'p') AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_' "
            "AND has_schema_privilege(n.oid, 'USAGE') AND has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')"
            "), pg_is_in_recovery()"
        )).one())

    def read_only_user_sql(self, spec):
        return "\n".join((
            "CREATE ROLE vyuham_reader LOGIN PASSWORD 'choose-a-long-password' CONNECTION LIMIT 5;",
            f"GRANT CONNECT ON DATABASE {self.quote(spec.database)} TO vyuham_reader;",
            "-- Repeat the next three lines for each schema you want to share.",
            "GRANT USAGE ON SCHEMA public TO vyuham_reader;",
            "GRANT SELECT ON ALL TABLES IN SCHEMA public TO vyuham_reader;",
            "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO vyuham_reader;",
        ))

    def list_schemas(self, inspector):
        return [s for s in inspector.get_schema_names() if s not in self.system_schemas and not s.startswith("pg_")]

    def row_estimates(self, conn):
        rows = conn.execute(text("SELECT schemaname, relname, n_live_tup FROM pg_stat_user_tables")).all()
        return {f"{s}.{t}": int(n) for s, t, n in rows if n}


register(Postgres())
