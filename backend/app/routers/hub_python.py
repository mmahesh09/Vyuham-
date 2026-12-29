"""The Hub's Python packages: search and facts from PyPI, a workspace's pinned environments, and its package rules.

This server never downloads or runs a package. Installing is the runner's job (hub-runner/); without one, everything
here except builds still works.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response, status
from fastapi.responses import PlainTextResponse
from packaging.utils import canonicalize_name
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import jobs
from app.audit import record_action
from app.db import get_db
from app.hub.python import environments as envs
from app.hub.python import pypi, runner
from app.models import Project, PythonBuild, PythonEnvironment, PythonPackage, WorkspaceMember
from app.permissions import Perm, has, require
from app.routers.hub import _viewer
from app.schemas import UtcDatetime

router = APIRouter(prefix="/hub/v1/python", tags=["hub"])
ALLOWED = (envs.PackageError, pypi.PyPIError)


class VulnerabilityOut(BaseModel):
    id: str | None
    aliases: list[str]
    summary: str
    fixed_in: list[str]
    link: str | None


class ReleaseOut(BaseModel):
    version: str
    date: str | None
    yanked: bool
    prerelease: bool


class PackageOut(BaseModel):
    name: str
    title: str
    summary: str
    version: str
    author: str | None
    license: str | None
    homepage: str | None
    source: str | None
    page: str
    requires_python: str | None
    requires: list[str]
    vulnerabilities: list[VulnerabilityOut]
    pythons: list[str]  # the versions of Python it installs on in the runner
    releases: list[ReleaseOut]
    release_count: int
    refused: str | None  # why this workspace's rules don't allow it


class SearchOut(BaseModel):
    state: Literal["ready", "loading"]
    names: list[str]


class PolicyIO(BaseModel):
    allow: list[str] = Field(default_factory=list, max_length=500)
    block: list[str] = Field(default_factory=list, max_length=500)
    licenses: list[str] = Field(default_factory=list, max_length=50)
    vulnerable: Literal["warn", "block"] = "warn"


class PinnedOut(BaseModel):
    name: str
    version: str
    license: str | None
    summary: str | None
    vulnerabilities: list[VulnerabilityOut]
    refused: str | None


class BuildOut(BaseModel):
    id: str
    number: int
    status: str
    packages: dict[str, str]
    installed: int | None
    error: str | None
    size_bytes: int | None
    created_at: UtcDatetime
    finished_at: UtcDatetime | None


class EnvironmentOut(BaseModel):
    id: str
    name: str
    python_version: str
    project_id: str | None
    packages: int
    status: str  # draft | queued | running | failed | ready | changed
    created_at: UtcDatetime


class ConflictOut(BaseModel):
    package: str
    message: str


class LockedOut(BaseModel):
    name: str
    version: str


class EnvironmentDetailOut(EnvironmentOut):
    pinned: list[PinnedOut]
    conflicts: list[ConflictOut]
    active_build: str | None
    lock: list[LockedOut]
    builds: list[BuildOut]


class PythonOut(BaseModel):
    runner: Literal["ready", "unreachable", "none"]
    pythons: list[str]
    can_manage: bool
    policy: PolicyIO
    suggested: dict[str, list[str]]
    environments: list[EnvironmentOut]


class EnvironmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    python_version: Literal["3.13", "3.12", "3.11"] = "3.13"
    project_id: str | None = Field(None, max_length=32)


class ChooseIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    version: str | None = Field(None, max_length=64)


class FileIn(BaseModel):
    filename: str = Field(max_length=120)
    text: str = Field(max_length=200_000)


def _python(member: WorkspaceMember = Depends(_viewer)) -> WorkspaceMember:
    require(member, Perm.HUB_PYTHON, "Python environments are for data engineers. Ask an admin for access.")
    return member


def _env(environment_id: str, member: WorkspaceMember = Depends(_python), db: Session = Depends(get_db)) -> PythonEnvironment:
    env = db.get(PythonEnvironment, environment_id)
    if env is None or env.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Environment not found")
    return env


def _fail(e: Exception) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND if isinstance(e, pypi.NotFound) else status.HTTP_422_UNPROCESSABLE_CONTENT, str(e))


def _builds(db: Session, env: PythonEnvironment) -> list[PythonBuild]:
    return list(db.scalars(select(PythonBuild).where(PythonBuild.environment_id == env.id).order_by(PythonBuild.number.desc()).limit(20)))


def _status(env: PythonEnvironment, chosen: dict[str, str], builds: list[PythonBuild]) -> str:
    if builds and builds[0].status in ("queued", "running"):
        return builds[0].status
    active = next((b for b in builds if b.id == env.active_build_id), None)
    if active and active.packages == chosen:
        return "ready"
    if builds and builds[0].status == "failed" and builds[0].packages == chosen:
        return "failed"
    return "changed" if active else "draft"


def _summary(env: PythonEnvironment, rows: list[PythonPackage], builds: list[PythonBuild]) -> dict:
    return {
        "id": env.id, "name": env.name, "python_version": env.python_version, "project_id": env.project_id, "packages": len(rows),
        "status": _status(env, {p.name: p.version for p in rows}, builds), "created_at": env.created_at,
    }


def _detail(db: Session, env: PythonEnvironment) -> dict:
    rows, builds, policy = envs.packages(db, env), _builds(db, env), envs.policy_of(db, env.workspace_id)
    active = next((b for b in builds if b.id == env.active_build_id), None)
    return {
        **_summary(env, rows, builds),
        "pinned": [{
            "name": p.name, "version": p.version, "license": p.facts.get("license"), "summary": p.facts.get("summary"),
            "vulnerabilities": p.facts.get("vulnerabilities") or [], "refused": envs.refused(policy, {**p.facts, "name": p.name, "version": p.version}),
        } for p in rows],
        "conflicts": envs.conflicts(rows, env.python_version),
        "active_build": env.active_build_id, "lock": (active.lock or []) if active else [],
        "builds": [{
            "id": b.id, "number": b.number, "status": b.status, "packages": b.packages, "installed": len(b.lock) if b.lock else None,
            "error": b.error, "size_bytes": b.size_bytes, "created_at": b.created_at, "finished_at": b.finished_at,
        } for b in builds],
    }


@router.get("", response_model=PythonOut)
def overview(member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    policy = envs.policy_of(db, member.workspace_id)
    may = has(member, Perm.HUB_PYTHON)
    rows = list(db.scalars(select(PythonEnvironment).where(PythonEnvironment.workspace_id == member.workspace_id).order_by(PythonEnvironment.name))) if may else []
    listed = [_summary(e, envs.packages(db, e), _builds(db, e)) for e in rows]
    db.commit()  # the runner may take a moment to answer
    state = "none"
    if runner.configured():
        try:
            runner.health()
            state = "ready"
        except runner.RunnerError:
            state = "unreachable"
    return {
        "runner": state, "pythons": list(pypi.PYTHONS), "can_manage": has(member, Perm.HUB_MANAGE), "policy": policy,
        "suggested": {k: v.split() for k, v in pypi.SUGGESTED.items()}, "environments": listed,
    }


@router.get("/search", response_model=SearchOut)
def search(q: str = Query(max_length=60), _: WorkspaceMember = Depends(_viewer)):
    """Packages whose name matches. PyPI offers no search of descriptions."""
    return {"state": pypi.index_state(), "names": pypi.search(q)}


@router.get("/packages/{name}", response_model=PackageOut)
def package(name: str, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    policy = envs.policy_of(db, member.workspace_id)
    db.commit()
    try:
        p = pypi.package(name)
    except pypi.PyPIError as e:
        raise _fail(e) from None
    return {**p, "refused": envs.refused(policy, p)}


@router.put("/policy", response_model=PolicyIO)
def change_policy(body: PolicyIO, member: WorkspaceMember = Depends(_viewer), db: Session = Depends(get_db)):
    """What this workspace lets into its environments. Checked when a package is chosen and again before each install."""
    require(member, Perm.HUB_MANAGE, "Only admins can change the package rules.")
    for name in [*body.allow, *body.block]:
        if not pypi.NAME.match(name.strip()):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"“{name[:60]}” isn't a package name.")
    tidy = lambda names: sorted({canonicalize_name(n.strip()) for n in names})  # noqa: E731
    policy = {"allow": tidy(body.allow), "block": tidy(body.block), "licenses": sorted({x.strip()[:60] for x in body.licenses if x.strip()}), "vulnerable": body.vulnerable}
    envs.set_policy(db, member.workspace_id, policy)
    record_action(db, member, "hub.python_policy", "workspace", member.workspace_id, {"allow": len(policy["allow"]), "block": len(policy["block"]), "vulnerable": policy["vulnerable"]})
    db.commit()
    return policy


# ---------- environments ----------


@router.post("/environments", response_model=EnvironmentDetailOut, status_code=status.HTTP_201_CREATED)
def create_environment(body: EnvironmentIn, member: WorkspaceMember = Depends(_python), db: Session = Depends(get_db)):
    if (db.scalar(select(func.count(PythonEnvironment.id)).where(PythonEnvironment.workspace_id == member.workspace_id)) or 0) >= envs.MAX_ENVIRONMENTS:
        raise HTTPException(status.HTTP_409_CONFLICT, f"A workspace can have up to {envs.MAX_ENVIRONMENTS} environments.")
    if body.project_id and getattr(db.get(Project, body.project_id), "workspace_id", None) != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    name = body.name.strip()
    if not name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Enter a name.")
    env = PythonEnvironment(workspace_id=member.workspace_id, project_id=body.project_id, name=name, python_version=body.python_version, created_by=member.user_id)
    db.add(env)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "An environment with this name already exists.") from None
    record_action(db, member, "hub.environment_create", "python_environment", env.id, {"python": env.python_version})
    db.commit()
    return _detail(db, env)


@router.get("/environments/{environment_id}", response_model=EnvironmentDetailOut)
def environment(env: PythonEnvironment = Depends(_env), db: Session = Depends(get_db)):
    return _detail(db, env)


@router.delete("/environments/{environment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_environment(env: PythonEnvironment = Depends(_env), member: WorkspaceMember = Depends(_python), db: Session = Depends(get_db)):
    """Delete it with everything installed in it."""
    record_action(db, member, "hub.environment_delete", "python_environment", env.id, {"packages": len(envs.packages(db, env))})
    envs.remove(db, env)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/environments/{environment_id}/packages", response_model=EnvironmentDetailOut)
def choose_package(body: ChooseIn, env: PythonEnvironment = Depends(_env), member: WorkspaceMember = Depends(_python), db: Session = Depends(get_db)):
    """Add a package or change its pinned version. Without a version, the newest one that installs."""
    try:
        row = envs.choose(db, member, env, body.name.strip(), (body.version or "").strip() or None)
    except ALLOWED as e:
        db.rollback()
        raise _fail(e) from None
    record_action(db, member, "hub.package_pin", "python_environment", env.id, {"package": row.name, "version": row.version})
    db.commit()
    return _detail(db, env)


@router.delete("/environments/{environment_id}/packages", response_model=EnvironmentDetailOut)
def drop_package(name: str = Query(max_length=120), env: PythonEnvironment = Depends(_env), member: WorkspaceMember = Depends(_python), db: Session = Depends(get_db)):
    row = db.scalar(select(PythonPackage).where(PythonPackage.environment_id == env.id, PythonPackage.name == canonicalize_name(name)))
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That package isn't in this environment.")
    db.delete(row)
    record_action(db, member, "hub.package_remove", "python_environment", env.id, {"package": row.name})
    db.commit()
    return _detail(db, env)


@router.get("/environments/{environment_id}/updates", response_model=dict[str, str])
def updates(env: PythonEnvironment = Depends(_env), db: Session = Depends(get_db)):
    """The packages with a newer version that installs here, and that version."""
    have, python = {p.name: p.version for p in envs.packages(db, env)}, env.python_version
    db.commit()

    def newest(name: str) -> str | None:
        try:
            return pypi.newest(name, python)
        except pypi.PyPIError:
            return None

    with ThreadPoolExecutor(6) as pool:
        found = dict(zip(have, pool.map(newest, have)))
    return {n: v for n, v in found.items() if v and pypi.Version(v) > pypi.Version(have[n])}


@router.post("/environments/{environment_id}/import", response_model=EnvironmentDetailOut)
def import_file(body: FileIn, env: PythonEnvironment = Depends(_env), member: WorkspaceMember = Depends(_python), db: Session = Depends(get_db)):
    """Add every package a requirements.txt or pyproject.toml lists, or none of them."""
    try:
        n = envs.import_file(db, member, env, body.filename, body.text)
    except ALLOWED as e:
        db.rollback()
        raise _fail(e) from None
    record_action(db, member, "hub.package_import", "python_environment", env.id, {"packages": n})
    db.commit()
    return _detail(db, env)


@router.get("/environments/{environment_id}/export", response_class=PlainTextResponse)
def export(format: Literal["requirements", "pyproject", "lock"] = "requirements", env: PythonEnvironment = Depends(_env), db: Session = Depends(get_db)):
    rows = envs.packages(db, env)
    if format == "pyproject":
        return envs.pyproject_toml(env, rows)
    if format == "lock":
        active = db.get(PythonBuild, env.active_build_id) if env.active_build_id else None
        if active is None or not active.lock:
            raise HTTPException(status.HTTP_409_CONFLICT, "Install this environment first. The full list is only known then.")
        return envs.requirements_txt(rows, active.lock)
    return envs.requirements_txt(rows)


@router.post("/environments/{environment_id}/builds", response_model=EnvironmentDetailOut, status_code=status.HTTP_202_ACCEPTED)
def build(background: BackgroundTasks, env: PythonEnvironment = Depends(_env), member: WorkspaceMember = Depends(_python), db: Session = Depends(get_db)):
    """Install the chosen packages and everything they need, in the package runner."""
    try:
        b = envs.start_build(db, member, env)
        record_action(db, member, "hub.environment_build", "python_environment", env.id, {"build": b.number})
        db.commit()
    except envs.PackageError as e:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from None
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "This environment is already being installed.") from None
    jobs.dispatch(db, jobs.Due(jobs.HUB_PYTHON, b.id, datetime.now(timezone.utc).replace(microsecond=0)), background)
    return _detail(db, env)


@router.post("/environments/{environment_id}/builds/{build_id}/activate", response_model=EnvironmentDetailOut)
def activate(build_id: str, env: PythonEnvironment = Depends(_env), member: WorkspaceMember = Depends(_python), db: Session = Depends(get_db)):
    """Go back to an earlier build."""
    b = db.get(PythonBuild, build_id)
    if b is None or b.environment_id != env.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Build not found")
    try:
        envs.activate(db, member, env, b)
    except envs.PackageError as e:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from None
    record_action(db, member, "hub.environment_rollback", "python_environment", env.id, {"build": b.number})
    db.commit()
    return _detail(db, env)
