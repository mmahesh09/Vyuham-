"""Python environments: search, pins, rules, conflicts, builds and going back. PyPI and the runner are stand-ins;
hub-runner/test_runner.py tests the runner against the real PyPI."""

import io
import json
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.hub.python import environments as envs
from app.hub.python import pypi, runner
from app.models import PythonBuild, PythonPackage
from tests.hub_fakes import teammate
from tests.test_security_audit import Tenant

AT = "/hub/v1/python"
VULN = {"id": "GHSA-1", "aliases": ["CVE-2026-1"], "summary": "Bad &amp; worse", "fixed_in": ["2.0.0"], "link": "javascript:alert(1)", "withdrawn": None}


def wheel(name, version, tag="py3-none-any", **more):
    return {"filename": f"{name}-{version}-{tag}.whl", "upload_time_iso_8601": "2026-01-02T00:00:00Z", "yanked": False, "requires_python": None, **more}


def release(name, version, files=None, vulns=(), **info):
    return {
        "info": {"name": name, "version": version, "summary": f"About {name}", "license_expression": "MIT", "classifiers": [], "requires_dist": [], "requires_python": None,
                 "project_urls": {"Source": "https://github.com/x/y", "Bad": "javascript:alert(1)"}, "author": "Ada", **info},
        "urls": files if files is not None else [wheel(name, version)], "vulnerabilities": list(vulns),
    }


CATALOG = {
    "alpha": {"1.0.0": release("alpha", "1.0.0", vulns=[VULN]), "2.0.0": release("alpha", "2.0.0", requires_dist=["Beta>=2", "gamma; extra == 'more'", "win; sys_platform == 'win32'"])},
    "beta": {"1.0.0": release("beta", "1.0.0"), "2.1.0": release("beta", "2.1.0")},
    "copyleft": {"1.0.0": release("copyleft", "1.0.0", license_expression="AGPL-3.0-only")},
    "source-only": {"1.0.0": release("source-only", "1.0.0", files=[{"filename": "source-only-1.0.0.tar.gz", "upload_time_iso_8601": "2026-01-01T00:00:00Z"}])},
    "newer": {"1.0.0": release("newer", "1.0.0", requires_python=">=3.14")},
}


@pytest.fixture
def index(monkeypatch):
    def answer(path):
        parts = path.strip("/").split("/")
        known = CATALOG.get(parts[1])
        if known is None:
            raise pypi.NotFound("PyPI has no package or version like that.")
        if len(parts) == 4:
            if parts[2] not in known:
                raise pypi.NotFound("PyPI has no package or version like that.")
            return known[parts[2]]
        return {**known[max(known)], "releases": {v: d["urls"] for v, d in known.items()}}

    monkeypatch.setattr(pypi, "_json", answer)


@pytest.fixture
def a(client, engine, index):
    return Tenant(client, engine, "alpha")


def env(t, name="Sales", **more) -> str:
    r = t.post(f"{AT}/environments", json={"name": name, **more})
    assert r.status_code == 201, r.text
    return f"{AT}/environments/{r.json()['id']}"


@pytest.fixture
def built(monkeypatch):
    """A runner that says yes, unless told otherwise."""
    state = {"resolve": None, "install": None, "removed": [], "installed": []}
    monkeypatch.setattr(get_settings(), "hub_runner_url", "http://runner")
    monkeypatch.setattr(get_settings(), "hub_runner_token", "x" * 32)
    monkeypatch.setattr(runner, "health", lambda: {"ok": True})

    def resolve(python, packages):
        if state["resolve"]:
            raise runner.RunnerError(state["resolve"])
        lock = [{"name": n, "version": v} for n, v in packages.items()] + state.get("extra", [])
        return {"lock": lock, "text": "text"}

    def install(environment, build, python, text):
        if state["install"]:
            raise runner.RunnerError(state["install"])
        state["installed"].append((environment, build))
        return 1234

    monkeypatch.setattr(runner, "resolve", resolve)
    monkeypatch.setattr(runner, "install", install)
    monkeypatch.setattr(runner, "remove", lambda e, b=None: state["removed"].append((e, b)))
    return state


# ---------- PyPI ----------


def test_search_reads_the_index_file(monkeypatch, tmp_path):
    names = ["pandas", "pandas-stubs", "geopandas", "Zope.Interface", "numpy"]
    page = "<html>\n" + "\n".join(f'    <a href="/simple/{pypi.canonicalize_name(n)}/">{n}</a><br />' for n in names) + "\n</html>"
    monkeypatch.setattr(pypi, "_open", lambda *a, **k: io.BytesIO(page.encode()))
    pypi.refresh_index()
    assert pypi.search("pandas") == ["pandas", "pandas-stubs", "geopandas"]
    assert pypi.search("zope_int") == ["zope-interface"] and pypi.index_state() == "ready"
    for nothing in ("x", "", "../etc", "a\nb", "<script>"):
        assert pypi.search(nothing) == []
    # A refresh that fails keeps the list there was.
    monkeypatch.setattr(pypi, "_open", lambda *a, **k: io.BytesIO(b"<html>nothing</html>"))
    pypi.refresh_index()
    assert pypi.search("numpy") == ["numpy"]


def test_package_facts(a):
    p = a.get(f"{AT}/packages/Alpha").json()
    assert (p["name"], p["version"], p["license"], p["author"], p["source"]) == ("alpha", "2.0.0", "MIT", "Ada", "https://github.com/x/y")
    assert [r["version"] for r in p["releases"]] == ["2.0.0", "1.0.0"] and p["pythons"] == ["3.13", "3.12", "3.11"]
    assert "javascript" not in json.dumps(p)
    old = pypi.facts("alpha", "1.0.0", "3.13")["vulnerabilities"][0]
    assert old["summary"] == "Bad & worse" and old["link"] is None
    assert a.get(f"{AT}/packages/nope").status_code == 404 and a.get(f"{AT}/packages/..%2F..%2Fx").status_code == 404


@pytest.mark.parametrize("tag, ok", [
    ("cp313-cp313-manylinux_2_17_x86_64.manylinux2014_x86_64", True), ("cp39-abi3-manylinux_2_28_x86_64", True), ("py3-none-any", True),
    ("cp313-cp313-win_amd64", False), ("cp313-cp313-manylinux_2_34_x86_64", False), ("cp312-cp312-manylinux2014_x86_64", False), ("cp313-cp313-musllinux_1_2_x86_64", False),
])
def test_which_files_the_runner_can_install(tag, ok):
    assert pypi.has_wheel([wheel("x", "1", tag)], "3.13") is ok


# ---------- choosing ----------


def test_an_environment_pins_and_notices_conflicts(a):
    at = env(a)
    add = lambda name, version=None: a.post(f"{at}/packages", json={"name": name, "version": version})  # noqa: E731
    out = add("alpha").json()
    assert [(p["name"], p["version"]) for p in out["pinned"]] == [("alpha", "2.0.0")] and out["status"] == "draft"
    out = add("beta", "1.0.0").json()
    assert out["conflicts"] == [{"package": "alpha", "message": "alpha 2.0.0 needs beta >=2, but 1.0.0 is chosen."}]
    assert a.get(f"{at}/updates").json() == {"beta": "2.1.0"}
    assert add("Beta", "2.1.0").json()["conflicts"] == [] and len(add("beta", "2.1.0").json()["pinned"]) == 2
    assert add("beta", "9.9").status_code == 404 and add("beta", "../1").status_code == 404
    assert add("source-only").status_code == 422 and "setup script" in add("source-only").text
    assert "needs Python >=3.14" in add("newer", "1.0.0").json()["conflicts"][0]["message"]
    assert a.request("DELETE", f"{at}/packages?name=newer").json()["conflicts"] == []
    assert a.request("DELETE", f"{at}/packages?name=newer").status_code == 404
    assert a.get(f"{at}/export").text == "alpha==2.0.0\nbeta==2.1.0\n"
    import tomllib

    project = tomllib.loads(a.get(f"{at}/export?format=pyproject").text)["project"]
    assert project["dependencies"] == ["alpha==2.0.0", "beta==2.1.0"] and project["requires-python"] == ">=3.13,<3.14"
    assert a.get(f"{at}/export?format=lock").status_code == 409


def test_importing_a_file_is_all_or_nothing(a, engine):
    at = env(a)
    put = lambda text, name="requirements.txt": a.post(f"{at}/import", json={"filename": name, "text": text})  # noqa: E731
    out = put("# ours\nalpha==1.0.0  # old\nbeta>=1,<2\n").json()
    assert [(p["name"], p["version"]) for p in out["pinned"]] == [("alpha", "1.0.0"), ("beta", "1.0.0")]
    for text, says in [
        ("beta==2.1.0\n--index-url https://evil.example\n", "Options"), ("x @ https://evil.example/x.whl", "link"), ("-e .", "Options"),
        ("alpha[more]==1.0.0", "extras"), ("not a package!!", "requirement"), ("", "no packages"), ("beta==2.1.0\nmissing==1.0", "no package"),
    ]:
        r = put(text)
        assert r.status_code in (404, 422) and says in r.text, (text, r.text)
    assert [(p["name"], p["version"]) for p in a.get(at).json()["pinned"]] == [("alpha", "1.0.0"), ("beta", "1.0.0")]
    assert put('[project]\ndependencies = ["beta==2.1.0"]', "pyproject.toml").json()["pinned"][1]["version"] == "2.1.0"
    assert put("[project", "pyproject.toml").status_code == 422


def test_the_rules_are_enforced_when_choosing(a, engine):
    eng = teammate(a, engine, "engin", "data_engineer")
    at = env(eng)
    rules = lambda t=a, **p: t.request("PUT", f"{AT}/policy", json=p)  # noqa: E731
    add = lambda name, version=None: eng.post(f"{at}/packages", json={"name": name, "version": version})  # noqa: E731
    assert rules(eng).status_code == 403 and rules(block=["../x"]).status_code == 422
    assert rules(block=["Beta"], licenses=["AGPL"], vulnerable="block").json()["block"] == ["beta"]
    assert "blocked list" in add("beta").text and "AGPL" in add("copyleft").text and "known vulnerability" in add("alpha", "1.0.0").text
    assert a.get(f"{AT}/packages/beta").json()["refused"].startswith("beta is on")
    assert add("alpha").status_code == 200
    rules(allow=["beta"])
    assert "isn't on this workspace's allowed list" in eng.get(at).json()["pinned"][0]["refused"] and add("copyleft").status_code == 422


def test_roles_and_companies(a, client, engine, built):
    viewer, b = teammate(a, engine, "viewer", "viewer"), Tenant(client, engine, "bravo")
    at = env(a)
    a.post(f"{at}/packages", json={"name": "beta"})
    assert viewer.get(AT).json()["environments"] == [] and viewer.get(at).status_code == 403
    assert viewer.post(f"{AT}/environments", json={"name": "x"}).status_code == 403
    for method, path in [("GET", at), ("DELETE", at), ("POST", f"{at}/builds"), ("GET", f"{at}/export"), ("GET", f"{at}/updates")]:
        assert b.request(method, path).status_code == 404, path
    assert b.get(AT).json()["environments"] == [] and env(b)  # and may use the same name
    assert a.post(f"{AT}/environments", json={"name": "Sales"}).status_code == 409


# ---------- building ----------


def test_without_a_runner_it_says_so(a):
    at = env(a)
    a.post(f"{at}/packages", json={"name": "beta"})
    r = a.post(f"{at}/builds")
    assert r.status_code == 409 and "no package runner" in r.text and a.get(AT).json()["runner"] == "none"
    assert a.get(at).json()["status"] == "draft"


def test_build_change_and_go_back(a, built, engine):
    at = env(a)
    assert a.post(f"{at}/builds").status_code == 409  # nothing chosen
    a.post(f"{at}/packages", json={"name": "beta", "version": "1.0.0"})
    built["extra"] = [{"name": "Idna", "version": "3.10"}]
    assert a.post(f"{at}/builds").json()["status"] == "queued"
    one = a.get(at).json()
    assert one["status"] == "ready" and one["lock"][-1] == {"name": "idna", "version": "3.10"} and one["builds"][0]["size_bytes"] == 1234
    assert a.get(f"{at}/export?format=lock").text == "beta==1.0.0\nidna==3.10\n"
    a.post(f"{at}/packages", json={"name": "beta", "version": "2.1.0"})
    assert a.get(at).json()["status"] == "changed"

    built["install"] = "Out of disk space."
    a.post(f"{at}/builds")
    out = a.get(at).json()
    assert (out["status"], out["builds"][0]["error"], out["active_build"]) == ("failed", "Out of disk space.", one["active_build"])  # the old one still works
    built["install"] = None
    a.post(f"{at}/builds")
    assert a.get(at).json()["status"] == "ready"
    back = a.post(f"{at}/builds/{one['active_build']}/activate").json()
    assert back["status"] == "ready" and back["pinned"][0]["version"] == "1.0.0"
    failed = next(b["id"] for b in back["builds"] if b["status"] == "failed")
    assert a.post(f"{at}/builds/{failed}/activate").status_code == 409 and a.post(f"{at}/builds/nope/activate").status_code == 404

    for n in range(6):  # only the last few are kept, and never without the one in use
        a.post(f"{at}/builds")
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert len([b for b in db.scalars(select(PythonBuild)) if b.status == "done"]) == envs.KEEP_BUILDS
    assert built["removed"]
    a.request("DELETE", at)
    assert built["removed"][-1] == (at.rsplit("/", 1)[1], None) and a.get(at).status_code == 404
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert db.scalars(select(PythonPackage)).all() == [] and db.scalars(select(PythonBuild)).all() == []


def test_the_rules_cover_what_packages_bring_with_them(a, built):
    at = env(a)
    a.post(f"{at}/packages", json={"name": "beta"})
    for rules, extra, says in [
        ({"block": ["evil"]}, {"name": "evil", "version": "1"}, "blocked list"), ({"licenses": ["agpl"]}, {"name": "copyleft", "version": "1.0.0"}, "AGPL"),
        ({"vulnerable": "block"}, {"name": "alpha", "version": "1.0.0"}, "vulnerability"),
    ]:
        a.request("PUT", f"{AT}/policy", json=rules)
        built["extra"] = [extra]
        a.post(f"{at}/builds")
        assert says in a.get(at).json()["builds"][0]["error"]
    assert built["installed"] == []


def test_a_build_that_never_finished_is_noticed(a, built, engine, monkeypatch):
    monkeypatch.setattr("app.jobs.dispatch", lambda *x, **k: None)
    at = env(a)
    a.post(f"{at}/packages", json={"name": "beta"})
    a.post(f"{at}/builds")
    assert a.post(f"{at}/builds").status_code == 409
    with Session(engine) as db:
        db.info["rls_bypass"] = True
        assert envs.reap(db, datetime.now(UTC)) == 0 and envs.reap(db, datetime.now(UTC) + timedelta(minutes=20)) == 1
    assert a.get(at).json()["status"] == "failed"


def test_this_server_never_installs_anything():
    """No pip, uv, subprocess or import machinery anywhere in the Hub's own code."""
    from pathlib import Path

    for f in (Path(__file__).parents[1] / "app/hub").rglob("*.py"):
        text = f.read_text(encoding="utf-8")
        for word in ("subprocess", "importlib", "os.system", "exec(", "eval(", "import pip", "ensurepip"):
            assert word not in text, (f.name, word)
