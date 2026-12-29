"""Notebooks (ML Studio): list, create or import, read, save, versions, and the data a notebook loads.

Anyone in the workspace may read a notebook; `ml.write` creates, edits and runs them. Outputs can hold data, so they are
sent only to people who may see at least what the person who saved them could (app/governance.py `covers`).
"""

from __future__ import annotations

import os
import tempfile
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, defer
from starlette.background import BackgroundTask

from app import notebooks as books
from app.audit import record_action
from app.auth_tables import user_table
from app.config import get_settings
from app.db import get_db
from app.governance import access_for, connect_as, covers, member_access, role_of
from app.models import Notebook, NotebookVersion, WorkspaceMember
from app.permissions import Perm, require
from app.query import QueryError
from app.routers.datasets import owned_dataset
from app.routers.sql_lab import check_project
from app.schemas import UtcDatetime
from app.security import current_membership

router = APIRouter(tags=["notebooks"])

VERSION_EVERY = timedelta(minutes=10)  # autosaves keep an earlier version at most this often
KEEP_VERSIONS = 50


class NotebookIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=200)
    project_id: str | None = None
    content: dict | None = None  # an imported file; a new notebook when left out


class NotebookPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=200)
    project_id: str | None = None


class SaveIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int  # the one these edits started from
    content: dict
    keep_version: bool = False  # the person pressed Save


class NotebookRow(BaseModel):
    id: str
    name: str
    project_id: str | None
    kernel: str
    revision: int
    created_at: UtcDatetime
    updated_at: UtcDatetime
    updated_by: str | None  # a name


class NotebookOut(NotebookRow):
    content: dict
    outputs_hidden: bool  # it has saved outputs this person may not see


class SavedOut(BaseModel):
    revision: int
    updated_at: UtcDatetime


class VersionRow(BaseModel):
    version: int
    created_at: UtcDatetime
    created_by: str | None


class VersionOut(VersionRow):
    content: dict


def _names(db: Session, ids: set[str | None]) -> dict[str, str]:
    rows = db.execute(select(user_table.c.id, user_table.c.name).where(user_table.c.id.in_([i for i in ids if i]))).all()
    return {r.id: r.name for r in rows}


def _get(db: Session, member: WorkspaceMember, notebook_id: str) -> Notebook:
    require(member, Perm.NOTEBOOKS_VIEW)
    n = db.get(Notebook, notebook_id)
    if n is None or n.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Notebook not found")
    return n


def _write(member: WorkspaceMember) -> None:
    require(member, Perm.ML_WRITE, "Your role can read notebooks but not change or run them.")


def _row(n: Notebook, names: dict[str, str]) -> dict:
    return {
        "id": n.id, "name": n.name, "project_id": n.project_id, "kernel": n.kernel, "revision": n.revision,
        "created_at": n.created_at, "updated_at": n.updated_at, "updated_by": names.get(n.updated_by or ""),
    }


def _may_see_outputs(db: Session, member: WorkspaceMember, n: Notebook) -> bool:
    return covers(access_for(db, n.workspace_id, n.outputs_role), member_access(db, member))


def _out(db: Session, member: WorkspaceMember, n: Notebook) -> dict:
    visible = _may_see_outputs(db, member, n)
    return {
        **_row(n, _names(db, {n.updated_by})),
        "content": n.content if visible else books.without_outputs(n.content),
        "outputs_hidden": not visible and books.has_outputs(n.content),
    }


def _checked(content: object) -> tuple[dict, int]:
    try:
        return books.normalize(content)
    except books.NotebookError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e


def _room(db: Session, member: WorkspaceMember, size: int, replacing: str | None = None) -> None:
    limit = get_settings().max_workspace_notebook_bytes
    used = db.scalar(select(func.coalesce(func.sum(Notebook.size), 0)).where(
        Notebook.workspace_id == member.workspace_id, Notebook.id != (replacing or "")))
    if used + size > limit:
        raise HTTPException(status.HTTP_409_CONFLICT, f"This workspace's notebooks have reached {limit // (1024 * 1024)} MB. Clear large outputs or delete one first.")


def _keep_version(db: Session, member: WorkspaceMember, n: Notebook, content: dict, *, always: bool) -> None:
    """Keep `content`'s code and text as a version, unless nothing changed or an autosave kept one lately."""
    last = db.scalar(select(NotebookVersion).where(NotebookVersion.notebook_id == n.id).order_by(NotebookVersion.version.desc()).limit(1))
    plain = books.without_outputs(content)
    if last is not None:
        made = last.created_at if last.created_at.tzinfo else last.created_at.replace(tzinfo=timezone.utc)
        if last.content == plain or (not always and datetime.now(timezone.utc) - made < VERSION_EVERY):
            return
    number = last.version + 1 if last is not None else 1
    db.add(NotebookVersion(workspace_id=n.workspace_id, notebook_id=n.id, version=number, content=plain, created_by=member.user_id))
    for old in db.scalars(select(NotebookVersion).where(NotebookVersion.notebook_id == n.id, NotebookVersion.version <= number - KEEP_VERSIONS)):
        db.delete(old)


def _save(db: Session, member: WorkspaceMember, n: Notebook, content: dict, size: int, revision: int, *, always: bool) -> Notebook:
    """Replace the content if nobody saved since `revision`; otherwise 409 and nothing changes."""
    _room(db, member, size, replacing=n.id)
    # Checked and changed in one statement, so two saves at the same moment can't both win.
    done = db.execute(
        update(Notebook).where(Notebook.id == n.id, Notebook.revision == revision)
        .values(content=content, size=size, revision=revision + 1, outputs_role=role_of(member), updated_by=member.user_id, updated_at=datetime.now(timezone.utc))
        .execution_options(synchronize_session=False)
    )
    if done.rowcount != 1:
        db.rollback()
        db.refresh(n)
        who = _names(db, {n.updated_by}).get(n.updated_by or "") or "Someone"
        raise HTTPException(status.HTTP_409_CONFLICT, {
            "code": "notebook_conflict", "message": f"{who} saved this notebook after you opened it.", "revision": n.revision,
        })
    _keep_version(db, member, n, content, always=always)
    db.commit()
    db.refresh(n)
    return n


@router.get("/notebooks", response_model=list[NotebookRow])
def list_notebooks(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require(member, Perm.NOTEBOOKS_VIEW)
    rows = db.scalars(
        select(Notebook).options(defer(Notebook.content)).where(Notebook.workspace_id == member.workspace_id).order_by(Notebook.updated_at.desc())
    ).all()
    names = _names(db, {n.updated_by for n in rows})
    return [_row(n, names) for n in rows]


@router.post("/notebooks", response_model=NotebookOut, status_code=status.HTTP_201_CREATED)
def create_notebook(body: NotebookIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _write(member)
    content, size = _checked(body.content if body.content is not None else books.blank())
    _room(db, member, size)
    n = Notebook(
        workspace_id=member.workspace_id, project_id=check_project(db, member, body.project_id), name=body.name.strip() or "Untitled",
        content=content, size=size, outputs_role=role_of(member), created_by=member.user_id, updated_by=member.user_id,
    )
    db.add(n)
    db.flush()
    _keep_version(db, member, n, content, always=True)
    record_action(db, member, "notebook.import" if body.content is not None else "notebook.create", "notebook", n.id, {"name": n.name})
    db.commit()
    return _out(db, member, n)


@router.get("/notebooks/{notebook_id}", response_model=NotebookOut)
def get_notebook(notebook_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    return _out(db, member, _get(db, member, notebook_id))


@router.put("/notebooks/{notebook_id}", response_model=SavedOut)
def save_notebook(notebook_id: str, body: SaveIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    n = _get(db, member, notebook_id)
    _write(member)
    content, size = _checked(body.content)
    return _save(db, member, n, content, size, body.revision, always=body.keep_version)


@router.patch("/notebooks/{notebook_id}", response_model=NotebookRow)
def rename_notebook(notebook_id: str, body: NotebookPatch, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    n = _get(db, member, notebook_id)
    _write(member)
    if body.name is not None:
        n.name = body.name.strip() or n.name
    if "project_id" in body.model_fields_set:
        n.project_id = check_project(db, member, body.project_id)
    db.commit()
    return _row(n, _names(db, {n.updated_by}))


@router.post("/notebooks/{notebook_id}/duplicate", response_model=NotebookRow, status_code=status.HTTP_201_CREATED)
def duplicate_notebook(notebook_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    src = _get(db, member, notebook_id)
    _write(member)
    content, size = _checked(src.content if _may_see_outputs(db, member, src) else books.without_outputs(src.content))
    _room(db, member, size)
    n = Notebook(
        workspace_id=src.workspace_id, project_id=src.project_id, name=f"{src.name[:190]} (copy)", kernel=src.kernel, content=content, size=size,
        outputs_role=src.outputs_role, created_by=member.user_id, updated_by=member.user_id,
    )
    db.add(n)
    db.flush()
    _keep_version(db, member, n, content, always=True)
    record_action(db, member, "notebook.create", "notebook", n.id, {"name": n.name, "copy_of": src.id})
    db.commit()
    return _row(n, _names(db, {n.updated_by}))


@router.delete("/notebooks/{notebook_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_notebook(notebook_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    n = _get(db, member, notebook_id)
    _write(member)
    record_action(db, member, "notebook.delete", "notebook", n.id, {"name": n.name})
    for v in db.scalars(select(NotebookVersion).where(NotebookVersion.notebook_id == n.id)):
        db.delete(v)
    db.flush()
    db.delete(n)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- versions ----------


def _version(db: Session, n: Notebook, version: int) -> NotebookVersion:
    v = db.scalar(select(NotebookVersion).where(NotebookVersion.notebook_id == n.id, NotebookVersion.version == version))
    if v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That version is no longer kept")
    return v


@router.get("/notebooks/{notebook_id}/versions", response_model=list[VersionRow])
def list_versions(notebook_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    n = _get(db, member, notebook_id)
    rows = db.scalars(
        select(NotebookVersion).options(defer(NotebookVersion.content)).where(NotebookVersion.notebook_id == n.id).order_by(NotebookVersion.version.desc())
    ).all()
    names = _names(db, {v.created_by for v in rows})
    return [{"version": v.version, "created_at": v.created_at, "created_by": names.get(v.created_by or "")} for v in rows]


@router.get("/notebooks/{notebook_id}/versions/{number}", response_model=VersionOut)
def get_version(notebook_id: str, number: int, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    v = _version(db, _get(db, member, notebook_id), number)
    return {"version": v.version, "created_at": v.created_at, "created_by": _names(db, {v.created_by}).get(v.created_by or ""), "content": v.content}


class RestoreIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int


@router.post("/notebooks/{notebook_id}/versions/{number}/restore", response_model=NotebookOut)
def restore_version(notebook_id: str, number: int, body: RestoreIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Go back to a version. What was there is kept as a version first, so this can be undone."""
    n = _get(db, member, notebook_id)
    _write(member)
    content, size = _checked(_version(db, n, number).content)
    _keep_version(db, member, n, n.content, always=True)
    db.flush()
    n = _save(db, member, n, content, size, body.revision, always=True)
    return _out(db, member, n)


# ---------- data ----------


@router.get("/notebooks/data/{dataset_id}")
def notebook_data(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """A dataset for `await vyuham.load(...)`: the rows and columns this person may see, masking applied, up to a cap."""
    ds = owned_dataset(db, member, dataset_id)
    _write(member)
    fd, path = tempfile.mkstemp(suffix=".csv.gz")
    os.close(fd)
    con = None
    try:
        con = connect_as(db, member, [ds])
        rows = books.write_dataset(con, ds.id, ds.name, path)
    except QueryError as e:
        os.remove(path)
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    except Exception:
        os.remove(path)
        raise
    finally:
        if con is not None:
            con.close()
    record_action(db, member, "notebook.load_dataset", "dataset", ds.id, {"rows": rows})
    db.commit()
    return FileResponse(path, media_type="application/octet-stream", headers={"Cache-Control": "no-store"}, background=BackgroundTask(os.remove, path))
