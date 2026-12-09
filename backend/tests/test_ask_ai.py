"""Ask with Claude (app/ask_ai.py + routers/ask.py): plans are checked, repaired once, and fall back to rules."""

import json
from datetime import date
from types import SimpleNamespace

import anthropic
import httpx
import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import ai, plans
from app.analytics.semantic import AskTerm
from app.ask_ai import AskPlanError, to_parsed
from app.config import get_settings
from app.models import AiAction, Dataset
from app.query import connect
from tests.test_query import sign_in, upload


def plan(**kw):
    base = {
        "answerable": True, "reason": "", "dataset_id": "", "metric": {"agg": "sum", "field": "Amount"},
        "group_by": "", "date_bucket": "", "chart_type": "kpi", "sort": "", "limit": 0, "filters": [],
        "date_column": "", "date_from": "", "date_to": "", "title": "", "understood": ["sum of Amount"],
    }
    return {**base, **kw}


@pytest.fixture
def ctx(client, engine):
    ws = sign_in(client, engine)
    body = upload(client)
    with Session(engine) as s:
        ds = s.get(Dataset, body["id"])
        s.expunge(ds)
    return ws, ds


@pytest.fixture
def claude(monkeypatch):
    """A fake Anthropic client: answers with the queued plans in order and records every request."""
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "test-key")
    calls: list[dict] = []
    queue: list = []

    def create(**kw):
        calls.append(kw)
        item = queue.pop(0)
        if isinstance(item, Exception):
            raise item
        return SimpleNamespace(
            usage=SimpleNamespace(input_tokens=100, output_tokens=40), model="m", stop_reason="end_turn",
            content=[SimpleNamespace(type="text", text=json.dumps(item))],
        )

    monkeypatch.setattr(ai, "_get_client", lambda: SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create))))
    return SimpleNamespace(calls=calls, queue=queue)


def test_claude_plan_becomes_the_chart(client, ctx, claude, engine):
    _, ds = ctx
    claude.queue.append(plan(
        dataset_id=ds.id, group_by="Product", chart_type="bar", filters=[{"field": "Region", "op": "eq", "values": ["north"]}],
        date_column="Date", date_from="2026-01-01", date_to="2026-02-28", understood=["sum of Amount", "by Product", "North"],
        title="Amount by product in the North",
    ))
    r = client.post("/ask", json={"question": "what did the north sell by product in jan and feb?"}).json()
    assert r["answered"] and r["answered_by"] == "ai" and r["ai_note"] is None
    assert r["spec"]["groupBy"] == "Product" and r["spec"]["chartType"] == "bar"
    assert r["spec"]["filters"] == [{"field": "Region", "op": "eq", "value": "North"}]  # the data's own spelling
    assert (r["date_from"], r["date_to"]) == ("2026-01-01", "2026-02-28")
    assert {row["Product"]: row["sum_Amount"] for row in r["rows"]} == {"Pro": 125, "Setup": 200}
    assert r["understood"] == ["sum of Amount", "by Product", "North"]
    # One request, recorded and charged; the prompt lists this person's columns and today's date.
    assert len(claude.calls) == 1
    system = claude.calls[0]["system"]
    assert '"Region"' in system and "Today is" in system
    with Session(engine) as s:
        action = s.get(AiAction, r["ai_action_id"])
        assert (action.kind, action.status, action.credits, action.output["valid"]) == ("ask", "ok", 1, True)


def test_question_is_redacted_before_it_is_sent(client, ctx, claude):
    _, ds = ctx
    claude.queue.append(plan(dataset_id=ds.id))
    client.post("/ask", json={"question": "total amount for jane.doe@example.com"})
    prompt = claude.calls[0]["messages"][0]["content"]
    assert "jane.doe@example.com" not in prompt and "[redacted]" in prompt


def test_a_bad_plan_gets_one_repair_round(client, ctx, claude):
    _, ds = ctx
    claude.queue += [plan(dataset_id=ds.id, metric={"agg": "sum", "field": "Revenue"}), plan(dataset_id=ds.id)]
    r = client.post("/ask", json={"question": "total revenue"}).json()
    assert r["answered_by"] == "ai" and r["rows"] == [{"sum_Amount": 675}]
    assert len(claude.calls) == 2
    assert "has no column 'Revenue'" in claude.calls[1]["messages"][0]["content"]


def test_falls_back_to_rules_when_the_plan_never_checks_out(client, ctx, claude):
    _, ds = ctx
    bad = plan(dataset_id=ds.id, metric={"agg": "sum", "field": "Region"})  # summing a text column
    claude.queue += [bad, bad]
    r = client.post("/ask", json={"question": "amount by region"}).json()
    assert r["answered"] and r["answered_by"] == "rules" and r["spec"]["groupBy"] == "Region"
    assert "didn't match your data" in r["ai_note"] and r["ai_action_id"] is None


def test_claude_saying_no_is_not_overridden_by_a_guess(client, ctx, claude):
    _, ds = ctx
    claude.queue.append(plan(answerable=False, reason="None of your datasets has customer churn."))
    r = client.post("/ask", json={"question": "what's our churn rate?"}).json()
    assert not r["answered"] and r["answered_by"] == "ai"
    assert r["message"] == "None of your datasets has customer churn." and r["suggestions"]


def test_falls_back_when_the_ai_service_fails(client, ctx, claude, engine):
    claude.queue.append(anthropic.APIConnectionError(request=httpx.Request("POST", "https://api.anthropic.com/v1/messages")))
    r = client.post("/ask", json={"question": "amount by region"}).json()
    assert r["answered_by"] == "rules" and r["spec"]["groupBy"] == "Region"
    assert "couldn't answer just now" in r["ai_note"]
    with Session(engine) as s:  # nothing charged for a request that never finished
        a = s.scalars(select(AiAction).where(AiAction.kind == "ask")).one()
        assert (a.status, a.credits) == ("error", 0)


def test_falls_back_when_credits_are_used_up(client, ctx, claude, monkeypatch):
    def spent(*_):
        raise HTTPException(402, {"code": "plan_limit"})

    monkeypatch.setattr(plans, "reserve_ai_credits", spent)
    r = client.post("/ask", json={"question": "amount by region"}).json()
    assert r["answered_by"] == "rules" and "credits" in r["ai_note"] and not claude.calls


def test_rules_answer_when_ai_is_not_set_up(client, ctx, monkeypatch):
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "")
    r = client.post("/ask", json={"question": "amount by region"}).json()
    assert r["answered_by"] == "rules" and r["ai_note"] is None


# ---------- the plan check ----------


def check(ctx, vocabulary=(), **kw):
    ws, ds = ctx
    return to_parsed(plan(dataset_id=ds.id, **kw), [ds], vocabulary, connect(ws, [ds]))


@pytest.mark.parametrize("kw, error", [
    ({"dataset_id": "nope"}, "no dataset"),
    ({"metric": {"agg": "avg", "field": "Product"}}, "can't be used for avg"),
    ({"group_by": "Customer"}, "no column 'Customer'"),
    ({"group_by": "Region", "limit": 500}, "limit must be"),
    ({"filters": [{"field": "Region", "op": "eq", "values": ["Atlantis"]}]}, 'No row has Region = "Atlantis"'),
    ({"filters": [{"field": "Amount", "op": "gt", "values": ["lots"]}]}, "isn't a number"),
    ({"date_from": "last month"}, "isn't a YYYY-MM-DD date"),
    ({"date_from": "2026-03-01", "date_to": "2026-01-01"}, "after date_to"),
    ({"metric": {"agg": "metric", "field": "m_unknown"}}, "no approved metric"),
])
def test_plan_check_rejects(ctx, kw, error):
    if "dataset_id" in kw:
        ws, ds = ctx
        with pytest.raises(AskPlanError, match="no dataset"):
            to_parsed(plan(**kw), [ds], (), connect(ws, [ds]))
        return
    with pytest.raises(AskPlanError, match=error):
        check(ctx, **kw)


def test_plan_check_builds_specs(ctx):
    p = check(ctx, group_by="Date", chart_type="pie")  # pie makes no sense over time
    assert (p.spec["chartType"], p.spec["dateBucket"]) == ("line", "month")
    p = check(ctx, group_by="Product", limit=1)
    assert (p.spec["limit"], p.spec["sort"]) == (1, "value_desc")
    p = check(ctx, metric={"agg": "count", "field": "anything"}, date_from="2026-02-01")
    assert p.spec["metrics"] == [{"field": "*", "agg": "count"}]
    assert (p.filters.date_field, p.filters.date_from, p.filters.date_to) == ("Date", date(2026, 2, 1), None)
    p = check(ctx, filters=[{"field": "Region", "op": "in", "values": ["north", "WEST"]}])
    assert p.spec["filters"] == [{"field": "Region", "op": "in", "value": ["North", "West"]}]


def test_plan_check_uses_approved_metrics(ctx):
    _, ds = ctx
    vocab = [AskTerm(ds.id, ("net", "sale"), "metric", "m_net", "Net sales", "Date")]
    p = check(ctx, vocab, metric={"agg": "metric", "field": "m_net"}, date_from="2026-01-01", date_to="2026-01-31")
    assert p.spec["metrics"] == [{"field": "m_net", "agg": "metric", "label": "Net sales"}]
    assert p.filters.date_field == "Date"
