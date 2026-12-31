"""Model connections (app/agents/models_gateway.py): both providers through one interface, with stand-ins and no real key."""

import inspect
import json
import threading
from contextlib import nullcontext
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import anthropic
import httpx
import pytest

from app.agents import models_gateway as gw
from app.agents.models_gateway import ModelBusy, ModelConfig, ModelError, Usage, ask
from app.config import get_settings

KEY = "sk-test-NEVER-SHOW-9876"
CLAUDE = ModelConfig("p1", "anthropic", "claude-opus-5-6", KEY, input_price=4, output_price=20)
TOOLS = [{"name": "run_query", "description": "Run SQL", "input_schema": {
    "type": "object", "properties": {"sql": {"type": "string"}}, "required": ["sql"], "additionalProperties": False}}]
QUESTION = [{"role": "user", "text": "How many?"}]


def message(*content, stop="end_turn", **usage):
    return anthropic.types.Message.model_validate({
        "id": "m", "type": "message", "role": "assistant", "model": "claude-opus-5-6", "content": list(content), "stop_reason": stop,
        "stop_sequence": None, "usage": {"input_tokens": 100, "output_tokens": 10, **usage}})


def text(t):
    return {"type": "text", "text": t}


def use(id="t1", **args):
    return {"type": "tool_use", "id": id, "name": "run_query", "input": args}


@pytest.fixture
def claude(monkeypatch):
    calls, queue = [], []
    signature = inspect.signature(anthropic.resources.Messages.create)

    def create(**kw):
        signature.bind(None, **kw)  # only what the installed SDK accepts
        calls.append(json.loads(json.dumps(kw)))
        item = queue.pop(0)
        if isinstance(item, Exception):
            raise item
        return item

    monkeypatch.setattr(gw, "_anthropic_client", lambda key, timeout: nullcontext(SimpleNamespace(messages=SimpleNamespace(create=create))))
    return SimpleNamespace(calls=calls, queue=queue)


@pytest.fixture
def service(monkeypatch):
    """An OpenAI-compatible service on this computer: queue (status, body)."""
    monkeypatch.setattr(get_settings(), "connections_allow_private", True)
    calls, queue = [], []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            calls.append({"path": self.path, "auth": self.headers["Authorization"], "body": body})
            status, answer = queue.pop(0)
            data = json.dumps(answer).encode()
            self.send_response(status)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *a):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    config = ModelConfig("p2", "openai", "some-model", KEY, base_url=f"http://127.0.0.1:{server.server_port}/v1", temperature=0.2)
    yield SimpleNamespace(calls=calls, queue=queue, config=config)
    server.shutdown()
    server.server_close()


def answer(content=None, calls=None, finish="stop", usage=True, **extra):
    m = {"role": "assistant", "content": content, **({"tool_calls": calls} if calls else {}), **extra}
    return 200, {"model": "some-model-v2", "choices": [{"message": m, "finish_reason": finish}],
                 **({"usage": {"prompt_tokens": 50, "completion_tokens": 5}} if usage else {})}


def call(arguments='{"sql": "SELECT 1"}', **extra):
    return {"id": "c1", "type": "function", "function": {"name": "run_query", "arguments": arguments}, **extra}


def status_error(status, cls=anthropic.APIStatusError):
    return cls(f"bad key {KEY}", response=httpx.Response(status, request=httpx.Request("POST", "https://api.anthropic.com")), body=None)


def quick(models, messages=QUESTION, **kw):
    return ask(models, "Rules", messages, TOOLS, sleep=lambda s: None, **kw)


def test_claude_calls_a_tool_then_answers_with_its_thinking_unchanged(claude):
    thinking = {"type": "thinking", "thinking": "", "signature": "signed"}
    claude.queue += [message(thinking, use(sql="SELECT 1"), stop="tool_use", cache_read_input_tokens=40), message(text("One."))]
    first = quick([CLAUDE])
    assert (first.stop, first.calls) == ("tools", [{"id": "t1", "name": "run_query", "args": {"sql": "SELECT 1"}}])
    assert first.usage == Usage(140, 10)
    history = json.loads(json.dumps([*QUESTION, first.message, {"role": "tool", "results": [{"id": "t1", "text": "1", "failed": False}]}]))
    last = quick([CLAUDE], history, allow_tools=False)
    assert (last.stop, last.text) == ("done", "One.")
    sent = claude.calls[1]
    assert sent["messages"][:1] == claude.calls[0]["messages"]  # only added to
    assert sent["messages"][1]["content"][0] == thinking
    assert sent["messages"][2]["content"] == [{"type": "tool_result", "tool_use_id": "t1", "content": "1", "is_error": False}]
    assert sent["tool_choice"] == {"type": "none"} and claude.calls[0]["tool_choice"] == {"type": "auto"}


@pytest.mark.parametrize("stop, expected", [("max_tokens", "length"), ("refusal", "refused"), ("model_context_window_exceeded", "length")])
def test_tool_calls_in_an_unfinished_reply_never_run(claude, stop, expected):
    claude.queue += [message(use(sql="SELECT 1"), stop=stop)]
    r = quick([CLAUDE])
    assert r.stop == expected and r.calls == [] and r.message["calls"] == []


def test_an_unreadable_reply_is_asked_for_again_and_still_counted(claude):
    claude.queue += [message(use(sql="x"), stop="schema_enforcement_failed"), message(text("{}"))]
    r = quick([CLAUDE], schema={"type": "object"})
    assert r.text == "{}" and r.usage == Usage(200, 20)
    assert claude.calls[0]["output_config"] == {"format": {"type": "json_schema", "schema": {"type": "object"}}}


def test_the_other_kind_of_service_takes_the_same_conversation(service):
    service.queue += [answer(calls=[call(extra_content={"note": "keep"})], finish="tool_calls"), answer("One.")]
    first = quick([service.config])
    assert (first.stop, first.calls[0]["args"], first.model) == ("tools", {"sql": "SELECT 1"}, "some-model-v2")
    quick([service.config], [*QUESTION, first.message, {"role": "tool", "results": [{"id": "c1", "text": "no such table", "failed": True}]}])
    one, two = service.calls
    assert one["path"] == "/v1/chat/completions" and one["auth"] == f"Bearer {KEY}"
    assert one["body"]["messages"] == [{"role": "system", "content": "Rules"}, {"role": "user", "content": "How many?"}]
    assert one["body"]["tools"][0]["function"]["parameters"] == TOOLS[0]["input_schema"]
    assert (one["body"]["temperature"], one["body"]["max_tokens"]) == (0.2, 8000)
    assert two["body"]["messages"][2]["tool_calls"][0]["extra_content"] == {"note": "keep"}
    assert two["body"]["messages"][3] == {"role": "tool", "tool_call_id": "c1", "content": "Error: no such table"}


def test_replies_that_differ_between_services(service):
    service.queue += [
        answer(calls=[call()]), answer(calls=[call("{broken")], finish="tool_calls"), answer(calls=[call()], finish="length"),
        answer(refusal="No."), answer("Hello", usage=False),
    ]
    assert quick([service.config]).stop == "tools"  # "stop" with a call in it
    broken = quick([service.config])
    assert broken.calls[0]["args"] is None and broken.message["raw"] is None
    assert quick([service.config]).calls == []
    assert quick([service.config]).stop == "refused"
    guessed = quick([service.config]).usage
    assert guessed.estimated and guessed.input > 50 and guessed.output > 0


def test_a_busy_model_is_tried_twice_then_the_fallback_takes_over(claude, service):
    claude.queue += [message(use(sql="SELECT 1"), stop="tool_use"), status_error(529),
                     anthropic.APIConnectionError(request=httpx.Request("POST", "https://api.anthropic.com"))]
    service.queue += [answer("From the fallback.")]
    first = quick([CLAUDE, service.config])
    history = [*QUESTION, first.message, {"role": "tool", "results": [{"id": "t1", "text": "1", "failed": False}]}]
    assert quick([CLAUDE, service.config], history).text == "From the fallback."
    assert len(claude.calls) == 3
    # Claude's own blocks mean nothing to another service, so the turn is rebuilt.
    assert json.loads(service.calls[0]["body"]["messages"][2]["tool_calls"][0]["function"]["arguments"]) == {"sql": "SELECT 1"}


@pytest.mark.parametrize("status", [400, 401, 403, 404])
def test_a_mistake_is_reported_at_once_without_the_key(claude, service, status):
    claude.queue += [status_error(status)]
    service.queue += [(status, {"error": {"message": f"Incorrect API key provided: {KEY}"}})]
    for models in ([CLAUDE, service.config], [service.config]):
        with pytest.raises(ModelError) as e:
            quick(models)
        assert not isinstance(e.value, ModelBusy) and KEY not in str(e.value)
    assert len(claude.calls) == 1 and len(service.calls) == 1
    assert KEY not in repr(CLAUDE)


def test_time_runs_out_before_another_attempt(claude):
    with pytest.raises(ModelBusy):
        quick([CLAUDE], seconds=0)
    assert claude.calls == []


@pytest.mark.parametrize("url", ["http://models.example.com/v1", "https://127.0.0.1/v1", "https://169.254.169.254/v1", "https://10.0.0.5/v1"])
def test_private_and_plain_addresses_are_refused(url):
    with pytest.raises(ModelError):
        quick([ModelConfig("p", "openai", "m", KEY, base_url=url)])


def test_settings_that_cannot_work_are_refused_and_cost_is_never_a_false_zero():
    for bad in ({"temperature": 0.5}, {"base_url": "https://elsewhere.example.com"}):
        with pytest.raises(ValueError):
            ModelConfig("p", "anthropic", "m", KEY, **bad)
    with pytest.raises(ValueError):
        ModelConfig("p", "openai", "m", KEY)
    assert CLAUDE.cost(Usage(1_000_000, 100_000)) == 6
    assert ModelConfig("p", "anthropic", "m", KEY).cost(Usage(10, 10)) is None


def test_the_real_client_is_pinned_to_anthropic(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://elsewhere.example.com")
    with gw._anthropic_client(KEY, 5) as client:
        assert client.base_url.host == "api.anthropic.com" and client.max_retries == 0
