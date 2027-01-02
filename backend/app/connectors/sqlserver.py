"""Microsoft SQL Server and Azure SQL Database, over TDS with pymssql (FreeTDS).

Two things differ from PostgreSQL and MySQL, and the UI says so:
- SQL Server has no read-only transaction. Queries are still limited to one checked SELECT and every
  transaction is rolled back, but the user given to Vyuham should only have read rights. `access` notices one that
  has more.
- The driver can require encryption but can't verify the server's certificate, so "verify-full" isn't offered.
"""

from __future__ import annotations

import pymssql
from sqlalchemy import create_engine, text

from sqlglot import exp

from app.connectors.base import CONNECT_TIMEOUT, STATEMENT_TIMEOUT_MS, ConnectorError, QueryProblem, pool_args
from app.connectors.registry import Capabilities, Connector, register

SYSTEM_DATABASES = {"master", "model", "msdb", "tempdb"}
LOCK_TIMEOUT_MS = 10_000


class SQLServer(Connector):
    kind = "sqlserver"
    label = "SQL Server"
    default_port = 1433
    dialect = "tsql"
    capabilities = Capabilities(schemas=True, ssl_modes=("require", "disable"))
    system_schemas = frozenset({"sys", "information_schema", "guest"})
    blocked_schemas = frozenset({"sys", "master", "msdb"})
    blocked_functions = frozenset({"openrowset", "openquery", "opendatasource", "openxml"})  # read other servers or files
    blocked_prefixes = ("xp_", "sp_", "fn_")
    error_numbers = {
        18456: "auth", 4060: "no_database", 229: "denied", 230: "denied", 916: "database_denied", 208: "no_table",
        207: "no_column", 102: "syntax", 156: "syntax", 8156: "duplicate", 8155: "unnamed", 1222: "busy",
        10928: "busy", 10929: "busy", 40501: "busy", 40613: "lost", 40615: "not_allowed",
        20003: "slow", 20006: "lost", 20047: "lost", 20009: "unreachable",
    }

    def validate(self, spec):
        if spec.database.lower() in SYSTEM_DATABASES:
            raise ConnectorError("Connect to the database that holds your data, not a SQL Server system database.")

    def create_engine(self, spec, address, on_connect, pooled=False):
        user = spec.username
        host = spec.host.lower().rstrip(".")
        if host.endswith(".database.windows.net") and "@" not in user:
            user = f"{user}@{host.split('.')[0]}"  # Azure finds the server by this when we connect to an address

        def connect():
            return on_connect(pymssql.connect(
                server=address, port=str(spec.port), user=user, password=spec.password, database=spec.database,
                login_timeout=CONNECT_TIMEOUT, timeout=STATEMENT_TIMEOUT_MS // 1000, appname="vyuham-sync",
                encryption="off" if spec.ssl_mode == "disable" else "require", tds_version="7.4",
                use_datetime2=True, autocommit=False,
            ))

        return create_engine("mssql+pymssql://", **pool_args(pooled), creator=connect)

    def begin(self, conn):
        conn.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
        conn.exec_driver_sql(f"SET LOCK_TIMEOUT {LOCK_TIMEOUT_MS}")  # never wait long behind a writer's lock

    def interrupt(self, raw) -> None:
        """pymssql keeps its socket to itself; the driver's own query timeout ends a silent connection."""

    def access(self, conn):
        # Effective rights, so roles and server admins count too. The second part finds rights given on one table or column.
        can_write = conn.execute(text(
            "SELECT CASE WHEN EXISTS ("
            "SELECT 1 FROM sys.fn_my_permissions(NULL, 'DATABASE') WHERE permission_name IN ('INSERT', 'UPDATE', 'DELETE', 'ALTER')"
            ") OR EXISTS ("
            "SELECT 1 FROM sys.objects o "
            "CROSS APPLY sys.fn_my_permissions(QUOTENAME(SCHEMA_NAME(o.schema_id)) + '.' + QUOTENAME(o.name), 'OBJECT') p "
            "WHERE o.type IN ('U', 'V') AND o.is_ms_shipped = 0 AND p.permission_name IN ('INSERT', 'UPDATE', 'DELETE', 'ALTER')"
            ") THEN 1 ELSE 0 END"
        )).scalar_one()
        return bool(can_write), None

    def read_only_user_sql(self, spec):
        role = "ALTER ROLE db_datareader ADD MEMBER vyuham_reader;"
        if spec.host.lower().rstrip(".").endswith(".database.windows.net"):  # Azure SQL: no USE, so the user lives in the database
            return "\n".join((
                f"-- Run this while connected to {self.quote(spec.database)}, not to master.",
                "CREATE USER vyuham_reader WITH PASSWORD = 'choose-a-long-password';",
                role,
            ))
        return "\n".join((
            "CREATE LOGIN vyuham_reader WITH PASSWORD = 'choose-a-long-password';",
            f"USE {self.quote(spec.database)};",
            "CREATE USER vyuham_reader FOR LOGIN vyuham_reader;",
            role,
        ))

    def list_schemas(self, inspector):
        return [s for s in inspector.get_schema_names() if s.lower() not in self.system_schemas and not s.lower().startswith("db_")]

    def row_estimates(self, conn):
        rows = conn.execute(text(
            "SELECT s.name, t.name, SUM(p.rows) FROM sys.tables t JOIN sys.schemas s ON s.schema_id = t.schema_id "
            "JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1) GROUP BY s.name, t.name"
        )).all()
        return {f"{s}.{t}": int(n) for s, t, n in rows if n}

    def message_key(self, message):
        # FreeTDS reports "nothing answered" under the same number as a rejected login.
        return "refused" if "tds server is unavailable" in message.lower() else None

    def check_query(self, root: exp.Expression) -> None:
        if root.args.get("with") or root.args.get("with_"):
            raise QueryProblem("SQL Server can't sync a query that starts with WITH. Rewrite it with subqueries, or save it as a view.")
        if root.args.get("order") and not root.args.get("limit"):
            raise QueryProblem("Remove ORDER BY from the query. SQL Server only allows it together with TOP.")

    def wrap_query(self, sql, columns="*", where="", order="", limit=None):
        top = f"TOP ({int(limit)}) " if limit is not None else ""
        out = f"SELECT {top}{columns} FROM ({sql}) AS vyuham_query"  # nosec B608 - checked query, server-built parts
        out += f" WHERE {where}" if where else ""
        return out + (f" ORDER BY {order}" if order else "")


register(SQLServer())
