"""SQL Server and Redshift: what can be checked without a server (tests/test_sqlserver_live.py has the rest)."""

import pytest

from app.connectors import registry
from app.connectors.base import ConnectorError, ConnSpec, QueryProblem, error_key
from app.connectors.extract import validate_query
from tests.test_query import sign_in


def spec(kind, **changes):
    fields = {"kind": kind, "host": "db.example.com", "port": 1433, "database": "shop", "username": "reader", "password": "pw"}
    return ConnSpec(**{**fields, **changes})


def test_the_connect_dialog_is_offered_four_databases(client, engine):
    sign_in(client, engine)
    offered = {d["kind"]: d for d in client.get("/connections/settings").json()["databases"]}
    assert list(offered) == ["postgres", "mysql", "sqlserver", "redshift"]
    assert offered["sqlserver"]["default_port"] == 1433 and offered["redshift"]["default_port"] == 5439
    assert offered["sqlserver"]["capabilities"]["ssl_modes"] == ["require", "disable"]


def test_sql_server_refuses_what_it_cannot_do_safely():
    with pytest.raises(ConnectorError, match="require or disable"):
        spec("sqlserver", ssl_mode="verify-full")
    with pytest.raises(ConnectorError, match="system database"):
        spec("sqlserver", database="master")


@pytest.mark.parametrize("sql", [
    "SELECT * FROM openrowset('SQLNCLI', 'x', 'SELECT 1')",
    "SELECT * FROM sys.sql_logins",
    "SELECT * FROM msdb.dbo.backupset",
    "SELECT * INTO copy FROM orders",
    "SELECT 1; DROP TABLE orders",
    "WITH x AS (SELECT 1 AS a) SELECT * FROM x",
    "SELECT a FROM orders ORDER BY a",
])
def test_sql_server_query_checks(sql):
    with pytest.raises(QueryProblem):
        validate_query(sql, "sqlserver")


def test_row_limits_use_each_databases_syntax():
    mssql = registry.get("sqlserver").wrap_query("SELECT id FROM t", where="[id] > %s", order="[id]", limit=5)
    assert mssql == "SELECT TOP (5) * FROM (SELECT id FROM t) AS vyuham_query WHERE [id] > %s ORDER BY [id]"
    assert registry.get("redshift").wrap_query("SELECT 1", limit=0).endswith("AS vyuham_query LIMIT 0")


def test_an_unreachable_sql_server_is_not_called_a_wrong_password():
    import pymssql
    from sqlalchemy.exc import OperationalError

    orig = pymssql.OperationalError((18456, b"DB-Lib error message 20009: Unable to connect: TDS server is unavailable or does not exist"))
    assert error_key(OperationalError("x", {}, orig), spec("sqlserver")) == "refused"
