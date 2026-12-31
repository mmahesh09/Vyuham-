"""One way to talk to a customer's model, whichever provider it comes from.

Conversations are kept in our own shape, plain JSON so a paused run can be saved. Each adapter turns that into what
its provider expects. The history is only ever added to: Claude checks that its earlier thinking wasn't edited.

    {"role": "user", "text"}
    {"role": "assistant", "text", "calls": [{"id", "name", "args"}], "raw", "provider_id", "model"}
    {"role": "tool", "results": [{"id", "text", "failed"}]}

Errors carry a sentence that can be shown to a person. A provider's own error text never gets that far: some repeat
the key they were sent.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field, replace
from typing import Literal, Sequence
from urllib.parse import urlparse

from app.ml import outbound

TRIES = 2  # per model, before the next one is used
CALL_SECONDS = 120
WAIT_SECONDS = 1.0

Stop = Literal["done", "tools", "length", "refused", "invalid"]


class ModelError(RuntimeError):
    """No usable reply. `usage` is what the failed attempts are known to have used."""

    usage: Usage | None = None


class ModelBusy(ModelError):
    """Worth another try: busy, unreachable or too slow."""


@dataclass(frozen=True)
class Usage:
    input: int = 0  # everything read, cached or not
    output: int = 0
    estimated: bool = False  # the provider didn't say, so it was worked out from the length

    def __add__(self, other: Usage) -> Usage:
        return Usage(self.input + other.input, self.output + other.output, self.estimated or other.estimated)

    @property
    def total(self) -> int:
        return self.input + self.output


@dataclass(frozen=True)
class ModelConfig:
    provider_id: str
    kind: Literal["anthropic", "openai"]
    model: str
    key: str = field(repr=False)
    base_url: str = ""  # OpenAI-compatible services only, e.g. https://api.openai.com/v1
    temperature: float | None = None
    max_tokens: int = 8000
    input_price: float | None = None  # per million tokens, as the admin entered them
    output_price: float | None = None

    def __post_init__(self):
        if self.kind == "anthropic" and self.base_url:
            raise ValueError("Claude models don't take an address.")
        if self.kind == "anthropic" and self.temperature is not None:
            raise ValueError("Claude models don't take a temperature.")
        if self.kind == "openai" and not self.base_url:
            raise ValueError("Enter the service's address, for example https://api.openai.com/v1")

    def cost(self, usage: Usage) -> float | None:
        """An upper estimate (cached input counts at the full price). None, not zero, when a price isn't set."""
        if self.input_price is None or self.output_price is None:
            return None
        return (usage.input * self.input_price + usage.output * self.output_price) / 1_000_000


@dataclass(frozen=True)
class Reply:
    stop: Stop
    text: str
    calls: list[dict]  # empty unless stop is "tools": calls in any other reply must not run
    usage: Usage
    model: str  # what the provider says answered
    message: dict  # append this to the conversation


def ask(
    models: Sequence[ModelConfig], system: str, messages: list[dict], tools: Sequence[dict] = (), *,
    allow_tools: bool = True, schema: dict | None = None, seconds: float = CALL_SECONDS, sleep=time.sleep,
) -> Reply:
    """The next reply, from the first model that gives one. `models` is the chosen model, then its fallbacks.

    A busy or unreachable model gets TRIES attempts before the next is used. A refused key or request is raised at
    once: a fallback would only hide the mistake. `seconds` covers every attempt together.
    """
    stop_at = time.monotonic() + seconds
    spent = Usage()
    error: ModelError = ModelBusy("The run's time was up before the model could be asked.")
    for i in range(len(models) * TRIES):
        config = models[i // TRIES]
        left = stop_at - time.monotonic()
        if left <= 0:
            break
        try:
            reply = _ADAPTERS[config.kind](config, system, messages, tools, allow_tools, schema, min(left, CALL_SECONDS))
        except ModelBusy as e:
            error = e
            if i % TRIES < TRIES - 1:
                sleep(min(WAIT_SECONDS, max(0.0, stop_at - time.monotonic())))
            continue
        except ModelError as e:
            e.usage = spent
            raise
        if reply.stop == "invalid":
            spent += reply.usage
            error = ModelError("The model's reply couldn't be read. Try again, or choose another model.")
            continue
        return replace(reply, usage=reply.usage + spent)
    error.usage = spent
    raise error


def _by_status(status: int) -> ModelError:
    if status in (408, 409, 429) or status >= 500:
        return ModelBusy("The model provider is busy right now. Try again in a minute.")
    if status in (401, 403):
        return ModelError("The model provider didn't accept the key. An admin can replace it in the agent settings.")
    if status == 404:
        return ModelError("The model provider has no model with that name. Check it in the agent settings.")
    return ModelError("The model provider didn't accept the request. Check the model's settings.")


def _reply(config: ModelConfig, stop: Stop, text: str, calls: list[dict], usage: Usage, model: str, raw) -> Reply:
    if stop != "tools":
        calls = []
    message = {"role": "assistant", "text": text, "calls": calls, "raw": raw, "provider_id": config.provider_id, "model": config.model}
    return Reply(stop, text, calls, usage, model or config.model, message)


# ---------- Anthropic ----------

_ANTHROPIC_STOPS: dict[str, Stop] = {
    "end_turn": "done", "stop_sequence": "done", "tool_use": "tools", "max_tokens": "length",
    "model_context_window_exceeded": "length", "refusal": "refused",
}


def _anthropic_client(key: str, timeout: float):
    import anthropic

    # The address is fixed so a server setting can't send a customer's key elsewhere. `ask` does the retrying.
    return anthropic.Anthropic(api_key=key, base_url="https://api.anthropic.com", timeout=timeout, max_retries=0)


def _to_anthropic(config: ModelConfig, messages: list[dict]) -> list[dict]:
    out = []
    for m in messages:
        if m["role"] == "user":
            out.append({"role": "user", "content": m["text"]})
        elif m["role"] == "tool":
            out.append({"role": "user", "content": [
                {"type": "tool_result", "tool_use_id": r["id"], "content": r["text"], "is_error": r["failed"]} for r in m["results"]]})
        elif m["raw"] and m["provider_id"] == config.provider_id:
            out.append({"role": "assistant", "content": m["raw"]})  # as received: it holds signed thinking
        else:
            text = [{"type": "text", "text": m["text"]}] if m["text"] else []
            out.append({"role": "assistant", "content": text + [
                {"type": "tool_use", "id": c["id"], "name": c["name"], "input": c["args"] or {}} for c in m["calls"]]})
    return out


def _anthropic(config: ModelConfig, system, messages, tools, allow_tools, schema, timeout) -> Reply:
    import anthropic

    request: dict = {"model": config.model, "max_tokens": config.max_tokens, "system": system,
                     "messages": _to_anthropic(config, messages), "cache_control": {"type": "ephemeral"}}
    if tools:
        request["tools"] = list(tools)
        request["tool_choice"] = {"type": "auto" if allow_tools else "none"}
    if schema:
        request["output_config"] = {"format": {"type": "json_schema", "schema": schema}}
    try:
        with _anthropic_client(config.key, timeout) as client:
            r = client.messages.create(**request)
    except anthropic.APIStatusError as e:
        raise _by_status(e.status_code) from None
    except anthropic.APIConnectionError:  # includes timeouts
        raise ModelBusy("We couldn't reach the model provider. Try again in a minute.") from None
    u = r.usage
    read = u.input_tokens + (u.cache_read_input_tokens or 0) + (u.cache_creation_input_tokens or 0)
    return _reply(
        config, _ANTHROPIC_STOPS.get(r.stop_reason or "", "invalid"),
        "\n\n".join(b.text for b in r.content if b.type == "text").strip(),
        [{"id": b.id, "name": b.name, "args": b.input} for b in r.content if b.type == "tool_use"],
        Usage(read, u.output_tokens), r.model, r.to_dict()["content"])


# ---------- OpenAI-compatible ----------

_OPENAI_STOPS: dict[str, Stop] = {"stop": "done", "tool_calls": "tools", "length": "length", "content_filter": "refused"}


def _to_openai(config: ModelConfig, system: str, messages: list[dict]) -> list[dict]:
    out: list[dict] = [{"role": "system", "content": system}]
    for m in messages:
        if m["role"] == "user":
            out.append({"role": "user", "content": m["text"]})
        elif m["role"] == "tool":
            out += [{"role": "tool", "tool_call_id": r["id"], "content": f"Error: {r['text']}" if r["failed"] else r["text"]}
                    for r in m["results"]]
        elif m["raw"] and (m["provider_id"], m["model"]) == (config.provider_id, config.model):
            out.append(m["raw"])  # as received: some services need their own extra fields back
        else:
            calls = [{"id": c["id"], "type": "function", "function": {"name": c["name"], "arguments": json.dumps(c["args"] or {})}}
                     for c in m["calls"]]
            out.append({"role": "assistant", "content": m["text"] or None, **({"tool_calls": calls} if calls else {})})
    return out


def _args(text) -> dict | None:
    try:
        args = json.loads(text or "{}")
    except (TypeError, ValueError):
        return None
    return args if isinstance(args, dict) else None


def _openai(config: ModelConfig, system, messages, tools, allow_tools, schema, timeout) -> Reply:
    # OpenAI's newer models only take the first name; other services mostly know the second.
    limit = "max_completion_tokens" if urlparse(config.base_url).hostname == "api.openai.com" else "max_tokens"
    body: dict = {"model": config.model, limit: config.max_tokens, "messages": _to_openai(config, system, messages)}
    if config.temperature is not None:
        body["temperature"] = config.temperature
    if tools:
        body["tools"] = [{"type": "function", "function": {
            "name": t["name"], "description": t["description"], "parameters": t["input_schema"]}} for t in tools]
        body["tool_choice"] = "auto" if allow_tools else "none"
    if schema:
        body["response_format"] = {"type": "json_schema", "json_schema": {"name": "reply", "strict": True, "schema": schema}}
    try:
        address = outbound.check_url(config.base_url, "model service", "https://api.openai.com/v1")
        r = outbound.call(address, config.base_url.rstrip("/") + "/chat/completions", config.key, "POST", body,
                          name="model service", product="an OpenAI-compatible model service", timeout=timeout)
    except outbound.Answered as e:
        raise _by_status(e.status) from None
    except outbound.Unreachable as e:
        raise ModelBusy(str(e)) from None
    except outbound.OutboundError as e:
        raise ModelError(str(e)) from None
    try:
        choice = r["choices"][0]
        message = choice["message"]
        text = (message.get("content") or "").strip()
        calls = [{"id": c["id"], "name": c["function"]["name"], "args": _args(c["function"].get("arguments"))}
                 for c in message.get("tool_calls") or []]
    except (KeyError, IndexError, TypeError, AttributeError):
        raise ModelError("That address answered, but not like an OpenAI-compatible model service.") from None
    stop = _OPENAI_STOPS.get(choice.get("finish_reason") or "", "invalid")
    if stop == "done" and calls:  # some services say "stop" either way
        stop = "tools"
    elif message.get("refusal"):
        stop = "refused"
    elif stop == "tools" and not calls:
        stop = "invalid"
    u = r.get("usage") or {}
    if u.get("prompt_tokens") is None or u.get("completion_tokens") is None:
        # Never zero: a run's token limit counts on this.
        usage = Usage(len(json.dumps(body)) // 4, len(json.dumps(message)) // 4, estimated=True)
    else:
        usage = Usage(u["prompt_tokens"], u["completion_tokens"])
    readable = all(c["args"] is not None for c in calls)  # broken arguments aren't sent back: some services reject them
    return _reply(config, stop, text, calls, usage, r.get("model") or "", message if readable else None)


_ADAPTERS = {"anthropic": _anthropic, "openai": _openai}
