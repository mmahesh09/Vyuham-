"""SQL Server against a real server. Skipped unless this points at a disposable instance's admin login:

    TEST_SQLSERVER_ADMIN_URL=mssql://sa:password@127.0.0.1:1433/master

The fixture creates (and drops) a database `vyuham_live` with one table, one view and a read-only user.
"""

import os
import secrets

import pytest
from sqlalchemy.engine import make_url

from app.config import get_settings
from app.connectors import base
from app.connectors.base import ConnectorError, ConnSpec, QueryProblem
from app.connectors.extract import count_rows, extract, source_columns, stream
from app.connectors.introspect import Access, check_access, list_columns, list_tables, preview
from app.ingest import profile_frame

DB = "vyuham_live"


@pytest.fixture(scope="module")
def server():
    url = os.environ.get("TEST_SQLSERVER_ADMIN_URL")
    if not url:
        pytest.skip("TEST_SQLSERVER_ADMIN_URL is not set")
    import pymssql

    u = make_url(url)
    admin = {"server": u.host, "port": str(u.port or 1433), "user": u.username, "password": u.password, "autocommit": True}
    reader_password = f"Rd!{secrets.token_hex(12)}"

    def run(database, *statements):
        with pymssql.connect(database=database, **admin) as con:
            cur = con.cursor()
            for s in statements:
                cur.execute(s)

    drop = (f"IF DB_ID('{DB}') IS NOT NULL BEGIN ALTER DATABASE {DB} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE {DB} END",
            "IF SUSER_ID('vyuham_reader') IS NOT NULL DROP LOGIN vyuham_reader")
    run("master", *drop, f"CREATE DATABASE {DB}", f"CREATE LOGIN vyuham_reader WITH PASSWORD = '{reader_password}'")
    run(DB,
        "CREATE SCHEMA shop",
        "CREATE TABLE shop.orders (id INT PRIMARY KEY, customer NVARCHAR(50) NOT NULL, amount DECIMAL(10,2), paid BIT,"
        " ref UNIQUEIDENTIFIER, updated_at DATETIME2 NOT NULL)",
        "INSERT INTO shop.orders SELECT TOP (250) n, CONCAT(N'Müller ', n), n * 1.5, n % 2, NEWID(),"
        " DATEADD(MICROSECOND, 123456, DATEADD(MINUTE, n, CAST('2026-01-01' AS DATETIME2)))"
        " FROM (SELECT ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n FROM sys.all_objects) AS t ORDER BY n",
        "CREATE VIEW shop.big_orders AS SELECT * FROM shop.orders WHERE amount > 100",
        "CREATE USER vyuham_reader FOR LOGIN vyuham_reader",
        "ALTER ROLE db_datareader ADD MEMBER vyuham_reader")
    yield u, reader_password
    run("master", *drop)


@pytest.fixture
def spec(server, monkeypatch):
    monkeypatch.setattr(get_settings(), "connections_allow_private", True)
    u, password = server

    def make(**changes):
        fields = {"kind": "sqlserver", "host": u.host, "port": u.port or 1433, "database": DB, "username": "vyuham_reader",
                  "password": password, "ssl_mode": "require"}
        return ConnSpec(**{**fields, **changes})

    return make


def test_lists_tables_columns_and_previews(spec):
    tables = {t.key: t for t in list_tables(spec())}
    assert tables["shop.orders"].kind == "table" and tables["shop.big_orders"].kind == "view"
    columns = {c["name"]: c for c in list_columns(spec(), "shop.orders")}
    assert columns["id"]["primary_key"] and not columns["customer"]["nullable"] and "DECIMAL" in columns["amount"]["type"].upper()
    assert len(preview(spec(), "shop.orders")) == 50


def test_reads_tables_and_queries(spec):
    frame = extract(spec(), table="shop.orders")
    assert len(frame) == 250 and "Müller 7" in set(frame["customer"])
    assert len(profile_frame(frame, len(frame)).frame) == 250
    frame = extract(spec(), query="SELECT id, ' :x 50%' AS label FROM shop.orders WHERE id < 4 -- first rows")
    assert sorted(frame["id"]) == [1, 2, 3] and set(frame["label"]) == {" :x 50%"}
    assert source_columns(spec(), query="SELECT id, customer FROM shop.orders") == ["id", "customer"]
    assert count_rows(spec(), table="shop.orders") == 250
    assert count_rows(spec(), query="SELECT id FROM shop.orders WHERE id <= 10") == 10
    with pytest.raises(QueryProblem, match="no name"):
        count_rows(spec(), query="SELECT COUNT(*) FROM shop.orders")
    with pytest.raises(QueryProblem, match="more than 100 rows"):
        extract(spec(), table="shop.orders", max_rows=100)


def test_incremental_reads_resume_after_the_cursor_exactly(spec):
    everything = list(stream(spec(), table="shop.orders", cursor="updated_at", batch=100))
    assert [len(b) for b in everything] == [100, 100, 50]
    mark = everything[-1]["updated_at"].iloc[-3]
    assert mark.microsecond == 123456  # microseconds survive, so the next sync doesn't re-read rows
    rest = [r for b in stream(spec(), table="shop.orders", cursor="updated_at", after=mark.to_pydatetime()) for r in b["id"]]
    assert rest == [249, 250]
    from_query = stream(spec(), query="SELECT id, updated_at FROM shop.orders WHERE customer LIKE '%ller%'", cursor="id", after=247, limit=2)
    assert [r for b in from_query for r in b["id"]] == [248, 249]


def test_nothing_a_session_writes_is_kept(spec, server):
    from sqlalchemy import text

    from app.connectors.base import session

    u, _ = server
    with session(spec(username=u.username, password=u.password)) as conn:  # even for a login that may write
        conn.execute(text("DELETE FROM shop.orders"))
    assert count_rows(spec(), table="shop.orders") == 250
    with pytest.raises(QueryProblem, match="isn't allowed to read"):
        with session(spec()) as conn:
            conn.execute(text("DELETE FROM shop.orders"))


def test_a_login_that_can_write_is_noticed(spec, server):
    import pymssql

    u, _ = server
    assert check_access(spec()) == Access(can_write=False)
    assert check_access(spec(username=u.username, password=u.password)) == Access(can_write=True)
    with pymssql.connect(server=u.host, port=str(u.port or 1433), user=u.username, password=u.password, database=DB, autocommit=True) as con:
        cur = con.cursor()
        for right in ("INSERT ON shop.orders", "UPDATE ON shop.orders (amount)", "DELETE ON SCHEMA::shop", "ALTER ON shop.big_orders"):
            cur.execute(f"GRANT {right} TO vyuham_reader")
            assert check_access(spec()) == Access(can_write=True), right
            cur.execute(f"REVOKE {right} FROM vyuham_reader")
            assert check_access(spec()) == Access(can_write=False), right


def test_the_read_only_recipe_works(spec, server):
    import pymssql

    u, _ = server
    password = f"Rc!{secrets.token_hex(12)}"
    recipe = spec().connector.read_only_user_sql(spec()).replace("vyuham_reader", "vyuham_recipe").replace("choose-a-long-password", password)
    with pymssql.connect(server=u.host, port=str(u.port or 1433), user=u.username, password=u.password, database="master", autocommit=True) as con:
        cur = con.cursor()
        try:
            for line in recipe.splitlines():
                cur.execute(line)
            made = spec(username="vyuham_recipe", password=password)
            assert count_rows(made, table="shop.orders") == 250 and check_access(made) == Access(can_write=False)
        finally:
            cur.execute(f"USE {DB}; DROP USER IF EXISTS vyuham_recipe; IF SUSER_ID('vyuham_recipe') IS NOT NULL DROP LOGIN vyuham_recipe")


def test_slow_queries_are_stopped(spec, monkeypatch):
    from app.connectors import sqlserver

    monkeypatch.setattr(sqlserver, "STATEMENT_TIMEOUT_MS", 1000)
    with pytest.raises(QueryProblem):
        extract(spec(), query="SELECT COUNT(*) AS n FROM sys.all_columns a CROSS JOIN sys.all_columns b CROSS JOIN sys.all_columns c"
                .replace("sys.all_columns", "shop.orders") + " CROSS JOIN shop.orders d CROSS JOIN shop.orders e WHERE a.id + b.id + c.id + d.id + e.id < 0")


@pytest.mark.parametrize("changes,expected", [
    ({"password": "definitely-wrong"}, "username or password"),
    ({"username": "no_such_user"}, "username or password"),
    ({"database": "no_such_database"}, "no database|isn't allowed|username or password"),
    ({"port": 1}, "refused|in time"),
])
def test_connection_failures_are_explained(spec, changes, expected):
    with pytest.raises(ConnectorError, match=expected) as e:
        list_tables(spec(**changes))
    assert "definitely-wrong" not in str(e.value)


def test_required_ssl_really_encrypts(spec, server):
    from sqlalchemy import text

    from app.connectors.base import session

    u, _ = server
    with session(spec(username=u.username, password=u.password)) as conn:
        assert conn.execute(text("SELECT encrypt_option FROM sys.dm_exec_connections WHERE session_id = @@SPID")).scalar_one() == "TRUE"
    with pytest.raises(ConnectorError, match="require or disable"):
        spec(ssl_mode="verify-full")


