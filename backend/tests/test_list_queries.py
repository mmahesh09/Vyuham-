"""List pages load what they show in a fixed number of queries, however many items there are."""

from sqlalchemy import event

from tests.test_pipelines_pro import edge, make, node
from tests.test_query import sign_in, upload


def queries(engine, call) -> int:
    seen = []

    def note(conn, cursor, statement, *rest):
        seen.append(statement)

    event.listen(engine, "before_cursor_execute", note)
    try:
        assert call().status_code == 200
    finally:
        event.remove(engine, "before_cursor_execute", note)
    return len(seen)


def test_pipelines(client, engine):
    sign_in(client, engine)
    ds = upload(client)["id"]
    g = {"nodes": [node("src", "Source", {"type": "source", "name": "raw", "dataset_id": ds}, "integration"),
                   node("dst", "Save", {"type": "destination", "target_name": "copy", "mode": "replace"}, "delivery")],
         "edges": [edge("src", "dst")]}
    make(client, g, name="One")
    few = queries(engine, lambda: client.get("/pipelines"))
    for i in range(8):
        make(client, g, name=f"More {i}")
    assert queries(engine, lambda: client.get("/pipelines")) == few
    assert {p["published_version"] for p in client.get("/pipelines").json()} == {1}


def test_reports(client, engine):
    sign_in(client, engine)
    ds = upload(client)["id"]
    d = client.post(f"/datasets/{ds}/starter-dashboard").json()

    def add(name: str) -> str:
        r = client.post("/reports", json={"name": name, "source": "dashboard", "source_id": d["id"], "format": "xlsx", "options": {}}).json()
        return r["id"]

    first = add("One")
    runs = [client.post(f"/reports/{first}/run").json()["id"] for _ in range(2)]
    few = queries(engine, lambda: client.get("/reports"))
    never = [add(f"More {i}") for i in range(8)]
    assert queries(engine, lambda: client.get("/reports")) == few
    shown = {r["id"]: r for r in client.get("/reports").json()}
    assert shown[first]["last_run"]["id"] == runs[-1] and shown[never[0]]["last_run"] is None
    assert client.get(f"/reports/{first}").json()["last_run"]["id"] == runs[-1]
    assert {r["source_name"] for r in shown.values()} == {d["name"]}
