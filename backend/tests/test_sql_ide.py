"""SQL Workbench: private history, paging, Excel export, the plan tree, saved-query metadata, and the advisor."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from openpyxl import load_workbook
from sqlalchemy.orm import Session

from app import query
from app.models import GovernancePolicy, SqlHistory
from tests.conftest import add_user, join
from tests.test_query import sign_in, upload

SALES = b"region,amount,ordered\nNorth,100,2026-01-05\nSouth,50,2025-06-01\nNorth,70,2026-03-01\nWest,30,2026-02-14\n"


def ws_with_sales(client, engine):
    ws = sign_in(client, engine)
    upload(client, SALES, "sales.csv")
    return ws


def as_second(client, engine, ws, role="data_engineer"):
    client.cookies.set("better-auth.session_token", add_user(engine, "u2", token="tok-2", company="Acme", onboarded=False))
    join(engine, "u2", ws, role)


def back_to_first(client):
    client.cookies.set("better-auth.session_token", "tok-1")


# ---------- history ----------


def test_history_is_private_searchable_and_clearable(client, engine):
    ws = ws_with_sales(client, engine)
    assert client.post("/sql/run", json={"sql": "SELECT region FROM sales"}).status_code == 200
    assert client.post("/sql/run", json={"sql": "SELECT nope FROM sales"}).status_code == 422
    mine = client.get("/sql/history").json()
    assert [h["status"] for h in mine] == ["error", "ok"] and mine[1]["rows"] == 4 and "nope" in mine[0]["error"]
    assert [h["sql"] for h in client.get("/sql/history", params={"q": "region"}).json()] == ["SELECT region FROM sales"]
    as_second(client, engine, ws)
    assert client.get("/sql/history").json() == []  # someone else's history is never shown
    back_to_first(client)
    assert client.delete("/sql/history").status_code == 204 and client.get("/sql/history").json() == []


def test_history_follows_the_query_history_retention_policy(client, engine):
    from app.jobs import apply_retention

    ws = ws_with_sales(client, engine)
    client.post("/sql/run", json={"sql": "SELECT 1"})
    with Session(engine) as s:
        old = s.query(SqlHistory).first()
        old.created_at = datetime.now(timezone.utc) - timedelta(days=40)
        s.add(GovernancePolicy(workspace_id=ws, kind="retention", name="Keep 30 days", rules={"query_history_days": 30}, enabled=True))
        s.commit()
        apply_retention(s, datetime.now(timezone.utc))
        assert s.query(SqlHistory).count() == 0


# ---------- results ----------


def test_next_page_of_a_large_result(client, engine, monkeypatch):
    ws_with_sales(client, engine)
    monkeypatch.setattr("app.routers.sql_lab.MAX_ROWS", 2)
    monkeypatch.setattr(query, "MAX_ROWS", 2)
    first = client.post("/sql/run", json={"sql": "SELECT amount FROM sales ORDER BY amount"}).json()
    assert first["truncated"] and [r["amount"] for r in first["rows"]] == [30, 50]
    second = client.post("/sql/run", json={"sql": "SELECT amount FROM sales ORDER BY amount", "offset": 2}).json()
    assert [r["amount"] for r in second["rows"]] == [70, 100] and second["offset"] == 2
    assert len(client.get("/sql/history").json()) == 1  # pages don't add history entries


def test_excel_export(client, engine):
    import io

    ws_with_sales(client, engine)
    r = client.post("/sql/export", json={"sql": "SELECT region, amount FROM sales ORDER BY amount", "format": "xlsx"})
    assert r.status_code == 200 and "spreadsheetml" in r.headers["content-type"]
    sheet = load_workbook(io.BytesIO(r.content)).active
    rows = list(sheet.values)
    assert rows[0] == ("region", "amount") and rows[1] == ("West", 30)


def test_explain_returns_a_plan_tree(client, engine):
    ws_with_sales(client, engine)
    r = client.post("/sql/explain", json={"sql": "SELECT region, SUM(amount) FROM sales GROUP BY 1"}).json()
    assert r["plan"] and isinstance(r["tree"], list) and r["tree"][0]["name"]
    names = []

    def walk(ns):
        for n in ns:
            names.append(n["name"])
            walk(n.get("children") or [])

    walk(r["tree"])
    assert any("GROUP_BY" in x for x in names)


# ---------- saved queries ----------


def test_tags_bookmarks_and_comments(client, engine):
    ws = ws_with_sales(client, engine)
    q = client.post("/sql/saved", json={"name": "By region", "sql": "SELECT region FROM sales", "tags": [" Finance ", "finance", "Monthly"]}).json()
    assert q["tags"] == ["finance", "monthly"] and q["starred"] is False
    assert client.put(f"/sql/saved/{q['id']}/star").status_code == 204
    assert client.put(f"/sql/saved/{q['id']}/star").status_code == 204  # idempotent
    c = client.post(f"/sql/saved/{q['id']}/comments", json={"body": "Matches the board pack."}).json()
    listed = next(x for x in client.get("/sql/saved").json() if x["id"] == q["id"])
    assert listed["starred"] is True and listed["comment_count"] == 1
    as_second(client, engine, ws)
    theirs = next(x for x in client.get("/sql/saved").json() if x["id"] == q["id"])
    assert theirs["starred"] is False  # bookmarks are personal
    assert client.get(f"/sql/saved/{q['id']}/comments").json()[0]["body"] == "Matches the board pack."
    assert client.delete(f"/sql/saved/{q['id']}/comments/{c['id']}").status_code == 403  # not their comment
    back_to_first(client)
    assert client.delete(f"/sql/saved/{q['id']}/comments/{c['id']}").status_code == 204
    assert client.delete(f"/sql/saved/{q['id']}/star").status_code == 204


def test_private_queries_cant_be_bookmarked_or_read_by_others(client, engine):
    ws = ws_with_sales(client, engine)
    q = client.post("/sql/saved", json={"name": "Mine", "sql": "SELECT 1", "visibility": "private"}).json()
    as_second(client, engine, ws)
    assert client.put(f"/sql/saved/{q['id']}/star").status_code == 404
    assert client.get(f"/sql/saved/{q['id']}/comments").status_code == 404


# ---------- advisor ----------


def findings(client, sql):
    r = client.post("/sql/advise", json={"sql": sql})
    assert r.status_code == 200, r.text
    return {f["rule"]: f for f in r.json()["findings"]}, r.json()


def test_advisor_explains_and_rewrites(client, engine):
    ws_with_sales(client, engine)
    f, body = findings(client, "SELECT * FROM sales WHERE YEAR(ordered) = 2026")
    assert "select_star" in f and '"region"' in f["select_star"]["proposed_sql"]
    year = f["function_on_filter_column"]
    assert "'2026-01-01'" in year["proposed_sql"] and "'2027-01-01'" in year["proposed_sql"] and "YEAR" not in year["proposed_sql"].upper()
    assert all(k in year for k in ("issue", "impact", "fix")) and "%" not in year["impact"]  # no invented speed-ups
    assert any("Indexes" in x for x in body["not_checked"]) and body["plan"]
    f, _ = findings(client, "SELECT a.region FROM sales a JOIN sales b")
    assert "missing_join_condition" in f or "plan_nested_loop" in f
    f, _ = findings(client, "SELECT a.region FROM sales a CROSS JOIN sales b")
    assert "missing_join_condition" not in f  # asked for
    f, _ = findings(client, "SELECT region FROM sales UNION SELECT region FROM sales")
    assert "UNION ALL" in f["union_distinct"]["proposed_sql"]
    f, _ = findings(client, "SELECT * FROM (SELECT region FROM sales ORDER BY region) t")
    assert "inner_order_by" in f


def test_repeated_runs_suggest_materialising(client, engine):
    ws_with_sales(client, engine)
    sql = "SELECT region, SUM(amount) FROM sales GROUP BY 1"
    for _ in range(5):
        client.post("/sql/run", json={"sql": sql})
    f, _ = findings(client, sql)
    assert f["materialize"]["evidence"]["runs"] >= 5


def test_compare_measures_both_and_checks_the_rows(client, engine):
    ws_with_sales(client, engine)
    same = client.post("/sql/advise/compare", json={
        "original": "SELECT * FROM sales WHERE YEAR(ordered) = 2026",
        "improved": "SELECT * FROM sales WHERE ordered >= DATE '2026-01-01' AND ordered < DATE '2027-01-01'",
    }).json()
    assert same["same_rows"] is True and set(same["median_ms"]) == {"original", "improved"} and len(same["all_ms"]["original"]) == 3
    assert "Measured on the current data" in same["note"]
    diff = client.post("/sql/advise/compare", json={"original": "SELECT region FROM sales", "improved": "SELECT region FROM sales WHERE amount > 60"}).json()
    assert diff["same_rows"] is False
    bad = client.post("/sql/advise/compare", json={"original": "SELECT 1", "improved": "DELETE FROM sales"})
    assert bad.status_code == 422  # nothing that writes is ever run
