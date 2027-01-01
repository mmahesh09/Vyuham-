"""Access rules and masking on every path that reads data, not only the query screens.

One analyst may not see `phone`, sees `email` masked, and may not see the `orders` dataset at all.
"""

import io
import zipfile
from datetime import date, datetime, timezone

import pytest
from sqlalchemy.orm import Session

from app import alerts
from app.governance import WITHHELD
from app.models import Alert, Automation, Dataset, SavedQuery, SyncRun
from app.query import QueryError
from tests.test_pipelines_pro import edge, make, node, run
from tests.test_platform_wave2 import ORDERS, PEOPLE, join_as, owner_again
from tests.test_query import sign_in, upload

SECRET = "asha@example.com"
PHONE = "98450"


@pytest.fixture
def world(client, engine):
    """Owner's workspace with people + orders, the analyst's restrictions, and analyst "e1" as a member."""
    ws = sign_in(client, engine)
    people = upload(client, PEOPLE, "people.csv")
    orders = upload(client, ORDERS, "orders.csv")
    for body in (
        {"dataset_id": people["id"], "column": "email", "role": "data_engineer", "access": "masked"},
        {"dataset_id": people["id"], "column": "phone", "role": "data_engineer", "access": "none"},
        {"dataset_id": orders["id"], "role": "data_engineer", "access": "none"},
    ):
        assert client.put("/governance/access", json=body).status_code == 200
    join_as(client, engine, ws, "e1", "data_engineer")
    owner_again(client, engine)
    return {"ws": ws, "people": people, "orders": orders}


def as_analyst(client):
    client.cookies.set("better-auth.session_token", "tok-e1.signature")


def rows_of(client, dataset_id):
    r = client.get(f"/datasets/{dataset_id}/rows")
    assert r.status_code == 200, r.text
    return r.text


# ---------- 1. datasets built from a query ----------


def test_save_as_dataset_stores_only_what_the_author_may_see(client, engine, world):
    as_analyst(client)
    r = client.post("/datasets/derived", json={"name": "Contacts", "sql": "SELECT customer_id, email FROM people"})
    assert r.status_code == 201, r.text
    assert client.post("/datasets/derived", json={"name": "Stolen", "sql": "SELECT * FROM orders"}).status_code == 422
    owner_again(client, engine)
    assert SECRET not in rows_of(client, r.json()["id"])


def test_dynamic_table_refreshes_with_its_authors_access(client, engine, world):
    as_analyst(client)
    assert client.post("/dynamic-tables", json={"name": "Stolen", "sql": "SELECT * FROM orders"}).status_code == 422
    t = client.post("/dynamic-tables", json={"name": "Mine", "sql": "SELECT email FROM people"}).json()
    owner_again(client, engine)
    assert SECRET not in rows_of(client, t["dataset_id"])


def test_changing_a_dynamic_table_cannot_borrow_the_owners_access(client, engine, world):
    t = client.post("/dynamic-tables", json={"name": "Totals", "sql": "SELECT region FROM people"}).json()
    as_analyst(client)
    r = client.put(f"/dynamic-tables/{t['id']}", json={"name": "Totals", "sql": "SELECT email FROM people"})
    assert r.status_code == 200, r.text
    owner_again(client, engine)
    assert SECRET not in rows_of(client, t["dataset_id"])


# ---------- 2. alerts, scheduled queries, digests ----------


def test_alert_cannot_measure_a_hidden_dataset(engine, world):
    a = Alert(workspace_id=world["ws"], created_by="e1", name="a", dataset_id=world["orders"]["id"],
              metric={"field": "amount", "agg": "sum"}, filters=[], window_days=0)
    with Session(engine) as db, pytest.raises(QueryError):
        alerts.measure(db, a, date(2026, 12, 1))


def test_scheduled_query_preview_is_masked(client, engine, world):
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        q = SavedQuery(workspace_id=world["ws"], name="Emails", sql="SELECT email FROM people", params=[], created_by="e1")
        db.add(q)
        db.flush()
        a = Automation(workspace_id=world["ws"], created_by="e1", kind="saved_query", name="Emails", saved_query_id=q.id,
                       schedule="daily", hour=0, timezone="UTC", channels={"inapp": True, "emails": []}, options={})
        db.add(a)
        db.commit()
        event = alerts.run_saved_query(db, a, datetime.now(timezone.utc))
        assert "customer" not in event.title and SECRET not in event.body


# ---------- 3. printed dashboards ----------


def test_print_page_uses_the_requesters_access(client, engine, world):
    from app.models import Dashboard
    from app.reports import runner

    d = client.post(f"/datasets/{world['orders']['id']}/starter-dashboard").json()
    with Session(engine) as db:
        dash = db.get(Dashboard, d["id"])
        as_owner = runner.print_token(dash, {}, "owner")
        as_viewer_of_nothing = runner.print_token(dash, {}, "data_engineer")
    client.cookies.clear()
    assert any(c["rows"] for c in client.get(f"/print/dashboards/{as_owner}/view").json()["charts"])
    assert not any(c["rows"] for c in client.get(f"/print/dashboards/{as_viewer_of_nothing}/view").json()["charts"])


# ---------- 4. report files ----------


def test_report_files_are_only_for_people_with_the_same_access(client, engine, world):
    run = client.post("/exports", json={"source": "dataset", "source_id": world["people"]["id"], "format": "csv"})
    assert run.status_code == 202, run.text
    rid = run.json()["id"]
    assert SECRET in client.get(f"/report-runs/{rid}/download").text

    as_analyst(client)
    assert client.get(f"/report-runs/{rid}/download").status_code == 404
    assert client.get(f"/report-runs/{rid}").status_code == 404
    assert rid not in {x["id"] for x in client.get("/report-runs").json()}
    own = client.post("/exports", json={"source": "dataset", "source_id": world["people"]["id"], "format": "csv"}).json()["id"]
    text = client.get(f"/report-runs/{own}/download").text
    assert SECRET not in text and PHONE not in text
    owner_again(client, engine)
    assert client.get(f"/report-runs/{own}/download").status_code == 200


# ---------- 5. quality ----------


def _email_rule(client, world):
    ds = world["people"]["id"]
    r = client.post(f"/datasets/{ds}/quality/rules", json={"kind": "sql", "params": {"sql": "SELECT email, phone FROM people"}})
    assert r.status_code == 201, r.text
    assert client.post(f"/datasets/{ds}/quality/run").status_code == 200
    return ds


def test_quality_samples_are_not_shown_to_restricted_people(client, engine, world):
    ds = _email_rule(client, world)
    assert SECRET in client.get(f"/datasets/{ds}/quality").text
    as_analyst(client)
    body = client.get(f"/datasets/{ds}/quality").text
    assert SECRET not in body and PHONE not in body
    ran = client.post(f"/datasets/{ds}/quality/run")
    assert SECRET not in ran.text and PHONE not in ran.text


def test_viewers_cannot_run_checks(client, engine, world):
    ds = _email_rule(client, world)
    join_as(client, engine, world["ws"], "v1", "viewer")
    assert client.post(f"/datasets/{ds}/quality/run").status_code == 403


def test_custom_sql_rules_cannot_read_hidden_data(client, engine, world):
    as_analyst(client)
    ds = world["people"]["id"]
    r = client.post(f"/datasets/{ds}/quality/rules", json={"kind": "sql", "params": {"sql": "SELECT * FROM orders"}})
    if r.status_code == 201:  # saved, then it must not be able to read the table when it runs
        results = client.post(f"/datasets/{ds}/quality/run").json()["results"]
        assert results[0]["status"] == "error" and not results[0]["sample"]
    else:
        assert r.status_code == 422


# ---------- 6. exports and responses ----------


def test_account_export_is_masked(client, engine, world):
    as_analyst(client)
    mine = upload(client, PEOPLE, "mine.csv")
    owner_again(client, engine)
    assert client.put("/governance/access", json={"dataset_id": mine["id"], "column": "email", "role": "data_engineer", "access": "masked"}).status_code == 200
    as_analyst(client)
    r = client.get("/account/export")
    assert r.status_code == 200, r.text
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        text = "".join(z.read(n).decode() for n in z.namelist() if n.startswith("datasets/"))
    assert text and SECRET not in text


def test_updating_a_dataset_does_not_reveal_hidden_columns(client, engine, world):
    as_analyst(client)
    r = client.patch(f"/datasets/{world['people']['id']}", json={"description": "Contacts"})
    assert r.status_code == 200, r.text
    assert "phone" not in {c["name"] for c in r.json()["columns"]}


# ---------- why something failed ----------


def test_errors_do_not_quote_values_to_restricted_people(client, engine, world):
    """A failed cast names the value it failed on, whatever the rules say about that column."""
    people, cast = world["people"]["id"], "SELECT CAST(email AS INTEGER) AS n FROM"
    def graph(source):
        return {"nodes": [node("src", "Read", {"type": "source", "name": "raw", "dataset_id": people}, "integration"),
                          node("x", "Cast", {"type": "sql", "sql": f"{cast} {source}"}),
                          node("dst", "Save", {"type": "destination", "target_name": "Out", "mode": "replace"}, "delivery")],
                "edges": [edge("src", "x"), edge("x", "dst")]}
    p = make(client, graph("raw"))
    failed = run(client, p["id"])
    t = client.post("/dynamic-tables", json={"name": "Numbers", "sql": f"{cast} people"}).json()
    now = datetime.now(timezone.utc)
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        db.get(Dataset, people).sync_error = f"bad value {SECRET}"
        db.add(SyncRun(id="5" * 32, workspace_id=world["ws"], dataset_id=people, strategy="append", trigger="manual", status="running", started_at=now,
                       error=f"bad value {SECRET}", notes=[SECRET], watermark_after=SECRET, schema_change={"added": ["phone"]},
                       error_samples=[{"column": "email", "value": SECRET, "problem": "isn't a number"}]))
        db.add(Alert(id="a" * 32, workspace_id=world["ws"], created_by="u1", name="A", dataset_id=people, metric={"field": "*", "agg": "count"},
                     condition="above", threshold=1, state="error", last_error=f"bad value {SECRET}"))
        db.commit()
    reads = [f"/pipelines/{p['id']}/runs", f"/pipelines/{p['id']}/runs/{failed['id']}", "/dynamic-tables", f"/dynamic-tables/{t['id']}",
             f"/dynamic-tables/{t['id']}/refreshes", f"/datasets/{people}/syncs", f"/datasets/{people}", "/datasets", "/alerts", "/notifications"]
    for url in reads:
        assert SECRET in client.get(url).text, url  # the owner still sees why

    as_analyst(client)
    for url in reads:
        r = client.get(url)
        assert r.status_code == 200 and SECRET not in r.text and WITHHELD in r.text, url
    stopped = client.post(f"/datasets/{people}/syncs/{'5' * 32}/cancel")
    assert stopped.status_code == 200 and SECRET not in stopped.text and "phone" not in stopped.text
    own = run(client, p["id"])  # read with the analyst's own access, so the reason is theirs to see
    assert own["status"] == "failed" and "Cast" in own["error"] and WITHHELD not in own["error"] and SECRET not in str(own)


def test_sync_and_rebuild_answers_leave_out_hidden_columns(client, engine, world, monkeypatch):
    from app.routers import data_platform, syncs

    people = world["people"]["id"]
    for module in (syncs, data_platform):
        monkeypatch.setattr(module, "queue_sync", lambda *a, **k: True)
    monkeypatch.setattr(syncs, "_connected", lambda db, member, i: (syncs.owned_dataset(db, member, i), None))
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        db.get(Dataset, people).origin = {"kind": "url"}
        db.commit()
    as_analyst(client)
    for url in (f"/datasets/{people}/backfill", f"/datasets/{people}/rebuild"):
        r = client.post(url)
        assert r.status_code == 202, r.text
        assert "phone" not in {c["name"] for c in r.json()["columns"]} and SECRET not in r.text, url


# ---------- 7. names of hidden things ----------


def test_suggestions_and_lineage_do_not_name_hidden_data(client, engine, world):
    r = client.post("/datasets/derived", json={"name": "Totals", "sql": "SELECT SUM(amount) AS total FROM orders"})
    as_analyst(client)
    lineage = client.get(f"/datasets/{r.json()['id']}/lineage")
    assert lineage.status_code == 200 and world["orders"]["id"] not in lineage.text
    assert "phone" not in client.get("/ask/suggestions").text


# ---------- 8. pipeline checks ----------


def test_reference_check_cannot_name_a_file(engine):
    from app.pipelines import check_sql

    with pytest.raises(QueryError):
        check_sql({"type": "references", "column": "a", "ref_table": "C:/data/ws/other.parquet", "ref_column": "a"}, "src")


# ---------- 9. validation errors ----------


def test_validation_errors_do_not_echo_passwords(client, engine):
    sign_in(client, engine)
    r = client.post("/connections", json={"password": "s3cret-hunter2", "kind": "postgres"})
    assert r.status_code == 422
    assert "s3cret-hunter2" not in r.text


def test_dynamic_table_graph_does_not_name_hidden_data(client, engine, world):
    assert client.post("/dynamic-tables", json={"name": "Totals", "sql": "SELECT SUM(amount) AS total FROM orders"}).status_code == 201
    as_analyst(client)
    graph = client.get("/dynamic-tables/graph")
    assert graph.status_code == 200 and world["orders"]["id"] not in graph.text
