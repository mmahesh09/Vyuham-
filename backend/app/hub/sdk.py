"""The plugin SDK: what every Hub plugin implements, with typed inputs and outputs.

A plugin gets its settings, its secrets and the scopes someone approved, and nothing else: no database session, no
workspace, no other plugin. `execute` refuses an action whose scope wasn't approved, so a plugin can't forget to check.
Anything it raises as PluginError is shown to people as it stands, so it must never contain a secret; every other
exception is hidden behind a general message (see `guarded`).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, ClassVar

from pydantic import BaseModel, ConfigDict, ValidationError

from app.hub.manifest import SCOPES, FormSchema

log = logging.getLogger("app.hub")
MAX_ROWS = 200  # rows an action may return at once


class PluginError(ValueError):
    """A message that can be shown to the person using the plugin."""


class ScopeError(PluginError):
    """The action needs a permission this installation doesn't have."""


@dataclass(frozen=True)
class Context:
    config: dict[str, Any]
    secrets: dict[str, str] = field(repr=False)  # kept out of logs and tracebacks
    scopes: frozenset[str] = frozenset()


class Health(BaseModel):
    ok: bool
    detail: str
    facts: dict[str, str] = {}  # what the check learned, such as the server's version


class Params(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Link(BaseModel):
    action: str
    params: dict[str, Any] = {}


class Button(Link):
    label: str
    confirm: str | None = None  # asked before it runs


class Column(BaseModel):
    id: str
    label: str
    numeric: bool = False


class Row(BaseModel):
    cells: dict[str, Any]
    open: Link | None = None  # what is inside it
    buttons: list[Button] = []


class Table(BaseModel):
    """What browsing returns. One shape for every plugin, so one screen can show them all."""

    title: str
    columns: list[Column]
    rows: list[Row]
    next: Link | None = None
    note: str | None = None
    empty: str = "Nothing here."


class Done(BaseModel):
    """An action that did something instead of returning rows."""

    message: str


@dataclass(frozen=True)
class Fetched:
    """Data on its way to becoming a dataset: a file's bytes, or rows that already have types."""

    name: str
    filename: str
    source: str  # where it came from, for lineage: "s3://bucket/key"
    raw: bytes | None = field(default=None, repr=False)
    frame: Any = field(default=None, repr=False)
    truncated: bool = False


@dataclass(frozen=True)
class Action:
    name: str
    label: str
    scope: str
    params: type[Params] | None  # null: it takes none
    changes: bool  # starts something in the other system, rather than reading
    method: str


def action(label: str, scope: str, changes: bool = False) -> Callable:
    """Mark a method as something people can run. Its one argument's annotation is the shape of its input."""
    if scope not in SCOPES:
        raise ValueError(f"unknown scope {scope}")

    def mark(fn: Callable) -> Callable:
        fn._hub_action = (label, scope, changes)
        return fn

    return mark


class Plugin:
    """Subclass this. The lifecycle manager calls these methods in order; none of them may keep state between calls."""

    home: ClassVar[str | None] = None  # the action that opens first when someone browses
    address_fields: ClassVar[tuple[str, ...]] = ()  # settings that decide where the saved secrets are sent
    actions: ClassVar[dict[str, Action]] = {}

    def __init_subclass__(cls, **kw):
        super().__init_subclass__(**kw)
        import typing

        found = dict(cls.actions)
        for name, fn in vars(cls).items():
            if spec := getattr(fn, "_hub_action", None):
                hints = [h for n, h in typing.get_type_hints(fn).items() if n != "return"]
                found[name] = Action(name, spec[0], spec[1], hints[0] if hints else None, spec[2], name)
        cls.actions = found

    def __init__(self, ctx: Context):
        self.ctx = ctx
        self.initialize()

    def initialize(self) -> None:
        """Prepare from self.ctx. No network calls."""

    def validate_configuration(self) -> None:
        """Checks the form schema can't express. PluginError if something is wrong."""

    def test_connection(self) -> Health:
        """Sign in and make one harmless call. PluginError if it fails."""
        raise NotImplementedError

    def install(self) -> None:
        """Anything needed in the other system. Most plugins need nothing."""

    def health_check(self) -> Health:
        return self.test_connection()

    def uninstall(self) -> None:
        """Undo `install`. Must work when the other system is gone."""

    def execute(self, name: str, params: dict[str, Any]) -> Table | Done | Fetched:
        act = self.actions.get(name)
        if act is None:
            raise PluginError("This plugin can't do that.")
        if act.scope not in self.ctx.scopes:
            raise ScopeError(f"This needs the permission “{SCOPES[act.scope].label}”. An admin can turn it on.")
        try:
            args = (act.params or Params).model_validate(params)
        except ValidationError as e:
            raise PluginError(f"That request isn't valid: {e.errors()[0]['msg']}.") from None
        return getattr(self, act.method)(*([args] if act.params else []))


def redact(message: str, secrets: dict[str, str]) -> str:
    for value in secrets.values():
        if value and len(value) >= 4:
            message = message.replace(value, "[hidden]")
    return message


def guarded(ctx: Context, fn: Callable[[], Any], doing: str = "talking to the other system") -> Any:
    """Run plugin code so that nothing it raises can carry a secret to a person or a log."""
    try:
        return fn()
    except PluginError as e:
        raise type(e)(redact(str(e), ctx.secrets)[:500]) from None
    except Exception as e:  # noqa: BLE001 - a plugin's bug must not become ours
        log.error("plugin failed while %s: %s", doing, type(e).__name__)
        raise PluginError(f"Something unexpected went wrong while {doing}.") from None


def check_form(schema: FormSchema, values: dict[str, Any], keep: frozenset[str] = frozenset()) -> tuple[dict[str, Any], dict[str, str]]:
    """The values with the schema's types and defaults, and what is wrong, by field. `keep`: secrets already saved."""
    clean: dict[str, Any] = {}
    errors: dict[str, str] = {name: "This isn't a setting of this plugin." for name in values if name not in schema.properties}
    for name, f in schema.properties.items():
        v = values.get(name)
        if isinstance(v, str) and not f.multiline:
            v = v.strip()
        if v is None or v == "":
            v = f.default
        if v is None or v == "":
            if name in schema.required and name not in keep:
                errors[name] = f"Enter the {f.title[0].lower() + f.title[1:]}."
            continue
        if f.type == "integer":
            try:
                v = int(v) if not isinstance(v, bool) else None
            except (TypeError, ValueError):
                v = None
            if v is None:
                errors[name] = "Enter a whole number."
                continue
            if (f.minimum is not None and v < f.minimum) or (f.maximum is not None and v > f.maximum):
                errors[name] = f"Enter a number from {f.minimum} to {f.maximum}." if f.maximum is not None else f"Enter {f.minimum} or more."
        elif f.type == "boolean":
            if not isinstance(v, bool):
                errors[name] = "Choose yes or no."
        else:
            if not isinstance(v, str):
                errors[name] = "Enter text."
            elif len(v) > (20_000 if f.multiline else 1_000):
                errors[name] = "That is too long."
            elif "\x00" in v or (not f.multiline and any(ord(c) < 32 for c in v)):
                errors[name] = "That contains characters that aren't allowed."
        if f.enum and v not in f.enum:
            errors[name] = f"Choose one of: {', '.join(f.enum)}."
        clean[name] = v
    return clean, errors
