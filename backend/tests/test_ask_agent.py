"""The data analyst agent (app/ask_agent.py): what it can read, what reaches the model, and when it stops."""

import json
from types import SimpleNamespace

import anthropic
import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import ai, ask_agent
from app.config import get_settings
from app.models import AccessGrant, AiAction, ColumnClassification, QueryExecution
from tests.conftest import set_role
from tests.test_query import sign_in, upload

PEOPLE = b"Name,Email,Region,Amount\nAsha,asha@acme.co,North,10\nBen,ben@acme.co,South,20\nAsha,asha@acme.co,North,5\n"


def use(name, **args):
    return SimpleNamespace(type="tool_use", id=f"t-{name}", name=name, input=args)


def query(sql, purpose="Check"):
    return use("run_query", purpose=purpose, sql=sql)


def chart(ds, **kw):
    return use("make_chart", **{
        "dataset_id": ds, "metric": {"agg": "sum", "field": "Amount"}, "group_by": "Region", "date_bucket": "", "chart_type": "bar",
        "sort": "", "limit": 0, "filters": [], "date_column": "", "date_from": "", "date_to": "", "title": "Amount by region", **kw})


@pytest.fixture
def ws(client, engine, monkeypatch):
    monkeypatch.setattr(get_settings(), "ask_agent_enabled", True)
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "test-key")
    return sign_in(client, engine)


@pytest.fixture
def claude(monkeypatch):
    """A scripted model: each queued item is a list of tool calls, the final text, or an exception."""
    calls, queue = [], []

    def create(**kw):
        calls.append(json.loads(json.dumps(kw, default=lambda o: o.__dict__)))  # messages grow, so keep this turn's copy
        item = queue.pop(0)
        if isinstance(item, Exception):
            raise item
        text = isinstance(item, str)
        return SimpleNamespace(
            model="m", stop_reason="end_turn" if text else "tool_use",
            content=[SimpleNamespace(type="text", text=item)] if text else item,
            usage=SimpleNamespace(input_tokens=100, output_tokens=10, cache_read_input_tokens=50, cache_creation_input_tokens=0))

    monkeypatch.setattr(ai, "_get_client", lambda: SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create))))
    return SimpleNamespace(calls=calls, queue=queue)


def ask(client, question="Which region sold the most?"):
    return client.post("/ask/agent", json={"question": question})


def results(call):
    """What the tools told the model in the latest turn: (text, is_error)."""
    return [(b["content"], b["is_error"]) for b in call["messages"][-1]["content"] if b["type"] == "tool_result"]


def test_it_looks_queries_charts_and_answers(client, engine, ws, claude):
    ds = upload(client)["id"]
    claude.queue += [
        [use("list_tables")],
        [query('SELECT "Region", sum("Amount") AS total FROM sales GROUP BY 1 ORDER BY 2 DESC NULLS LAST', "Total by region"), chart(ds)],
        "North sold the most: 325.",
    ]
    r = ask(client).json()
    assert r["answer"] == "North sold the most: 325." and r["complete"]
    assert [s["tool"] for s in r["steps"]] == ["list_tables", "run_query", "make_chart"]
    assert r["steps"][1]["label"] == "Total by region" and "sum" in r["steps"][1]["sql"] and r["steps"][1]["error"] is None
    assert {row["Region"]: row["sum_Amount"] for row in r["charts"][0]["rows"]}["North"] == 325
    assert '\\"Region\\"' in results(claude.calls[1])[0][0]  # the schema came from the tool
    both = results(claude.calls[2])  # parallel calls answered together
    assert len(both) == 2 and json.loads(both[0][0])["rows"][0] == {"Region": "North", "total": 325}
    with Session(engine) as s:
        a = s.scalars(select(AiAction)).one()  # one record for the whole question
        assert (a.id, a.kind, a.status, a.input_tokens, a.output_tokens) == (r["ai_action_id"], "agent", "ok", 450, 30)
        assert a.output["usage"]["turns"] == 3 and "325" not in json.dumps(a.output["steps"])
        assert s.scalars(select(QueryExecution).where(QueryExecution.ref_kind == "ask_agent")).one().dataset_ids == [ds]


def test_sensitive_values_never_reach_the_model_even_for_an_owner(client, engine, ws, claude):
    ds = upload(client, PEOPLE, "people.csv")["id"]
    with Session(engine) as s:
        s.add(ColumnClassification(workspace_id=ws, dataset_id=ds, column="Name", label="confidential", pii_type="person_name"))
        s.commit()
    claude.queue += [
        [use("list_tables")],
        [query("SELECT * FROM people"), query('SELECT count(DISTINCT "Name") AS n FROM people'),
         query('SELECT CAST("Name" AS INTEGER) FROM people'), chart(ds, group_by="Name")],
        "Two people.",
    ]
    r = ask(client, "Who is asha@acme.co?")
    assert r.status_code == 200
    sent = json.dumps(claude.calls)
    # Name is classified, so it's hashed; Email isn't classified yet, so the pattern check catches it.
    assert "Asha" not in sent and "Ben" not in sent and "@acme.co" not in sent
    assert "masked: hash" in results(claude.calls[1])[0][0]
    assert json.loads(results(claude.calls[2])[1][0])["rows"] == [{"n": 2}]  # still countable


def test_hidden_data_stays_hidden(client, engine, ws, claude):
    upload(client)
    secret = upload(client, PEOPLE, "salaries.csv")["id"]
    with Session(engine) as s:
        s.add(AccessGrant(workspace_id=ws, dataset_id=secret, column="", role="data_engineer", access="none"))
        s.commit()
    set_role(engine, role="data_engineer")
    claude.queue += [[use("list_tables")], [query("SELECT * FROM salaries"), chart(secret)], "I can't see salaries."]
    r = ask(client).json()
    assert "salaries" not in results(claude.calls[1])[0][0]
    assert all(failed for _, failed in results(claude.calls[2])) and r["charts"] == []


@pytest.mark.parametrize("sql", [
    "DROP TABLE sales", "DELETE FROM sales", "SELECT 1; SELECT 2", "SELECT * FROM read_csv('C:/secrets.csv')",
    "COPY sales TO 'out.csv'", "SELECT * FROM 'data.parquet'",
])
def test_unsafe_sql_is_refused_and_the_model_can_recover(client, ws, claude, sql):
    upload(client)
    claude.queue += [[query(sql)], [query("SELECT count(*) AS n FROM sales")], "Six rows."]
    r = ask(client).json()
    assert results(claude.calls[1])[0][1] is True
    assert r["steps"][0]["error"] and r["steps"][1]["row_count"] == 1 and r["answer"] == "Six rows."


def test_an_approved_metric_uses_its_definition(client, ws, claude):
    ds = upload(client)["id"]
    m = client.post("/metrics", json={"dataset_id": ds, "name": "Net sales", "formula": 'SUM(Amount) * 2'})
    assert m.status_code == 201, m.text
    assert client.post(f"/metrics/{m.json()['id']}/approve").status_code == 200
    args = {"group_by": "", "date_bucket": "", "filters": [], "date_from": "", "date_to": ""}
    claude.queue += [[use("list_tables")], [use("get_metric", metric_id=m.json()["id"], **args), use("get_metric", metric_id="made-up", **args)], "1,350."]
    ask(client)
    assert m.json()["id"] in results(claude.calls[1])[0][0]
    (good, failed), (_, bad) = results(claude.calls[2])
    assert not failed and 1350 in json.loads(good)["rows"][0].values() and bad


def test_long_results_are_cut_and_dates_survive(client, ws, claude):
    upload(client)
    claude.queue += [[query("SELECT range AS n, DATE '2026-01-05' AS d, repeat('x', 5000) AS t FROM range(300)")], "Done."]
    ask(client)
    out = json.loads(results(claude.calls[1])[0][0])
    assert out["row_count"] == 300 and len(out["rows"]) == ask_agent.ROWS_TO_MODEL
    assert out["rows"][0]["d"] == "2026-01-05" and len(out["rows"][0]["t"]) == ask_agent.CELL_CHARS


@pytest.mark.parametrize("limit, value, turns", [("MAX_TURNS", 3, 3), ("MAX_TOKENS", 200, 3), ("MAX_SECONDS", 0, 2)])
def test_limits_force_an_answer(client, ws, claude, monkeypatch, limit, value, turns):
    upload(client)
    monkeypatch.setattr(ask_agent, limit, value)
    claude.queue += [[query("SELECT 1 AS one")]] * (turns - 1) + ["Partial answer."]
    r = ask(client).json()
    assert r["answer"] == "Partial answer." and r["complete"] is False and len(claude.calls) == turns
    assert claude.calls[-1]["tool_choice"] == {"type": "none"} and claude.calls[-2]["tool_choice"] == {"type": "auto"}
    # Append-only: each request repeats the one before it, then adds to it.
    assert claude.calls[1]["messages"][:1] == claude.calls[0]["messages"]


def test_a_failure_part_way_is_recorded(client, engine, ws, claude):
    upload(client)
    claude.queue += [[query("SELECT 1 AS one")], anthropic.APIConnectionError(request=httpx.Request("POST", "https://api.anthropic.com"))]
    assert ask(client).status_code == 503
    with Session(engine) as s:
        a = s.scalars(select(AiAction)).one()
        assert (a.status, a.credits, a.input_tokens) == ("error", 0, 150)  # what the first turn used is still on record


def test_who_can_use_it(client, engine, ws, claude, monkeypatch):
    upload(client)
    set_role(engine, role="viewer")
    assert ask(client).status_code == 403
    set_role(engine, role="owner")
    monkeypatch.setattr(get_settings(), "ask_agent_enabled", False)
    assert ask(client).status_code == 503
    assert claude.calls == []


def test_no_key_leaves_nothing_pending(client, engine, ws, monkeypatch):
    upload(client)
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "")
    assert ask(client).status_code == 503
    with Session(engine) as s:
        assert [a.status for a in s.scalars(select(AiAction))] == ["error"]
