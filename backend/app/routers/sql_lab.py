"""SQL Lab: read-only SQL over the workspace's datasets, plus saved queries (analysts, admins and owners)."""

import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.governance import column_method, member_access
from app.governance import connect_as
from app.audit import log_query, record_action
from app.db import get_db, release_connection
from app.models import Automation, Dataset, Project, SavedQuery, SavedQueryComment, SavedQueryStar, SqlHistory, WorkspaceMember
from app.product_analytics import track
from app.engines import router as engines
from app.query import MAX_ROWS, QUERY_SLOTS, QUERY_WAIT_SECONDS, QueryError, connect, explain_sql, run_sql, stream_rows, table_names, validate_select
from app.routers.datasets import CAN_UPLOAD
from app.schemas import ColumnOut, SqlParam, UtcDatetime
from app.sharing import ensure_visible, set_visibility, touched, visible_clause
from app.security import AuthUser, current_membership, current_user
from app.sql_params import bind

router = APIRouter(prefix="/sql", tags=["sql"])


def _editor(member: WorkspaceMember) -> None:
    if member.role not in CAN_UPLOAD:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "SQL Lab is for data engineers, admins and owners.")


def _datasets(db: Session, member: WorkspaceMember) -> list[Dataset]:
    from app.governance import visible_datasets

    rows = list(db.scalars(select(Dataset).where(Dataset.workspace_id == member.workspace_id).order_by(Dataset.created_at)))
    return visible_datasets(db, member, rows)


class TableOut(BaseModel):
    table: str
    dataset_id: str
    dataset_name: str
    row_count: int
    columns: list[ColumnOut]


class RunIn(BaseModel):
    sql: str = Field(min_length=1, max_length=10_000)
    params: list[SqlParam] = Field(default_factory=list, max_length=20)
    # Set by the browser so the run can be cancelled with POST /sql/cancel/{run_id}.
    run_id: str | None = Field(default=None, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    saved_id: str | None = Field(default=None, max_length=32)
    # The next page of a large result: the query is re-run as SELECT * FROM (query) LIMIT n OFFSET offset.
    # Without an ORDER BY the rows on each page aren't guaranteed to follow on; the UI says so.
    offset: int = Field(default=0, ge=0, le=10_000_000)


class RunOut(BaseModel):
    columns: list[str]
    rows: list[dict]
    row_count: int
    truncated: bool
    elapsed_ms: int
    offset: int = 0
    # Which engine answered; fallback_from is set when it took over after the first engine failed.
    engine: str | None = None
    fallback_from: str | None = None


class ExplainOut(BaseModel):
    plan: str
    tree: list[dict] | None = None  # the same plan as a tree, for drawing


class JoinHintOut(BaseModel):
    left_table: str
    left_column: str
    right_table: str
    right_column: str
    overlap: float
    normalized: bool
    cardinality: str
    sql: str


class SavedIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    sql: str = Field(min_length=1, max_length=10_000)
    params: list[SqlParam] = Field(default_factory=list, max_length=20)
    # Builder mode's state (see features/sql-lab/builder); the SQL is what runs.
    builder_state: dict[str, Any] | None = None
    project_id: str | None = Field(default=None, max_length=32)
    folder: str | None = Field(default=None, max_length=200)
    visibility: Literal["workspace", "private"] | None = None
    tags: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("tags")
    @classmethod
    def _tags(cls, v: list[str]) -> list[str]:
        out = []
        for t in v:
            t = " ".join(t.strip().lower().split())[:40]
            if t and t not in out:
                out.append(t)
        return out

    @field_validator("builder_state")
    @classmethod
    def _small(cls, v: dict | None) -> dict | None:
        import json

        if v is not None and len(json.dumps(v)) > 20_000:
            raise ValueError("The builder state is too large.")
        return v


class SavedOut(BaseModel):
    model_config = {"from_attributes": True}
    id: str
    name: str
    sql: str
    params: list[SqlParam]
    builder_state: dict[str, Any] | None = None
    project_id: str | None = None
    folder: str | None = None
    # "Daily at 09:00 (UTC)" when the query is scheduled; None otherwise.
    schedule: str | None = None
    visibility: str = "workspace"
    tags: list[str] = []
    starred: bool = False

    @field_validator("tags", mode="before")
    @classmethod
    def _no_tags(cls, v):
        return v or []  # bookmarked by the person asking
    comment_count: int = 0
    created_by: str | None = None
    updated_by: str | None = None
    created_at: UtcDatetime
    updated_at: UtcDatetime


WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


class ScheduleIn(BaseModel):
    schedule: Literal["daily", "weekly", "monthly"] = "daily"
    hour: int = Field(default=9, ge=0, le=23)
    weekday: int = Field(default=0, ge=0, le=6)
    timezone: str = Field(default="UTC", max_length=64)
    format: Literal["csv", "xlsx"] = "csv"
    only_if_rows: bool = False
    inapp: bool = True
    emails: list[str] = Field(default_factory=list, max_length=20)
    enabled: bool = True

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v: str) -> str:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Unknown time zone") from None
        return v


class ScheduleOut(BaseModel):
    id: str
    schedule: str
    hour: int
    weekday: int
    timezone: str
    format: str
    only_if_rows: bool
    inapp: bool
    emails: list[str]
    enabled: bool
    label: str
    next_run_at: UtcDatetime | None
    last_run_at: UtcDatetime | None
    last_status: str | None


def schedule_label(a: Automation) -> str:
    at = f"{a.hour:02d}:00"
    when = {"daily": f"Daily at {at}", "weekly": f"{WEEKDAYS[a.weekday]}s at {at}", "monthly": f"Monthly, 1st at {at}"}[a.schedule]
    return f"{when} ({a.timezone})" + ("" if a.enabled else " · paused")


def next_run(a: Automation, now: datetime) -> datetime | None:
    """The first scheduled time after `now` (the scheduler picks it up within a minute)."""
    from app.alerts import last_occurrence

    if not a.enabled:
        return None
    current = last_occurrence(a, now)
    probe = now
    for _ in range(24 * 32):  # step an hour at a time, up to a month ahead
        probe += timedelta(hours=1)
        occ = last_occurrence(a, probe)
        if occ > current:
            return occ
    return None


def _schedule_out(a: Automation) -> ScheduleOut:
    opts, ch = a.options or {}, a.channels or {}
    return ScheduleOut(
        id=a.id, schedule=a.schedule, hour=a.hour, weekday=a.weekday, timezone=a.timezone,
        format=opts.get("format", "csv"), only_if_rows=bool(opts.get("only_if_rows")),
        inapp=bool(ch.get("inapp", True)), emails=list(ch.get("emails") or []), enabled=a.enabled,
        label=schedule_label(a), next_run_at=next_run(a, datetime.now(timezone.utc)),
        last_run_at=a.last_run_at, last_status=a.last_status,
    )


@router.get("/schema", response_model=list[TableOut])
def schema(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    datasets = _datasets(db, member)
    names = table_names(datasets)
    from app.governance import member_access
    from app.routers.datasets import governed_out

    access = member_access(db, member)
    return [
        TableOut(table=names[d.id], dataset_id=d.id, dataset_name=d.name, row_count=d.row_count, columns=governed_out(d, access).columns)
        for d in datasets
    ]


@router.get("/schema/joins", response_model=list[JoinHintOut])
def schema_joins(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Columns in different datasets that look like the same thing, with how many values overlap."""
    from app.joins import find_joins

    _editor(member)
    datasets = _datasets(db, member)
    access = member_access(db, member)
    hints = find_joins(member.workspace_id, datasets)
    if access:  # a hint's overlap is measured on real values, so none about restricted columns
        names = table_names(datasets)
        restricted = {(names[d.id], c["name"]) for d in datasets for c in d.columns if column_method(access, d.id, c["name"])}
        hints = [h for h in hints if (h.left_table, h.left_column) not in restricted and (h.right_table, h.right_column) not in restricted]
    return [h.as_dict() for h in hints]


# Running SQL Workbench queries by run id, so "Cancel" can interrupt one. Per API process: with several
# processes a cancel can land on another one, and the query then stops at its timeout instead.
_RUNNING: dict[str, tuple[str, object]] = {}
_RUNNING_LOCK = threading.Lock()



def _scope(sql: str, params) -> str | None:
    """The SQL to pick datasets by (placeholders bound); None means every dataset."""
    try:
        return bind(sql, params)[0]
    except Exception:  # a bad parameter is reported by the run itself
        return None


@router.post("/run", response_model=RunOut)
def run(body: RunIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    datasets = _datasets(db, member)
    con = connect_as(db, member, datasets, sql=_scope(body.sql, body.params))
    release_connection(db)  # no database work while DuckDB runs: give the connection back meanwhile
    key = f"{member.user_id}:{body.run_id}" if body.run_id else None
    if key:
        with _RUNNING_LOCK:
            _RUNNING[key] = (member.workspace_id, con)
    started = time.perf_counter()
    ref = {"ref_kind": "saved_query", "ref_id": body.saved_id} if body.saved_id else {}
    try:
        sql, params = bind(body.sql, body.params)
        if body.offset:
            validate_select(sql)
            sql = f"SELECT * FROM ({sql}) AS vyuham_page LIMIT {MAX_ROWS} OFFSET {int(body.offset)}"  # nosec B608 - validated SELECT, integer offset
        rows = run_sql(con, sql, params)
        answered = engines.peek() or (None, None)
    except QueryError as e:
        cancelled = key is not None and key in _CANCELLED
        log_query(db, member.workspace_id, member.user_id, "sql", started, "error", sql=body.sql, datasets=datasets, **ref)
        _history(db, member, body, "cancelled" if cancelled else "error", None, started, str(e))
        if cancelled:
            raise HTTPException(status.HTTP_409_CONFLICT, "Query cancelled.") from e
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        if key:
            with _RUNNING_LOCK:
                _RUNNING.pop(key, None)
                _CANCELLED.discard(key)
        con.close()
    log_query(db, member.workspace_id, member.user_id, "sql", started, rows=len(rows), sql=body.sql, datasets=datasets, **ref)
    if not body.offset:  # one history entry per query, not per page
        _history(db, member, body, "ok", len(rows), started, None)
    columns = list(rows[0].keys()) if rows else []
    track("sql_query_run", {"row_count": len(rows), "duration_ms": int((time.perf_counter() - started) * 1000), "is_saved_query": bool(body.saved_id), "has_params": bool(body.params)})
    return RunOut(columns=columns, rows=rows, row_count=len(rows), truncated=len(rows) >= MAX_ROWS,
                  elapsed_ms=int((time.perf_counter() - started) * 1000), offset=body.offset,
                  engine=answered[0], fallback_from=answered[1])


def _history(db: Session, member: WorkspaceMember, body: RunIn, status_: str, rows: int | None, started: float, error: str | None) -> None:
    """The person's own query history, with text (never shared). Recording it must never break the run."""
    import logging

    try:
        db.add(SqlHistory(workspace_id=member.workspace_id, user_id=member.user_id, sql=body.sql,
                          params=[p.model_dump() for p in body.params] or None, status=status_, rows=rows,
                          duration_ms=int((time.perf_counter() - started) * 1000), error=(error or "")[:500] or None, saved_id=body.saved_id))
        db.commit()
    except Exception:
        db.rollback()
        logging.getLogger("app.sql_lab").warning("couldn't record SQL history", exc_info=True)


_CANCELLED: set[str] = set()


@router.post("/cancel/{run_id}", status_code=status.HTTP_202_ACCEPTED)
def cancel(run_id: str, member: WorkspaceMember = Depends(current_membership)):
    """Stop a running query this person started. 404 when no such query is running (finished, or not theirs)."""
    key = f"{member.user_id}:{run_id}"
    with _RUNNING_LOCK:
        entry = _RUNNING.get(key)
        if entry is None or entry[0] != member.workspace_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "That query isn't running.")
        _CANCELLED.add(key)
        entry[1].interrupt()  # type: ignore[attr-defined]
    return {"cancelled": True}


class ExportIn(RunIn):
    format: Literal["csv", "xlsx"] = "csv"


@router.post("/export")
def export(body: ExportIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Run the query and return all its rows as CSV or Excel. Recorded in the audit log (who exported what, and when)."""
    from app.config import get_settings
    from app.reports import tabular

    _editor(member)
    datasets = _datasets(db, member)
    cap = get_settings().report_max_rows
    if body.format == "xlsx":
        cap = min(cap, tabular.XLSX_MAX_ROWS)
    started = time.perf_counter()
    con = connect_as(db, member, datasets, sql=_scope(body.sql, body.params))
    # An export can run for two minutes: don't hold a database connection idle in a transaction meanwhile.
    release_connection(db)
    try:
        sql, params = bind(body.sql, body.params)
        validate_select(sql)
        if not QUERY_SLOTS.acquire(timeout=QUERY_WAIT_SECONDS):
            raise QueryError("Vyuham is busy right now. Try again in a moment.")
        try:
            columns, batches = stream_rows(con, sql, params, max_rows=cap)
            path, count = tabular.export_file(body.format, columns, batches)
        finally:
            QUERY_SLOTS.release()
    except QueryError as e:
        log_query(db, member.workspace_id, member.user_id, "sql", started, "error", sql=body.sql, datasets=datasets)
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        con.close()
    from app.materialize import referenced

    read = referenced(bind(body.sql, body.params)[0], datasets)
    try:
        log_query(db, member.workspace_id, member.user_id, "sql", started, rows=count, sql=body.sql, datasets=datasets)
        record_action(db, member, "data.export", "query", body.saved_id, {"rows": count, "format": body.format, "datasets": [d.id for d in read]})
        db.commit()
    except BaseException:
        tabular.remove_export(path)
        raise
    media = ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" if body.format == "xlsx" else "text/csv; charset=utf-8")
    # Sent from disk in chunks, then deleted (also when the download is cut off).
    return FileResponse(path, media_type=media, filename=f"query.{body.format}", background=BackgroundTask(tabular.remove_export, path))


# ---------- projects ----------


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class ProjectOut(BaseModel):
    model_config = {"from_attributes": True}
    id: str
    name: str
    description: str | None
    created_at: UtcDatetime


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    return db.scalars(select(Project).where(Project.workspace_id == member.workspace_id).order_by(Project.name)).all()


@router.post("/projects", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    p = Project(workspace_id=member.workspace_id, name=body.name.strip(), description=body.description, created_by=member.user_id)
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


@router.delete("/projects/{pid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(pid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Queries, pipelines and dynamic tables in it stay, unassigned."""
    _editor(member)
    p = db.get(Project, pid)
    if p is None or p.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    for model in (SavedQuery,):
        for q in db.scalars(select(model).where(model.project_id == pid)).all():
            q.project_id = None
    db.delete(p)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def check_project(db: Session, member: WorkspaceMember, pid: str | None) -> str | None:
    if pid is None:
        return None
    p = db.get(Project, pid)
    if p is None or p.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That project doesn't exist.")
    return pid


@router.post("/explain", response_model=ExplainOut)
def explain(body: RunIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """DuckDB's query plan, without running the query."""
    _editor(member)
    con = connect_as(db, member, _datasets(db, member), sql=_scope(body.sql, body.params))
    try:
        from app.sql_advisor import plan_tree

        sql, params = bind(body.sql, body.params)
        return ExplainOut(plan=explain_sql(con, sql, params), tree=plan_tree(con, sql, params))
    except QueryError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        con.close()


def _schedules(db: Session, workspace_id: str) -> dict[str, Automation]:
    rows = db.scalars(select(Automation).where(Automation.workspace_id == workspace_id, Automation.kind == "saved_query")).all()
    return {a.saved_query_id: a for a in rows if a.saved_query_id}


def _saved_out(q: SavedQuery, schedule: Automation | None, starred: bool = False, comments: int = 0) -> SavedOut:
    out = SavedOut.model_validate(q)
    return out.model_copy(update={"schedule": schedule_label(schedule) if schedule else None, "tags": q.tags or [],
                                  "starred": starred, "comment_count": comments})


def _meta(db: Session, member: WorkspaceMember) -> tuple[set[str], dict[str, int]]:
    """The asker's bookmarks and comment counts per query."""
    from sqlalchemy import func

    stars = set(db.scalars(select(SavedQueryStar.query_id).where(SavedQueryStar.user_id == member.user_id, SavedQueryStar.workspace_id == member.workspace_id)))
    counts = dict(db.execute(select(SavedQueryComment.query_id, func.count()).where(SavedQueryComment.workspace_id == member.workspace_id)
                             .group_by(SavedQueryComment.query_id)).all())
    return stars, counts


@router.get("/saved", response_model=list[SavedOut])
def list_saved(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    schedules = _schedules(db, member.workspace_id)
    queries = db.scalars(
        select(SavedQuery).where(SavedQuery.workspace_id == member.workspace_id, visible_clause(SavedQuery, member))
        .order_by(SavedQuery.updated_at.desc())
    ).all()
    stars, counts = _meta(db, member)
    return [_saved_out(q, schedules.get(q.id), q.id in stars, counts.get(q.id, 0)) for q in queries]


@router.post("/saved", response_model=SavedOut, status_code=status.HTTP_201_CREATED)
def save(body: SavedIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    q = SavedQuery(
        workspace_id=member.workspace_id, name=body.name.strip(), sql=body.sql, params=_params(body),
        builder_state=body.builder_state, created_by=member.user_id, updated_by=member.user_id,
        visibility=body.visibility or "workspace", tags=body.tags or None,
        project_id=check_project(db, member, body.project_id), folder=_folder(body.folder),
    )
    db.add(q)
    db.flush()
    record_action(db, member, "query.create", "saved_query", q.id, {"name": q.name, "visibility": q.visibility})
    db.commit()
    db.refresh(q)
    return _saved_out(q, None)


def _folder(folder: str | None) -> str | None:
    """Normalise "Finance / Monthly/" to "Finance/Monthly"; empty means no folder."""
    if not folder:
        return None
    parts = [p.strip() for p in folder.replace("\\", "/").split("/") if p.strip()]
    return "/".join(parts)[:200] or None


def _params(body: SavedIn) -> list[dict]:
    """Keep values only for placeholders the SQL still uses."""
    from app.sql_params import param_names

    used = set(param_names(body.sql))
    return [p.model_dump() for p in body.params if p.name in used]


def _saved(db: Session, member: WorkspaceMember, qid: str) -> SavedQuery:
    q = db.get(SavedQuery, qid)
    if q is None or q.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Query not found")
    ensure_visible(q, member, "Query not found")
    return q


@router.put("/saved/{qid}", response_model=SavedOut)
def update_saved(qid: str, body: SavedIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    q = _saved(db, member, qid)
    sql_changed = (body.sql, _params(body)) != (q.sql, q.params)
    if sql_changed:
        schedule = _schedules(db, member.workspace_id).get(q.id)
        if schedule is not None:
            schedule.created_by = member.user_id  # never run someone's new SQL with the scheduler's wider access
    q.name, q.sql, q.params, q.builder_state = body.name.strip(), body.sql, _params(body), body.builder_state
    q.project_id, q.folder = check_project(db, member, body.project_id), _folder(body.folder)
    q.tags = body.tags or None
    set_visibility(q, member, body.visibility)
    touched(q, member)
    record_action(db, member, "query.update", "saved_query", q.id, {"name": q.name, "visibility": q.visibility, "sql_changed": sql_changed})
    db.commit()
    db.refresh(q)
    stars, counts = _meta(db, member)
    return _saved_out(q, _schedules(db, member.workspace_id).get(q.id), q.id in stars, counts.get(q.id, 0))


@router.put("/saved/{qid}/star", status_code=status.HTTP_204_NO_CONTENT)
def star(qid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Bookmark a saved query (your own list)."""
    _editor(member)
    q = _saved(db, member, qid)
    exists = db.scalar(select(SavedQueryStar.id).where(SavedQueryStar.query_id == q.id, SavedQueryStar.user_id == member.user_id))
    if exists is None:
        db.add(SavedQueryStar(workspace_id=member.workspace_id, query_id=q.id, user_id=member.user_id))
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/saved/{qid}/star", status_code=status.HTTP_204_NO_CONTENT)
def unstar(qid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    from sqlalchemy import delete

    _editor(member)
    q = _saved(db, member, qid)
    db.execute(delete(SavedQueryStar).where(SavedQueryStar.query_id == q.id, SavedQueryStar.user_id == member.user_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=4000)


class CommentOut(BaseModel):
    model_config = {"from_attributes": True}
    id: str
    user_id: str | None
    author: str | None = None
    body: str
    created_at: UtcDatetime


@router.get("/saved/{qid}/comments", response_model=list[CommentOut])
def list_comments(qid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    from app.auth_tables import user_table

    _editor(member)
    q = _saved(db, member, qid)
    rows = db.scalars(select(SavedQueryComment).where(SavedQueryComment.query_id == q.id).order_by(SavedQueryComment.created_at)).all()
    ids = {r.user_id for r in rows if r.user_id}
    names = dict(db.execute(select(user_table.c.id, user_table.c.name).where(user_table.c.id.in_(ids))).all()) if ids else {}
    return [CommentOut.model_validate(r).model_copy(update={"author": names.get(r.user_id)}) for r in rows]


@router.post("/saved/{qid}/comments", response_model=CommentOut, status_code=status.HTTP_201_CREATED)
def add_comment(qid: str, body: CommentIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    q = _saved(db, member, qid)
    c = SavedQueryComment(workspace_id=member.workspace_id, query_id=q.id, user_id=member.user_id, body=body.body.strip())
    db.add(c)
    db.commit()
    db.refresh(c)
    return CommentOut.model_validate(c)


@router.delete("/saved/{qid}/comments/{cid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_comment(qid: str, cid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    q = _saved(db, member, qid)
    c = db.get(SavedQueryComment, cid)
    if c is None or c.query_id != q.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Comment not found")
    if c.user_id != member.user_id and member.role not in ("owner", "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only its author (or an owner or admin) can delete a comment.")
    db.delete(c)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- history ----------


class HistoryOut(BaseModel):
    model_config = {"from_attributes": True}
    id: str
    sql: str
    params: list | None = None
    status: str
    rows: int | None = None
    duration_ms: int | None = None
    error: str | None = None
    saved_id: str | None = None
    created_at: UtcDatetime


@router.get("/history", response_model=list[HistoryOut])
def history(q: str = "", status_: str | None = None, limit: int = 100, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Your own SQL Workbench runs, newest first; `q` searches the SQL text."""
    _editor(member)
    stmt = select(SqlHistory).where(SqlHistory.workspace_id == member.workspace_id, SqlHistory.user_id == member.user_id)
    if q.strip():
        stmt = stmt.where(SqlHistory.sql.ilike(f"%{q.strip()[:200]}%"))
    if status_ in ("ok", "error", "cancelled"):
        stmt = stmt.where(SqlHistory.status == status_)
    return db.scalars(stmt.order_by(SqlHistory.created_at.desc()).limit(max(1, min(limit, 500)))).all()


@router.delete("/history", status_code=status.HTTP_204_NO_CONTENT)
def clear_history(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Delete your own history."""
    from sqlalchemy import delete

    _editor(member)
    db.execute(delete(SqlHistory).where(SqlHistory.workspace_id == member.workspace_id, SqlHistory.user_id == member.user_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- performance advisor ----------


@router.post("/advise")
def advise(body: RunIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Findings for a query: what to change, why, and the rewrite where it's mechanical. Doesn't run the query."""
    from app import sql_advisor

    _editor(member)
    datasets = _datasets(db, member)
    con = connect_as(db, member, datasets, sql=_scope(body.sql, body.params))
    try:
        sql, params = bind(body.sql, body.params)
        return sql_advisor.analyze(sql, con, params, sql_advisor.table_stats(datasets), sql_advisor.history_for(db, member.workspace_id, body.sql))
    except QueryError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        con.close()


class CompareIn(BaseModel):
    original: str = Field(min_length=1, max_length=10_000)
    improved: str = Field(min_length=1, max_length=10_000)
    params: list[SqlParam] = Field(default_factory=list, max_length=20)


@router.post("/advise/compare")
def compare(body: CompareIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Run the original and the rewrite on the current data and report measured times, and whether the rows match."""
    from app import sql_advisor

    _editor(member)
    datasets = _datasets(db, member)
    con = connect_as(db, member, datasets)
    try:
        a, params = bind(body.original, body.params)
        b, _ = bind(body.improved, body.params)
        return sql_advisor.compare(con, a, b, params)
    except QueryError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        con.close()


@router.delete("/saved/{qid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_saved(qid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    q = _saved(db, member, qid)
    # Its schedule goes with it (the FK cascades on Postgres; SQLite only cascades with foreign_keys on).
    schedule = _schedules(db, member.workspace_id).get(q.id)
    if schedule is not None:
        db.delete(schedule)
    record_action(db, member, "query.delete", "saved_query", q.id, {"name": q.name})
    db.delete(q)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- schedules ----------


@router.get("/saved/{qid}/schedule", response_model=ScheduleOut | None)
def get_schedule(qid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    q = _saved(db, member, qid)
    a = _schedules(db, member.workspace_id).get(q.id)
    return _schedule_out(a) if a else None


@router.put("/saved/{qid}/schedule", response_model=ScheduleOut)
def put_schedule(
    qid: str, body: ScheduleIn, member: WorkspaceMember = Depends(current_membership),
    user: AuthUser = Depends(current_user), db: Session = Depends(get_db),
):
    """Run this saved query on a schedule and send the result. One schedule per query."""
    from app.routers.alerts import Channels, _check_channels

    _editor(member)
    q = _saved(db, member, qid)
    try:
        channels = Channels(inapp=body.inapp, emails=body.emails)
    except ValueError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e).splitlines()[-1].strip()) from e
    stored = _check_channels(channels, user)
    a = _schedules(db, member.workspace_id).get(q.id)
    if a is None:
        a = Automation(workspace_id=member.workspace_id, kind="saved_query", saved_query_id=q.id, created_by=member.user_id)
        db.add(a)
    a.name = q.name[:200]
    a.schedule, a.hour, a.weekday, a.timezone, a.enabled = body.schedule, body.hour, body.weekday, body.timezone, body.enabled
    a.options = {"format": body.format, "only_if_rows": body.only_if_rows}
    a.created_by = member.user_id
    a.channels = stored
    record_action(db, member, "query.schedule", "saved_query", q.id,
                  {"name": q.name, "schedule": a.schedule, "enabled": a.enabled, "emails": len(stored.get("emails") or [])})
    db.commit()
    db.refresh(a)
    return _schedule_out(a)


@router.delete("/saved/{qid}/schedule", status_code=status.HTTP_204_NO_CONTENT)
def delete_schedule(qid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    q = _saved(db, member, qid)
    a = _schedules(db, member.workspace_id).get(q.id)
    if a is not None:
        record_action(db, member, "query.unschedule", "saved_query", q.id, {"name": q.name})
        db.delete(a)
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
