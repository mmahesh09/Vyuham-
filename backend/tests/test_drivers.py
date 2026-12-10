import pytest
from sqlalchemy.orm import Session

from app.drivers import DriverError, explain
from app.governance import DatasetAccess
from app.models import Dataset
from app.query import connect
from tests.test_dashboards import add, new_dashboard, spec
from tests.test_query import sign_in, upload

# Oct -> Nov: North drops from 100 to 40, South stays at 50; Rep splits evenly so it explains little.
ROWS = [
    ("2025-10-05", "North", "Ann", 50), ("2025-10-06", "North", "Bob", 50),
    ("2025-10-07", "South", "Ann", 25), ("2025-10-08", "South", "Bob", 25),
    ("2025-11-05", "North", "Ann", 20), ("2025-11-06", "North", "Bob", 20),
    ("2025-11-07", "South", "Ann", 25), ("2025-11-08", "South", "Bob", 25),
]
CSV = ("Date,Region,Rep,Amount\n" + "\n".join(f"{d},{r},{p},{a}" for d, r, p, a in ROWS)).encode()


def line(ds_id, **kw):
    return spec(ds_id, groupBy="Date", dateBucket="month", chartType="line", **kw)


@pytest.fixture
def world(client, engine):
    ws = sign_in(client, engine)
    ds = upload(client, CSV, "drop.csv")
    with Session(engine) as db:
        row = db.get(Dataset, ds["id"])
        db.expunge(row)
    return ws, ds, row


def test_endpoint_blames_the_segment_that_moved(client, world):
    _, ds, _ = world
    d = new_dashboard(client)
    c = add(client, d, spec=line(ds["id"]))
    r = client.post(f"/charts/{c['id']}/explain", json={"from_label": "2025-10", "to_label": "2025-11"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert (out["from_value"], out["to_value"], out["change"]) == (150, 90, -60)
    assert out["pct_change"] == pytest.approx(-40)
    assert out["best"] == "Region"
    top = out["dimensions"][0]["segments"][0]
    assert top["value"] == "North" and top["change"] == -60 and top["share"] == pytest.approx(1)
    assert "North accounts for 100%" in out["sentence"]


def test_to_label_alone_compares_with_the_bucket_before(client, world):
    _, ds, _ = world
    d = new_dashboard(client)
    c = add(client, d, spec=line(ds["id"]))
    r = client.post(f"/charts/{c['id']}/explain", json={"to_label": "2025-11"})
    assert r.status_code == 200, r.text
    assert (r.json()["from_label"], r.json()["to_label"]) == ("2025-10", "2025-11")


def test_refuses_what_it_cannot_explain(client, world):
    _, ds, _ = world
    d = new_dashboard(client)
    by_region = add(client, d, spec=spec(ds["id"], groupBy="Region"))
    avg = add(client, d, spec=line(ds["id"], metrics=[{"field": "Amount", "agg": "avg"}]))
    assert client.post(f"/charts/{by_region['id']}/explain", json={}).status_code == 422
    r = client.post(f"/charts/{avg['id']}/explain", json={"from_label": "2025-10", "to_label": "2025-11"})
    assert r.status_code == 422 and "sums and counts" in r.text
    other = add(client, d, spec=line(ds["id"]))
    assert client.post(f"/charts/{other['id']}/explain", json={"from_label": "1999-01", "to_label": "2025-11"}).status_code == 422


def test_masked_and_hidden_columns_are_never_used(world):
    ws, _, row = world
    s = line(row.id)
    con = connect(ws, [row])
    try:
        x = explain(con, s, row, None, "month", "2025-10", "2025-11", masked={"Region"})
    finally:
        con.close()
    assert "Region" not in [d.column for d in x.dimensions]

    con = connect(ws, [row], access={row.id: DatasetAccess(columns={"Region": "hide"})})
    try:
        x = explain(con, s, row, None, "month", "2025-10", "2025-11", masked={"Region"})
    finally:
        con.close()
    assert [d.column for d in x.dimensions] == ["Rep"] and "Region" not in x.sentence


def test_unknown_calculation_raises(world):
    ws, _, row = world
    con = connect(ws, [row])
    try:
        with pytest.raises(DriverError):
            explain(con, line(row.id, metrics=[{"field": "Amount", "agg": "max"}]), row, None, "month", "2025-10", "2025-11", set())
    finally:
        con.close()
