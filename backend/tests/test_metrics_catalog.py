"""The metrics catalog: search and tags, favorites, deprecation, lineage, recorded uses and the duplicate guard."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import MetricUse
from tests.test_security_audit import join
from tests.test_semantic_layer import chart_spec, make, shop  # noqa: F401 - pytest fixture


def ids(rows):
    return [m["id"] for m in rows]


def test_search_tags_and_status(shop):
    owner, _, ds = shop
    revenue = make(owner, ds, synonyms=["takings"], tags=["#Finance", "finance", " Core "], description="Money in")
    draft = make(owner, ds, "Order count", "COUNT()", approve=False, tags=["ops"])
    assert revenue["tags"] == ["finance", "core"] and revenue["status"] == "approved" and draft["status"] == "draft"
    assert ids(owner.get("/metrics?q=takings").json()) == [revenue["id"]]
    assert ids(owner.get("/metrics?q=money").json()) == [revenue["id"]]
    assert ids(owner.get("/metrics?tag=%23ops").json()) == [draft["id"]]
    assert ids(owner.get("/metrics?status=draft").json()) == [draft["id"]]
    owner.post(f"/metrics/{revenue['id']}/versions", json={"formula": "SUM(amount) - SUM(cost)"})
    assert owner.get(f"/metrics/{revenue['id']}").json()["status"] == "changed"


def test_favorites_are_personal(shop, engine):
    owner, _, ds = shop
    m = make(owner, ds)
    viewer = join(owner, engine, "vera", "viewer")
    assert viewer.request("PUT", f"/metrics/{m['id']}/favorite").status_code == 204
    assert viewer.request("PUT", f"/metrics/{m['id']}/favorite").status_code == 204  # twice is fine
    assert ids(viewer.get("/metrics?favorites=true").json()) == [m["id"]]
    assert owner.get("/metrics?favorites=true").json() == [] and owner.get(f"/metrics/{m['id']}").json()["favorite"] is False
    assert viewer.request("DELETE", f"/metrics/{m['id']}/favorite").status_code == 204
    assert viewer.get("/metrics?favorites=true").json() == []


def test_deprecation_keeps_charts_working_and_leaves_ask(shop):
    owner, _, ds = shop
    old = make(owner, ds, "Takings", "SUM(amount)")
    new = make(owner, ds, "Net revenue", "SUM(amount) - SUM(cost)")
    dash = owner.post("/dashboards", json={"name": "D"}).json()
    assert owner.post(f"/dashboards/{dash['id']}/charts", json={"spec": chart_spec(ds, old)}).status_code == 201

    assert owner.post(f"/metrics/{old['id']}/deprecate", json={"note": "Use net revenue", "replaced_by_id": old["id"]}).status_code == 422
    r = owner.post(f"/metrics/{old['id']}/deprecate", json={"note": "Use net revenue", "replaced_by_id": new["id"]})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "deprecated" and r.json()["replaced_by_id"] == new["id"]

    view = owner.get(f"/dashboards/{dash['id']}/view").json()["charts"][0]
    assert view.get("error") is None and view["rows"][0][f"metric_{old['id']}"] == 350
    answer = owner.post("/ask", json={"question": "takings"}).json()
    assert not any(x.get("field") == old["id"] for x in (answer.get("spec") or {}).get("metrics", []))

    restored = owner.request("DELETE", f"/metrics/{old['id']}/deprecate").json()
    assert restored["status"] == "approved" and restored["replaced_by_id"] is None


def test_a_deprecated_or_draft_metric_cannot_be_the_replacement(shop):
    owner, _, ds = shop
    a, b = make(owner, ds), make(owner, ds, "Cost", "SUM(cost)", approve=False)
    r = owner.post(f"/metrics/{a['id']}/deprecate", json={"note": "x", "replaced_by_id": b["id"]})
    assert r.status_code == 422 and "approved" in r.json()["detail"]


def test_lineage_both_ways(shop):
    owner, _, ds = shop
    revenue = make(owner, ds)
    double = make(owner, ds, "Double revenue", "[Revenue] * 2")
    dash = owner.post("/dashboards", json={"name": "Sales"}).json()
    chart = owner.post(f"/dashboards/{dash['id']}/charts", json={"spec": chart_spec(ds, revenue)}).json()
    alert = owner.post("/alerts", json={"name": "Big", "dataset_id": ds["id"], "metric": {"field": revenue["id"], "agg": "metric"}, "condition": "above", "threshold": 1}).json()

    up = owner.get(f"/metrics/{revenue['id']}/lineage").json()
    assert up["dataset"]["id"] == ds["id"] and up["columns"] == ["amount"] and up["builds_on"] == []
    assert up["charts"] == [{"id": chart["id"], "name": "T", "dashboard_id": dash["id"], "dashboard_name": "Sales"}]
    assert up["alerts"] == [{"id": alert["id"], "name": "Big"}]
    assert up["metrics"] == [{"id": double["id"], "name": "Double revenue"}]
    assert owner.get(f"/metrics/{double['id']}/lineage").json()["builds_on"] == [{"id": revenue["id"], "name": "Revenue"}]


def test_uses_are_counted_from_recorded_runs(shop, engine):
    owner, _, ds = shop
    m = make(owner, ds)
    assert owner.get(f"/metrics/{m['id']}").json()["uses_30d"] == 0
    dash = owner.post("/dashboards", json={"name": "D"}).json()
    owner.post(f"/dashboards/{dash['id']}/charts", json={"spec": chart_spec(ds, m)})
    for _ in range(2):
        assert owner.get(f"/dashboards/{dash['id']}/view").status_code == 200
    out = owner.get(f"/metrics/{m['id']}").json()
    assert out["uses_30d"] == 2 and out["last_used_at"]
    with Session(engine) as db:
        assert {u.source for u in db.scalars(select(MetricUse))} == {"dashboard"}


def test_duplicate_calculations_and_overlapping_names_are_caught(shop):
    owner, _, ds = shop
    make(owner, ds, synonyms=["sales"])
    r = owner.post("/metrics", json={"name": "Gross", "dataset_id": ds["id"], "formula": "sum( [amount] )"})
    assert r.status_code == 409 and "Same calculation as “Revenue”" in r.json()["detail"]
    r = owner.post("/metrics", json={"name": "Gross", "dataset_id": ds["id"], "formula": "SUM(amount)", "allow_duplicate": True})
    assert r.status_code == 201
    r = owner.post("/metrics", json={"name": "Sales", "dataset_id": ds["id"], "formula": "SUM(cost)"})
    assert r.status_code == 409 and "already names" in r.json()["detail"]
    r = owner.post("/metrics", json={"name": "Spend", "dataset_id": ds["id"], "formula": "SUM(cost)", "synonyms": ["Gross"]})
    assert r.status_code == 409


def test_viewers_cannot_deprecate_and_rivals_see_nothing(shop, engine):
    owner, rival, ds = shop
    m = make(owner, ds)
    viewer = join(owner, engine, "vic", "viewer")
    assert viewer.post(f"/metrics/{m['id']}/deprecate", json={"note": "x"}).status_code == 403
    assert viewer.get(f"/metrics/{m['id']}/lineage").status_code == 200
    for meth, url, body in [("GET", f"/metrics/{m['id']}/lineage", None), ("PUT", f"/metrics/{m['id']}/favorite", None),
                            ("POST", f"/metrics/{m['id']}/deprecate", {"note": "x"})]:
        assert rival.request(meth, url, json=body).status_code in (403, 404), url


def test_deleting_a_metric_cleans_up(shop, engine):
    owner, _, ds = shop
    a = make(owner, ds, "Unused", "COUNT()")
    b = make(owner, ds, "Other", "SUM(cost)")
    owner.request("PUT", f"/metrics/{a['id']}/favorite")
    owner.post(f"/metrics/{b['id']}/deprecate", json={"note": "x", "replaced_by_id": a["id"]})
    assert owner.request("DELETE", f"/metrics/{a['id']}").status_code == 204
    assert owner.get(f"/metrics/{b['id']}").json()["replaced_by_id"] is None
