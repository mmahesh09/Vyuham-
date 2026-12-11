"""SQL builds views only for the datasets it names (app/query.py `connect(sql=...)`), without changing results."""

from app.query import tables_in
from tests.test_platform_wave2 import PEOPLE, join_as
from tests.test_query import SALES, sign_in, upload


def run(client, sql):
    return client.post("/sql/run", json={"sql": sql})


def test_tables_in_reads_names_and_skips_ctes():
    assert tables_in("WITH t AS (SELECT * FROM sales) SELECT * FROM t JOIN Orders o USING (id)") == {"sales", "orders"}
    assert tables_in("SELECT 1") == set()
    assert tables_in("SELECT FROM WHERE (") is None


def test_queries_see_the_same_tables_with_many_datasets(client, engine):
    sign_in(client, engine)
    for i in range(5):
        upload(client, SALES, f"other{i}.csv")
    upload(client, SALES, "sales.csv")
    upload(client, SALES, "sales.csv")  # a second "sales": friendly name sales_2, worked out over all datasets
    one = run(client, "SELECT COUNT(*) AS n FROM sales")
    two = run(client, "SELECT COUNT(*) AS n FROM sales_2")
    assert one.status_code == 200 and two.status_code == 200, (one.text, two.text)
    assert one.json()["rows"] == two.json()["rows"]
    joined = run(client, "WITH a AS (SELECT * FROM sales) SELECT COUNT(*) AS n FROM a JOIN other0 USING (Region)")
    assert joined.status_code == 200, joined.text
    assert run(client, "SELECT 1 AS x").json()["rows"] == [{"x": 1}]


def test_an_unknown_table_is_still_a_clear_error(client, engine):
    """No known name in the query: every view is built, as before, so the error is unchanged."""
    sign_in(client, engine)
    upload(client, SALES, "sales.csv")
    r = run(client, "SELECT * FROM salse")
    assert r.status_code == 422 and "salse does not exist" in r.json()["detail"]


def test_column_rules_still_apply_to_scoped_views(client, engine):
    ws = sign_in(client, engine)
    ds = upload(client, PEOPLE, "people.csv")
    upload(client, SALES, "sales.csv")
    assert client.put("/governance/access", json={"dataset_id": ds["id"], "column": "phone", "role": "data_engineer", "access": "none"}).status_code == 200
    join_as(client, engine, ws, "d1", "data_engineer")
    r = run(client, "SELECT * FROM people")
    assert r.status_code == 200, r.text
    assert "phone" not in r.json()["columns"] and "email" in r.json()["columns"]
