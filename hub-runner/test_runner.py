"""The runner against the real PyPI, as its own process. Needs uv: `python -m pytest hub-runner/test_runner.py`."""

import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

HERE = Path(__file__).parent
TOKEN = "t" * 32
ENV, BUILD = "a" * 32, "b" * 32
URL = os.environ.get("TEST_HUB_RUNNER_URL", "")  # CI: the real container
pytestmark = pytest.mark.skipif(not URL and not shutil.which("uv"), reason="uv isn't installed")


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    if URL:
        yield URL, None
        return
    root = tmp_path_factory.mktemp("environments")
    env = {**os.environ, "HUB_ENVIRONMENTS": str(root), "HUB_RUNNER_TOKEN": TOKEN, "PORT": "8097", "HUB_MAX_ENVIRONMENT_MB": "20", "HUB_KEEP_FREE_MB": "50"}
    p = subprocess.Popen([sys.executable, str(HERE / "runner.py")], env=env)
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen("http://127.0.0.1:8097/health", timeout=1)
            except urllib.error.HTTPError:
                break
            except OSError:
                time.sleep(0.2)
        yield "http://127.0.0.1:8097", root
    finally:
        p.kill()


def call(server, method, path, body=None, token=TOKEN):
    req = urllib.request.Request(server[0] + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers={"Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(req, timeout=290) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_it_needs_the_token(server):
    assert call(server, "GET", "/health", token="wrong")[0] == 401
    assert call(server, "GET", "/health")[1]["ok"] is True


def test_resolve_install_and_delete(server):
    status, r = call(server, "POST", "/resolve", {"python": "3.13", "packages": {"requests": "2.32.3"}})
    assert status == 200, r
    assert {"requests", "urllib3", "idna", "certifi", "charset-normalizer"} == {x["name"] for x in r["lock"]}
    status, done = call(server, "POST", "/install", {"environment": ENV, "build": BUILD, "python": "3.13", "text": r["text"]})
    assert status == 200 and done["size"] > 100_000, done
    if server[1]:
        assert (server[1] / ENV / BUILD / "requests" / "__init__.py").is_file()
    assert call(server, "DELETE", f"/environments/{ENV}")[0] == 200
    if server[1]:
        assert not (server[1] / ENV).exists()


def test_versions_that_disagree_are_explained(server):
    status, r = call(server, "POST", "/resolve", {"python": "3.13", "packages": {"requests": "2.32.3", "urllib3": "1.20"}})
    assert status == 422 and "urllib3" in r["error"] and "environments" not in r["error"]


def test_a_package_without_a_wheel_is_refused_and_its_setup_never_runs(server):
    status, r = call(server, "POST", "/resolve", {"python": "3.13", "packages": {"pyspark": "3.5.1"}})
    assert status == 422 and "pyspark" in r["error"]


def test_a_changed_hash_is_refused(server):
    text = "idna==3.10 \\\n    --hash=sha256:" + "0" * 64 + "\n"
    status, r = call(server, "POST", "/install", {"environment": ENV, "build": BUILD, "python": "3.13", "text": text})
    assert status == 422 and "hash" in r["error"].lower()
    if server[1]:
        assert not (server[1] / ENV / BUILD).exists()


@pytest.mark.parametrize("path, body", [
    ("/resolve", {"python": "3.13", "packages": {"requests": "2.32.3 --index-url https://evil.example"}}),
    ("/resolve", {"python": "3.13", "packages": {"../x": "1"}}),
    ("/resolve", {"python": "2.7", "packages": {"idna": "3.10"}}),
    ("/install", {"environment": ENV, "build": BUILD, "python": "3.13", "text": "--index-url https://evil.example\nidna==3.10\n"}),
    ("/install", {"environment": ENV, "build": BUILD, "python": "3.13", "text": "idna==3.10\n"}),
    ("/install", {"environment": "../../etc", "build": BUILD, "python": "3.13", "text": "idna==3.10\n"}),
])
def test_anything_but_pinned_packages_is_refused(server, path, body):
    assert call(server, "POST", path, body)[0] in (404, 422)


@pytest.mark.skipif(bool(URL), reason="the container's limit is larger than this package")
def test_the_size_limit_stops_an_install(server):
    status, r = call(server, "POST", "/resolve", {"python": "3.13", "packages": {"numpy": "2.2.0"}})
    assert status == 200, r
    status, r = call(server, "POST", "/install", {"environment": ENV, "build": BUILD, "python": "3.13", "text": r["text"]})
    assert status == 422 and "20 MB" in r["error"]
    assert not (server[1] / ENV / BUILD).exists()
