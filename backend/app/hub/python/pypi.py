"""What PyPI says about packages: names, versions, licences, dependencies and known vulnerabilities.

Nothing here downloads or runs a package. PyPI has no search API, so its name index is streamed to a small local file once
a day and searched by name. Vulnerabilities are the ones PyPI publishes from the OSV database.
"""

from __future__ import annotations

import json
import logging
import mmap
import os
import re
import threading
import time
import urllib.error
import urllib.request
from collections import OrderedDict
from functools import lru_cache
from html import unescape
from pathlib import Path

from packaging import tags
from packaging.requirements import InvalidRequirement, Requirement
from packaging.specifiers import InvalidSpecifier, SpecifierSet
from packaging.utils import InvalidWheelFilename, canonicalize_name, parse_wheel_filename
from packaging.version import InvalidVersion, Version

from app.config import get_settings
from app.notify import _NoRedirect

log = logging.getLogger("app.hub")
HOST = "https://pypi.org"
NAME = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9._-]{0,118}[A-Za-z0-9])?$")
PYTHONS = ("3.13", "3.12", "3.11")
INDEX_AGE = 24 * 3600
MAX_INDEX, MAX_ANSWER = 200_000_000, 40_000_000
_LINK = re.compile(rb'<a href="/simple/([^/"]+)/"')
_cache: OrderedDict[str, tuple[float, dict]] = OrderedDict()
_cache_lock, _index_lock = threading.Lock(), threading.Lock()


class PyPIError(ValueError):
    """A message that can be shown to people."""


class NotFound(PyPIError):
    pass


def _open(path: str, accept: str = "application/json", timeout: float = 15):
    req = urllib.request.Request(HOST + path, headers={"Accept": accept, "User-Agent": "Vyuham-Hub/1.0"})
    return urllib.request.build_opener(_NoRedirect).open(req, timeout=timeout)


def _json(path: str) -> dict:
    """An answer from PyPI, kept for ten minutes."""
    with _cache_lock:
        hit = _cache.get(path)
        if hit and time.monotonic() - hit[0] < 600:
            _cache.move_to_end(path)
            return hit[1]
    try:
        with _open(path) as r:
            raw = r.read(MAX_ANSWER + 1)
        if len(raw) > MAX_ANSWER:
            raise PyPIError("PyPI's answer for that package is too large to read.")
        out = json.loads(raw)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise NotFound("PyPI has no package or version like that.") from None
        raise PyPIError("PyPI couldn't answer just now. Try again in a minute.") from None
    except (urllib.error.URLError, OSError, ValueError) as e:
        if isinstance(e, PyPIError):
            raise
        raise PyPIError("We couldn't reach PyPI. Try again in a minute.") from None
    with _cache_lock:
        _cache[path] = (time.monotonic(), out)
        while len(_cache) > 60:
            _cache.popitem(last=False)
    return out


# ---------- search ----------


def _index_path() -> Path:
    return Path(get_settings().data_dir) / "hub" / "pypi-names.txt"


def refresh_index() -> None:
    """Stream PyPI's list of names into a file, one per line, holding only a chunk in memory."""
    if not _index_lock.acquire(blocking=False):
        return
    try:
        path = _index_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(f".{os.getpid()}.tmp")
        read, n, rest = 0, 0, b""
        with _open("/simple/", "application/vnd.pypi.simple.v1+html", 60) as r, tmp.open("wb") as f:
            f.write(b"\n")
            while chunk := r.read(1 << 18):
                read += len(chunk)
                if read > MAX_INDEX:
                    raise PyPIError("PyPI's index is larger than expected.")
                *lines, rest = (rest + chunk).split(b"\n")
                for line in lines:
                    if m := _LINK.search(line):
                        f.write(m[1] + b"\n")
                        n += 1
        if n < 1:
            raise PyPIError("PyPI's index was empty.")
        os.replace(tmp, path)
        log.info("pypi name index refreshed, %s names", n)
    except (urllib.error.URLError, OSError, PyPIError) as e:
        log.warning("couldn't refresh the pypi name index: %s", type(e).__name__)
    finally:
        _index_lock.release()


def index_state() -> str:
    """ready | loading. Starts a refresh in the background when the file is missing or a day old."""
    path = _index_path()
    try:
        age = time.time() - path.stat().st_mtime
    except OSError:
        age = None
    if (age is None or age > INDEX_AGE) and not _index_lock.locked():
        threading.Thread(target=refresh_index, daemon=True, name="pypi-index").start()
    return "loading" if age is None else "ready"


def search(q: str, limit: int = 30) -> list[str]:
    """Names that match: the exact one, then names starting with it, then names containing it; shorter first."""
    want = canonicalize_name(q.strip())
    if not re.fullmatch(r"[a-z0-9-]{2,60}", want):
        return []
    needle = want.encode()
    starts, inside = [], []
    try:
        with _index_path().open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as m:
            at = m.find(needle)
            while at != -1 and len(starts) < 5_000 and len(inside) < 20_000:
                begin, end = m.rfind(b"\n", 0, at) + 1, m.find(b"\n", at)
                (starts if begin == at else inside).append(m[begin:end].decode())
                at = m.find(needle, end)
    except (OSError, ValueError):
        return []
    key = lambda n: (len(n), n)  # noqa: E731
    return (sorted(starts, key=key) + sorted(inside, key=key))[:limit]


# ---------- one package ----------


def _name(name: str) -> str:
    if not NAME.match(name):
        raise NotFound("That isn't a package name.")
    return canonicalize_name(name)


def _https(url) -> str | None:
    return url if isinstance(url, str) and url.startswith("https://") and len(url) <= 500 else None


def licence(info: dict) -> str | None:
    """The licence as the package states it: SPDX if given, else its classifier, else a short free-text one."""
    if text := (info.get("license_expression") or "").strip():
        return text[:120]
    named = [c.split(" :: ")[-1] for c in info.get("classifiers") or [] if c.startswith("License :: ") and c != "License :: OSI Approved"]
    if named:
        return ", ".join(named)[:120]
    first = (info.get("license") or "").strip().split("\n")[0].strip()
    return first if 0 < len(first) <= 60 else None


def _vulnerabilities(found: list | None) -> list[dict]:
    return [
        {"id": v.get("id"), "aliases": (v.get("aliases") or [])[:5], "summary": unescape(v.get("summary") or (v.get("details") or "").split("\n")[0])[:300],
         "fixed_in": (v.get("fixed_in") or [])[:5], "link": _https(v.get("link"))}
        for v in found or [] if not v.get("withdrawn")
    ]


@lru_cache(maxsize=8)
def _tags(python: str) -> frozenset:
    """What the runner can install: Linux on x86-64, glibc 2.28 or newer."""
    v = tuple(int(x) for x in python.split("."))
    platforms = [f"manylinux_2_{n}_x86_64" for n in range(28, 4, -1)] + ["manylinux2014_x86_64", "manylinux2010_x86_64", "manylinux1_x86_64", "linux_x86_64"]
    return frozenset(tags.cpython_tags(v, platforms=platforms)) | frozenset(tags.compatible_tags(v, f"cp{v[0]}{v[1]}", platforms))


def has_wheel(files: list[dict], python: str) -> bool:
    for f in files:
        try:
            if f.get("filename", "").endswith(".whl") and parse_wheel_filename(f["filename"])[3] & _tags(python):
                return True
        except InvalidWheelFilename:
            continue
    return False


def allows_python(requires_python: str | None, python: str) -> bool:
    """`python` is a minor version, so "3.13" stands for its latest patch release."""
    try:
        return not requires_python or SpecifierSet(requires_python).contains(f"{python}.99", prereleases=True)
    except InvalidSpecifier:
        return True


def requirements(requires: list[str] | None, python: str) -> list[Requirement]:
    """The dependencies that apply on the runner, without extras."""
    env = {"python_version": python, "python_full_version": f"{python}.0", "sys_platform": "linux", "platform_system": "Linux", "platform_machine": "x86_64",
           "os_name": "posix", "implementation_name": "cpython", "platform_python_implementation": "CPython", "implementation_version": f"{python}.0", "extra": ""}
    out = []
    for text in requires or []:
        try:
            r = Requirement(text)
        except InvalidRequirement:
            continue
        if r.marker is None or r.marker.evaluate(env):
            out.append(r)
    return out


def releases(name: str) -> list[dict]:
    """Every installable version, newest first: {version, date, yanked, prerelease, files}."""
    out = []
    for text, files in (_json(f"/pypi/{_name(name)}/json").get("releases") or {}).items():
        try:
            v = Version(text)
        except InvalidVersion:
            continue
        if files:
            out.append({"version": text, "date": min(f.get("upload_time_iso_8601") or "" for f in files)[:10] or None,
                        "yanked": all(f.get("yanked") for f in files), "prerelease": v.is_prerelease, "files": files, "_v": v})
    return sorted(out, key=lambda r: r["_v"], reverse=True)


def package(name: str) -> dict:
    """The package's page: its latest version and its history."""
    d = _json(f"/pypi/{_name(name)}/json")
    info = d["info"]
    urls = {str(k): u for k, v in (info.get("project_urls") or {}).items() if (u := _https(v))}
    source = next((u for k, u in urls.items() if re.search(r"source|repo|code|github", k, re.I)), None)
    author = info.get("author") or info.get("maintainer") or re.sub(r"\s*<[^>]*>", "", info.get("author_email") or info.get("maintainer_email") or "")
    everything = releases(name)
    return {
        "name": canonicalize_name(info["name"]), "title": info["name"], "summary": (info.get("summary") or "")[:300], "version": info["version"],
        "author": author.strip()[:120] or None, "license": licence(info), "homepage": _https(info.get("home_page")) or urls.get("Homepage"),
        "source": source, "page": f"{HOST}/project/{canonicalize_name(info['name'])}/", "requires_python": info.get("requires_python"),
        "requires": info.get("requires_dist") or [], "vulnerabilities": _vulnerabilities(d.get("vulnerabilities")),
        "pythons": [p for p in PYTHONS if allows_python(info.get("requires_python"), p) and has_wheel(d.get("urls") or [], p)],
        "releases": [{k: r[k] for k in ("version", "date", "yanked", "prerelease")} for r in everything[:100]], "release_count": len(everything),
    }


def facts(name: str, version: str, python: str) -> dict:
    """What matters when pinning one version."""
    try:
        Version(version)
    except InvalidVersion:
        raise NotFound(f"“{version[:40]}” isn't a version.") from None
    d = _json(f"/pypi/{_name(name)}/{version}/json")
    info = d["info"]
    return {
        "name": canonicalize_name(info["name"]), "version": info["version"], "summary": (info.get("summary") or "")[:300], "license": licence(info),
        "requires": (info.get("requires_dist") or [])[:200], "requires_python": info.get("requires_python"), "yanked": bool(info.get("yanked")),
        "wheel": has_wheel(d.get("urls") or [], python), "vulnerabilities": _vulnerabilities(d.get("vulnerabilities")),
    }


def newest(name: str, python: str, spec: SpecifierSet | None = None) -> str:
    """The newest finished version that installs on this Python and fits `spec`."""
    for r in releases(name):
        if r["yanked"] or r["prerelease"] or (spec is not None and not spec.contains(r["_v"])):
            continue
        if allows_python(r["files"][0].get("requires_python"), python) and has_wheel(r["files"], python):
            return r["version"]
    raise PyPIError(f"{name} has no ready-made file for Python {python} on Linux. Vyuham never runs a package's own setup script, so it can't be installed.")


SUGGESTED = {
    "Data processing": "pandas numpy scipy polars pyarrow dask modin",
    "Visualization": "matplotlib seaborn plotly bokeh altair",
    "Machine learning": "scikit-learn xgboost lightgbm catboost statsmodels imbalanced-learn",
    "Deep learning": "torch torchvision tensorflow keras jax",
    "Language and AI": "transformers sentence-transformers spacy nltk langchain llama-index",
    "Data quality": "great-expectations pandera frictionless",
    "Databases": "sqlalchemy psycopg pymysql pymongo redis duckdb",
    "Data engineering": "pyspark apache-airflow dbt-core prefect dagster kafka-python",
    "APIs and development": "fastapi pydantic requests httpx uvicorn pytest jupyterlab ipykernel",
}
