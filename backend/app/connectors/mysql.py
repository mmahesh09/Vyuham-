"""MySQL and MariaDB."""

from __future__ import annotations

import re
import socket
import ssl

import pymysql
from pymysql.constants import CLIENT
from sqlalchemy import create_engine, event, text

from app.config import get_settings
from app.connectors.base import CONNECT_TIMEOUT, STATEMENT_TIMEOUT_MS, ConnectorError, ca_file, pool_args
from app.connectors.registry import Capabilities, Connector, register

SYSTEM_DATABASES = {"information_schema", "mysql", "performance_schema", "sys"}


class _MySQLConnection(pymysql.connections.Connection):
    """PyMySQL carries on without TLS if the server doesn't offer it; with SSL on, refuse before logging in."""

    def _request_authentication(self):
        if self.ssl and not self.server_capabilities & CLIENT.SSL:
            raise pymysql.err.OperationalError(2026, "server does not support SSL")
        super()._request_authentication()


def _tls(spec) -> ssl.SSLContext | None:
    if spec.ssl_mode == "disable":
        return None
    if spec.ssl_mode == "verify-full":  # a CA is always loaded: certifi's, or the system store
        return ssl.create_default_context(cafile=ca_file())
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)  # encrypted; certificate not verified (like libpq "require")
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _connect(spec, address: str) -> pymysql.connections.Connection:
    """Open the socket to the checked address; `host` stays the name, for the certificate check."""
    try:
        sock = socket.create_connection((address, spec.port), CONNECT_TIMEOUT)
    except OSError as e:
        raise pymysql.err.OperationalError(2003, f"Can't connect to MySQL server on '{spec.host}' ({e})") from e
    sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
    sock.settimeout(None)
    conn = _MySQLConnection(
        host=spec.host, port=spec.port, user=spec.username, password=spec.password, database=spec.database,
        charset="utf8mb4", connect_timeout=CONNECT_TIMEOUT, read_timeout=STATEMENT_TIMEOUT_MS // 1000 + 30,
        write_timeout=CONNECT_TIMEOUT * 3, ssl=_tls(spec), local_infile=False, defer_connect=True,
    )
    conn.connect(sock)  # closes the socket itself if the handshake fails
    return conn


# Rights in SHOW GRANTS that change data or tables (SELECT, USAGE, SHOW VIEW, PROCESS and the like don't).
WRITE_GRANT = re.compile(r"\b(ALL PRIVILEGES|INSERT|UPDATE|DELETE|DROP|ALTER|INDEX|CREATE(?! TEMPORARY)|TRUNCATE|SUPER)\b")
# MariaDB lets everyone write to its empty "test" databases, and lists that among every user's rights.
TEST_GRANT = re.compile(r"`test(\\_%)?`\.\* TO PUBLIC\b")


class MySQL(Connector):
    kind = "mysql"
    label = "MySQL"
    default_port = 3306
    dialect = "mysql"
    capabilities = Capabilities(schemas=False)
    system_schemas = frozenset({"information_schema", "mysql", "performance_schema", "sys"})
    error_numbers = {
        1045: "auth", 1044: "database_denied", 1049: "no_database", 1142: "denied", 1143: "denied", 1227: "denied",
        1370: "denied", 1146: "no_table", 1054: "no_column", 1064: "syntax", 1060: "duplicate", 3024: "slow",
        1969: "slow", 1317: "slow", 1792: "read_only", 1205: "locked", 1040: "busy", 1203: "busy", 1129: "not_allowed", 1130: "not_allowed",
        2006: "lost", 2013: "lost", 3159: "tls", 2059: "sign_in_method",
    }
    # MariaDB also answers this way for a username that doesn't exist.
    messages = {"sign_in_method": "The username or password was rejected, or this user doesn't sign in with a password. Check the username, or use one that has a password."}

    def validate(self, spec):
        if spec.database.lower() in SYSTEM_DATABASES:
            raise ConnectorError("Connect to the database that holds your data, not a MySQL system database.")

    def create_engine(self, spec, address, on_connect, pooled=False):
        engine = create_engine("mysql+pymysql://", **pool_args(pooled), creator=lambda: on_connect(_connect(spec, address)))

        @event.listens_for(engine, "connect")
        def _read_only(dbapi_conn, _record):  # before any transaction starts
            cur = dbapi_conn.cursor()
            cur.execute("SET SESSION TRANSACTION READ ONLY")
            # Queries are generated for MySQL's default quoting rules, so the session must use them too.
            cur.execute("SET SESSION sql_mode = REPLACE(REPLACE(@@SESSION.sql_mode, 'NO_BACKSLASH_ESCAPES', ''), 'ANSI_QUOTES', '')")
            try:
                cur.execute(f"SET SESSION max_execution_time = {STATEMENT_TIMEOUT_MS}")  # MySQL 5.7.8+
            except pymysql.err.MySQLError:
                cur.execute(f"SET SESSION max_statement_time = {STATEMENT_TIMEOUT_MS // 1000}")  # MariaDB, in seconds
            # Seconds to wait for a table that is being altered; the default is a year.
            cur.execute(f"SET SESSION lock_wait_timeout = {max(1, get_settings().source_lock_timeout_ms // 1000)}")
            cur.close()

        return engine

    def access(self, conn):
        on_test = str(conn.exec_driver_sql("SELECT DATABASE()").scalar_one()).startswith("test")
        can_write: bool | None = False
        for (grant,) in conn.exec_driver_sql("SHOW GRANTS").all():
            rights, on, where = str(grant).partition(" ON ")
            if not on:  # a role: what it allows isn't listed here
                can_write = can_write or None
            elif TEST_GRANT.match(where) and not on_test:
                continue
            elif WRITE_GRANT.search(rights):
                can_write = True
        read_only = conn.exec_driver_sql("SELECT @@global.read_only OR @@global.innodb_read_only").scalar_one()
        return can_write, bool(read_only)

    def read_only_user_sql(self, spec):
        return "\n".join((
            "CREATE USER 'vyuham_reader'@'%' IDENTIFIED BY 'choose-a-long-password' WITH MAX_USER_CONNECTIONS 5;",
            f"GRANT SELECT, SHOW VIEW ON {self.quote(spec.database)}.* TO 'vyuham_reader'@'%';",
        ))

    def begin(self, conn):
        # Per transaction as well as per session: a proxy may not keep session settings.
        conn.exec_driver_sql("START TRANSACTION READ ONLY")

    def row_estimates(self, conn):
        rows = conn.execute(
            text("SELECT table_name, table_rows FROM information_schema.tables WHERE table_schema = DATABASE()")
        ).all()
        return {t: int(n) for t, n in rows if n}


register(MySQL())
