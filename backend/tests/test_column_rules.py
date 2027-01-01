"""Hidden and masked columns stay that way in datasets made from other datasets (app/column_rules.py)."""

import pytest
from sqlalchemy.orm import Session

from app.column_rules import of_datasets, trace
from app.models import Dataset
from tests.test_masking_paths import PHONE, SECRET, as_analyst, rows_of, world  # noqa: F401
from tests.test_pipeline_access import graph
from tests.test_pipelines_pro import dataset_named, edge, make, node, run
from tests.test_platform_wave2 import owner_again
from tests.test_query import sign_in

PEOPLE = ["customer_id", "email", "phone", "region"]


def _tables():
    people = Dataset(id="p", name="People", columns=[{"name": c} for c in PEOPLE])
    orders = Dataset(id="o", name="Orders", columns=[{"name": c} for c in ("customer_id", "amount")])
    return of_datasets([people, orders])


@pytest.mark.parametrize("sql, columns, expected", [
    ("SELECT * FROM people", PEOPLE, {"email": {"email"}, "region": {"region"}}),
    ("SELECT email AS contact, upper(phone) FROM ds_p", ["contact", "upper(phone)"], {"contact": {"email"}, "upper(phone)": {"phone"}}),
    ("SELECT region, count(DISTINCT email) AS n, max(email) AS top FROM people GROUP BY 1", ["region", "n", "top"],
     {"region": {"region"}, "n": set(), "top": {"email"}}),
    ("WITH a AS (SELECT email AS e, region FROM people) SELECT e || region AS k FROM a", ["k"], {"k": {"email", "region"}}),
    ("SELECT p.* EXCLUDE (phone), o.amount FROM people p JOIN orders o USING (customer_id)", ["customer_id", "email", "region", "amount"],
     {"email": {"email"}, "amount": {"amount"}}),
    ("SELECT * RENAME (email AS mail) FROM people", ["customer_id", "mail", "phone", "region"], {"mail": {"email"}, "phone": {"phone"}}),
    ("SELECT region AS x FROM people UNION ALL SELECT email FROM people", ["x"], {"x": {"region", "email"}}),
    ("SELECT amount, (SELECT max(email) FROM people) AS top FROM orders", ["amount", "top"], {"amount": {"amount"}, "top": {"email"}}),
    ("SELECT 1 AS one, region FROM people", ["one", "region"], {"one": set(), "region": {"region"}}),
    # Not traceable exactly: every column the query could have read.
    ("SELECT region AS x FROM people UNION ALL BY NAME SELECT email AS x FROM people", ["x"], {"x": {"region", "email"}}),
    ("SELECT COLUMNS('e.*') FROM people", ["email"], {"email": set(PEOPLE)}),
    ("SELECT p FROM people p", ["p"], {"p": set(PEOPLE)}),
])
def test_columns_are_traced_through_sql(sql, columns, expected):
    feeds = trace(sql, _tables(), columns)
    assert set(feeds) == set(columns)
    assert {c: {name for _, name in feeds[c]} for c in expected} == expected


def _as_analyst(client, dataset_id) -> str:
    as_analyst(client)
    return rows_of(client, dataset_id)


def test_a_dataset_built_from_a_query_keeps_the_rules(client, engine, world):  # noqa: F811
    r = client.post("/datasets/derived", json={"name": "Contacts", "sql": "SELECT email AS contact, phone, region, count(*) AS n FROM people GROUP BY ALL"})
    assert r.status_code == 201, r.text
    assert SECRET in rows_of(client, r.json()["id"])  # the owner still sees everything
    text = _as_analyst(client, r.json()["id"])
    assert SECRET not in text and PHONE not in text and "contact" in text and '"n":1' in text


def test_a_dynamic_table_keeps_the_rules_and_covers_columns_added_later(client, engine, world):  # noqa: F811
    t = client.post("/dynamic-tables", json={"name": "Live", "sql": "SELECT customer_id, email FROM people"}).json()
    assert SECRET not in _as_analyst(client, t["dataset_id"])
    owner_again(client, engine)
    assert client.put(f"/dynamic-tables/{t['id']}", json={"name": "Live", "sql": "SELECT customer_id, email, phone FROM people"}).status_code == 200
    assert PHONE in rows_of(client, t["dataset_id"])
    text = _as_analyst(client, t["dataset_id"])
    assert SECRET not in text and PHONE not in text


def test_a_rule_someone_lifted_on_the_copy_stays_lifted(client, engine, world):  # noqa: F811
    ds = client.post("/datasets/derived", json={"name": "Contacts", "sql": "SELECT email FROM people"}).json()["id"]
    assert client.put("/governance/access", json={"dataset_id": ds, "column": "email", "role": "data_engineer", "access": "read"}).status_code == 200
    assert client.post(f"/datasets/{ds}/rebuild").status_code == 202
    assert SECRET in _as_analyst(client, ds)


def test_pipeline_output_keeps_the_rules(client, engine, world):  # noqa: F811
    people = world["people"]["id"]
    p = make(client, graph(people, "SELECT email AS contact, phone, region FROM raw", "contacts"))
    assert run(client, p["id"])["status"] == "success"
    ds = dataset_named(client, "contacts")["id"]
    assert SECRET in rows_of(client, ds)
    text = _as_analyst(client, ds)
    assert SECRET not in text and PHONE not in text and "region" in text


def test_a_hidden_column_does_not_hide_the_whole_copy(client, engine, world):  # noqa: F811
    """`SELECT *` leaves out what is hidden from the person it runs for; that must not count as untraceable."""
    people = world["people"]["id"]
    as_analyst(client)
    p = make(client, graph(people, "SELECT * FROM raw", "copy"))
    assert run(client, p["id"])["status"] == "success"
    built = client.post("/datasets/derived", json={"name": "Built", "sql": "SELECT * FROM people"})
    assert built.status_code in (200, 201), built.text
    for ds in (dataset_named(client, "copy")["id"], built.json()["id"]):
        row = client.get(f"/datasets/{ds}/rows").json()["rows"][0]
        assert {"region", "email"} <= set(row) and "phone" not in row
        assert SECRET not in str(row)


def test_every_kind_of_pipeline_step_passes_the_rules_on(client, engine, world):  # noqa: F811
    people = world["people"]["id"]
    g = {
        "nodes": [
            node("s", "People", {"type": "source", "name": "raw", "dataset_id": people}, "integration"),
            node("f", "Known", {"type": "filter", "name": "known", "condition": "email IS NOT NULL"}),
            node("d", "Unique", {"type": "dedupe", "name": "uniq", "keys": ["customer_id"]}),
            node("r", "Names", {"type": "rename", "name": "named", "columns": [{"from": "email", "to": "contact"}]}),
            node("c", "More", {"type": "calculated", "name": "more", "columns": [{"name": "loud", "expression": "upper(contact)"}, {"name": "one", "expression": "1"}]}),
            node("j", "Joined", {"type": "join", "name": "joined", "how": "inner", "on": [{"left": "customer_id", "right": "customer_id"}]}),
            node("b", "Split", {"type": "branch", "name": "split", "condition": "region = 'North'"}),
            node("u", "Both", {"type": "union", "name": "both"}),
            node("o", "Save", {"type": "destination", "target_name": "all_steps", "mode": "replace"}, "delivery"),
        ],
        "edges": [edge("s", "f"), edge("f", "d"), edge("d", "r"), edge("r", "c"), edge("c", "j"), edge("s", "j"), edge("j", "b"),
                  edge("b", "u"), edge("b", "u", "else"), edge("u", "o")],
    }
    r = run(client, make(client, g)["id"])
    assert r["status"] == "success", r["error"]
    ds = dataset_named(client, "all_steps")["id"]
    assert SECRET.upper() in rows_of(client, ds)
    text = _as_analyst(client, ds)
    assert SECRET not in text.lower() and PHONE not in text
    assert '"one":1' in text and "region" in text  # columns with nothing to hide are untouched


def test_masking_policies_reach_the_copy_through_its_labels(client, engine, world):  # noqa: F811
    people = world["people"]["id"]
    assert client.put("/governance/access", json={"dataset_id": people, "column": "email", "role": "data_engineer", "access": "default"}).status_code == 200
    r = client.put("/governance/classifications", json={"dataset_id": people, "column": "email", "label": "restricted", "pii_type": "email"})
    assert r.status_code in (200, 201), r.text
    policy = {"kind": "masking", "name": "Restricted", "rules": {"labels": ["restricted"], "method": "partial"}}
    assert client.post("/governance/policies", json=policy).status_code == 201
    ds = client.post("/datasets/derived", json={"name": "Copy", "sql": "SELECT email AS e FROM people"}).json()["id"]
    text = _as_analyst(client, ds)
    assert SECRET not in text and "***@" in text  # the policy's own method, not a stronger one


def test_copies_made_before_this_are_left_alone(client, engine, world):  # noqa: F811
    from app.models import AccessGrant

    ds = client.post("/datasets/derived", json={"name": "Old", "sql": "SELECT email FROM people"}).json()["id"]
    with Session(engine) as db:  # as if it had been made earlier
        db.info["rls_bypass"] = True
        db.query(AccessGrant).filter(AccessGrant.dataset_id == ds).delete()
        db.commit()
    assert client.post(f"/datasets/{ds}/rebuild").status_code == 202
    assert SECRET in _as_analyst(client, ds)


def test_predictions_keep_the_rules_of_the_columns_they_copy_and_predict(client, engine):
    """The owner may use every column; the saved predictions must not show others what the dataset hides from them."""
    from tests.conftest import set_role
    from tests.test_ml_api import upload_churn

    sign_in(client, engine)
    ds = upload_churn(client)
    for column, access in (("email", "masked"), ("churned", "none")):
        assert client.put("/governance/access", json={"dataset_id": ds, "column": column, "role": "data_engineer", "access": access}).status_code == 200
    m = client.post(f"/datasets/{ds}/models", json={"target": "churned"}).json()["id"]
    out = client.post(f"/models/{m}/predictions").json()["dataset_id"]
    full = client.get(f"/datasets/{out}/rows").json()["rows"][0]
    assert "@" in full["email"] and full["predicted_churned"]
    set_role(engine, role="data_engineer")
    seen = client.get(f"/datasets/{out}/rows").json()["rows"][0]
    assert full["email"] not in str(seen) and not {"churned", "predicted_churned", "predicted_churned_confidence"} & set(seen)
    assert seen["tickets"] == full["tickets"]
