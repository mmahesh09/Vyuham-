"""Python environments: which packages a project uses, pinned; what is wrong with them; and installing them in the runner.

An environment is a list of choices until someone builds it. A build asks the runner for every package those choices need,
checks all of them against the workspace's rules, and only then installs. The build before it stays usable until the new
one has finished, and the last few are kept to go back to.
"""

from __future__ import annotations

import logging
import tomllib
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

from packaging.requirements import InvalidRequirement, Requirement
from packaging.utils import canonicalize_name
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.hub.python import pypi, runner
from app.models import PythonBuild, PythonEnvironment, PythonPackage, Workspace, WorkspaceMember

log = logging.getLogger("app.hub")
MAX_ENVIRONMENTS, MAX_PACKAGES, KEEP_BUILDS, MAX_LOCKED = 10, 60, 5, 400
STUCK_AFTER = timedelta(minutes=15)
STOPPED = "It stopped before finishing, probably because the server restarted. Try again."
POLICY = "hub_packages"
NO_RULES = {"allow": [], "block": [], "licenses": [], "vulnerable": "warn"}


class PackageError(ValueError):
    """Refused, with a message for people."""


def policy_of(db: Session, workspace_id: str) -> dict:
    ws = db.get(Workspace, workspace_id)
    return {**NO_RULES, **((ws.preferences or {}).get(POLICY) or {})} if ws else dict(NO_RULES)


def set_policy(db: Session, workspace_id: str, policy: dict) -> None:
    ws = db.get(Workspace, workspace_id)
    ws.preferences = {**(ws.preferences or {}), POLICY: policy}


def refused(policy: dict, facts: dict, chosen: bool = True) -> str | None:
    """Why the workspace's rules don't let this package in, or None. The allow list covers what people choose; what those
    packages need in turn has to pass everything else."""
    name = facts["name"]
    if name in policy["block"]:
        return f"{name} is on this workspace's blocked list."
    if chosen and policy["allow"] and name not in policy["allow"]:
        return f"{name} isn't on this workspace's allowed list."
    text = (facts.get("license") or "").lower()
    if hit := next((x for x in policy["licenses"] if x.lower() in text), None):
        return f"{name} is licensed under {facts['license']}, and this workspace blocks “{hit}”."
    if policy["vulnerable"] == "block" and facts.get("vulnerabilities"):
        return f"{name} {facts['version']} has a known vulnerability ({facts['vulnerabilities'][0]['id']}), and this workspace blocks those."
    return None


def packages(db: Session, env: PythonEnvironment) -> list[PythonPackage]:
    return list(db.scalars(select(PythonPackage).where(PythonPackage.environment_id == env.id).order_by(PythonPackage.name)))


def conflicts(rows: list[PythonPackage], python: str) -> list[dict]:
    """What the chosen versions disagree about. Packages they pull in are only known once the runner resolves them."""
    have = {p.name: p.version for p in rows}
    out = []
    for p in rows:
        if not pypi.allows_python(p.facts.get("requires_python"), python):
            out.append({"package": p.name, "message": f"{p.name} {p.version} needs Python {p.facts['requires_python']}."})
        if p.facts.get("wheel") is False:
            out.append({"package": p.name, "message": f"{p.name} {p.version} has no ready-made file for Python {python} on Linux."})
        for r in pypi.requirements(p.facts.get("requires"), python):
            other = canonicalize_name(r.name)
            if other in have and other != p.name and not r.specifier.contains(have[other], prereleases=True):
                out.append({"package": p.name, "message": f"{p.name} {p.version} needs {other} {r.specifier}, but {have[other]} is chosen."})
    return out


def choose(db: Session, member: WorkspaceMember, env: PythonEnvironment, name: str, version: str | None) -> PythonPackage:
    """Add a package, or change its version. Without one, the newest that installs."""
    facts = pypi.facts(name, version or pypi.newest(name, env.python_version), env.python_version)
    if why := refused(policy_of(db, env.workspace_id), facts):
        raise PackageError(why)
    row = db.scalar(select(PythonPackage).where(PythonPackage.environment_id == env.id, PythonPackage.name == facts["name"]))
    if row is None:
        if len(packages(db, env)) >= MAX_PACKAGES:
            raise PackageError(f"An environment can have up to {MAX_PACKAGES} chosen packages.")
        row = PythonPackage(workspace_id=env.workspace_id, environment_id=env.id, name=facts["name"], added_by=member.user_id)
        db.add(row)
    row.version, row.facts = facts["version"], facts
    db.flush()
    return row


# ---------- requirements.txt and pyproject.toml ----------


def requirements_txt(rows: list[PythonPackage], lock: list | None = None) -> str:
    items = [(x["name"], x["version"]) for x in lock] if lock else [(p.name, p.version) for p in rows]
    return "".join(f"{n}=={v}\n" for n, v in items)


def pyproject_toml(env: PythonEnvironment, rows: list[PythonPackage]) -> str:
    deps = "".join(f'    "{p.name}=={p.version}",\n' for p in rows)
    major, minor = env.python_version.split(".")
    return (f'[project]\nname = "{canonicalize_name("".join(c if c.isascii() and c.isalnum() else "-" for c in env.name)).strip("-") or "environment"}"\nversion = "0.1.0"\n'
            f'requires-python = ">={env.python_version},<{major}.{int(minor) + 1}"\ndependencies = [\n{deps}]\n')


def read_file(filename: str, text: str) -> list[Requirement]:
    """The packages a requirements.txt or pyproject.toml lists. Anything that isn't a plain package is refused, not skipped."""
    if filename.lower().endswith(".toml"):
        try:
            lines = tomllib.loads(text).get("project", {}).get("dependencies", [])
        except tomllib.TOMLDecodeError as e:
            raise PackageError(f"That TOML can't be read: {e}.") from None
        if not isinstance(lines, list) or not lines:
            raise PackageError("That file has no [project] dependencies.")
    else:
        lines = [x.split(" #")[0].strip() for x in text.splitlines()]
        lines = [x for x in lines if x and not x.startswith("#")]
    out = []
    for line in lines[: MAX_PACKAGES + 1]:
        line = str(line)
        if line.startswith("-"):
            raise PackageError(f"Options such as “{line[:40]}” aren't supported. List packages only.")
        try:
            r = Requirement(line)
        except InvalidRequirement:
            raise PackageError(f"“{line[:80]}” isn't a package requirement.") from None
        if r.url:
            raise PackageError(f"{r.name} comes from a link. Only packages on PyPI are supported.")
        if r.extras:
            raise PackageError(f"{r.name} asks for extras, which aren't supported yet. Add those packages by name.")
        out.append(r)
    if not out:
        raise PackageError("That file lists no packages.")
    if len(out) > MAX_PACKAGES:
        raise PackageError(f"An environment can have up to {MAX_PACKAGES} chosen packages.")
    return out


def import_file(db: Session, member: WorkspaceMember, env: PythonEnvironment, filename: str, text: str) -> int:
    n = 0
    for r in read_file(filename, text):
        exact = [s.version for s in r.specifier if s.operator == "==" and "*" not in s.version]
        choose(db, member, env, r.name, exact[0] if exact else pypi.newest(r.name, env.python_version, r.specifier))
        n += 1
    return n


# ---------- builds ----------


def start_build(db: Session, member: WorkspaceMember, env: PythonEnvironment) -> PythonBuild:
    rows = packages(db, env)
    if not rows:
        raise PackageError("Add a package first.")
    if wrong := conflicts(rows, env.python_version):
        raise PackageError(wrong[0]["message"])
    if not runner.configured():
        raise PackageError("This server has no package runner, so packages can be chosen and checked here but not installed.")
    if db.scalar(select(PythonBuild.id).where(PythonBuild.environment_id == env.id, PythonBuild.status.in_(("queued", "running")))):
        raise PackageError("This environment is already being installed.")
    last = db.scalar(select(func.max(PythonBuild.number)).where(PythonBuild.environment_id == env.id)) or 0
    build = PythonBuild(workspace_id=env.workspace_id, environment_id=env.id, number=last + 1, packages={p.name: p.version for p in rows}, created_by=member.user_id)
    db.add(build)
    db.flush()
    return build


def _check_all(policy: dict, lock: list[dict], chosen: set[str], python: str) -> None:
    """Every package that would be installed, not only the chosen ones."""
    if len(lock) > MAX_LOCKED:
        raise PackageError(f"That would install {len(lock)} packages. The limit is {MAX_LOCKED}.")
    needs_facts = policy["licenses"] or policy["vulnerable"] == "block"

    def one(x: dict) -> str | None:
        facts = pypi.facts(x["name"], x["version"], python) if needs_facts else x
        return refused(policy, facts, chosen=x["name"] in chosen)

    with ThreadPoolExecutor(6) as pool:
        for why in pool.map(one, lock):
            if why:
                raise PackageError(why)


def run_build(db: Session, build_id: str) -> str | None:
    build = db.get(PythonBuild, build_id)
    env = db.get(PythonEnvironment, build.environment_id) if build else None
    if build is None or env is None or build.status in ("done", "failed"):
        return None
    build.status, python, env_id = "running", env.python_version, env.id
    policy, chosen = policy_of(db, env.workspace_id), dict(build.packages)
    db.commit()
    try:
        answer = runner.resolve(python, chosen)
        lock = [{"name": canonicalize_name(x["name"]), "version": str(x["version"])} for x in answer["lock"]]
        _check_all(policy, lock, set(chosen), python)
        size = runner.install(env_id, build_id, python, answer["text"])
    except (runner.RunnerError, PackageError, pypi.PyPIError) as e:
        return _finish(db, build_id, str(e)[:2000])
    except Exception as e:  # noqa: BLE001 - never leave a build running
        log.exception("python build %s failed", build_id)
        return _finish(db, build_id, f"Something unexpected went wrong ({type(e).__name__}).")
    build, env = db.get(PythonBuild, build_id), db.get(PythonEnvironment, env_id)
    if build is None or env is None:  # deleted while it was being installed
        _remove(env_id)
        return None
    build.lock, build.size_bytes, build.status, build.finished_at = lock, size, "done", datetime.now(UTC)
    env.active_build_id = build.id
    db.commit()
    _tidy(db, env)
    return None


def _finish(db: Session, build_id: str, error: str) -> str:
    build = db.get(PythonBuild, build_id)
    if build is not None:
        build.status, build.error, build.finished_at = "failed", error, datetime.now(UTC)
        db.commit()
    return error[:500]


def _remove(env_id: str, build_id: str | None = None) -> None:
    try:
        if runner.configured():
            runner.remove(env_id, build_id)
    except runner.RunnerError as e:
        log.warning("couldn't remove environment files: %s", e)


def _tidy(db: Session, env: PythonEnvironment) -> None:
    """Keep the last few finished builds to go back to, and always the one in use."""
    done = list(db.scalars(select(PythonBuild).where(PythonBuild.environment_id == env.id, PythonBuild.status == "done").order_by(PythonBuild.number.desc())))
    for old in done[KEEP_BUILDS:]:
        if old.id != env.active_build_id:
            _remove(env.id, old.id)
            db.delete(old)
    db.commit()


def activate(db: Session, member: WorkspaceMember, env: PythonEnvironment, build: PythonBuild) -> None:
    """Go back to an earlier build: it becomes the one in use, and the chosen packages become the ones it was built from."""
    if build.status != "done":
        raise PackageError("Only a finished build can be used.")
    db.execute(delete(PythonPackage).where(PythonPackage.environment_id == env.id))
    for name, version in build.packages.items():
        try:
            facts = pypi.facts(name, version, env.python_version)
        except pypi.PyPIError:
            facts = {"name": name, "version": version}
        db.add(PythonPackage(workspace_id=env.workspace_id, environment_id=env.id, name=name, version=version, facts=facts, added_by=member.user_id))
    env.active_build_id = build.id


def remove(db: Session, env: PythonEnvironment) -> None:
    _remove(env.id)
    db.execute(delete(PythonPackage).where(PythonPackage.environment_id == env.id))
    db.execute(delete(PythonBuild).where(PythonBuild.environment_id == env.id))
    db.delete(env)


def reap(db: Session, now: datetime) -> int:
    stuck = db.scalars(select(PythonBuild).where(PythonBuild.status.in_(("queued", "running")), PythonBuild.created_at < now - STUCK_AFTER)).all()
    for b in stuck:
        b.status, b.error, b.finished_at = "failed", STOPPED, now
    if stuck:
        db.commit()
    return len(stuck)
