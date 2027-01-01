"""One history of everything that runs on data: syncs, pipeline runs, table refreshes and quality checks.

Nothing is stored here. Each kind of work keeps its own run records, and these are read together, with one set of
statuses: queued, waiting (an automatic retry with a start time), running, completed, failed, cancelled, skipped.
Runs on a dataset that is hidden from someone's role are left out. Error text, logs and notes can quote data, so a
person with restrictions is only told that they are withheld (the same rule as each run's own page).
"""

from __future__ import annotations

from collections.abc import Collection
from datetime import datetime, timedelta, timezone
from statistics import median
from zoneinfo import ZoneInfo

from sqlalchemy import BigInteger, DateTime, Integer, String, and_, case, cast, func, literal, null, or_, select, union_all
from sqlalchemy.orm import Session

from app.auth_tables import user_table
from app.governance import Access, error_for, member_access
from app.models import (
    Connection, Dataset, DynamicRefresh, DynamicTable, Pipeline, PipelineRun, QualityRule, QualityRun, SyncRun, WorkspaceMember,
)
from app.quality import redact

KINDS = ("sync", "pipeline", "refresh", "quality")
STATUSES = ("queued", "waiting", "running", "completed", "failed", "cancelled", "skipped")
STALE_CHECK = timedelta(days=2)  # connections are checked daily (app/connection_health.py), so older means no checks ran


def aware(at: datetime | None) -> datetime | None:
    return at.replace(tzinfo=timezone.utc) if at is not None and at.tzinfo is None else at


def _none(type_):
    return cast(null(), type_)


def _status(column, **renamed: str):
    """Stored statuses stay as they are; only the two names that differ are changed."""
    return case(*[(column == stored, shown) for stored, shown in renamed.items()], else_=column)


COLUMNS = ("kind", "id", "target_id", "name", "status", "trigger", "user_id", "created_at", "started_at", "starts_at", "finished_at",
           "duration_ms", "rows_read", "rows_written", "rows_rejected", "bytes_read", "error")


def _select(*values):
    return select(*[v.label(name) for name, v in zip(COLUMNS, values, strict=True)])


def _branches(workspace_id: str, hidden: Collection[str]):
    """One SELECT per kind, each with COLUMNS."""
    def seen(dataset_id):
        return [dataset_id.not_in(hidden)] if hidden else []

    sync = (
        _select(
            literal("sync"), SyncRun.id, SyncRun.dataset_id, Dataset.name,
            _status(SyncRun.status, success="completed"), SyncRun.trigger,
            _none(String), SyncRun.started_at, SyncRun.started_at,
            _none(DateTime(timezone=True)), SyncRun.finished_at,
            SyncRun.duration_ms, SyncRun.rows_read,
            (SyncRun.rows_inserted + SyncRun.rows_updated), SyncRun.rows_with_errors,
            _none(BigInteger), SyncRun.error)
        .join(Dataset, Dataset.id == SyncRun.dataset_id)
        .where(SyncRun.workspace_id == workspace_id, *seen(SyncRun.dataset_id))
    )
    waiting = and_(PipelineRun.status == "queued", PipelineRun.not_before.is_not(None))
    pipeline = (
        _select(
            literal("pipeline"), PipelineRun.id, PipelineRun.pipeline_id, Pipeline.name,
            case((waiting, "waiting"), (PipelineRun.status == "success", "completed"), else_=PipelineRun.status), PipelineRun.trigger,
            PipelineRun.created_by,
            PipelineRun.created_at, PipelineRun.started_at, case((waiting, PipelineRun.not_before), else_=null()), PipelineRun.finished_at,
            PipelineRun.duration_ms, PipelineRun.rows_read, PipelineRun.rows_written, PipelineRun.rows_rejected,
            PipelineRun.bytes_read, PipelineRun.error)
        .join(Pipeline, Pipeline.id == PipelineRun.pipeline_id)
        .where(PipelineRun.workspace_id == workspace_id)
    )
    refresh = (
        _select(
            literal("refresh"), DynamicRefresh.id, DynamicRefresh.table_id, DynamicTable.name,
            _status(DynamicRefresh.status, success="completed"), DynamicRefresh.trigger, _none(String),
            DynamicRefresh.created_at, DynamicRefresh.started_at, _none(DateTime(timezone=True)), DynamicRefresh.finished_at,
            DynamicRefresh.duration_ms, _none(Integer), DynamicRefresh.rows_added, _none(Integer), _none(BigInteger), DynamicRefresh.error)
        .join(DynamicTable, DynamicTable.id == DynamicRefresh.table_id)
        .where(DynamicRefresh.workspace_id == workspace_id, *seen(DynamicTable.dataset_id))
    )
    quality = (  # how long a check took isn't recorded, so it is never shown
        _select(
            literal("quality"), QualityRun.id, QualityRun.dataset_id, Dataset.name,
            case((QualityRun.status.in_(("pass", "warn")), "completed"), else_="failed"), QualityRun.trigger, _none(String),
            QualityRun.created_at, QualityRun.created_at, _none(DateTime(timezone=True)), QualityRun.created_at,
            _none(Integer), QualityRun.row_count, _none(Integer), _none(Integer), _none(BigInteger), _none(String))
        .join(Dataset, Dataset.id == QualityRun.dataset_id)
        .where(QualityRun.workspace_id == workspace_id, *seen(QualityRun.dataset_id))
    )
    return dict(zip(KINDS, (sync, pipeline, refresh, quality)))


def _hidden(access: Access) -> list[str]:
    return [dataset_id for dataset_id, a in access.items() if a.hidden]


def _jobs(member: WorkspaceMember, access: Access, kinds: Collection[str] = KINDS):
    branches = _branches(member.workspace_id, _hidden(access))
    return union_all(*[branches[k] for k in KINDS if k in kinds]).subquery("jobs")


def _withheld(job: dict, access: Access, user_id: str) -> bool:
    """A pipeline or a table's query can read any dataset, unless this person's own access was used. A sync only
    fills its own dataset. Quality results are redacted on their own."""
    if job["kind"] == "sync":
        return job["target_id"] in access
    return bool(access) and job["kind"] != "quality" and job["user_id"] != user_id


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _out(db: Session, rows, access: Access, member: WorkspaceMember) -> list[dict]:
    """Rows as the API returns them: times with a zone, who started it, and the errors this person may read."""
    jobs = [dict(r._mapping) for r in rows]
    user_ids = {j["user_id"] for j in jobs if j["user_id"]}
    names = dict(db.execute(select(user_table.c.id, user_table.c.name).where(user_table.c.id.in_(user_ids))).all()) if user_ids else {}
    failed = [j["id"] for j in jobs if j["kind"] == "quality" and j["status"] == "failed"]
    results = {r.id: redact(r.results, r.dataset_id, access) for r in db.scalars(select(QualityRun).where(QualityRun.id.in_(failed)))} if failed else {}
    for j in jobs:
        j["withheld"] = _withheld(j, access, member.user_id)
        person = names.get(j.pop("user_id"))
        j["started_by"] = person if j["trigger"] in ("manual", "backfill") else None  # a schedule runs as whoever published it
        for key in ("created_at", "started_at", "starts_at", "finished_at"):
            j[key] = aware(j[key])
        if j["id"] in results:
            j["error"] = _why(results[j["id"]])
        else:
            j["error"] = error_for(j["error"], j["withheld"])
    return jobs


def _why(results: list[dict]) -> str:
    bad = [r for r in results if r.get("status") in ("fail", "error")]
    first = (bad[0].get("description") or bad[0].get("message") or "") if bad else ""
    return f"{len(bad)} of {len(results)} checks failed" + (f", first: {first}" if first else ".")


def cursor_of(job: dict) -> str:
    return f"{job['created_at'].astimezone(timezone.utc):%Y-%m-%dT%H:%M:%S.%f}Z~{job['id']}"


def parse_cursor(text: str) -> tuple[datetime, str]:
    """Raises ValueError for anything `cursor_of` didn't write."""
    at, _, job_id = text.partition("~")
    when = datetime.fromisoformat(at)
    if when.tzinfo is None or not job_id:
        raise ValueError("not a cursor")
    return when, job_id


def list_jobs(
    db: Session, member: WorkspaceMember, *, kinds: Collection[str] = KINDS, statuses: Collection[str] = (), since: datetime | None = None,
    search: str = "", before: tuple[datetime, str] | None = None, limit: int = 50, access: Access | None = None,
) -> tuple[list[dict], str | None]:
    """Newest first, and the cursor of the next page if there is one."""
    access = member_access(db, member) if access is None else access
    jobs = _jobs(member, access, kinds)
    query = select(jobs).order_by(jobs.c.created_at.desc(), jobs.c.id.desc()).limit(limit + 1)
    if statuses:
        query = query.where(jobs.c.status.in_(statuses))
    if since is not None:
        query = query.where(jobs.c.created_at >= since)
    if search:
        query = query.where(jobs.c.name.ilike(f"%{_escape(search)}%", escape="\\"))
    if before is not None:
        at, job_id = before
        query = query.where(or_(jobs.c.created_at < at, and_(jobs.c.created_at == at, jobs.c.id < job_id)))
    rows = db.execute(query).all()
    page = _out(db, rows[:limit], access, member)
    return page, cursor_of(page[-1]) if len(rows) > limit else None


def get_job(db: Session, member: WorkspaceMember, kind: str, job_id: str) -> dict | None:
    """One job with its steps and notes, or None if it doesn't exist or this person may not see it."""
    access = member_access(db, member)
    jobs = _jobs(member, access, [kind])
    row = db.execute(select(jobs).where(jobs.c.id == job_id)).first()
    if row is None:
        return None
    job = _out(db, [row], access, member)[0]
    job["steps"], job["notes"] = [], []
    if kind == "pipeline":
        run = db.get(PipelineRun, job_id)
        job["steps"] = _pipeline_steps(run)
        job["attempt"] = run.attempt
    elif kind == "sync":
        run = db.get(SyncRun, job_id)
        job["notes"] = list(run.notes or [])
        job["attempt"] = run.attempts
    elif kind == "refresh":
        job["attempt"] = db.get(DynamicRefresh, job_id).attempt
    else:
        run = db.get(QualityRun, job_id)
        job["attempt"] = 1
        job["steps"] = [
            {"id": str(r.get("rule_id") or i), "name": r.get("description") or r.get("kind") or "Check",
             "status": {"pass": "completed"}.get(r.get("status"), "failed"), "rows": r.get("failed"), "duration_ms": None,
             "error": r.get("message") or None, "logs": []}
            for i, r in enumerate(redact(run.results, run.dataset_id, access))
        ]
    if job["withheld"]:
        job["notes"] = []
        for step in job["steps"]:
            step["error"], step["logs"] = error_for(step["error"], True), []
    return job


def _pipeline_steps(run: PipelineRun) -> list[dict]:
    from app.pipelines import nodes_of, topo_order

    names = {n["id"]: (n.get("data") or {}).get("label") or n["id"] for n in nodes_of(run.graph or {})}
    steps = run.steps or {}
    order = [i for i in topo_order(run.graph or {}) if i in steps]
    return [
        {"id": i, "name": names.get(i, i), "status": {"success": "completed"}.get(s.get("status"), s.get("status") or "pending"),
         "rows": s.get("rows"), "duration_ms": s.get("duration_ms"), "error": s.get("error"), "logs": s.get("logs") or []}
        for i, s in ((i, steps[i]) for i in [*order, *(i for i in steps if i not in order)])
    ]


# ---------- the overview ----------


def buckets(now: datetime, days: int, zone: ZoneInfo) -> list[datetime]:
    """When each bar of the charts starts: 24 hours, or `days` calendar days ending today, in the reader's time zone."""
    if days == 1:
        hour = now.replace(minute=0, second=0, microsecond=0)
        return [hour - timedelta(hours=h) for h in range(23, -1, -1)]
    today = now.astimezone(zone).date()
    return [datetime.combine(today - timedelta(days=d), datetime.min.time(), zone).astimezone(timezone.utc) for d in range(days - 1, -1, -1)]


def overview(db: Session, member: WorkspaceMember, days: int, zone: ZoneInfo, *, sources: bool, now: datetime | None = None) -> dict:
    """The Data Engineering page in one read. `sources`: whether this person may see the workspace's connections."""
    now = now or datetime.now(timezone.utc)
    ws, access = member.workspace_id, member_access(db, member)
    starts = buckets(now, days, zone)
    jobs = _jobs(member, access)
    c = jobs.c
    rows = db.execute(select(c.kind, c.status, c.created_at, c.duration_ms, c.rows_read, c.bytes_read).where(c.created_at >= starts[0])).all()

    series = [{"start": s, "completed": 0, "failed": 0, "times": []} for s in starts]
    count = dict.fromkeys(STATUSES, 0)
    rows_read = bytes_read = running_pipelines = 0
    for kind, status, at, ms, read, size in rows:
        count[status] = count.get(status, 0) + 1
        if kind in ("sync", "pipeline"):
            rows_read += read or 0
            bytes_read += size or 0
        running_pipelines += kind == "pipeline" and status == "running"
        bar = series[_position(starts, aware(at))]
        if status in ("completed", "failed"):
            bar[status] += 1
        if kind == "pipeline" and status == "completed" and ms is not None:
            bar["times"].append(ms)
    times = [ms for bar in series for ms in bar["times"]]
    for bar in series:
        own = bar.pop("times")
        bar["median_ms"], bar["max_ms"] = (int(median(own)), max(own)) if own else (None, None)

    active, drafts = db.execute(select(
        func.count().filter(Pipeline.enabled.is_(True), Pipeline.published_version_id.is_not(None)),
        func.count().filter(Pipeline.published_version_id.is_(None))).where(Pipeline.workspace_id == ws)).one()
    return {
        "days": days,
        "pipelines": {"active": active, "drafts": drafts, "running": running_pipelines},
        "jobs": count,
        "rows_read": rows_read,
        "bytes_read": bytes_read,
        "run_time": {"median_ms": int(median(times)) if times else None, "max_ms": max(times) if times else None},
        "series": series,
        "quality": _quality(db, ws, access),
        "sources": _sources(db, ws, now) if sources else None,
        "failures": list_jobs(db, member, statuses=("failed",), since=starts[0], limit=5, access=access)[0],
        "ingestion": list_jobs(db, member, kinds=("sync",), limit=5, access=access)[0],
    }


def _position(starts: list[datetime], at: datetime) -> int:
    from bisect import bisect_right

    return max(0, bisect_right(starts, at) - 1)


def _quality(db: Session, workspace_id: str, access: Access) -> dict:
    """Each visible dataset's newest score, their plain average, the three lowest, and how many have no checks."""
    hidden = _hidden(access)
    visible = [Dataset.id.not_in(hidden)] if hidden else []
    newest = select(
        QualityRun.dataset_id, QualityRun.score,
        func.row_number().over(partition_by=QualityRun.dataset_id, order_by=(QualityRun.created_at.desc(), QualityRun.id.desc())).label("n"),
    ).where(QualityRun.workspace_id == workspace_id, QualityRun.score.is_not(None)).subquery()
    scores = db.execute(
        select(Dataset.id, Dataset.name, newest.c.score).join(newest, newest.c.dataset_id == Dataset.id)
        .where(newest.c.n == 1, *visible).order_by(newest.c.score, Dataset.name)).all()
    unchecked = db.scalar(select(func.count()).select_from(Dataset).where(
        Dataset.workspace_id == workspace_id, *visible,
        ~select(QualityRule.id).where(QualityRule.dataset_id == Dataset.id, QualityRule.enabled.is_(True)).exists()))
    return {
        "score": round(sum(s for _, _, s in scores) / len(scores), 1) if scores else None,
        "checked": len(scores), "unchecked": unchecked,
        "lowest": [{"dataset_id": i, "name": name, "score": s} for i, name, s in scores[:3]],
    }


def _sources(db: Session, workspace_id: str, now: datetime) -> dict:
    """Connections, the ones needing attention first. The reason is the connector's own message, never a credential."""
    out = []
    for conn in db.scalars(select(Connection).where(Connection.workspace_id == workspace_id).order_by(Connection.name)):
        checked = aware(conn.last_checked_at)
        if conn.disabled_at is not None:
            health = "off"
        elif conn.status == "error":
            health = "failing"
        else:
            health = "stale" if checked is None or now - checked > STALE_CHECK else "ok"
        out.append({"id": conn.id, "name": conn.name, "kind": conn.kind, "health": health, "checked_at": checked,
                    "error": conn.last_error if health == "failing" else None})
    out.sort(key=lambda s: ("failing", "stale", "ok", "off").index(s["health"]))
    return {"total": len(out), "failing": sum(s["health"] == "failing" for s in out), "items": out[:5]}
