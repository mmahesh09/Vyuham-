"""Engines E2: DataFusion takes over from DuckDB on engine faults, with identical results and identical masking."""

from datetime import datetime

import duckdb
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import query
from app.config import get_settings
from app.engines import datafusion_engine, duckdb_engine, router
from app.engines.base import QueryError
from app.engines.datafusion_dialect import to_datafusion
from app.governance import DatasetAccess
from app.models import QueryExecution
from app.query import compile_spec, connect, run_sql
from tests.test_query import sales, sign_in, spec, upload  # noqa: F401  (fixture)


@pytest.fixture(autouse=True)
def fresh_breakers(monkeypatch):
    monkeypatch.setattr(router, "BREAKERS", {duckdb_engine.NAME: router.Breaker(), datafusion_engine.NAME: router.Breaker()})
    router.answered()


def _norm(rows):
    out = []
    for r in rows:
        out.append(tuple(round(v, 6) if isinstance(v, float) else (v.isoformat() if isinstance(v, datetime) else v) for v in r))
    return sorted(out, key=repr)


def _duckdb_fails(monkeypatch, kind="memory"):
    calls = []

    def failing(con, sql, params, op, **kw):
        calls.append(sql)
        if kind == "fault":
            raise duckdb.InternalException("engine broke")
        raise QueryError("That query needs too much memory. Try fewer groups or a filter.", kind=kind)

    monkeypatch.setattr(duckdb_engine, "execute", failing)
    return calls


SQL = [
    'SELECT "Region", SUM("Amount") AS total FROM sales GROUP BY 1',
    'SELECT strftime(date_trunc(\'month\', "Date"), \'%Y-%m\') AS m, COUNT(*) AS n FROM sales GROUP BY 1',
    'SELECT * FROM sales WHERE "Amount" > ? ORDER BY "Amount" DESC NULLS LAST LIMIT 3',
    'SELECT "Product", AVG("Amount") AS a, MAX("Date") AS last FROM sales GROUP BY 1',
]


@pytest.mark.parametrize("sql", SQL)
def test_datafusion_answers_the_same_as_duckdb(sales, monkeypatch, sql):
    ws, ds = sales
    params = [40] if "?" in sql else []
    expected = query._run(connect(ws, [ds]), sql, params)
    _duckdb_fails(monkeypatch)
    got = query._run(connect(ws, [ds]), sql, params)
    assert got[0] == expected[0] and _norm(got[1]) == _norm(expected[1])
    assert router.answered() == ("datafusion", "duckdb")


@pytest.mark.parametrize("chart", [
    dict(),
    dict(x={"field": "Date", "bucket": "month"}),
    dict(x={"field": "Date", "bucket": "quarter"}),
    dict(filters=[{"field": "Region", "op": "eq", "value": "North"}]),
])
def test_chart_queries_match(sales, monkeypatch, chart):
    ws, ds = sales
    sql, params = compile_spec(spec(**chart), ds)
    expected = query._run(connect(ws, [ds]), sql, params, op="chart")
    _duckdb_fails(monkeypatch)
    got = query._run(connect(ws, [ds]), sql, params, op="chart")
    assert _norm(got[1]) == _norm(expected[1])


@pytest.mark.parametrize("method", ["hash", "partial", "redact", "mask", "hide"])
def test_masking_is_identical_on_both_engines(sales, monkeypatch, method):
    ws, ds = sales
    access = {ds.id: DatasetAccess(columns={"Region": method})}
    sql = "SELECT * FROM sales"
    expected = query._run(connect(ws, [ds], access=access), sql, [])
    _duckdb_fails(monkeypatch)
    got = query._run(connect(ws, [ds], access=access), sql, [])
    assert got[0] == expected[0] and _norm(got[1]) == _norm(expected[1])
    if method == "hide":
        assert "Region" not in got[0]
    else:
        assert "North" not in str(got[1])


def test_sql_mistakes_and_timeouts_never_switch_engines(sales, monkeypatch):
    ws, ds = sales
    used = []
    monkeypatch.setattr(datafusion_engine, "execute", lambda *a, **k: used.append(1))
    with pytest.raises(Exception):
        run_sql(connect(ws, [ds]), "SELECT no_such_column FROM sales")
    _duckdb_fails(monkeypatch, kind="timeout")
    with pytest.raises(QueryError) as e:
        run_sql(connect(ws, [ds]), "SELECT 1")
    assert e.value.kind == "timeout" and used == []


def test_switch_off_keeps_duckdb_only(sales, monkeypatch):
    ws, ds = sales
    _duckdb_fails(monkeypatch)
    monkeypatch.setattr(get_settings(), "engine_fallback", False)
    with pytest.raises(QueryError, match="too much memory"):
        run_sql(connect(ws, [ds]), "SELECT 1 AS x")


def test_when_datafusion_fails_too_the_person_sees_duckdbs_error(sales, monkeypatch):
    ws, ds = sales
    _duckdb_fails(monkeypatch)

    def broken(*a, **k):
        raise RuntimeError("DataFusion error: Internal error: oops")

    monkeypatch.setattr(datafusion_engine, "execute", broken)
    with pytest.raises(QueryError, match="too much memory"):
        run_sql(connect(ws, [ds]), "SELECT 1 AS x")


def test_repeated_duckdb_faults_open_its_circuit_and_datafusion_answers_first(sales, monkeypatch):
    ws, ds = sales
    calls = _duckdb_fails(monkeypatch, kind="fault")
    for _ in range(3):
        assert run_sql(connect(ws, [ds]), "SELECT 1 AS x") == [{"x": 1}]
    assert len(calls) == 3 and router.BREAKERS["duckdb"].is_open()
    assert run_sql(connect(ws, [ds]), "SELECT 2 AS x") == [{"x": 2}]
    assert len(calls) == 3  # DuckDB was skipped


def test_datafusion_refuses_ddl_dml_and_file_reads(sales):
    ws, ds = sales
    ctx = router.context_of(connect(ws, [ds]))
    for bad in ("CREATE EXTERNAL TABLE t STORED AS CSV LOCATION '/etc/passwd'", "COPY (SELECT 1) TO 'x.csv'",
                "SELECT * FROM '/etc/passwd'", f"SELECT * FROM read_parquet('{ctx.sources[0]}')"):
        with pytest.raises(Exception):
            datafusion_engine.execute(ctx, bad, [], "sql", max_rows=10, timeout=5)


def test_numbers_and_dates_stored_as_text_read_the_same_as_duckdb():
    con = duckdb.connect()
    for macro in query._NUMBER_MACROS:
        con.execute(macro)
    for v in ["₹1,200", "(200)", "12%", " 3 400 ", "1,00,000", "abc", "-", "", "1.5e3", None, "$0.50"]:
        assert datafusion_engine._number(v) == con.execute("SELECT vy_num(?)", [v]).fetchone()[0], v
    assert to_datafusion("SELECT TRY_STRPTIME(TRIM(d), '%d/%m/%Y') FROM t") == 'SELECT VY_STRPTIME(TRIM("d"), \'%d/%m/%Y\') FROM "t"'


def test_sql_lab_logs_the_fallback(client, engine, monkeypatch):
    sign_in(client, engine)
    upload(client)
    _duckdb_fails(monkeypatch)
    r = client.post("/sql/run", json={"sql": 'SELECT "Region", SUM("Amount") AS total FROM sales GROUP BY 1'})
    assert r.status_code == 200, r.text
    assert (r.json()["engine"], r.json()["fallback_from"]) == ("datafusion", "duckdb")
    with Session(engine) as db:
        rows = db.execute(select(QueryExecution.engine, QueryExecution.fallback_from).where(QueryExecution.kind == "sql")).all()
    assert ("datafusion", "duckdb") in rows
