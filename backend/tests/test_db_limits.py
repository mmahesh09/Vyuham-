"""Postgres time limits for API transactions, and giving the connection back during slow work
(backend roadmap findings #5 and #21, app/db.py)."""

from __future__ import annotations

import time

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import release_connection
from app.models import PilotRequest
from tests.test_sql_ide import ws_with_sales


def postgres_only(engine):
    if engine.dialect.name != "postgresql":
        pytest.skip("Postgres only (CI runs it with TEST_DATABASE_URL)")


# ---------- release_connection ----------


def test_release_ends_a_read_only_transaction(engine):
    with Session(engine, expire_on_commit=False) as db:
        db.execute(text("SELECT 1"))
        assert db.in_transaction()
        release_connection(db)
        assert not db.in_transaction()
        db.execute(text("SELECT 1"))  # the next call simply starts a new transaction
        assert db.in_transaction()


def test_release_keeps_a_transaction_with_pending_or_flushed_writes(engine):
    with Session(engine, expire_on_commit=False) as db:
        db.execute(text("SELECT 1"))
        db.add(PilotRequest(name="A", email="release-test@example.com", company="C", database="other", team_size="1-10", need="n"))
        release_connection(db)  # pending: must commit or roll back with the rest
        assert db.in_transaction()
        db.flush()
        release_connection(db)  # flushed but not committed
        assert db.in_transaction()
        db.rollback()
        assert db.scalar(select(PilotRequest).where(PilotRequest.email == "release-test@example.com")) is None  # nothing slipped out


def test_release_keeps_a_transaction_after_a_raw_write(engine):
    with Session(engine, expire_on_commit=False) as db:
        db.execute(text("DELETE FROM pilot_requests WHERE email = 'nobody'"))
        release_connection(db)
        assert db.in_transaction()
        db.commit()
        db.execute(text("SELECT 1"))  # a new, read-only transaction can be released again
        release_connection(db)
        assert not db.in_transaction()


def test_sql_lab_still_records_history_and_audit(client, engine):
    ws_with_sales(client, engine)
    r = client.post("/sql/run", json={"sql": "SELECT region, amount FROM sales ORDER BY amount"})
    assert r.status_code == 200 and len(r.json()["rows"]) == 4
    assert len(client.get("/sql/history").json()) == 1
    r = client.post("/sql/export", json={"sql": "SELECT region FROM sales"})
    assert r.status_code == 200 and r.text.lstrip("﻿").splitlines()[0] == "region"


# ---------- Postgres limits ----------


def test_api_transactions_get_time_limits_and_workers_dont(engine):
    postgres_only(engine)
    with Session(engine) as db:
        assert db.execute(text("SHOW statement_timeout")).scalar() == "30s"
        assert db.execute(text("SHOW idle_in_transaction_session_timeout")).scalar() == "5min"
    with Session(engine) as db:
        db.info["worker"] = True
        assert db.execute(text("SHOW statement_timeout")).scalar() == "0"


def test_a_slow_statement_is_stopped(engine, monkeypatch):
    postgres_only(engine)
    monkeypatch.setattr(get_settings(), "db_statement_timeout_ms", 200)
    with Session(engine) as db, pytest.raises(OperationalError, match="statement timeout"):
        db.execute(text("SELECT pg_sleep(2)"))


def test_a_long_export_survives_the_idle_limit(client, engine, monkeypatch):
    """Without release_connection, the export's transaction sits idle while DuckDB works, Postgres ends the
    connection, and recording the export afterwards fails."""
    postgres_only(engine)
    ws_with_sales(client, engine)
    monkeypatch.setattr(get_settings(), "db_idle_in_transaction_timeout_ms", 500)
    from app.routers import sql_lab

    real = sql_lab.stream_rows

    def slow(*args, **kwargs):
        time.sleep(1.5)  # longer than the idle limit
        return real(*args, **kwargs)

    monkeypatch.setattr(sql_lab, "stream_rows", slow)
    r = client.post("/sql/export", json={"sql": "SELECT region FROM sales"})
    assert r.status_code == 200, r.text


# ---------- exports are sent from disk (finding #24) ----------


def test_export_file_is_sent_and_then_deleted(client, engine, monkeypatch):
    from app.reports import tabular

    made: list[str] = []
    real = tabular.export_file

    def spy(*args, **kwargs):
        path, rows = real(*args, **kwargs)
        made.append(path)
        return path, rows

    monkeypatch.setattr(tabular, "export_file", spy)
    ws_with_sales(client, engine)
    r = client.post("/sql/export", json={"sql": "SELECT region FROM sales"})
    assert r.status_code == 200 and r.headers["content-disposition"] == 'attachment; filename="query.csv"'
    assert len(r.text.lstrip("\ufeff").splitlines()) == 5
    import os

    assert made and not os.path.exists(os.path.dirname(made[0]))  # removed after sending


def test_export_file_is_removed_when_writing_fails():
    import os

    from app.reports import tabular

    def broken():
        yield [("a",)]
        raise RuntimeError("cut off")

    before = set(os.listdir(tempfile_dir()))
    with pytest.raises(RuntimeError):
        tabular.export_file("csv", ["x"], broken())
    assert {d for d in os.listdir(tempfile_dir()) if d.startswith("vyuham-export-")} <= before


def tempfile_dir() -> str:
    import tempfile

    return tempfile.gettempdir()
