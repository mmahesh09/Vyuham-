"""The Hub's package runner: resolves and installs Python packages into folders, and nothing else.

It runs in its own container (see Dockerfile and docker-compose.yml) with no database, no Redis, no secrets but its own
token, a read-only system, no Linux capabilities, and limits on memory, CPU and processes. It never runs a package:

- only ready-made wheels are accepted, so no setup script runs;
- wheels are unpacked into a plain folder (`uv pip install --target`), and no Python is started from it;
- every file is checked against the hash that was resolved.

Standard library only. The API is for Vyuham's own server, which sends the shared token.
"""

from __future__ import annotations

import hmac
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(os.environ.get("HUB_ENVIRONMENTS", "/environments"))
TOKEN = os.environ.get("HUB_RUNNER_TOKEN", "")
UV = os.environ.get("HUB_UV", "uv")
MAX_BYTES = int(os.environ.get("HUB_MAX_ENVIRONMENT_MB", "3000")) * 1_000_000  # one build
KEEP_FREE = int(os.environ.get("HUB_KEEP_FREE_MB", "500")) * 1_000_000  # never fill the disk
RESOLVE_SECONDS, INSTALL_SECONDS = 120, 270
INDEX = "https://pypi.org/simple"
PLATFORM = "x86_64-manylinux_2_28"
MAX_BODY = 5_000_000

ID = re.compile(r"^[0-9a-f]{32}$")
PYTHON = re.compile(r"^3\.1[1-3]$")
NAME = re.compile(r"^[a-z0-9]([a-z0-9-]{0,118}[a-z0-9])?$")
VERSION = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.+!_-]{0,63}$")
PIN = re.compile(r"^([a-z0-9][a-z0-9._-]*)==([A-Za-z0-9][A-Za-z0-9.+!_-]{0,63})( \\)?$")
HASH = re.compile(r"^    --hash=sha256:[0-9a-f]{64}( \\)?$")
busy = threading.Lock()  # one at a time: memory is the scarce thing here


class Refused(ValueError):
    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status


def size_of(folder: Path) -> int:
    total = 0
    for base, _, files in os.walk(folder):
        for f in files:
            try:
                total += os.lstat(os.path.join(base, f)).st_size
            except OSError:
                pass
    return total


def _kill(p: subprocess.Popen) -> None:
    if hasattr(os, "killpg"):
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    else:
        p.kill()
    p.wait()


def uv(args: list[str], seconds: int, stdin: str = "", watch: Path | None = None) -> str:
    """Run uv with a clean environment, a deadline and, for `watch`, a size limit."""
    with tempfile.TemporaryDirectory() as home:
        env = {"PATH": os.environ.get("PATH", ""), "HOME": home, "UV_NO_CONFIG": "1", "UV_PYTHON_DOWNLOADS": "never", "NO_COLOR": "1", "UV_CONCURRENT_DOWNLOADS": "4"}
        if os.name == "nt":  # tests on a Windows computer
            env |= {k: os.environ[k] for k in ("SYSTEMROOT", "TEMP", "TMP", "LOCALAPPDATA", "APPDATA") if k in os.environ}
        cache = ROOT / ".cache"
        args = [UV, "--cache-dir", str(cache), "--quiet", *args]
        out, err = Path(home) / "out", Path(home) / "err"
        with out.open("wb") as o, err.open("wb") as e:
            p = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=o, stderr=e, env=env, cwd=home, start_new_session=os.name != "nt")
            p.stdin.write(stdin.encode())
            p.stdin.close()
            until = time.monotonic() + seconds
            while p.poll() is None:
                if time.monotonic() > until:
                    _kill(p)
                    raise Refused("That took too long, so it was stopped. Try fewer packages.")
                if watch is not None:
                    if size_of(watch) > MAX_BYTES:
                        _kill(p)
                        raise Refused(f"That needs more than {MAX_BYTES // 1_000_000} MB, the most one environment may use.")
                    if shutil.disk_usage(ROOT).free < KEEP_FREE:
                        _kill(p)
                        raise Refused("The package runner is out of disk space. Delete an environment you don't need.")
                time.sleep(0.25)
        if p.returncode:
            raise Refused(explain(err.read_text(errors="replace")))
        return out.read_text(errors="replace")


def explain(text: str) -> str:
    """uv's own explanation, which is good, without this machine's paths."""
    text = re.sub(r"\x1b\[[0-9;]*m", "", text).replace(str(ROOT), "")
    text = re.sub(r"^\s*(error:|×|╰─▶|│)\s?", "", text, flags=re.M)
    return re.sub(r"\s+", " ", text).strip()[:1800] or "The packages couldn't be installed."


def resolve(body: dict) -> dict:
    python, packages = body.get("python"), body.get("packages")
    if not isinstance(python, str) or not PYTHON.match(python) or not isinstance(packages, dict) or not 0 < len(packages) <= 100:
        raise Refused("That request isn't valid.")
    for n, v in packages.items():
        if not NAME.match(str(n)) or not VERSION.match(str(v)):
            raise Refused(f"“{str(n)[:60]}=={str(v)[:40]}” isn't a pinned package.")
    text = uv(
        ["pip", "compile", "-", "--python-version", python, "--python-platform", PLATFORM, "--only-binary", ":all:",
         "--generate-hashes", "--no-header", "--no-annotate", "--default-index", INDEX],
        RESOLVE_SECONDS, "".join(f"{n}=={v}\n" for n, v in packages.items()))
    return {"text": text, "lock": pins(text)}


def pins(text: str) -> list[dict]:
    """The packages in a hashed requirements file. Any other kind of line is refused, so no option can be slipped in."""
    out, hashed = [], True
    for line in text.replace("\r", "").split("\n"):
        if not line.strip():
            continue
        if m := PIN.match(line):
            if not hashed:
                raise Refused("A package has no hash.")
            out.append({"name": m[1], "version": m[2]})
            hashed = False
        elif HASH.match(line) and out:
            hashed = True
        else:
            raise Refused("That isn't a list of pinned packages.")
    if not out or not hashed:
        raise Refused("That isn't a list of pinned packages.")
    return out


def folder(environment: str, build: str | None = None) -> Path:
    if not ID.match(environment or "") or (build is not None and not ID.match(build)):
        raise Refused("That isn't an environment.", 404)
    return ROOT / environment / build if build else ROOT / environment


def install(body: dict) -> dict:
    target, python, text = folder(str(body.get("environment")), str(body.get("build"))), body.get("python"), body.get("text")
    if not isinstance(python, str) or not PYTHON.match(python) or not isinstance(text, str):
        raise Refused("That request isn't valid.")
    pins(text)
    work = target.with_name(target.name + ".new")
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            listed = Path(tmp) / "requirements.txt"
            listed.write_text(text, encoding="utf-8", newline="\n")
            uv(["pip", "install", "--target", str(work), "--requirements", str(listed), "--require-hashes", "--no-deps", "--only-binary", ":all:",
                "--python-version", python, "--python-platform", PLATFORM, "--link-mode", "copy", "--default-index", INDEX],
               INSTALL_SECONDS, watch=work)
        size = size_of(work)
        if size > MAX_BYTES:
            raise Refused(f"That needs more than {MAX_BYTES // 1_000_000} MB, the most one environment may use.")
        (work / "vyuham-lock.txt").write_text(text, encoding="utf-8", newline="\n")
        shutil.rmtree(target, ignore_errors=True)
        work.rename(target)
        return {"size": size}
    finally:
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(ROOT / ".cache", ignore_errors=True)  # wheels are only needed once; keep the disk for environments


class Handler(BaseHTTPRequestHandler):
    server_version, sys_version, timeout = "hub-runner", "", 30

    def log_message(self, format, *args):  # noqa: A002 - the base class's name
        sys.stderr.write(f"{self.command} {self.path.split('?')[0][:120]} {args[1] if len(args) > 1 else ''}\n")

    def _send(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _handle(self) -> None:
        given = self.headers.get("Authorization", "")
        if not hmac.compare_digest(given.encode(), f"Bearer {TOKEN}".encode()):
            return self._send(401, {"error": "Not allowed."})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY:
                raise Refused("That request is too large.", 413)
            body = json.loads(self.rfile.read(length)) if length else {}
            if not isinstance(body, dict):
                raise Refused("That request isn't valid.")
            self._send(200, self._route(body))
        except Refused as e:
            self._send(e.status, {"error": str(e)})
        except ValueError:
            self._send(400, {"error": "That request isn't valid."})
        except Exception as e:  # noqa: BLE001 - answer, and keep serving
            sys.stderr.write(f"failed: {type(e).__name__}\n")
            self._send(500, {"error": "The package runner had a problem."})

    def _route(self, body: dict) -> dict:
        parts = self.path.strip("/").split("/")
        if self.command == "GET" and parts == ["health"]:
            return {"ok": True, "free_bytes": shutil.disk_usage(ROOT).free, "busy": busy.locked()}
        work = {("POST", "resolve"): resolve, ("POST", "install"): install}.get((self.command, parts[0])) if len(parts) == 1 else None
        if work:
            if not busy.acquire(timeout=20):
                raise Refused("The package runner is busy with another environment. Try again in a few minutes.", 503)
            try:
                return work(body)
            finally:
                busy.release()
        if self.command == "DELETE" and parts[0] == "environments" and (len(parts) == 2 or (len(parts) == 4 and parts[2] == "builds")):
            shutil.rmtree(folder(parts[1], parts[3] if len(parts) == 4 else None), ignore_errors=True)
            return {}
        raise Refused("Not found.", 404)

    do_GET = do_POST = do_DELETE = _handle


def main() -> None:
    if len(TOKEN) < 24:
        sys.exit("Set HUB_RUNNER_TOKEN to a random value of at least 24 characters.")
    ROOT.mkdir(parents=True, exist_ok=True)
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8090"))), Handler).serve_forever()  # noqa: S104 - in its own container


if __name__ == "__main__":
    main()
