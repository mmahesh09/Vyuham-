"""Notebooks: saving, conflicts, versions, import checks, who sees outputs, and the data they load."""

import csv
import gzip
import json

import pytest

from app import notebooks as books
from app.config import get_settings
from tests.test_masking_paths import as_analyst, owner_again, world  # noqa: F401 - the workspace with an analyst's restrictions
from tests.test_platform_wave2 import join_as
from tests.test_query import sign_in, upload


def code(source, *outputs, cid="a"):
    return {"id": cid, "cell_type": "code", "source": source, "metadata": {}, "outputs": list(outputs), "execution_count": None}


def book(*cells, **extra):
    return {"nbformat": 4, "nbformat_minor": 5, "metadata": {}, "cells": list(cells), **extra}


OUT = {"output_type": "stream", "name": "stdout", "text": "asha@example.com"}


def make(client, content=None, name="Churn"):
    r = client.post("/notebooks", json={"name": name, **({"content": content} if content else {})})
    assert r.status_code == 201, r.text
    return r.json()


def save(client, n, content, revision=None, **extra):
    return client.put(f"/notebooks/{n['id']}", json={"revision": revision or n["revision"], "content": content, **extra})


def test_create_save_and_read(client, engine):
    sign_in(client, engine)
    n = make(client)
    assert [c["cell_type"] for c in n["content"]["cells"]] == ["code"] and n["revision"] == 1
    r = save(client, n, book(code("1 + 1", OUT)))
    assert r.status_code == 200 and r.json()["revision"] == 2
    got = client.get(f"/notebooks/{n['id']}").json()
    assert got["content"]["cells"][0]["outputs"] == [OUT] and not got["outputs_hidden"]
    assert "content" not in client.get("/notebooks").json()[0]
    assert client.patch(f"/notebooks/{n['id']}", json={"name": " Sales "}).json()["name"] == "Sales"
    copy = client.post(f"/notebooks/{n['id']}/duplicate").json()
    assert copy["name"] == "Sales (copy)" and copy["id"] != n["id"]
    assert client.delete(f"/notebooks/{n['id']}").status_code == 204
    assert client.get(f"/notebooks/{n['id']}").status_code == 404


def test_me_grants_notebooks(client, engine):
    sign_in(client, engine)
    assert "notebooks.view" in client.get("/me").json()["permissions"]


def test_a_save_from_an_old_revision_is_refused_and_changes_nothing(client, engine):
    sign_in(client, engine)
    n = make(client)
    assert save(client, n, book(code("first"))).status_code == 200
    r = save(client, n, book(code("second")), revision=1)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "notebook_conflict" and r.json()["detail"]["revision"] == 2
    assert client.get(f"/notebooks/{n['id']}").json()["content"]["cells"][0]["source"] == "first"


def test_versions_keep_code_without_outputs_and_restore_can_be_undone(client, engine):
    sign_in(client, engine)
    n = make(client, book(code("one", OUT)))
    assert save(client, n, book(code("autosaved"))).json()["revision"] == 2  # within ten minutes: no new version
    assert len(client.get(f"/notebooks/{n['id']}/versions").json()) == 1
    assert save(client, n, book(code("two")), revision=2, keep_version=True).status_code == 200
    assert [v["version"] for v in client.get(f"/notebooks/{n['id']}/versions").json()] == [2, 1]
    v1 = client.get(f"/notebooks/{n['id']}/versions/1").json()["content"]["cells"][0]
    assert v1["source"] == "one" and v1["outputs"] == []
    save(client, n, book(code("three")), revision=3)  # an autosave no version has
    back = client.post(f"/notebooks/{n['id']}/versions/1/restore", json={"revision": 4})
    assert back.status_code == 200 and back.json()["content"]["cells"][0]["source"] == "one"
    sources = [client.get(f"/notebooks/{n['id']}/versions/{v['version']}").json()["content"]["cells"][0]["source"]
               for v in client.get(f"/notebooks/{n['id']}/versions").json()]
    assert "three" in sources
    assert client.post(f"/notebooks/{n['id']}/versions/2/restore", json={"revision": 1}).status_code == 409


def test_only_the_newest_versions_are_kept(client, engine, monkeypatch):
    from app.routers import notebooks as routes

    monkeypatch.setattr(routes, "KEEP_VERSIONS", 3)
    sign_in(client, engine)
    n = make(client)
    for i in range(1, 6):
        assert save(client, n, book(code(str(i))), revision=i, keep_version=True).status_code == 200
    assert [v["version"] for v in client.get(f"/notebooks/{n['id']}/versions").json()] == [6, 5, 4]


@pytest.mark.parametrize("content, says", [
    ({"hello": 1}, "no list of cells"),
    ({"nbformat": 3, "worksheets": []}, "old format"),
    (book(nbformat=5), "version 4"),
    (book({"cell_type": "sql", "source": ""}), "cell 1"),
    (book({"cell_type": "code", "source": 5}), "cell 1"),
    (book({"cell_type": "code", "source": "", "outputs": ["x"]}), "outputs of cell 1"),
    (book(*[code("")] * (books.MAX_CELLS + 1)), "cells"),
])
def test_a_file_that_is_not_a_notebook_is_refused(client, engine, content, says):
    sign_in(client, engine)
    r = client.post("/notebooks", json={"name": "x", "content": content})
    assert r.status_code == 422 and says in r.json()["detail"]


def test_import_tidies_jupyters_variations():
    raw = book({"cell_type": "markdown", "source": ["# Hi\n", "there"]}, code("a\x00b", cid="same"), code("c", cid="same"))
    got, size = books.normalize(raw)
    assert got["cells"][0]["source"] == "# Hi\nthere" and got["cells"][1]["source"] == "ab" and size > 0
    assert len({c["id"] for c in got["cells"]}) == 3


def test_size_limits(client, engine, monkeypatch):
    sign_in(client, engine)
    monkeypatch.setattr(get_settings(), "max_notebook_bytes", 1000)
    assert "Clear large outputs" in client.post("/notebooks", json={"name": "x", "content": book(code("x" * 2000))}).json()["detail"]
    monkeypatch.setattr(get_settings(), "max_workspace_notebook_bytes", 1200)
    make(client, book(code("x" * 700)))
    assert client.post("/notebooks", json={"name": "y", "content": book(code("y" * 700))}).status_code == 409


def test_viewers_read_but_cannot_change_run_or_load(client, engine, world):  # noqa: F811
    n = make(client)
    join_as(client, engine, world["ws"], "v1", "viewer")
    client.cookies.set("better-auth.session_token", "tok-v1.signature")
    assert client.get(f"/notebooks/{n['id']}").status_code == 200
    assert client.post("/notebooks", json={"name": "x"}).status_code == 403
    assert save(client, n, book()).status_code == 403
    assert client.delete(f"/notebooks/{n['id']}").status_code == 403
    assert client.get(f"/notebooks/data/{world['people']['id']}").status_code == 403


def test_outputs_go_only_to_people_who_may_see_as_much(client, engine, world):  # noqa: F811
    n = make(client, book(code("df", OUT)))
    as_analyst(client)
    got = client.get(f"/notebooks/{n['id']}").json()
    assert got["outputs_hidden"] and "asha@example.com" not in json.dumps(got) and got["content"]["cells"][0]["source"] == "df"
    copy = client.post(f"/notebooks/{n['id']}/duplicate").json()
    assert "asha@example.com" not in client.get(f"/notebooks/{copy['id']}").text
    # What the analyst saves, the owner (who sees more) may read.
    mine = make(client, book(code("df", {**OUT, "text": "masked"})))
    owner_again(client, engine)
    assert not client.get(f"/notebooks/{mine['id']}").json()["outputs_hidden"]


def load(client, dataset_id):
    r = client.get(f"/notebooks/data/{dataset_id}")
    assert r.status_code == 200, r.text
    head, _, body = gzip.decompress(r.content).decode().partition("\n")
    return json.loads(head), list(csv.reader(body.splitlines()))


def test_loaded_data_is_masked_and_hidden_like_everywhere_else(client, engine, world):  # noqa: F811
    head, rows = load(client, world["people"]["id"])
    assert "phone" in [c["name"] for c in head["columns"]] and any("asha@example.com" in r for r in rows)
    as_analyst(client)
    head, rows = load(client, world["people"]["id"])
    names = [c["name"] for c in head["columns"]]
    assert "phone" not in names and "email" in names and len(rows) == head["rows"] == head["total"]
    assert "asha@example.com" not in str(rows) and "98450" not in str(rows)
    assert client.get(f"/notebooks/data/{world['orders']['id']}").status_code == 404


def test_loaded_data_has_types_empty_cells_and_a_cap(client, engine, monkeypatch):
    sign_in(client, engine)
    ds = upload(client, b"id,when,price,label\n1,2026-01-02,1.5,a\n2,,,b\n3,2026-03-04,2.5,c\n", "t.csv")
    head, rows = load(client, ds["id"])
    kinds = {c["name"]: c["type"] for c in head["columns"]}
    assert kinds["when"] == "date" and kinds["label"] == "text" and kinds["price"] == "float" and kinds["id"] in ("int", "float")
    assert rows[1][1] == rows[1][2] == books.NULL
    monkeypatch.setattr(get_settings(), "notebook_max_rows", 2)
    head, rows = load(client, ds["id"])
    assert len(rows) == head["rows"] == 2 and head["total"] == 3
