"""One company can never reach another's data: every route that takes an id, called with the other company's real ids.

Three things keep this honest:
- each id belongs to a real record, and the owner can open it (`test_the_ids_are_real`);
- a refusal is 403 or 404. A 422 fails the test: the route rejected the body, so ownership was never checked;
- a new route with an id fails until its ids are added to `_ids` or it is listed in `NOT_BY_ID` with the reason.
"""

from __future__ import annotations

import json
import re

import pytest
from sqlalchemy.orm import Session

from app import crypto, models as m, ratelimit
from app.main import app
from tests.test_security_audit import CSV, world  # noqa: F401 - the two companies

MARK = "Top Secret"  # in every record of company A that has a free-text field
# Not reached by a workspace's id, so not a way into another company by guessing one.
NOT_BY_ID = {
    "/invitations/lookup/{token}": "opened by the secret token in the invitation email",
    "/hooks/refresh/{token}": "opened by the hook's secret token",
    "/public/": "a share link's secret token, made public on purpose",
    "/print/": "a short-lived signed token",
    "/report-files/{token}": "a short-lived signed token",
    "/ml/jobs/{token}": "a signed token for one training run, dead when the run ends",
    "/kb/articles/": "help articles are public",
    "/connectors/{connector_id}/request": "a name from the catalog, the same for everyone; the row is this workspace's own",
    "/hub/v1/plugins/{slug}": "a name from the Hub's catalogue, the same for everyone; requests are this workspace's own",
    "/hub/v1/python/packages/{name}": "a package name on PyPI, the same for everyone",
    "/support/admin/hub/": "Vyuham's staff only; tests/test_hub_publish.py checks everyone else gets 404",
    "/support/admin/companies/": "Vyuham's staff only; tests/test_showcase.py",
    "/showcase/companies/": "companies shown on the public website",
    "/support/admin/connectors/integrations/": "Vyuham's staff only, a name from the website's grid; tests/test_integrations.py",
    "/templates/{template_id}": "templates are the same for everyone; the dataset is in the body (below)",
}
OK = {200, 201, 202, 204}


@pytest.fixture
def owned(world, engine):  # noqa: F811
    """Company A with one real record behind every kind of id, and company B."""
    a, b, ids, spec = world
    ws, ds, uid = a.workspace, ids["dataset"], a.uid
    with Session(engine) as db:
        db.info["rls_bypass"] = True

        def add(row):
            db.add(row)
            db.flush()
            return row.id

        ids["connection"] = add(m.Connection(
            workspace_id=ws, name=MARK, kind="postgres", host="db.example.com", port=5432, database="shop",
            username="reader", secret_enc=crypto.encrypt("s3cret"),
        ))
        ids["environment"] = add(m.PythonEnvironment(workspace_id=ws, name=MARK, python_version="3.13"))
        add(m.PythonPackage(workspace_id=ws, environment_id=ids["environment"], name="pandas", version="2.3.3"))
        ids["build"] = add(m.PythonBuild(workspace_id=ws, environment_id=ids["environment"], number=1, status="done", packages={"pandas": "2.3.3"}))
        graph = {"nodes": [], "edges": []}
        ids["pipeline"] = add(m.Pipeline(workspace_id=ws, name=MARK, graph=graph))
        ids["backfill"] = "b" * 32
        ids["pipeline_run"] = add(m.PipelineRun(
            workspace_id=ws, pipeline_id=ids["pipeline"], trigger="backfill", status="done", backfill_id=ids["backfill"],
        ))
        add(m.PipelineVersion(workspace_id=ws, pipeline_id=ids["pipeline"], number=1, graph=graph, summary=MARK))
        ids["dynamic_table"] = add(m.DynamicTable(workspace_id=ws, dataset_id=ds, name=MARK, sql="SELECT 1 AS n"))
        ids["rule"] = add(m.QualityRule(workspace_id=ws, dataset_id=ds, kind="not_null", column="customer"))
        ids["quality_run"] = add(m.QualityRun(workspace_id=ws, dataset_id=ds, trigger="manual", status="pass", results=[]))
        ids["policy"] = add(m.GovernancePolicy(workspace_id=ws, kind="masking", name=MARK))
        ids["automation"] = add(m.Automation(workspace_id=ws, name=MARK, dashboard_id=ids["dashboard"]))
        ids["hook"] = add(m.RefreshHook(workspace_id=ws, name=MARK, token_hash="h" * 64, token_hint="abcd"))
        ids["annotation"] = add(m.ChartAnnotation(workspace_id=ws, chart_id=ids["chart"], x="2026-01-01", text=MARK))
        ids["project"] = add(m.Project(workspace_id=ws, name=MARK))
        ids["comment"] = add(m.SavedQueryComment(workspace_id=ws, query_id=ids["query"], body=MARK, user_id=uid))
        ids["ai_action"] = add(m.AiAction(workspace_id=ws, user_id=uid, kind="ask"))
        ids["model"] = add(m.MlModel(workspace_id=ws, dataset_id=ds, target="salary", task="regression", status="ready", result={"beat_baseline": True}))
        nb = {"nbformat": 4, "nbformat_minor": 5, "metadata": {}, "cells": [{"id": "a", "cell_type": "code", "source": MARK, "metadata": {}, "outputs": [], "execution_count": None}]}
        ids["notebook"] = add(m.Notebook(workspace_id=ws, name=MARK, content=nb, outputs_role="owner", created_by=uid))
        add(m.NotebookVersion(workspace_id=ws, notebook_id=ids["notebook"], version=1, content=nb))
        ids["ticket"] = add(m.SupportTicket(workspace_id=ws, user_id=uid, subject=MARK))
        ids["attachment"] = add(m.TicketAttachment(
            workspace_id=ws, ticket_id=ids["ticket"], filename="a.png", content_type="image/png", size=1, storage_key="x/a.png",
        ))
        db.commit()
    return a, b, ids, spec


def _ids(path: str, ids: dict) -> dict[str, str]:
    """Company A's id for each parameter of this path. The same short name means different things on different routes."""
    p = {
        "dataset_id": ids["dataset"], "dashboard_id": ids["dashboard"], "chart_id": ids["chart"], "qid": ids["query"],
        "task_id": ids["task"], "run_id": ids["run"], "connection_id": ids["connection"], "ticket_id": ids["ticket"],
        "metric_id": ids["metric"], "column_id": ids["column"], "dimension_id": ids["dimension"], "test_id": ids["metric_test"],
        "workspace_id": ids["workspace"], "user_id": ids["user"], "invitation_id": ids["invitation"], "rule_id": ids["rule"],
        "hook_id": ids["hook"], "annotation_id": ids["annotation"], "cid": ids["comment"], "action_id": ids["ai_action"],
        "attachment_id": ids["attachment"], "model_id": ids["model"], "notebook_id": ids["notebook"], "environment_id": ids["environment"], "build_id": ids["build"], "tid": ids["dynamic_table"], "bid": ids["backfill"],
        "column": "salary", "number": "1", "version_id": "v1",
        # Staff-only pages: the route must refuse before it looks anything up.
        "article_id": "x", "incident_id": "x", "group_id": "x",
    }
    if path.startswith("/pipelines/"):
        p |= {"pid": ids["pipeline"], "rid": ids["pipeline_run"]}
    elif path.startswith("/engineering/jobs/"):  # the other kinds: test_engineering.py
        p |= {"kind": "pipeline", "job_id": ids["pipeline_run"]}
    elif path.startswith("/datasets/") and "/quality/runs/" in path:
        p["run_id"] = ids["quality_run"]
    elif path.startswith("/sql/projects/"):
        p["pid"] = ids["project"]
    elif path.startswith("/governance/policies/"):
        p["pid"] = ids["policy"]
    elif path.startswith("/support/admin/pilots/"):
        p["pid"] = "x"
    elif path.startswith("/reports/"):
        p["rid"] = ids["report"]
    elif path.startswith("/automations/"):
        p["aid"] = ids["automation"]
    elif path.startswith("/alerts/"):
        p["aid"] = ids["alert"]
    return p


_NOTEBOOK = {"nbformat": 4, "nbformat_minor": 5, "metadata": {}, "cells": []}


def _bodies(ids: dict, spec: dict) -> dict[tuple[str, str], dict]:
    """A valid body for each route that needs one, so the request gets as far as the ownership check."""
    metric = {"field": "salary", "agg": "sum"}
    return {
        ("PATCH", "/organizations/current/members/{user_id}"): {"role": "viewer"},
        ("DELETE", "/workspaces/{workspace_id}"): {"confirm": "Company alpha"},
        ("PUT", "/workspaces/{workspace_id}/members/{user_id}"): {"role": "viewer"},
        ("PATCH", "/workspace/members/{user_id}"): {"role": "viewer"},
        ("POST", "/dashboards/{dashboard_id}/charts"): {"spec": spec},
        ("PUT", "/dashboards/{dashboard_id}/order"): {"chart_ids": [ids["chart"]]},
        ("POST", "/charts/{chart_id}/annotations"): {"x": "2026-01-01", "text": "x"},
        ("PUT", "/metrics/{metric_id}"): {"name": "x"},
        ("POST", "/metrics/{metric_id}/versions"): {"formula": "SUM(salary)"},
        ("POST", "/metrics/{metric_id}/deprecate"): {"note": "old one"},
        ("POST", "/metrics/{metric_id}/tests"): {"name": "x", "expected": 1},
        ("PUT", "/calculated-columns/{column_id}"): {"dataset_id": ids["dataset"], "name": "x", "formula": "salary * 3"},
        ("PUT", "/sql/saved/{qid}"): {"name": "x", "sql": "SELECT 1"},
        ("POST", "/sql/saved/{qid}/comments"): {"body": "x"},
        ("POST", "/connections/{connection_id}/datasets"): {"tables": ["public.orders"]},
        ("POST", "/ai/actions/{action_id}/outcome"): {"outcome": "applied"},
        ("PUT", "/pipelines/{pid}"): {"name": "x"},
        ("PUT", "/dynamic-tables/{tid}"): {"name": "x", "sql": "SELECT 1 AS n"},
        ("PUT", "/governance/policies/{pid}"): {"kind": "masking", "name": "x", "rules": {}},
        ("PUT", "/alerts/{aid}"): {"name": "x", "dataset_id": ids["dataset"], "metric": metric, "condition": "above", "threshold": 1},
        ("PUT", "/automations/{aid}"): {"name": "x", "dashboard_id": ids["dashboard"]},
        ("PUT", "/reports/{rid}"): {"name": "x", "source": "dataset", "source_id": ids["dataset"], "format": "csv"},
        ("POST", "/support/tickets/{ticket_id}/messages"): {"body": "x"},
        ("POST", "/support/admin/tickets/{ticket_id}/messages"): {"body": "x"},
        ("PUT", "/kb/admin/articles/{article_id}"): {"title": "x title"},
        ("POST", "/status/admin/incidents/{incident_id}/updates"): {"status": "resolved", "message": "x"},
        ("POST", "/datasets/{dataset_id}/predict/preview"): {"target": "salary"},
        ("POST", "/datasets/{dataset_id}/models"): {"target": "salary"},
        ("POST", "/models/{model_id}/score"): {"dataset_id": ids["dataset"]},
        ("PUT", "/notebooks/{notebook_id}"): {"revision": 1, "content": _NOTEBOOK},
        ("PATCH", "/notebooks/{notebook_id}"): {"name": "x"},
        ("POST", "/notebooks/{notebook_id}/versions/{number}/restore"): {"revision": 1},
    }


QUERY = {
    "/connections/{connection_id}/columns": "?table=public.orders",
    "/connections/{connection_id}/preview": "?table=public.orders",
    "/pipelines/{pid}/diff": "?a=1",
    "/pipelines/{pid}/runs/compare": "?a={rid}&b={rid}",
}


def _routes():
    """(method, path) of every route with an id in it, minus the ones that aren't reached by id."""
    for path, methods in app.openapi()["paths"].items():
        if "{" in path and not path.startswith(tuple(NOT_BY_ID)):
            for method in methods:
                yield method.upper(), path


def _call(tenant, method: str, path: str, ids: dict, spec: dict):
    ratelimit.reset()  # hundreds of calls in a row: a 429 would hide the answer
    url = re.sub(r"{(\w+)}", lambda x: _ids(path, ids).get(x[1], x[0]), path + QUERY.get(path, ""))
    if (method, path) == ("PUT", "/datasets/{dataset_id}/file"):
        return tenant.request(method, url, files={"file": ("x.csv", CSV, "text/csv")})
    return tenant.request(method, url, json=_bodies(ids, spec).get((method, path), {}))


def test_every_route_with_an_id_is_covered(owned):
    ids = owned[2]
    unknown = [(method, p) for method, p in _routes() if set(re.findall(r"{(\w+)}", p)) - set(_ids(p, ids))]
    assert unknown == [], "add these ids to _ids(), or the route to NOT_BY_ID with the reason"


def test_every_route_with_an_id_refuses_the_other_company(owned):
    a, b, ids, spec = owned
    wrong, seen = [], 0
    for method, path in _routes():
        r = _call(b, method, path, ids, spec)
        seen += 1
        if r.status_code not in (403, 404) or MARK in r.text:
            wrong.append((method, path, r.status_code, r.text[:160]))
    assert not wrong, "\n".join(map(str, wrong))
    assert seen > 150
    # Nothing B sent landed on A.
    assert a.get(f"/datasets/{ids['dataset']}").json()["row_count"] == 1
    assert a.get("/me").json()["role"] == "owner"
    assert [c["name"] for c in a.get("/connections").json()] == [MARK]
    assert a.get(f"/pipelines/{ids['pipeline']}").json()["name"] == MARK
    assert any(i["id"] == ids["invitation"] for i in a.get("/invitations").json())


def test_the_ids_are_real(owned):
    """The owner gets past the ownership check with the same ids; otherwise the test above proves nothing."""
    a, _, ids, spec = owned
    staff = ("/support/admin", "/kb/admin", "/status/admin")
    # Real records whose file or remote database doesn't exist in a test, checked by their siblings instead.
    no_backing = {"/support/attachments/{attachment_id}", "/runs/{run_id}/download"}
    missing = []
    for method, path in _routes():
        if method != "GET" or path.startswith((*staff, "/connections/")) or path in no_backing:
            continue
        r = _call(a, method, path, ids, spec)
        if r.status_code in (403, 404):
            missing.append((path, r.status_code, r.text[:120]))
    assert not missing, "\n".join(map(str, missing))


def test_lists_never_include_the_other_company(owned):
    _, b, ids, _ = owned
    values = {v for k, v in ids.items() if k != "backfill"}
    leaks = []
    for path, methods in app.openapi()["paths"].items():
        if "get" not in methods or "{" in path:
            continue
        text = b.get(path).text
        if MARK in text or any(json.dumps(v) in text for v in values):
            leaks.append(path)
    assert leaks == []
