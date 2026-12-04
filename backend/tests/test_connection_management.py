"""Turning connections off, checking them, browsing columns, and the background first copy."""

from sqlalchemy.orm import Session

from app import jobs
from app.models import Dataset
from tests.test_connections import ORDERS, connect, fake_db, sign_in  # noqa: F401  (fixture)


def _make(client, conn, **body):
    return client.post(f"/connections/{conn['id']}/datasets", json={"tables": ["public.orders"], **body})


def test_a_connection_can_be_turned_off_and_on(client, engine, fake_db):  # noqa: F811
    sign_in(client, engine)
    conn = connect(client).json()
    ds = _make(client, conn, refresh="hourly").json()["datasets"][0]

    off = client.post(f"/connections/{conn['id']}/disable").json()
    assert off["disabled_at"]
    contacted = len(fake_db["calls"])
    for r in (client.get(f"/connections/{conn['id']}/tables"), _make(client, conn), client.post(f"/datasets/{ds['id']}/sync"),
              client.post(f"/connections/{conn['id']}/check")):
        assert r.status_code == 409 and "turned off" in r.json()["detail"]
    with Session(engine) as s:
        assert ds["id"] not in {d.target_id for d in jobs.find_due(s, s.get(Dataset, ds["id"]).created_at.replace(year=2030))}
    assert len(fake_db["calls"]) == contacted  # nothing reached the database

    assert client.post(f"/connections/{conn['id']}/enable").json()["disabled_at"] is None
    assert client.post(f"/datasets/{ds['id']}/sync").status_code == 202
    actions = [e["action"] for e in client.get("/governance/audit").json()["events"]]
    assert {"connection.create", "connection.disable", "connection.enable", "dataset.create"} <= set(actions)


def test_check_records_the_result(client, engine, fake_db, monkeypatch):  # noqa: F811
    from app.connectors.base import ConnectorError

    sign_in(client, engine)
    conn = connect(client).json()

    def refuse(spec):
        raise ConnectorError("The username or password was rejected.")

    monkeypatch.setattr("app.routers.connections.list_tables", refuse)
    r = client.post(f"/connections/{conn['id']}/check").json()
    assert r["status"] == "error" and r["last_error"] == "The username or password was rejected."
    assert r["last_checked_at"] > conn["last_checked_at"]


def test_columns_of_a_table(client, engine, fake_db, monkeypatch):  # noqa: F811
    sign_in(client, engine)
    conn = connect(client).json()
    column = {"name": "id", "type": "INTEGER", "nullable": False, "primary_key": True}
    monkeypatch.setattr("app.routers.connections.list_columns", lambda spec, table: [column])
    assert client.get(f"/connections/{conn['id']}/columns", params={"table": "public.orders"}).json() == [column]


def test_a_failed_first_copy_stays_with_its_reason(client, engine, fake_db):  # noqa: F811
    sign_in(client, engine)
    conn = connect(client).json()
    fake_db["state"]["fail"] = "Couldn't reach the database."
    made = _make(client, conn)
    assert made.status_code == 201, made.text  # the table was readable; the copy failed afterwards
    ds = client.get(f"/datasets/{made.json()['datasets'][0]['id']}").json()
    assert ds["sync_error"] == "Couldn't reach the database." and ds["last_synced_at"] is None
    fake_db["state"]["fail"] = None
    assert client.post(f"/datasets/{ds['id']}/sync").status_code == 202
    assert client.get(f"/datasets/{ds['id']}").json()["row_count"] == len(ORDERS)


def test_table_preview_returns_rows(client, engine, fake_db, monkeypatch):  # noqa: F811
    monkeypatch.setattr("app.routers.connections.preview", lambda spec, table: ORDERS.head(2))
    sign_in(client, engine)
    c = connect(client).json()
    r = client.get(f"/connections/{c['id']}/preview", params={"table": "public.orders"})
    assert r.status_code == 200, r.text
    assert len(r.json()["rows"]) == 2 and r.json()["columns"] == list(ORDERS.columns)
