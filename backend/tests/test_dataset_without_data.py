"""A database dataset whose first copy hasn't arrived (or failed) has no data file. Nothing may crash on it."""

from sqlalchemy.orm import Session

from app.models import Dataset
from tests.test_platform_wave2 import PEOPLE
from tests.test_query import sign_in, upload


def _empty_dataset(engine, ws):
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        d = Dataset(workspace_id=ws, name="not copied", source_filename="shop.orders", source_kind="postgres", row_count=0,
                    columns=[{"name": "email", "type": "text"}, {"name": "amount", "type": "number"}], file_size=0, created_by="u1",
                    sync_error="division by zero")
        db.add(d)
        db.commit()
        return d.id


def test_nothing_crashes_on_a_dataset_that_has_no_data(client, engine):
    ws = sign_in(client, engine)
    good = upload(client, PEOPLE, "people.csv")["id"]
    ds = _empty_dataset(engine, ws)
    calls = [
        ("get", f"/datasets/{ds}/rows", None),
        ("get", f"/datasets/{ds}/profile", None),
        ("get", f"/datasets/{ds}/quality", None),
        ("post", f"/datasets/{ds}/quality/run", None),
        ("get", f"/datasets/{ds}/lineage", None),
        ("post", f"/datasets/{ds}/starter-dashboard", None),
        ("post", "/sql/run", {"sql": "SELECT * FROM people"}),
        ("get", "/sql/tables", None),
        ("get", "/ask/suggestions", None),
        ("post", "/ask", {"question": "how many rows", "dataset_id": ds}),
        ("post", "/governance/scan", None),
        ("get", f"/datasets/{good}/rows", None),
        ("get", "/account/export", None),
    ]
    broken = []
    for method, url, body in calls:
        try:
            r = getattr(client, method)(url, **({"json": body} if body else {}))
            if r.status_code >= 500:
                broken.append((url, r.status_code))
        except Exception as e:  # the test client re-raises unhandled server errors
            broken.append((url, f"{type(e).__name__}: {str(e)[:80]}"))
    assert not broken, broken


def test_reading_it_says_why(client, engine):
    ds = _empty_dataset(engine, sign_in(client, engine))
    r = client.get(f"/datasets/{ds}/rows")
    assert r.status_code == 409 and "no data yet" in r.json()["detail"]
