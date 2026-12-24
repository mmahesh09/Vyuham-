"""The website's Ask Vyuham chat (POST /enquiry): grounding, source checks, redaction, limits."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import anthropic
import httpx
import pytest

from app import enquiry
from app.config import get_settings


@pytest.fixture
def model(monkeypatch):
    """A fake Claude client: queue answers, inspect the requests it got."""
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "test-key")
    calls: list[dict] = []
    queue: list = []

    def create(**kwargs):
        calls.append(kwargs)
        item = queue.pop(0)
        if isinstance(item, Exception):
            raise item
        stop = item.pop("_stop", "end_turn") if isinstance(item, dict) else "end_turn"
        return SimpleNamespace(usage=SimpleNamespace(input_tokens=10, output_tokens=5), model="m", stop_reason=stop,
                               content=[SimpleNamespace(type="text", text=json.dumps(item))])

    monkeypatch.setattr(enquiry, "_get_client", lambda: SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create))))
    return SimpleNamespace(calls=calls, queue=queue)


def _reply(**kw):
    return {"answer": "Yes. Connect PostgreSQL or MySQL from Datasets.", "sources": [], "handoff": False, "followups": [], **kw}


def _ask(client, text, history=()):
    return client.post("/enquiry", json={"messages": [*history, {"role": "user", "content": text}]})


def test_answers_with_checked_sources(client, model):
    model.queue.append(_reply(sources=["docs/connect-data", "docs/made-up", "docs/connect-data"], followups=["Is there a free plan?"]))
    r = _ask(client, "Can I connect Postgres?")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["answer"].startswith("Yes.")
    # Unknown and repeated ids are dropped; links come from the bundle, not the model.
    assert body["sources"] == [{"title": enquiry.pages()["docs/connect-data"].title, "url": "/docs/connect-data"}]
    assert body["followups"] == ["Is there a free plan?"]
    assert body["handoff"] is False


def test_prompt_is_grounded_and_cached(client, model):
    model.queue.append(_reply())
    _ask(client, "How much is Pro?")
    call = model.calls[0]
    system = call["system"][0]
    assert system["cache_control"]["type"] == "ephemeral"
    assert "<site>" in system["text"] and "<plans>" in system["text"]
    assert 'id="docs/pipelines"' in system["text"]
    assert "Pro:" in system["text"]  # plan table from plans.json
    assert call["output_config"]["format"]["type"] == "json_schema"
    # The question rides in the user turn, after the cached prefix.
    assert "How much is Pro?" in call["messages"][-1]["content"]
    assert "How much is Pro?" not in system["text"]


def test_personal_data_is_redacted_before_the_model(client, model):
    model.queue.append(_reply(handoff=True))
    r = _ask(client, "Email me at jane.doe@example.com about a pilot")
    assert r.json()["handoff"] is True
    sent = model.calls[0]["messages"][-1]["content"]
    assert "jane.doe@example.com" not in sent and "[redacted]" in sent


def test_history_is_trimmed_and_starts_with_the_visitor(client, model):
    model.queue.append(_reply())
    history = []
    for i in range(10):
        history += [{"role": "user", "content": f"q{i}"}, {"role": "assistant", "content": f"a{i}"}]
    _ask(client, "last")
    model.queue.append(_reply())
    _ask(client, "last", history)
    msgs = model.calls[1]["messages"]
    assert len(msgs) <= enquiry.MAX_TURNS
    assert msgs[0]["role"] == "user"
    assert "last" in msgs[-1]["content"]


def test_rejects_bad_requests(client, model):
    assert client.post("/enquiry", json={"messages": []}).status_code == 422
    assert client.post("/enquiry", json={"messages": [{"role": "assistant", "content": "hi"}]}).status_code == 422
    assert _ask(client, "x" * (enquiry.MAX_MESSAGE_CHARS + 1)).status_code == 422
    assert model.calls == []


def test_503_without_a_key(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "")
    r = _ask(client, "hello")
    assert r.status_code == 503
    assert "isn't switched on" in r.json()["detail"]


def test_model_failures_become_a_friendly_503(client, model):
    model.queue.append(anthropic.APIConnectionError(request=httpx.Request("POST", "https://api.anthropic.com")))
    assert _ask(client, "hello").status_code == 503
    for stop in ("refusal", "max_tokens", "schema_enforcement_failed"):
        model.queue.append(_reply(_stop=stop))
        assert _ask(client, "hello").status_code == 503


def test_daily_cap(client, model, monkeypatch):
    monkeypatch.setattr(enquiry, "DAILY_CAP", "1/day")
    model.queue.append(_reply())
    assert _ask(client, "one").status_code == 200
    r = _ask(client, "two")
    assert r.status_code == 429
    assert len(model.calls) == 1


def test_per_address_rate_limit(client, model, monkeypatch):
    monkeypatch.setattr(get_settings(), "rate_limit_enabled", True)
    model.queue.extend(_reply() for _ in range(31))
    codes = [_ask(client, "hi").status_code for _ in range(31)]
    assert codes[:30] == [200] * 30 and codes[30] == 429


def test_bundle_matches_the_site_content():
    """`npm run content:sync` copies frontend/content into site_content.json; a stale copy fails here."""
    root = Path(__file__).resolve().parents[2] / "frontend" / "content"
    if not root.exists():
        pytest.skip("frontend/content isn't in this checkout")
    data = json.loads(enquiry.CONTENT_PATH.read_text(encoding="utf-8"))
    bundled = {p["id"]: p["sha256"] for p in data["pages"]}
    on_disk = {
        f"{kind}/{f.stem}": hashlib.sha256(f.read_text(encoding="utf-8").replace("\r\n", "\n").encode()).hexdigest()
        for kind in ("docs", "blog") for f in sorted((root / kind).glob("*.mdx"))
    }
    assert bundled == on_disk, "site content changed: run `npm run content:sync` in frontend/"
