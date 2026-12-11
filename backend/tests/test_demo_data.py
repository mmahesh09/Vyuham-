"""The demo files in docs/demo load the way docs/TESTING.md says, so the walkthrough stays true."""

from pathlib import Path

from tests.test_query import sign_in, upload

DEMO = Path(__file__).resolve().parents[2] / "docs" / "demo"


def _load(client, name):
    return upload(client, (DEMO / name).read_bytes(), name)


def test_demo_files_load_as_the_walkthrough_says(client, engine):
    sign_in(client, engine)
    sales = _load(client, "sales.csv")
    assert sales["row_count"] == 123
    types = {c["name"]: c["type"] for c in sales["columns"]}
    assert types["Date"] == "date" and types["Units"] == "number" and types["Amount"] == "number"

    customers = _load(client, "customers.csv")
    orders = _load(client, "orders.csv")
    assert customers["row_count"] == 40 and orders["row_count"] == 300

    # Step 4: the scan flags the personal data in customers.
    assert client.post("/governance/scan", json={}).status_code == 200
    found = {(c["column"], c["pii_type"]) for c in client.get("/governance/classifications").json()}
    assert ("email", "email") in found and ("phone", "phone") in found

    # Step 7: the join query returns one row per region.
    r = client.post("/sql/run", json={"sql": "SELECT c.region, SUM(o.amount) AS total FROM orders o JOIN customers c "
                                              "USING (customer_id) GROUP BY 1 ORDER BY 2 DESC"})
    assert r.status_code == 200, r.text
    assert sorted(row["region"] for row in r.json()["rows"]) == ["East", "North", "South", "West"]


def test_upload_works_with_a_relative_data_dir(client, engine, tmp_path, monkeypatch):
    """Local dev runs with DATA_DIR=./data (relative); uploads used to fail there with a 500."""
    from app.config import get_settings

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(get_settings(), "data_dir", "./data")
    sign_in(client, engine)
    ds = _load(client, "sales.csv")
    assert ds["row_count"] == 123
    assert client.get(f"/datasets/{ds['id']}/rows").status_code == 200
