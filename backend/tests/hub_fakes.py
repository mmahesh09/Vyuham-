"""Helpers for the Hub's tests: signed-in people, a pretend plugin, and a pretend Airflow over real HTTP."""

from __future__ import annotations

import contextlib
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import ClassVar

from app.hub import adapters, builtin
from app.hub.manifest import Manifest
from app.hub.sdk import Done, Health, Params, Plugin, PluginError, Row, Table, action
from tests.test_security_audit import Tenant

SECRET = "hunter2-very-secret"
FORM = {"config": {"url": "https://demo.example.com"}, "secrets": {"token": SECRET}, "scopes": ["network.connect", "metadata.read"], "approved": True}


class Demo(Plugin):
    """Does what the test tells it to."""

    home = "things"
    address_fields = ("url",)
    broken: ClassVar[str] = ""  # an error message
    crash: ClassVar[bool] = False
    seen: ClassVar[list] = []

    def test_connection(self) -> Health:
        Demo.seen.append((type(self).__name__, dict(self.ctx.secrets), dict(self.ctx.config)))
        if self.crash:
            raise RuntimeError(f"bug with {self.ctx.secrets['token']}")
        if self.broken:
            raise PluginError(self.broken)
        return Health(ok=True, detail="Connected.")

    @action("Things", "metadata.read")
    def things(self) -> Table:
        return Table(title="Things", columns=[], rows=[Row(cells={"a": 1})])

    @action("Start", "actions.trigger", changes=True)
    def start(self, p: Params) -> Done:
        return Done(message="Started.")


class Demo2(Demo):
    pass


def manifest(version="1.0.0", **more) -> Manifest:
    base = builtin.manifests()["airflow"].model_dump(mode="json")
    return Manifest.model_validate({
        **base, "id": "app.vyuham.demo", "slug": "demo", "name": "Demo", "version": version, "status": "experimental",
        "changelog": [{"version": version, "date": "2026-12-28", "changes": ["x"]}],
        "permissions": [
            {"scope": "network.connect", "reason": "x"}, {"scope": "metadata.read", "reason": "x"},
            {"scope": "actions.trigger", "reason": "x", "optional": True}],
        "configuration_schema": {"properties": {"url": {"type": "string", "title": "Address"}, "size": {"type": "integer", "title": "Size", "default": 5}}, "required": ["url"]},
        "secrets_schema": {"properties": {"token": {"type": "string", "title": "Token"}}, "required": ["token"]}, **more,
    })


def ship(monkeypatch, m: Manifest, classes: dict[str, type]) -> None:
    """Make the Hub ship this version of the demo plugin, as a deploy would."""
    from app.hub import registry

    real = {k: v for k, v in builtin.manifests().items() if k != m.slug}
    fake = lambda: {**real, m.slug: m}  # noqa: E731
    monkeypatch.setattr(builtin, "manifests", fake)
    monkeypatch.setitem(adapters.SHIPPED, m.slug, classes)
    registry._synced.clear()


def reset() -> None:
    Demo.broken, Demo.crash = "", False
    Demo.seen.clear()


def teammate(owner: Tenant, engine, uid: str, role: str) -> Tenant:
    from tests.test_security_audit import join

    return join(owner, engine, uid, role)


@contextlib.contextmanager
def airflow(version: int, password="pw", scheduler="healthy"):
    """A small Airflow 2 or 3. Yields (address, requests seen)."""
    api, seen = f"/api/v{1 if version == 2 else 2}", []

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, status, body):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _handle(self):
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"null")
            path, auth = self.path.split("?")[0], self.headers.get("Authorization", "")
            seen.append((self.command, path, body))
            if version == 3 and path == "/auth/token":
                return self._send(201, {"access_token": "jwt"}) if body == {"username": "viewer", "password": password} else self._send(401, {})
            if version == 3 and path == "/api/v2/version":
                return self._send(200, {"version": "3.1.0"})
            if version == 2 and path == "/health":
                return self._send(200, {"scheduler": {"status": scheduler}})
            if version == 3 and path == "/api/v2/monitor/health":
                return self._send(200, {"scheduler": {"status": scheduler}})
            if not path.startswith(api):
                return self._send(404, {})
            import base64

            basic = "Basic " + base64.b64encode(f"viewer:{password}".encode()).decode()
            if auth != ("Bearer jwt" if version == 3 else basic):
                return self._send(401, {})
            rest = path.removeprefix(api)
            run = {"dag_run_id": "r 1", "state": "success", "start_date": "2026-12-01T00:00:00+00:00", "end_date": "2026-12-01T00:01:30+00:00", "run_type": "manual"}
            answers = {
                ("GET", "/version"): {"version": "2.10.0"},
                ("GET", "/dags"): {"total_entries": 1, "dags": [{"dag_id": "daily/sales", "is_paused": False, "owners": ["data"], "timetable_summary": "@daily"}]},
                ("GET", "/dags/daily%2Fsales/dagRuns"): {"dag_runs": [run]},
                ("GET", "/dags/daily%2Fsales/dagRuns/r%201/taskInstances"): {"task_instances": [{"task_id": "load", "state": "failed", "duration": 2.345, "try_number": 3}]},
                ("POST", "/dags/daily%2Fsales/dagRuns"): run,
            }
            answer = answers.get((self.command, rest))
            self._send(200 if answer else 404, answer or {})

        do_GET = do_POST = _handle

    server = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_port}", seen
    finally:
        server.shutdown()
