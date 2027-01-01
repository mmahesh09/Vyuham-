"""The daily check of saved connections (app/connection_health.py)."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import jobs
from app.connectors.base import ConnectorError
from app.models import Connection, JobRun, Notification
from tests.test_connections import connect, fake_db  # noqa: F401
from tests.test_platform_wave2 import join_as
from tests.test_query import sign_in

REASON = "The username or password was rejected."


@pytest.fixture
def server(monkeypatch):
    """The customer's database: `up` decides whether it answers."""
    state = {"up": True, "calls": 0}

    def tables(spec):
        state["calls"] += 1
        if not state["up"]:
            raise ConnectorError(REASON)
        return []

    monkeypatch.setattr("app.connection_health.list_tables", tables)
    return state


def tick(engine, hours: float) -> None:
    """A scheduler pass when nothing has checked any connection for `hours`."""
    with Session(engine) as db:
        for c in db.scalars(select(Connection)):
            c.last_checked_at = datetime.now(timezone.utc) - timedelta(hours=hours)
        db.commit()
        jobs.tick(db)


def notices(engine) -> list[Notification]:
    with Session(engine, expire_on_commit=False) as db:
        return list(db.scalars(select(Notification).where(Notification.title.contains("stopped connecting"))))


def test_an_unchecked_connection_is_checked_once_a_day(client, engine, fake_db, server):  # noqa: F811
    sign_in(client, engine)
    conn = connect(client).json()
    tick(engine, 23)
    assert server["calls"] == 0
    tick(engine, 25)
    assert server["calls"] == 1
    with Session(engine) as db:
        jobs.tick(db)  # just checked, so not again
        assert db.scalar(select(JobRun.status).where(JobRun.kind == "connection")) == "done"
    assert server["calls"] == 1 and client.get("/connections").json()[0]["status"] == "ok"
    assert client.get("/connections").json()[0]["last_checked_at"] >= conn["last_checked_at"]


def test_owners_and_admins_are_told_once_when_it_starts_failing(client, engine, fake_db, server):  # noqa: F811
    sign_in(client, engine)
    connect(client)
    owner = client.get("/me").json()
    join_as(client, engine, client.get("/me").json()["workspace"]["id"], "v1", "viewer")
    server["up"] = False
    tick(engine, 25)
    tick(engine, 26)
    told = notices(engine)
    assert [n.user_id for n in told] == ["u1"] and REASON in told[0].body and owner  # not the viewer, and not twice
    server["up"] = True
    tick(engine, 27)
    server["up"] = False
    tick(engine, 28)
    assert len(notices(engine)) == 2  # it worked in between, so this is a new failure


def test_a_connection_that_is_turned_off_is_left_alone(client, engine, fake_db, server):  # noqa: F811
    sign_in(client, engine)
    conn = connect(client).json()
    client.post(f"/connections/{conn['id']}/disable")
    tick(engine, 48)
    assert server["calls"] == 0


def test_only_a_few_are_checked_in_one_pass(client, engine, fake_db, server):  # noqa: F811
    sign_in(client, engine)
    conn = connect(client).json()
    with Session(engine) as db:
        first = db.get(Connection, conn["id"])
        values = {c.key: getattr(first, c.key) for c in Connection.__table__.columns if c.key not in ("id", "name")}
        for i in range(6):
            db.add(Connection(name=f"Extra {i}", **values))
        db.commit()
    tick(engine, 25)
    assert server["calls"] == 3
