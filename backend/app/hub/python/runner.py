"""Calls to the package runner (hub-runner/): the only place packages are downloaded. This server never installs one."""

from __future__ import annotations

import json
import urllib.error
import urllib.request

from app.config import get_settings


class RunnerError(ValueError):
    """A message that can be shown to people."""


def configured() -> bool:
    s = get_settings()
    return bool(s.hub_runner_url and s.hub_runner_token)


def _call(method: str, path: str, body: dict | None = None, timeout: float = 15) -> dict:
    s = get_settings()
    if not configured():
        raise RunnerError("This server has no package runner, so packages can be chosen and checked here but not installed.")
    req = urllib.request.Request(
        s.hub_runner_url.rstrip("/") + path, data=json.dumps(body).encode() if body is not None else None, method=method,
        headers={"Authorization": f"Bearer {s.hub_runner_token}", "Content-Type": "application/json"})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=timeout) as r:
            return json.loads(r.read(20_000_000) or b"{}")
    except urllib.error.HTTPError as e:
        try:
            said = str(json.loads(e.read(20_000)).get("error") or "")
        except ValueError:
            said = ""
        raise RunnerError(said[:2000] or "The package runner couldn't do that.") from None
    except (urllib.error.URLError, OSError, ValueError):
        raise RunnerError("The package runner isn't answering. Check that it is running.") from None


def health() -> dict:
    return _call("GET", "/health", timeout=3)


def resolve(python: str, packages: dict[str, str]) -> dict:
    """{"lock": [{name, version}], "text": the hashed requirements to install}"""
    return _call("POST", "/resolve", {"python": python, "packages": packages}, timeout=130)


def install(environment: str, build: str, python: str, text: str) -> int:
    return int(_call("POST", "/install", {"environment": environment, "build": build, "python": python, "text": text}, timeout=290)["size"])


def remove(environment: str, build: str | None = None) -> None:
    _call("DELETE", f"/environments/{environment}" + (f"/builds/{build}" if build else ""), timeout=60)
