"""Trino against a real server. Skipped unless this points at a disposable one, signed in as someone who may write:

    TEST_TRINO_ADMIN_URL=trino://admin:password@localhost:8443/memory
    TEST_TRINO_READER_PASSWORD=...   the password of `reader`, who may only read
    TEST_TRINO_CA=/path/to/ca.pem    what the server's certificate is checked against

The fixture creates (and drops) the schema memory.vyuham_live. CI starts the server (.github/workflows/ci.yml).
"""

import os

import pytest
from sqlalchemy.engine import make_url

from app.config import get_settings
from app.connectors import base
from app.connectors.base import ConnectorError, ConnSpec, QueryProblem, session
from app.connectors.extract import count_rows, extract, source_columns, stream
from app.connectors.introspect import list_columns, list_tables, preview
from app.ingest import profile_frame

SCHEMA = "vyuham_live"
ORDERS = f"{SCHEMA}.orders"


@pytest.fixture(scope="module")
def server():
    url = os.environ.get("TEST_TRINO_ADMIN_URL")
    if not url:
        pytest.skip("TEST_TRINO_ADMIN_URL is not set")
    from trino.auth import BasicAuthentication
    from trino.dbapi import connect

    u = make_url(url)
    con = connect(host=u.host, port=u.port, user=u.username, http_scheme="https", catalog="memory",
                  auth=BasicAuthentication(u.username, u.password), verify=os.environ["TEST_TRINO_CA"])

    def run(*statements):
        for s in statements:
            con.cursor().execute(s).fetchall()

    drop = (f"DROP VIEW IF EXISTS {SCHEMA}.big_orders", f"DROP TABLE IF EXISTS {ORDERS}", f"DROP SCHEMA IF EXISTS {SCHEMA}")
    run(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}", *drop[:2],
        f"CREATE TABLE {ORDERS} AS SELECT CAST(n AS integer) AS id, 'Müller ' || CAST(n AS varchar) AS customer,"
        " CAST(n * 1.5 AS decimal(10, 2)) AS amount, n % 2 = 1 AS paid, uuid() AS ref,"
        " TIMESTAMP '2026-01-01 00:00:00.123456' + n * INTERVAL '1' MINUTE AS updated_at FROM UNNEST(sequence(1, 250)) AS t(n)",
        f"CREATE VIEW {SCHEMA}.big_orders AS SELECT * FROM {ORDERS} WHERE amount > 100")
    yield u
    run(*drop)


@pytest.fixture
def spec(server, monkeypatch):
    monkeypatch.setattr(get_settings(), "connections_allow_private", True)
    with open(os.environ["TEST_TRINO_CA"], encoding="ascii") as f:
        ca = f.read()

    def make(**changes):
        fields = {"kind": "trino", "host": server.host, "port": server.port, "database": "memory", "username": "reader",
                  "password": os.environ["TEST_TRINO_READER_PASSWORD"], "ssl_mode": "verify-full", "ssl_ca": ca}
        return ConnSpec(**{**fields, **changes})

    yield make
    base.POOLS.clear()


def test_lists_tables_columns_and_previews(spec):
    tables = {t.key: t for t in list_tables(spec())}
    assert tables[ORDERS].kind == "table" and tables[f"{SCHEMA}.big_orders"].kind == "view"
    assert not any(t.schema == "information_schema" for t in tables.values())
    columns = {c["name"]: c["type"] for c in list_columns(spec(), ORDERS)}
    assert list(columns) == ["id", "customer", "amount", "paid", "ref", "updated_at"]
    assert (columns["amount"], columns["updated_at"]) == ("decimal(10,2)", "timestamp(6)")
    assert len(preview(spec(), ORDERS)) == 50


def test_reads_tables_and_queries(spec):
    frame = extract(spec(), table=ORDERS)
    assert len(frame) == 250 and "Müller 7" in set(frame["customer"])
    assert float(frame.set_index("id")["amount"][3]) == 4.5
    assert len(profile_frame(frame, len(frame)).frame) == 250
    frame = extract(spec(), query=f"SELECT id, ' :x 50%?' AS label FROM {ORDERS} WHERE id < 4 -- first rows")
    assert sorted(frame["id"]) == [1, 2, 3] and set(frame["label"]) == {" :x 50%?"}
    assert len(extract(spec(), query="SELECT name FROM tpch.tiny.nation")) == 25  # another catalog this user can read
    assert source_columns(spec(), query=f"SELECT id, customer FROM {ORDERS}") == ["id", "customer"]
    assert source_columns(spec(), table=ORDERS)[0] == "id"
    assert count_rows(spec(), table=ORDERS) == 250
    assert count_rows(spec(), query=f"WITH few AS (SELECT id FROM {ORDERS} WHERE id <= 10) SELECT id FROM few") == 10
    assert len(extract(spec(), table=ORDERS, columns=["id", "paid"]).columns) == 2
    with pytest.raises(QueryProblem, match="more than 100 rows"):
        extract(spec(), table=ORDERS, max_rows=100)


def test_reads_many_pages(spec):
    frames = list(stream(spec(), query="SELECT orderkey, comment FROM tpch.tiny.lineitem", batch=20_000))
    assert sum(len(f) for f in frames) == count_rows(spec(), query="SELECT orderkey FROM tpch.tiny.lineitem") > 60_000


def test_incremental_reads_resume_after_the_cursor_exactly(spec):
    everything = list(stream(spec(), table=ORDERS, cursor="updated_at", batch=100))
    assert [len(b) for b in everything] == [100, 100, 50]
    mark = everything[-1]["updated_at"].iloc[-3]
    assert mark.microsecond == 123456  # microseconds survive, so the next sync doesn't re-read rows
    rest = [r for b in stream(spec(), table=ORDERS, cursor="updated_at", after=mark.to_pydatetime()) for r in b["id"]]
    assert rest == [249, 250]
    from_query = stream(spec(), query=f"SELECT id, updated_at FROM {ORDERS} WHERE customer LIKE '%ller%'", cursor="id", after=247, limit=2)
    assert [r for b in from_query for r in b["id"]] == [248, 249]


def test_a_reader_cannot_write(spec):
    with pytest.raises(QueryProblem, match="isn't allowed"):
        with session(spec()) as conn:
            conn.exec_driver_sql(f"DROP TABLE {ORDERS}").all()
    assert count_rows(spec(), table=ORDERS) == 250


def test_slow_queries_are_stopped(spec, monkeypatch):
    monkeypatch.setattr(base, "SESSION_DEADLINE", 4)
    with pytest.raises(QueryProblem, match="too long to answer"):
        extract(spec(), query="SELECT count(*) AS n FROM tpch.sf1000.lineitem a CROSS JOIN tpch.sf1000.lineitem b WHERE a.partkey + b.partkey < 0")


@pytest.mark.parametrize("changes,expected", [
    ({"password": "definitely-wrong"}, "username or password"),
    ({"username": "no_such_user"}, "username or password"),
    ({"database": "no_such_catalog"}, "no catalog called.*memory"),
    ({"port": 1}, "refused|in time"),
    ({"ssl_ca": None}, "secure connection failed"),
])
def test_connection_failures_are_explained(spec, changes, expected):
    with pytest.raises(ConnectorError, match=expected) as e:
        list_tables(spec(**changes))
    assert "definitely-wrong" not in str(e.value)


@pytest.mark.parametrize("query,expected", [
    ("SELECT * FROM vyuham_live.missing", "doesn't exist"),
    ("SELECT missing FROM vyuham_live.orders", "column that doesn't exist"),
    ("SELECT id + customer AS x FROM vyuham_live.orders", "Check the SQL"),
])
def test_query_mistakes_are_explained(spec, query, expected):
    with pytest.raises(QueryProblem, match=expected):
        extract(spec(), query=query)
