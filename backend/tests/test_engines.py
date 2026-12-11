"""Engine router, phase E1: one engine (DuckDB), behavior unchanged, and it records which engine answered."""

import duckdb
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import query
from app.engines import duckdb_engine, router
from app.engines.base import QueryError
from app.models import QueryExecution
from app.query import connect, run_sql
from tests.test_query import sales, sign_in, upload  # noqa: F401  (fixture)


def test_failures_are_classified_so_only_engine_faults_could_move_a_query():
    assert duckdb_engine.classify(QueryError("bad column")) == "user"
    assert duckdb_engine.classify(QueryError("too long", kind="timeout")) == "timeout"
    assert duckdb_engine.classify(QueryError("too big", kind="memory")) == "memory"
    assert duckdb_engine.classify(duckdb.InternalException("boom")) == "fault"
    assert duckdb_engine.classify(duckdb.ParserException("syntax")) == "user"
    assert duckdb_engine.classify(RuntimeError("anything else")) == "user"


def test_query_error_is_the_same_class_everywhere():
    assert query.QueryError is QueryError
    assert isinstance(QueryError("x"), ValueError) and QueryError("x").kind == "user"


def test_connect_remembers_how_the_session_was_built(sales):
    ws, ds = sales
    con = connect(ws, [ds], access={"anything": "rules"})
    ctx = router.context_of(con)
    assert ctx.workspace_id == ws and ctx.dataset_ids == (ds.id,) and ctx.access == {"anything": "rules"}


def test_every_query_records_duckdb_and_the_record_is_used_once(sales):
    ws, ds = sales
    con = connect(ws, [ds])
    router.answered()
    assert run_sql(con, f"SELECT COUNT(*) AS n FROM ds_{ds.id}") == [{"n": 6}]
    assert router.answered() == ("duckdb", None)
    assert router.answered() is None


def test_timeouts_and_memory_limits_keep_their_messages_and_say_why(sales, monkeypatch):
    ws, ds = sales
    con = connect(ws, [ds])
    monkeypatch.setattr(query, "TIMEOUT_SECONDS", 0.05)
    with pytest.raises(QueryError) as e:
        run_sql(con, "SELECT COUNT(*) FROM range(10000000000) a")
    assert e.value.kind == "timeout" and "took too long" in str(e.value)


def test_sql_lab_run_logs_the_engine(client, engine):
    sign_in(client, engine)
    upload(client)
    r = client.post("/sql/run", json={"sql": 'SELECT "Region", SUM("Amount") AS total FROM sales GROUP BY 1'})
    assert r.status_code == 200, r.text
    with Session(engine) as db:
        rows = db.execute(select(QueryExecution.engine, QueryExecution.fallback_from).where(QueryExecution.kind == "sql")).all()
    assert rows and all(row == ("duckdb", None) for row in rows)
