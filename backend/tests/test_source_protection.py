"""Keeping customers' databases safe from us: one refresh at a time, short waits on locks, and a warning about users
that can write. The Postgres and MySQL halves run against real servers in tests/test_connectors_live.py."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.orm import Session

from app import jobs
from app.config import get_settings
from app.connectors import registry
from app.connectors.base import ConnSpec
from app.connectors.introspect import Access
from app.models import Connection, Dataset, JobRun
from app.sync import SyncBusy, connection_turn
from tests.test_connections import connect, fake_db, sign_in  # noqa: F401


@pytest.fixture
def shop(client, engine, fake_db):  # noqa: F811
    """A connection with two datasets, both due for a refresh."""
    sign_in(client, engine)
    conn = connect(client).json()["id"]
    r = client.post(f"/connections/{conn}/datasets", json={"tables": ["public.orders", "public.customers"], "refresh": "hourly"})
    assert r.status_code in (200, 201), r.text
    return conn, [d["id"] for d in r.json()["datasets"]]


def _db(engine) -> Session:
    db = Session(engine)
    db.info["rls_bypass"] = True
    return db


def test_only_one_refresh_at_a_time_per_connection(engine, shop):
    conn, _ = shop
    with _db(engine) as a, _db(engine) as b:
        with connection_turn(a, conn):
            with pytest.raises(SyncBusy), connection_turn(b, conn):
                pytest.fail("two refreshes were reading from one database")
        with connection_turn(b, conn):  # free again
            pass


def test_a_failed_refresh_gives_its_turn_back(engine, shop):
    conn, _ = shop
    with _db(engine) as db:
        with pytest.raises(RuntimeError), connection_turn(db, conn):
            raise RuntimeError("the read failed")
        assert db.get(Connection, conn, populate_existing=True).sync_until is None


def test_a_turn_held_by_a_dead_worker_runs_out(engine, shop):
    conn, _ = shop
    with _db(engine) as db:
        row = db.get(Connection, conn)
        row.sync_token, row.sync_until = "dead", datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
        with connection_turn(db, conn):
            assert db.get(Connection, conn, populate_existing=True).sync_token != "dead"


def test_the_limit_can_be_turned_off(engine, shop, monkeypatch):
    conn, _ = shop
    monkeypatch.setattr(get_settings(), "sync_one_per_connection", False)
    with _db(engine) as a, _db(engine) as b, connection_turn(a, conn), connection_turn(b, conn):
        pass


def _sync_job(db: Session, dataset_id: str) -> str:
    run = JobRun(kind=jobs.SYNC, target_id=dataset_id, scheduled_for=datetime.now(timezone.utc) + timedelta(hours=5))
    db.add(run)
    db.commit()
    return run.id


def test_a_refresh_that_must_wait_goes_back_in_the_queue(engine, shop, monkeypatch):
    from app import worker

    conn, (first, _) = shop
    monkeypatch.setattr(get_settings(), "redis_url", "redis://unused")
    monkeypatch.setattr(worker, "worker_session", lambda: _db(engine))
    later: list = []
    monkeypatch.setattr(worker.run_job, "apply_async", lambda args, countdown: later.append((args, countdown)))
    with _db(engine) as holder, _db(engine) as db:
        job = _sync_job(db, first)
        before = db.get(Dataset, first).last_synced_at
        with connection_turn(holder, conn):
            worker.run_job(job)
            assert later == [((job,), worker.TURN_RETRY_SECONDS)]
            assert db.get(JobRun, job, populate_existing=True).status == "queued"
            assert db.get(Dataset, first, populate_existing=True).last_synced_at == before
        worker.run_job(job)  # the queue delivers it again
        assert db.get(JobRun, job, populate_existing=True).status == "done" and len(later) == 1


def test_without_a_queue_a_refresh_waits_and_then_says_why(engine, shop, monkeypatch):
    conn, (first, _) = shop
    monkeypatch.setattr(jobs, "TURN_WAIT_SECONDS", 0)
    with _db(engine) as holder, _db(engine) as db, connection_turn(holder, conn):
        run = jobs.run_job(db, _sync_job(db, first))
        assert run.status == "failed" and "same database" in run.error


# ---------- users that can write ----------


def test_the_api_warns_about_a_user_that_can_write(client, engine, fake_db, monkeypatch):  # noqa: F811
    sign_in(client, engine)
    monkeypatch.setattr("app.routers.connections.check_access", lambda spec: Access(can_write=True, on_replica=False))
    conn = connect(client).json()
    assert conn["can_write"] is True and conn["on_replica"] is False
    assert 'GRANT CONNECT ON DATABASE "shop"' in conn["read_only_sql"] and "s3cret" not in conn["read_only_sql"]
    # Once they switch to a read-only user, a check clears it.
    monkeypatch.setattr("app.connection_health.check_access", lambda spec: Access(can_write=False, on_replica=True))
    checked = client.post(f"/connections/{conn['id']}/check").json()
    assert checked["can_write"] is False and checked["on_replica"] is True and checked["read_only_sql"] is None


class _Grants:
    """Answers SHOW GRANTS the way MySQL does."""

    def __init__(self, *grants, database="shop"):
        self.grants, self.database = grants, database

    def exec_driver_sql(self, sql):
        rows = [(g,) for g in self.grants]
        return type("R", (), {"all": lambda _: rows, "scalar_one": lambda _: self.database if "DATABASE()" in sql else 1})()


@pytest.mark.parametrize("grants, can_write", [
    (["GRANT USAGE ON *.* TO `r`@`%`", "GRANT SELECT, SHOW VIEW ON `shop`.* TO `r`@`%`"], False),
    (["GRANT SELECT, PROCESS, REPLICATION CLIENT, CREATE TEMPORARY TABLES ON *.* TO `r`@`%`"], False),
    (["GRANT ALL PRIVILEGES ON `shop`.* TO `r`@`%`"], True),
    (["GRANT SELECT, INSERT (`a`), UPDATE ON `shop`.`orders` TO `r`@`%`"], True),
    (["GRANT SELECT ON `updates`.* TO `r`@`%`"], False),  # a name isn't a right
    (["GRANT USAGE ON *.* TO `r`@`%`", "GRANT `app_role`@`%` TO `r`@`%`"], None),
])
def test_mysql_grants(grants, can_write):
    assert registry.get("mysql").access(_Grants(*grants)) == (can_write, True)


def test_the_rights_mariadb_gives_everyone_on_its_test_database_dont_count():
    grants = ["GRANT SELECT ON `shop`.* TO `r`@`%`", "GRANT SELECT, INSERT, DROP ON `test`.* TO PUBLIC", r"GRANT SELECT, INSERT, DROP ON `test\_%`.* TO PUBLIC"]
    access = registry.get("mysql").access
    assert access(_Grants(*grants)) == (False, True)
    assert access(_Grants(*grants, database="test")) == (True, True)  # unless that's the database they connect
    assert access(_Grants("GRANT INSERT ON `shop`.* TO PUBLIC")) == (True, True)


def test_read_only_recipes_quote_the_database_name():
    spec = ConnSpec("postgres", "db.example.com", 5432, 'sh"op', "u", "p", "require")
    assert '"sh""op"' in registry.get("postgres").read_only_user_sql(spec)
    assert registry.get("redshift").read_only_user_sql(spec) is None
    mssql = ConnSpec("sqlserver", "db.example.com", 1433, "sh]op", "u", "p", "require")
    assert "USE [sh]]op];" in registry.get("sqlserver").read_only_user_sql(mssql)
    azure = registry.get("sqlserver").read_only_user_sql(ConnSpec("sqlserver", "shop.database.windows.net", 1433, "shop", "u", "p", "require"))
    assert "\nUSE " not in azure and "CREATE LOGIN" not in azure  # Azure SQL has no USE, and logins belong to master
