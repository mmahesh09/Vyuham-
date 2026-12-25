"""Trino against a stand-in server that misbehaves on purpose (tests/test_trino_live.py uses a real one)."""

import datetime
import ipaddress
import json
import ssl
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from app.config import get_settings
from app.connectors import base
from app.connectors.base import ConnectorError, ConnSpec, QueryProblem
from app.connectors.extract import extract, validate_query
from app.connectors.introspect import list_tables

HOST = "trino.example.test"  # never in DNS: reaching the server at all proves the checked address is used


def make_certificate(tmp_path):
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, HOST)])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(1)
        .not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName(HOST)]), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True).sign(key, hashes.SHA256())
    )
    pem = cert.public_bytes(serialization.Encoding.PEM).decode()
    private = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    path = tmp_path / "server.pem"
    path.write_text(pem + private)
    return pem, path


def page(columns=("Catalog",), rows=(), **extra):
    kind = {"rawType": "varchar", "arguments": [{"kind": "LONG", "value": 20}]}
    return {
        "id": "q1", "infoUri": "https://x/", "stats": {"state": "RUNNING"}, "data": [list(r) for r in rows],
        "columns": [{"name": c, "type": "varchar", "typeSignature": kind} for c in columns], **extra,
    }


@pytest.fixture
def trino(tmp_path, monkeypatch):
    """`trino.answer(sql)` decides each reply: a page (dict), or (status, headers, body)."""
    pem, path = make_certificate(tmp_path)

    class Handler(BaseHTTPRequestHandler):
        def reply(self):
            sql = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
            server.seen.append((self.command, self.path, self.headers["Host"], sql))
            out = page(rows=[["shop"], ["system"]]) if sql == "SHOW CATALOGS" else server.answer(sql or self.path)
            status, headers, body = out if isinstance(out, tuple) else (200, {}, json.dumps(out))
            self.send_response(status)
            for k, v in {**headers, "Content-Length": str(len(body.encode()))}.items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body.encode())

        do_GET = do_POST = do_DELETE = do_HEAD = reply

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(path)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    server.seen, server.answer = [], lambda sql: page(rows=[["a"]])
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(get_settings(), "connections_allow_private", True)
    monkeypatch.setattr(base, "resolve_public", lambda host: "127.0.0.1")

    def spec(**changes):
        fields = {"kind": "trino", "host": HOST, "port": server.server_port, "database": "shop", "username": "reader",
                  "password": "s3cret-pw", "ssl_mode": "verify-full", "ssl_ca": pem}
        return ConnSpec(**{**fields, **changes})

    server.spec = spec
    yield server
    base.POOLS.clear()
    server.shutdown()
    server.server_close()


def test_reads_pages_from_the_checked_address(trino):
    def answer(sql):
        if sql.startswith("/v1/next"):
            return page(["name"], [["b"], ["c"]])
        return page(["name"], [["a"]], nextUri=f"https://{HOST}:{trino.server_port}/v1/next/1")

    trino.answer = answer
    assert list(extract(trino.spec(), query="SELECT name FROM people")["name"]) == ["a", "b", "c"]
    assert {host for _, _, host, _ in trino.seen} == {f"{HOST}:{trino.server_port}"}


@pytest.mark.parametrize("elsewhere", ["http://169.254.169.254/latest", "https://127.0.0.1:1/x", f"https://{HOST}.evil.test/x"])
def test_never_follows_the_server_to_another_address(trino, elsewhere):
    trino.answer = lambda sql: page(["name"], [], nextUri=elsewhere)
    with pytest.raises(QueryProblem, match="not the way Trino does"):
        extract(trino.spec(), query="SELECT 1 AS name")
    trino.answer = lambda sql: (307, {"Location": elsewhere}, "")
    with pytest.raises(QueryProblem, match="not the way Trino does"):
        extract(trino.spec(), query="SELECT 1 AS name")


def test_results_stored_elsewhere_are_refused(trino):
    def answer(sql):
        if sql.startswith("/v1/next"):
            segment = {"type": "spooled", "uri": f"https://{HOST}:{trino.server_port}/stolen", "ackUri": "http://10.0.0.1/", "metadata": {}}
            return {**page(["name"]), "data": {"encoding": "json", "segments": [segment]}}
        return page(["name"], [], nextUri=f"https://{HOST}:{trino.server_port}/v1/next/1")

    trino.answer = answer
    with pytest.raises(QueryProblem, match="not the way Trino does"):
        extract(trino.spec(), query="SELECT 1 AS name")
    assert "/stolen" not in {path for _, path, _, _ in trino.seen}


@pytest.mark.parametrize("reply,expected", [
    ((401, {}, "bad s3cret-pw"), "username or password"),
    ((503, {"Retry-After": "3600"}, "wait"), "busy or restarting"),
    ((404, {}, "<html>private page</html>"), "not the way Trino does"),
    ((200, {}, "not json"), "not the way Trino does"),
    ((200, {}, "[]"), "not the way Trino does"),
    ((200, {}, ""), "not the way Trino does"),
    ((200, {}, json.dumps({"id": "q", "error": {"errorType": "USER_ERROR", "errorName": "TABLE_NOT_FOUND", "message": "row 'x'"}})), "doesn't exist"),
    ((200, {}, json.dumps({"id": "q", "error": {"errorType": "EXTERNAL", "errorName": "SOMETHING_NEW", "message": "row 'x'"}})), "couldn't finish"),
])
def test_bad_replies_get_a_plain_message_at_once(trino, reply, expected):
    trino.answer = lambda sql: reply
    started = time.monotonic()
    with pytest.raises(QueryProblem, match=expected) as e:
        extract(trino.spec(), query="SELECT 1 AS name")
    assert time.monotonic() - started < 10  # never waits as long as the server asks
    assert "s3cret-pw" not in str(e.value) and "private page" not in str(e.value) and "row 'x'" not in str(e.value)


def test_replies_too_large_for_our_memory_are_dropped(trino, monkeypatch):
    from app.connectors import trino as module

    monkeypatch.setattr(module, "MAX_REPLY_BYTES", 100_000)
    trino.answer = lambda sql: page(["name"], [["x" * 200_000]])
    with pytest.raises(QueryProblem, match="more data in one reply"):
        extract(trino.spec(), query="SELECT 1 AS name")


def test_a_query_that_never_ends_is_cut(trino, monkeypatch):
    monkeypatch.setattr(base, "SESSION_DEADLINE", 1)

    def answer(sql):
        time.sleep(0.05)
        return page(["name"], [], nextUri=f"https://{HOST}:{trino.server_port}/v1/next/1")

    trino.answer = answer
    with pytest.raises(QueryProblem, match="too long to answer"):
        extract(trino.spec(), query="SELECT 1 AS name")


def test_the_password_only_goes_to_a_server_we_can_verify(trino):
    with pytest.raises(ConnectorError, match="secure connection failed"):
        list_tables(trino.spec(ssl_ca=None))
    with pytest.raises(ConnectorError, match="secure connection failed"):
        list_tables(trino.spec(host="other.example.test"))  # a valid certificate for a different name
    assert trino.seen == []
    for mode in ("require", "disable"):
        with pytest.raises(ConnectorError, match="SSL must be verify-full"):
            trino.spec(ssl_mode=mode, ssl_ca=None)


def test_a_missing_catalog_names_the_ones_there(trino):
    with pytest.raises(ConnectorError, match="no catalog called “sales”.*It can see: shop.$"):
        list_tables(trino.spec(database="sales"))
    with pytest.raises(ConnectorError, match="Trino's own"):
        trino.spec(database="system")


def test_private_addresses_are_refused(monkeypatch):
    monkeypatch.setattr(get_settings(), "connections_allow_private", False)
    monkeypatch.setattr(base.socket, "getaddrinfo", lambda *a, **k: [(2, 1, 6, "", (str(ipaddress.ip_address("10.1.2.3")), 0))])
    spec = ConnSpec(kind="trino", host=HOST, port=443, database="shop", username="r", password="p", ssl_mode="verify-full")
    with pytest.raises(ConnectorError, match="private network"):
        list_tables(spec)


@pytest.mark.parametrize("sql", [
    "SELECT * FROM TABLE(pg.system.query(query => 'DELETE FROM orders'))",
    "SELECT * FROM system.runtime.queries",
    "SELECT * FROM shop.information_schema.tables",
    "CALL system.runtime.kill_query('x')",
    "EXECUTE IMMEDIATE 'DROP TABLE orders'",
    "SELECT DECIMAL '1.23' AS price",
    "INSERT INTO orders VALUES (1)",
    "SELECT 1; DROP TABLE orders",
])
def test_unsafe_queries_are_refused(sql):
    with pytest.raises(QueryProblem):
        validate_query(sql, "trino")


def test_customers_may_name_catalogs_after_databases():
    assert validate_query("SELECT * FROM mysql.shop.orders", "trino") == "SELECT * FROM mysql.shop.orders"
    assert validate_query("SELECT * FROM pg_prod.public.orders", "trino")
    with pytest.raises(QueryProblem):
        validate_query("SELECT * FROM mysql.user", "mysql")
