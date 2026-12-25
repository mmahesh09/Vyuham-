"""Trino, on the customer's own cluster. We never run one: Vyuham signs in over HTTPS and reads.

What differs from the other databases:
- Trino is reached over HTTP, and its replies name the URL to call next. The driver would follow one anywhere, so
  `_Pinned` only ever talks to the address that was checked, and results stored elsewhere ("spooled") are refused.
- Signing in needs HTTPS with a certificate we can verify: a public one, or one from the CA given with the connection.
- Reads aren't wrapped in a read-only transaction, which several Trino catalogs don't support. Queries are limited to
  one checked SELECT, and the user given to Vyuham should only have read rights.
- "Database" means a Trino catalog. Trino has no primary keys, so deleted rows can't be detected.
"""

from __future__ import annotations

import re

from requests import Session
from requests.adapters import HTTPAdapter
from sqlalchemy import create_engine
from sqlglot import exp
from trino.auth import BasicAuthentication
from trino.client import TrinoRequest
from trino.dbapi import Connection as TrinoConnection
from trino.exceptions import OperationalError

from app.connectors.base import (
    CONNECT_TIMEOUT, INTERACTIVE_DEADLINE, SESSION_DEADLINE, ConnectorError, QueryProblem, ca_file, pem_file, pool_args,
)
from app.connectors.registry import Capabilities, Connector, register

READ_TIMEOUT = 30  # one reply; Trino answers within about a second even while a query is still running
MAX_REPLY_BYTES = 32 * 1024 * 1024  # Trino aims for 1 MB a page; more than this would crowd the server's memory
GRACE_SECONDS = 15  # our own deadline comes first; Trino's limit then clears up a query we had to walk away from
HIDDEN_CATALOGS = {"system", "jmx"}
UNEXPECTED = "unexpected reply"

# Trino's error names (io.trino.spi.StandardErrorCode) and HTTP statuses, mapped to the shared messages.
ERROR_NAMES = {
    "PERMISSION_DENIED": "denied", "TABLE_NOT_FOUND": "no_table", "SCHEMA_NOT_FOUND": "no_table", "COLUMN_NOT_FOUND": "no_column",
    "CATALOG_NOT_FOUND": "no_database", "SYNTAX_ERROR": "syntax", "TYPE_MISMATCH": "syntax", "FUNCTION_NOT_FOUND": "syntax",
    "EXPRESSION_NOT_AGGREGATE": "syntax", "DUPLICATE_COLUMN_NAME": "duplicate", "MISSING_COLUMN_NAME": "unnamed",
    "EXCEEDED_TIME_LIMIT": "timeout", "QUERY_QUEUE_FULL": "busy", "CLUSTER_OUT_OF_MEMORY": "busy", "SERVER_STARTING_UP": "busy",
    "SERVER_SHUTTING_DOWN": "busy", "NO_NODES_AVAILABLE": "busy",
}
STATUSES = {"401": "auth", "403": "auth", "429": "busy", "502": "busy", "503": "busy", "504": "busy"}


class _Pinned(HTTPAdapter):
    """Connects to the checked address only, while the certificate is still verified against the host name."""

    def __init__(self, host: str, address: str) -> None:
        self.host, self.address, self.cut = host, address, False
        super().__init__(max_retries=0)

    def init_poolmanager(self, *args, **kw):
        super().init_poolmanager(*args, **kw, server_hostname=self.host, assert_hostname=self.host)

    def build_connection_pool_key_attributes(self, request, verify, cert=None):
        where, tls = super().build_connection_pool_key_attributes(request, verify, cert)
        return {**where, "host": self.address}, tls

    def send(self, request, **kw):
        if self.cut:
            raise OperationalError("connection closed")
        request.headers["Host"] = request.url.split("/")[2]
        reply = super().send(request, **{**kw, "stream": True})
        body = bytearray()
        for chunk in reply.iter_content(65_536):
            body += chunk
            if self.cut or len(body) > MAX_REPLY_BYTES:
                reply.close()
                raise OperationalError("connection closed" if self.cut else "reply too large")
        reply._content = bytes(body)
        return reply


class _Request(TrinoRequest):
    """The driver's protocol, with every bad reply raised as a database error so it gets a plain message."""

    @staticmethod
    def raise_response_error(http_response):
        raise OperationalError(f"error {http_response.status_code}")  # the body is the server's own text: leave it out

    def process(self, http_response):
        try:
            status = super().process(http_response)
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            raise OperationalError(UNEXPECTED) from e
        if not isinstance(status.rows, list):  # spooled results: links to storage we haven't checked
            raise OperationalError(UNEXPECTED)
        return status

    def unauthenticated(self):
        raise OperationalError(UNEXPECTED)  # only used to download spooled results


class _Connection(TrinoConnection):
    def _create_request(self):
        return _Request(
            self.host, self.port, self._client_session, self._http_session, self.http_scheme, self.auth,
            self.max_attempts, self.request_timeout,
        )


class Trino(Connector):
    kind = "trino"
    label = "Trino"
    default_port = 443
    dialect = "trino"
    listed = False  # offered once the live backend has it; the catalog entry changes with it
    capabilities = Capabilities(schemas=True, delete_detection=False, ssl_modes=("verify-full",), client_certificates=True)
    system_schemas = frozenset({"information_schema"})
    blocked_functions = frozenset({"table"})  # TABLE(catalog.system.query(...)) runs any SQL on the database behind Trino
    savepoints = False
    messages = {
        "tls": "The secure connection failed. Check that Trino serves HTTPS on this port. If its certificate comes from a private authority, add the CA certificate.",
        "no_database": "This Trino catalog doesn't exist, or this user can't see it.",
        "busy": "Trino is busy or restarting. Try again in a moment.",
        "timeout": "Trino stopped the query because it ran too long. Pick fewer columns or add a filter.",
        "too_large": "Trino sent more data in one reply than Vyuham can take. Pick fewer or smaller columns.",
        "not_trino": "That address answered, but not the way Trino does. Check the host and port. Results stored outside Trino (spooling) aren't supported.",
        "failed": "Trino couldn't finish this query. Its web page shows the reason.",
    }

    def validate(self, spec):
        if spec.database.lower() in HIDDEN_CATALOGS:
            raise ConnectorError("Connect to the catalog that holds your data, not one of Trino's own.")
        if ":" in spec.username:
            raise ConnectorError("A Trino username can't contain a colon.")

    def create_engine(self, spec, address, on_connect, pooled=False):
        host = spec.host.strip().lower().rstrip(".")
        limit = (INTERACTIVE_DEADLINE if pooled else SESSION_DEADLINE) + GRACE_SECONDS

        def connect():
            http = Session()
            http.trust_env = False  # no proxy, .netrc or CA bundle from our own environment
            http.max_redirects = 0
            http.verify = pem_file(spec.ssl_ca) if spec.ssl_ca else (ca_file() or True)
            if spec.ssl_cert and spec.ssl_key:
                http.cert = (pem_file(spec.ssl_cert), pem_file(spec.ssl_key))
            http.adapters.clear()  # nothing but this server can be reached
            http.mount(f"https://{host}:{spec.port}/", _Pinned(host, address))
            return on_connect(_Connection(
                host=host, port=spec.port, http_scheme="https", user=spec.username, http_session=http,
                auth=BasicAuthentication(spec.username, spec.password), catalog=spec.database, source="vyuham-sync",
                session_properties={"query_max_run_time": f"{limit}s"}, request_timeout=(CONNECT_TIMEOUT, READ_TIMEOUT),
                max_attempts=1,  # retries belong to the sync engine; the driver's would wait as long as the server says
                encoding=None, timezone="UTC", legacy_prepared_statements=False,
            ))

        return create_engine("trino://", **pool_args(pooled), creator=connect)

    def begin(self, conn):
        """Trino signs in with the first query, so ask for the one thing worth checking: the catalog."""
        seen = [r[0] for r in conn.exec_driver_sql("SHOW CATALOGS").all()]
        catalog = conn.connection.dbapi_connection.catalog
        if catalog.lower() not in seen:
            others = [c for c in seen if c not in HIDDEN_CATALOGS]
            hint = f" It can see: {', '.join(others[:10])}." if others else ""
            raise ConnectorError(f"There's no catalog called “{catalog}” that this user can see.{hint}")

    def interrupt(self, raw) -> None:
        for adapter in raw._http_session.adapters.values():
            adapter.cut = True  # the next request, or the next part of this reply, ends it

    def list_tables(self, conn):
        rows = conn.exec_driver_sql(
            "SELECT table_schema, table_name, table_type FROM information_schema.tables WHERE table_schema <> 'information_schema'"
        ).all()
        return [(schema, name, "view" if kind == "VIEW" else "table") for schema, name, kind in rows]

    def list_columns(self, conn, schema, name):
        rows = conn.exec_driver_sql(
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
            "WHERE table_schema = ? AND table_name = ? ORDER BY ordinal_position", (schema, name),
        ).all()
        return [{"name": c, "type": t, "nullable": n != "NO", "primary_key": False} for c, t, n in rows]

    def message_key(self, message):
        if m := re.match(r"Trino\w+\(type=\w+, name=(\w+)", message):
            return ERROR_NAMES.get(m[1], "failed")
        if m := re.match(r"error (\d{3})", message):
            return STATUSES.get(m[1], "not_trino")
        plain = message.lower()
        if UNEXPECTED in plain or "empty response" in plain or "redirects" in plain or "no connection adapters" in plain:
            return "not_trino"
        if "reply too large" in plain:
            return "too_large"
        if "connection closed" in plain:
            return "lost"
        if plain.startswith(("failed to execute", "failed to fetch")):  # the network, in the words of requests
            return "tls" if "sslerror" in plain else "unreachable" if "timed out" in plain else "refused" if "refused" in plain else "lost"
        return None

    def is_system_table(self, table: exp.Table) -> bool:
        # Catalogs are named by the customer, often "mysql" or "pg_...", so only Trino's own names count.
        return bool({table.db.lower(), table.catalog.lower()} & (HIDDEN_CATALOGS | {"information_schema", "pg_catalog"}))

    def check_query(self, root: exp.Expression) -> None:
        for cast in root.find_all(exp.Cast):
            # DECIMAL '1.23' is regenerated as CAST('1.23' AS DECIMAL), which Trino rounds to 1.
            if cast.to.this == exp.DataType.Type.DECIMAL and not cast.to.expressions:
                raise QueryProblem("Give DECIMAL a size, such as CAST('1.23' AS DECIMAL(10, 2)). Without one, Trino drops the decimals.")


register(Trino())
