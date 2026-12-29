"""JSON calls to servers a customer runs (MLflow, Kubeflow Pipelines).

The address is user-supplied, so calls get the same SSRF protection as alert webhooks: https only, every address
public, DNS pinned, no redirects. `connections_allow_private` (local development) also allows http and private
addresses, as it does for database connections.
"""

from __future__ import annotations

import base64
import ipaddress
import json
import socket
import urllib.error
import urllib.request
from urllib.parse import urlencode, urlparse

from app.config import get_settings
from app.connectors.base import blocked_address
from app.notify import _NoRedirect, _PinnedHTTPS

MAX_ANSWER = 5_000_000


class OutboundError(ValueError):
    """A message that can be shown to the person who saved the server."""


class Unreachable(OutboundError):
    pass


class Answered(OutboundError):
    """The server answered with an error status."""

    def __init__(self, status: int, body: dict):
        super().__init__(f"The server answered {status}.")
        self.status, self.body = status, body


def check_url(url: str, name: str, example: str) -> str | None:
    """The public address to pin, or None when private addresses are allowed. OutboundError if refused."""
    parsed = urlparse(url)
    allow_private = get_settings().connections_allow_private
    if parsed.scheme not in (("https", "http") if allow_private else ("https",)) or not parsed.hostname:
        raise OutboundError(f"The {name} address must start with https://")
    if parsed.username or parsed.password:
        raise OutboundError("Put the token in the token field, not in the address.")
    if parsed.query or parsed.fragment:
        raise OutboundError(f"Enter the server's address only, for example {example}")
    if allow_private:
        return None
    try:
        infos = socket.getaddrinfo(parsed.hostname, parsed.port or 443, proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError) as e:
        raise OutboundError(f"We couldn't find “{parsed.hostname}”. Check the spelling.") from e
    addresses = [info[4][0] for info in infos]
    if not addresses or any(blocked_address(ipaddress.ip_address(a.split("%")[0])) for a in addresses):
        raise OutboundError(f"The {name} must be reachable on a public internet address.")
    return sorted(addresses, key=lambda a: ":" in a)[0]


def call(address: str | None, url: str, token: str, method: str, body: dict | None, *, name: str, product: str, timeout: float = 10,
         basic: tuple[str, str] | None = None, form: bool = False) -> dict:
    """One request; `address` is what check_url returned for this server. `basic`: a username and password instead of
    a token. `form`: send the body as form fields instead of JSON."""
    headers = {"Content-Type": "application/x-www-form-urlencoded" if form else "application/json", "User-Agent": "Vyuham-ML/1.0"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    elif basic:
        headers["Authorization"] = "Basic " + base64.b64encode(f"{basic[0]}:{basic[1]}".encode()).decode()
    data = None if body is None else urlencode(body).encode() if form else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    handlers = [urllib.request.ProxyHandler({}), _NoRedirect]
    if address is not None:
        handlers.append(_PinnedHTTPS(address))
    try:
        with urllib.request.build_opener(*handlers).open(req, timeout=timeout) as resp:
            text = resp.read(MAX_ANSWER)
    except urllib.error.HTTPError as e:
        try:
            answer = json.loads(e.read(10_000) or b"{}")
        except ValueError:
            answer = {}
        raise Answered(e.code, answer if isinstance(answer, dict) else {}) from e
    except (urllib.error.URLError, OSError) as e:
        raise Unreachable(f"We couldn't reach the {name}. Check the address and that it's online.") from e
    try:
        out = json.loads(text or b"{}")
    except ValueError:
        out = None
    if not isinstance(out, dict):
        raise OutboundError(f"That address answered, but not like {product}.")
    return out
