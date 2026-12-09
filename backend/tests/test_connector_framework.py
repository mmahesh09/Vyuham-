"""The connector framework: the DataSource interface, the interactive pool, encrypted secrets and
certificates, and catalog discovery. Database calls run real SQL through the SQLite test connector."""

import sqlite3
from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.connectors import base as connector_base
from app.connectors import registry
from app.connectors.base import POOLS, ConnectorError, ConnSpec, QueryProblem, spec_for
from app.connectors.source import DatabaseSource, FileSource
from app.crypto import decrypt
from app.ingest import UploadOptions
from app.connectors.files import ColumnMapping
from app.models import Connection, ConnectionSchema, ConnectionSecret, ConnectionTable
from tests.conftest import set_role
from tests.sqlite_source import KIND, SQLiteSource
from tests.test_datasets import sign_in

CA = "-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUQ\n-----END CERTIFICATE-----\n"
KEY = "-----BEGIN PRIVATE KEY-----\nMIGHAgEAMBMGByqGSM49\n-----END PRIVATE KEY-----\n"
PG = {"kind": "postgres", "host": "db.example.com", "port": 5432, "database": "shop", "username": "reader"}


@pytest.fixture
def shop(tmp_path, monkeypatch):
    registry.register(SQLiteSource())
    monkeypatch.setattr(get_settings(), "connections_key", Fernet.generate_key().decode())
    path = tmp_path / "shop.sqlite"
    db = sqlite3.connect(path)
    db.executescript(
        """
        CREATE TABLE orders (id INTEGER PRIMARY KEY, customer TEXT NOT NULL, amount REAL, region TEXT);
        INSERT INTO orders VALUES (1, 'Acme', 100.0, 'eu'), (2, 'Bolt', 250.0, 'us'), (3, 'Acme', 75.0, 'eu');
        CREATE TABLE customers (id INTEGER, name TEXT);
        CREATE VIEW big_orders AS SELECT * FROM orders WHERE amount > 90;
        """
    )
    db.commit()
    yield path
    db.close()
    POOLS.clear()
    registry.unregister(KIND)


def _spec(path: Path, **kw) -> ConnSpec:
    return ConnSpec(KIND, "local", 1, str(path), "reader", "x", **kw)


# ---------- DataSource over a database ----------


def test_database_source_lifecycle(shop):
    with DatabaseSource(_spec(shop)) as src:
        info = src.test_connection()
        assert info["ok"] and info["tables"] == 2 and info["views"] == 1
        assert src.discover_schemas() == [""]
        tables = {t.key: t for t in src.discover_tables()}
        assert set(tables) == {"orders", "customers", "big_orders"}
        assert tables["big_orders"].kind == "view"
        cols = src.get_schema("orders")
        assert [c["name"] for c in cols] == ["id", "customer", "amount", "region"]
        assert cols[0]["primary_key"] and not cols[1]["nullable"]
        preview = src.preview_data("orders", limit=2)
        assert len(preview) == 2 and list(preview.columns) == ["id", "customer", "amount", "region"]
        batches = list(src.extract_data(table="orders", cursor="id", after=1, batch=1))
        assert [int(b["id"].iloc[0]) for b in batches] == [2, 3]


def test_database_source_errors_are_connector_errors(shop):
    with DatabaseSource(_spec(shop)) as src:
        with pytest.raises(QueryProblem, match="no table or view"):
            src.get_schema("nope")
    with pytest.raises(ConnectorError):
        with DatabaseSource(_spec(shop.parent / "missing" / "x.sqlite")) as src:
            src.discover_tables()


def test_close_is_idempotent(shop):
    src = DatabaseSource(_spec(shop))
    src.connect()
    src.close()
    src.close()


# ---------- the interactive pool ----------


def test_interactive_calls_reuse_one_pool_per_connection(shop, monkeypatch):
    made = []
    real = SQLiteSource.create_engine

    def counting(self, spec, address, on_connect, pooled=False):
        made.append(pooled)
        return real(self, spec, address, on_connect, pooled)

    monkeypatch.setattr(SQLiteSource, "create_engine", counting)
    spec = _spec(shop)
    for _ in range(3):
        with DatabaseSource(spec) as src:
            src.discover_tables()
    assert made == [True]  # one pooled engine, reused
    connector_base.forget(spec)
    with DatabaseSource(spec) as src:
        src.discover_tables()
    assert made == [True, True]  # forgotten: a fresh pool


def test_changed_details_never_reuse_a_pool(shop):
    with DatabaseSource(_spec(shop)) as src:
        src.discover_tables()
    with DatabaseSource(ConnSpec(KIND, "local", 1, str(shop), "reader", "other-password")) as src:
        src.discover_tables()
    assert len(POOLS) == 2


def test_idle_pools_are_closed(shop, monkeypatch):
    with DatabaseSource(_spec(shop)) as src:
        src.discover_tables()
    monkeypatch.setattr(connector_base, "POOL_IDLE_SECONDS", -1)
    with DatabaseSource(_spec(shop)) as src:  # the lookup sweeps the idle one, then makes a new one
        src.discover_tables()
    assert len(POOLS) == 1


def test_syncs_do_not_use_the_pool(shop):
    from app.connectors.extract import stream

    list(stream(_spec(shop), table="orders"))
    assert len(POOLS) == 0


# ---------- certificates ----------


def test_certificates_are_validated():
    with pytest.raises(ConnectorError, match="PEM"):
        ConnSpec(**PG, password="p", ssl_mode="verify-ca", ssl_ca="not a certificate")
    with pytest.raises(ConnectorError, match="needs the server's CA"):
        ConnSpec(**PG, password="p", ssl_mode="verify-ca")
    with pytest.raises(ConnectorError, match="both the client certificate and its key"):
        ConnSpec(**PG, password="p", ssl_cert=CA)
    with pytest.raises(ConnectorError, match="need SSL"):
        ConnSpec(**PG, password="p", ssl_mode="disable", ssl_ca=CA)
    with pytest.raises(ConnectorError, match="don't take certificates"):
        ConnSpec("mysql", "db.example.com", 3306, "shop", "reader", "p", ssl_ca=CA)
    ok = ConnSpec(**PG, password="p", ssl_mode="verify-ca", ssl_ca=CA, ssl_cert=CA, ssl_key=KEY)
    assert "BEGIN" not in repr(ok)  # kept out of logs


def test_pem_files_are_private(tmp_path):
    import os
    import stat

    path = connector_base.pem_file(KEY)
    assert Path(path).read_text().startswith("-----BEGIN PRIVATE KEY")
    assert connector_base.pem_file(KEY) == path  # named by content
    if os.name == "posix":
        assert stat.S_IMODE(os.stat(path).st_mode) == 0o600
        assert stat.S_IMODE(os.stat(os.path.dirname(path)).st_mode) == 0o700


def test_postgres_engine_gets_certificate_files(monkeypatch):
    from app.connectors.postgres import Postgres

    captured = {}

    def fake_create_engine(url, connect_args, **kw):
        captured.update(connect_args)
        captured["pool"] = kw

        class E:
            pass

        return E()

    monkeypatch.setattr("app.connectors.postgres.create_engine", fake_create_engine)
    monkeypatch.setattr("app.connectors.postgres.event.listens_for", lambda *a, **k: (lambda f: f))
    spec = ConnSpec(**PG, password="p", ssl_mode="verify-ca", ssl_ca=CA, ssl_cert=CA, ssl_key=KEY)
    Postgres().create_engine(spec, "203.0.113.5", lambda raw: raw, pooled=True)
    assert captured["sslmode"] == "verify-ca"
    assert Path(captured["sslrootcert"]).read_text().strip() == CA.strip()
    assert Path(captured["sslkey"]).read_text().strip() == KEY.strip()
    assert captured["pool"]["pool_size"] == connector_base.POOL_SIZE
    assert "pool_pre_ping" not in captured["pool"]  # session() pings under its own deadline instead


# ---------- the API: secrets, certificates, catalog ----------


@pytest.fixture
def fake_check(monkeypatch):
    """Connection checks always succeed (the server is fake); everything stored is real."""
    monkeypatch.setattr(get_settings(), "connections_key", Fernet.generate_key().decode())
    monkeypatch.setattr("app.routers.connections.list_tables", lambda spec: [])


def test_secrets_live_in_their_own_table_and_are_never_returned(client, engine, fake_check):
    sign_in(client, engine)
    r = client.post("/connections", json={
        **PG, "name": "Shop", "password": "s3cret", "ssl_mode": "verify-ca", "ssl_ca": CA, "ssl_cert": CA, "ssl_key": KEY,
    })
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["has_ssl_ca"] and body["has_client_cert"]
    assert "s3cret" not in r.text and "BEGIN" not in r.text
    listed = client.get("/connections").text
    assert "s3cret" not in listed and "BEGIN" not in listed
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        secret = db.get(ConnectionSecret, body["id"])
        assert decrypt(secret.password_enc) == "s3cret"
        assert decrypt(secret.ssl_key_enc) == KEY
        assert "BEGIN" not in secret.ssl_key_enc  # encrypted at rest
        conn = db.get(Connection, body["id"])
        assert decrypt(conn.secret_enc) == "s3cret"  # the old column is still written, for rollback
        spec = spec_for(conn)
        assert spec.ssl_ca == CA and spec.ssl_key == KEY


def test_connections_saved_before_the_secrets_table_still_work(client, engine, fake_check):
    from app.crypto import encrypt

    ws = sign_in(client, engine)
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        conn = Connection(workspace_id=ws, name="Old", secret_enc=encrypt("legacy"), ssl_mode="require", **PG)
        db.add(conn)
        db.commit()
        assert conn.secret is None and spec_for(conn).password == "legacy"


def test_certificates_can_be_removed_and_downgrades_need_the_password(client, engine, fake_check):
    sign_in(client, engine)
    cid = client.post("/connections", json={**PG, "name": "Shop", "password": "p", "ssl_mode": "verify-full", "ssl_ca": CA}).json()["id"]
    r = client.patch(f"/connections/{cid}", json={"ssl_mode": "verify-ca"})
    assert r.status_code == 422 and "password again" in r.json()["detail"]
    r = client.patch(f"/connections/{cid}", json={"ssl_ca": ""})
    assert r.status_code == 200 and r.json()["has_ssl_ca"] is False
    r = client.patch(f"/connections/{cid}", json={"ssl_mode": "verify-ca", "password": "p"})
    assert r.status_code == 422 and "CA certificate" in r.json()["detail"]


def test_test_endpoint_reuses_stored_certificates(client, engine, monkeypatch):
    monkeypatch.setattr(get_settings(), "connections_key", Fernet.generate_key().decode())
    seen = []

    def check(spec):
        seen.append(spec)
        return []

    monkeypatch.setattr("app.routers.connections.list_tables", check)
    sign_in(client, engine)
    cid = client.post("/connections", json={**PG, "name": "Shop", "password": "p", "ssl_mode": "verify-ca", "ssl_ca": CA}).json()["id"]
    r = client.post("/connections/test", json={**PG, "ssl_mode": "verify-ca", "connection_id": cid})
    assert r.json()["ok"], r.text
    assert seen[-1].ssl_ca == CA and seen[-1].password == "p"
    # A different host must not receive the stored password or certificates.
    r = client.post("/connections/test", json={**PG, "host": "evil.example.com", "ssl_mode": "verify-ca", "connection_id": cid})
    assert r.json()["ok"] is False and "password again" in r.json()["message"]


def _sqlite_connection(client, engine, path) -> tuple[str, str]:
    ws = sign_in(client, engine)
    r = client.post("/connections", json={
        "name": "Shop", "kind": KIND, "host": "local", "port": 1, "database": str(path), "username": "reader",
        "password": "x", "ssl_mode": "require",
    })
    assert r.status_code == 201, r.text
    return ws, r.json()["id"]


def test_discover_records_the_catalog(client, engine, shop):
    ws, cid = _sqlite_connection(client, engine, shop)
    assert client.get(f"/connections/{cid}/catalog").json()["discovered_at"] is None
    cat = client.post(f"/connections/{cid}/discover").json()
    assert cat["discovered_at"] is not None
    assert cat["schemas"] == [{"name": "", "table_count": 2, "view_count": 1}]
    assert {t["key"]: t["kind"] for t in cat["tables"]} == {"big_orders": "view", "customers": "table", "orders": "table"}
    assert all(t["columns"] is None for t in cat["tables"])

    cols = client.get(f"/connections/{cid}/columns", params={"table": "orders"}).json()
    assert [c["name"] for c in cols] == ["id", "customer", "amount", "region"]
    cached = {t["key"]: t for t in client.get(f"/connections/{cid}/catalog").json()["tables"]}
    assert [c["name"] for c in cached["orders"]["columns"]] == ["id", "customer", "amount", "region"]

    # Tables that disappear are removed; columns of tables that stay are kept.
    db = sqlite3.connect(shop)
    db.execute("DROP TABLE customers")
    db.commit()
    db.close()
    cat = client.post(f"/connections/{cid}/discover").json()
    assert {t["key"] for t in cat["tables"]} == {"big_orders", "orders"}
    assert next(t for t in cat["tables"] if t["key"] == "orders")["columns"] is not None


def test_catalog_is_workspace_scoped_and_deleted_with_the_connection(client, engine, shop):
    ws, cid = _sqlite_connection(client, engine, shop)
    client.post(f"/connections/{cid}/discover")
    sign_in(client, engine, uid="u2", token="tok-2")
    assert client.get(f"/connections/{cid}/catalog").status_code == 404
    assert client.post(f"/connections/{cid}/discover").status_code == 404
    client.cookies.set("better-auth.session_token", "tok-1")  # back to the owner
    assert client.delete(f"/connections/{cid}").status_code == 204
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert db.scalars(select(ConnectionTable)).all() == []
        assert db.scalars(select(ConnectionSchema)).all() == []
        assert db.scalars(select(ConnectionSecret)).all() == []


def test_viewers_cannot_discover(client, engine, shop):
    _, cid = _sqlite_connection(client, engine, shop)
    set_role(engine, role="viewer")
    assert client.post(f"/connections/{cid}/discover").status_code == 403
    assert client.get(f"/connections/{cid}/catalog").status_code == 403


# ---------- DataSource over an uploaded file ----------


def test_file_source_reads_with_upload_options(tmp_path):
    path = tmp_path / "u.csv"
    path.write_bytes(b"id;Amt;note\n1;10;a\n2;20;b\n3;30;c\n")
    options = UploadOptions(mapping=(ColumnMapping("Amt", name="amount", type="number"), ColumnMapping("note", skip=True)))
    with FileSource(path, "orders.csv", options) as src:
        assert src.test_connection()["ok"]
        assert [t.key for t in src.discover_tables()] == ["data"]
        assert [c["name"] for c in src.get_schema("data")] == ["id", "amount"]
        assert len(src.preview_data("data", 2)) == 2
        batches = list(src.extract_data(cursor="id", after=1, batch=1))
        assert [int(b["id"].iloc[0]) for b in batches] == [2, 3]
        with pytest.raises(QueryProblem):
            src.get_schema("other")


def test_file_source_missing_file_is_a_clear_error(tmp_path):
    with pytest.raises(ConnectorError, match="no longer stored"):
        FileSource(tmp_path / "gone.csv", "gone.csv").connect()


def test_a_pooled_connection_that_died_is_replaced(shop):
    spec = _spec(shop)
    with DatabaseSource(spec) as src:
        src.discover_tables()
    engine = POOLS.get(spec)
    pooled = engine.pool._pool.queue[0].dbapi_connection  # the idle connection the next call borrows
    pooled.close()  # the server went away while it sat in the pool
    with DatabaseSource(spec) as src:
        assert {t.key for t in src.discover_tables()} >= {"orders"}
