"""Pipelines (ETL/ELT builder) and the AI Data Engineer.

Approval rules:
- A pipeline drafted or changed by the AI is marked `generated_by_ai` and can't run (manually or on its
  schedule) until someone approves it. Any later AI change clears the approval.
- A run that would replace a dataset the pipeline didn't create needs `confirm_overwrite`.
Runs are queued for the background worker and polled; nothing executes inside the request.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import plans
from app import pipelines as engine
from app.ai import ENGINE_NOTES, FULL_DETAIL, AiError, AiUnavailable, ask_json, schema_context, update_output
from app.audit import record_action
from app.db import get_db
from app.governance import error_for, member_access, redact_error_values, redact_text
from app.jobs import PIPELINE_RUN, Due, _second, dispatch
from app import pipeline_history as history
from app import pipeline_steps as steps
from app.models import AiAction, Dataset, Pipeline, PipelineRun, PipelineVersion, WorkspaceMember
from app.product_analytics import track
from app.routers.datasets import require_editor
from app.routers.sql_lab import check_project
from app.schemas import UtcDatetime
from app.security import current_membership

router = APIRouter(prefix="/pipelines", tags=["pipelines"])


def _now() -> datetime:
    return datetime.now(timezone.utc)


class ScheduleIn(BaseModel):
    """When a pipeline runs. `interval_minutes` is for "interval", `cron` (5 fields, in `timezone`) for "cron"."""
    schedule: Literal["manual", "hourly", "daily", "weekly", "interval", "cron"] = "manual"
    hour: int = Field(default=6, ge=0, le=23)
    weekday: int = Field(default=0, ge=0, le=6)
    timezone: str = Field(default="UTC", max_length=64)
    interval_minutes: int | None = None
    cron: str | None = Field(default=None, max_length=100)

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v: str) -> str:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Unknown time zone") from None
        return v

    @model_validator(mode="after")
    def _schedule(self) -> "ScheduleIn":
        problem = engine.schedule_problem(self.schedule, self.interval_minutes, self.cron)
        if problem:
            raise ValueError(problem)
        # Keep only the fields this kind of schedule uses.
        self.interval_minutes = self.interval_minutes if self.schedule == "interval" else None
        self.cron = " ".join(self.cron.split()) if self.schedule == "cron" and self.cron else None
        return self


class RetryPolicy(BaseModel):
    """Run a failed run again by itself, when the failure can clear up on its own."""
    max_retries: int = Field(ge=1, le=5)
    delay_minutes: int = Field(default=5, ge=1, le=60)


class PipelineIn(ScheduleIn):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    graph: dict[str, Any] = Field(default_factory=lambda: {"nodes": [], "edges": []})
    enabled: bool = True
    notify_on_failure: bool = True
    notify_on_success: bool = False
    retry_policy: RetryPolicy | None = None  # left out of an update = keep the setting; null = off
    project_id: str | None = None
    # Set when the graph came from the AI (a draft or a suggested fix): the pipeline then needs approval.
    ai_action_id: str | None = None
    # Save and publish (the default, so a save takes effect as before), or keep the change as a draft.
    publish: bool = True
    version_note: str | None = Field(default=None, max_length=500)


class PipelineOut(BaseModel):
    model_config = {"from_attributes": True}
    id: str
    name: str
    description: str | None
    graph: dict
    schedule: str
    hour: int
    weekday: int
    timezone: str
    interval_minutes: int | None = None
    cron: str | None = None
    next_runs: list[UtcDatetime] = []
    enabled: bool
    notify_on_failure: bool
    notify_on_success: bool = False
    retry_policy: RetryPolicy | None = None
    project_id: str | None
    published_version_id: str | None = None
    published_version: int | None = None
    has_unpublished_changes: bool = False
    generated_by_ai: bool
    approved_at: UtcDatetime | None
    last_run_at: UtcDatetime | None
    last_status: str | None
    created_at: UtcDatetime
    updated_at: UtcDatetime
    problems: list[str] = []
    needs_approval: bool = False
    run_after: list[str] = []  # pipeline ids: this one runs after any of them succeeds


class TriggersIn(BaseModel):
    after: list[str] = Field(default_factory=list, max_length=engine.TRIGGER_MAX_UPSTREAM)


class RunOut(BaseModel):
    model_config = {"from_attributes": True}
    id: str
    pipeline_id: str
    trigger: str
    status: str
    steps: dict
    only_steps: list | None
    retry_of: str | None
    error: str | None
    rows_written: int | None
    duration_ms: int | None
    created_at: UtcDatetime
    started_at: UtcDatetime | None
    finished_at: UtcDatetime | None
    options: dict | None = None
    version_id: str | None = None
    version_number: int | None = None
    mode: str = "all"
    target_node: str | None = None
    cancel_requested: bool = False
    backfill_id: str | None = None
    rows_read: int | None = None
    rows_rejected: int | None = None
    bytes_read: int | None = None
    peak_memory_bytes: int | None = None
    attempt: int = 1
    error_category: str | None = None
    triggered_by_run_id: str | None = None
    not_before: UtcDatetime | None = None  # an automatic retry, waiting until then


def _datasets(db: Session, member: WorkspaceMember) -> list[Dataset]:
    from app.governance import visible_datasets

    return visible_datasets(db, member, list(db.scalars(select(Dataset).where(Dataset.workspace_id == member.workspace_id))))


def _version_numbers(db: Session, ids) -> dict[str, int]:
    ids = [i for i in set(ids) if i]
    if not ids:
        return {}
    return dict(db.execute(select(PipelineVersion.id, PipelineVersion.number).where(PipelineVersion.id.in_(ids))).all())


def _runs_out(db: Session, member: WorkspaceMember, runs) -> list[RunOut]:
    """Someone with restrictions reads the errors and logs only of runs that read with their own access (`created_by`)."""
    numbers, restricted = _version_numbers(db, [r.version_id for r in runs]), bool(member_access(db, member))
    out = []
    for r in runs:
        run = RunOut.model_validate(r).model_copy(update={"version_number": numbers.get(r.version_id)})
        if restricted and r.created_by != member.user_id:
            run.error = error_for(run.error, True)
            run.steps = {i: {**s, "logs": [], **({"error": error_for(s["error"], True)} if s.get("error") else {})} for i, s in run.steps.items()}
        out.append(run)
    return out


def _out(db: Session, p: Pipeline, datasets: list[Dataset]) -> PipelineOut:
    out = PipelineOut.model_validate(p)
    out.problems = engine.validate_graph(p.graph, datasets)
    out.needs_approval = p.generated_by_ai and p.approved_at is None
    published = db.get(PipelineVersion, p.published_version_id) if p.published_version_id else None
    out.published_version = published.number if published else None
    out.has_unpublished_changes = published is None or not history.same_graph(published.graph, p.graph)
    out.next_runs = engine.next_runs(p, datetime.now(timezone.utc))
    out.run_after = engine.trigger_after(p)
    return out


def _pipeline(db: Session, member: WorkspaceMember, pid: str) -> Pipeline:
    p = db.get(Pipeline, pid)
    if p is None or p.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pipeline not found")
    return p


def _clean_graph(graph: dict) -> dict:
    nodes = engine.nodes_of(graph)[: engine.MAX_NODES + 1]
    ids = {n["id"] for n in nodes}
    edges = [e for e in engine.edges_of(graph) if e["source"] in ids and e["target"] in ids]
    return {"nodes": nodes, "edges": edges}


def _ai_action(db: Session, member: WorkspaceMember, action_id: str | None) -> AiAction | None:
    if not action_id:
        return None
    a = db.get(AiAction, action_id)
    if a is None or a.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That AI suggestion wasn't found.")
    return a


@router.get("/step-types")
def step_types(member: WorkspaceMember = Depends(current_membership)):
    """Each step type's label and how many inputs and outputs it takes (the canvas checks connections with it)."""
    return steps.catalog()


class SchedulePreviewOut(BaseModel):
    next_runs: list[UtcDatetime]
    runs_per_day: float | None = None


@router.post("/schedule-preview", response_model=SchedulePreviewOut)
def schedule_preview(body: ScheduleIn, member: WorkspaceMember = Depends(current_membership)):
    """The next 3 times a schedule would run, so people can check what they typed. A bad schedule is a 422."""
    from types import SimpleNamespace

    p = SimpleNamespace(**body.model_dump(), enabled=True)
    per_day = {"hourly": 24.0, "daily": 1.0, "weekly": 1 / 7}.get(body.schedule)
    if body.schedule == "interval" and body.interval_minutes:
        per_day = float(-(-1440 // body.interval_minutes))  # the count restarts at midnight
    elif body.schedule == "cron":
        now = datetime.now(timezone.utc)
        week = engine.next_runs(p, now, count=2016)  # at most every 5 minutes, so a week fits in 2016
        per_day = round(sum(1 for t in week if (t - now).days < 7) / 7, 1)
    return SchedulePreviewOut(next_runs=engine.next_runs(p, datetime.now(timezone.utc)), runs_per_day=per_day)


@router.get("", response_model=list[PipelineOut])
def list_pipelines(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    ds = _datasets(db, member)
    rows = db.scalars(select(Pipeline).where(Pipeline.workspace_id == member.workspace_id).order_by(Pipeline.updated_at.desc())).all()
    ids = [p.published_version_id for p in rows if p.published_version_id]
    versions = db.scalars(select(PipelineVersion).where(PipelineVersion.id.in_(ids))).all() if ids else []
    out = [_out(db, p, ds) for p in rows]
    del versions  # the session only remembers them while something holds them, and `_out` finds them there
    return out


@router.post("", response_model=PipelineOut, status_code=status.HTTP_201_CREATED)
def create_pipeline(body: PipelineIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    if body.schedule != "manual":
        plans.require_feature(db, member, "engineering.pipeline_scheduling")
    action = _ai_action(db, member, body.ai_action_id)
    p = Pipeline(workspace_id=member.workspace_id, name=body.name.strip(), description=body.description, graph=_clean_graph(body.graph),
                 schedule=body.schedule, hour=body.hour, weekday=body.weekday, timezone=body.timezone, enabled=body.enabled,
                 interval_minutes=body.interval_minutes, cron=body.cron,
                 notify_on_failure=body.notify_on_failure, notify_on_success=body.notify_on_success,
                 retry_policy=body.retry_policy.model_dump() if body.retry_policy else None,
                 project_id=check_project(db, member, body.project_id), generated_by_ai=action is not None, created_by=member.user_id)
    db.add(p)
    db.flush()
    if body.publish:
        engine.publish(db, p, member.user_id, body.version_note)
    if action is not None:
        action.ref_kind, action.ref_id, action.outcome = "pipeline", p.id, "applied"
    record_action(db, member, "pipeline.create", "pipeline", p.id, {"ai": action is not None})
    db.commit()
    db.refresh(p)
    track("pipeline_created", {"generated_by_ai": action is not None, "schedule": body.schedule})
    return _out(db, p, _datasets(db, member))


@router.get("/{pid}", response_model=PipelineOut)
def get_pipeline(pid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    return _out(db, _pipeline(db, member, pid), _datasets(db, member))


@router.put("/{pid}", response_model=PipelineOut)
def update_pipeline(pid: str, body: PipelineIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    if body.schedule != "manual":
        plans.require_feature(db, member, "engineering.pipeline_scheduling")
    p = _pipeline(db, member, pid)
    action = _ai_action(db, member, body.ai_action_id)
    graph = _clean_graph(body.graph)
    changed = not history.same_graph(graph, p.graph)

    def timing() -> dict:
        return {k: getattr(p, k) for k in ("schedule", "hour", "weekday", "timezone", "interval_minutes", "cron", "enabled", "retry_policy")}

    was = timing()
    p.name, p.description, p.graph = body.name.strip(), body.description, graph
    p.schedule, p.hour, p.weekday, p.timezone, p.enabled = body.schedule, body.hour, body.weekday, body.timezone, body.enabled
    p.interval_minutes, p.cron = body.interval_minutes, body.cron
    p.notify_on_failure, p.notify_on_success = body.notify_on_failure, body.notify_on_success
    if "retry_policy" in body.model_fields_set:
        p.retry_policy = body.retry_policy.model_dump() if body.retry_policy else None
    p.project_id = check_project(db, member, body.project_id)
    if action is not None:  # an AI change needs a fresh approval
        p.generated_by_ai, p.approved_at, p.approved_by = True, None, None
        action.ref_kind, action.ref_id, action.outcome = "pipeline", p.id, "applied"
    if body.publish:
        v = engine.publish(db, p, member.user_id, body.version_note)
        if v is not None:
            record_action(db, member, "pipeline.publish", "pipeline", p.id, {"version": v.number})
    if changed or timing() != was:
        record_action(db, member, "pipeline.update", "pipeline", p.id,
                      {"steps_changed": changed, **({"schedule": {"before": was, "after": timing()}} if timing() != was else {})})
    if changed and p.published_version_id is None:
        p.created_by = member.user_id  # its schedule runs this draft, with the access of whoever wrote it
    db.commit()
    db.refresh(p)
    return _out(db, p, _datasets(db, member))


@router.put("/{pid}/triggers", response_model=PipelineOut)
def set_triggers(pid: str, body: TriggersIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Run this pipeline after any of `after` succeeds (a full run, not a retry or backfill window)."""
    require_editor(member)
    p = _pipeline(db, member, pid)
    after = list(dict.fromkeys(body.after))
    if after:
        plans.require_feature(db, member, "engineering.pipeline_scheduling")
    if p.id in after:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "A pipeline can't run after itself.")
    found = set(db.scalars(select(Pipeline.id).where(Pipeline.workspace_id == member.workspace_id, Pipeline.id.in_(after)))) if after else set()
    if found != set(after):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Pick pipelines from this workspace.")
    loop = engine.trigger_cycle(db, p, after)
    if loop:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That would make a loop: " + " → ".join(loop) + ".")
    if set(after) != set(engine.trigger_after(p)):
        # Only upstream runs that finish from now on count, so a new trigger never replays old runs.
        p.triggers = {"after": after, "since": datetime.now(timezone.utc).isoformat()} if after else None
        record_action(db, member, "pipeline.triggers", "pipeline", p.id, {"after": after})
    db.commit()
    db.refresh(p)
    return _out(db, p, _datasets(db, member))


@router.delete("/{pid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_pipeline(pid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Deletes the pipeline and its run history. Datasets it wrote are kept."""
    require_editor(member)
    p = _pipeline(db, member, pid)
    run_ids = [r for r in db.scalars(select(PipelineRun.id).where(PipelineRun.pipeline_id == p.id))]
    for r in db.scalars(select(PipelineRun).where(PipelineRun.pipeline_id == p.id)).all():
        db.delete(r)
    record_action(db, member, "pipeline.delete", "pipeline", p.id, None)
    for other in db.scalars(select(Pipeline).where(Pipeline.workspace_id == member.workspace_id, Pipeline.triggers.is_not(None))).all():
        if p.id in engine.trigger_after(other):  # pipelines that ran after this one stop waiting for it
            rest = [i for i in engine.trigger_after(other) if i != p.id]
            other.triggers = {**other.triggers, "after": rest} if rest else None
    db.delete(p)
    db.commit()
    engine.cleanup_run_files(member.workspace_id, run_ids)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{pid}/approve", response_model=PipelineOut)
def approve(pid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """A person reviewed the AI-generated steps and allows them to run."""
    require_editor(member)
    p = _pipeline(db, member, pid)
    problems = engine.validate_graph(p.graph, _datasets(db, member))
    if problems:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Fix these first: " + " ".join(problems[:3]))
    p.approved_at, p.approved_by = _now(), member.user_id
    for a in db.scalars(select(AiAction).where(AiAction.ref_kind == "pipeline", AiAction.ref_id == p.id, AiAction.outcome == "applied")).all():
        a.outcome = "approved"
    record_action(db, member, "pipeline.approve", "pipeline", p.id, None)
    db.commit()
    db.refresh(p)
    return _out(db, p, _datasets(db, member))


# ---------- preview / check ----------


class PreviewIn(BaseModel):
    graph: dict[str, Any]
    node_id: str
    limit: int = Field(default=50, ge=1, le=200)


@router.post("/preview")
def preview(body: PreviewIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Rows one step would produce now (its upstream steps are computed too). Writes nothing."""
    require_editor(member)
    try:
        return engine.preview_step(db, member, _clean_graph(body.graph), body.node_id, body.limit)
    except (engine.PipelineError, ValueError) as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e


class CheckIn(BaseModel):
    graph: dict[str, Any]


@router.post("/check")
def check(body: CheckIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Definition problems and a dry run of every step against the real tables."""
    require_editor(member)
    g = _clean_graph(body.graph)
    return {"problems": engine.validate_graph(g, _datasets(db, member)), "steps": engine.dry_run(db, member, g)}


# ---------- runs ----------


class BackfillIn(BaseModel):
    column: str = Field(min_length=1, max_length=200)
    start: date
    end: date
    every: Literal["day", "week", "month", "none"] = "day"


class StartIn(BaseModel):
    only_steps: list[str] | None = Field(default=None, max_length=engine.MAX_NODES)
    retry_of: str | None = None
    confirm_overwrite: bool = False
    # all = the whole pipeline; node = one step (inputs reused when unchanged); from = a step and everything after it.
    mode: Literal["all", "node", "from"] = "all"
    node_id: str | None = Field(default=None, max_length=64)
    use_draft: bool = False  # run the unpublished draft instead of the published version
    backfill: BackfillIn | None = None


def _run_graph(db: Session, p: Pipeline, use_draft: bool) -> dict:
    return (None if use_draft else engine.published_graph(db, p)) or p.graph


def _busy(db: Session, p: Pipeline) -> bool:
    """Locks the pipeline until the caller commits its run, so of two requests at once the second sees the first's
    run. A backfill needs this: its many queued windows can't be covered by a unique index (models.PipelineRun)."""
    db.execute(select(Pipeline.id).where(Pipeline.id == p.id).with_for_update(key_share=True))
    return engine.has_active_run(db, p.id)


@router.post("/{pid}/runs", response_model=RunOut, status_code=status.HTTP_202_ACCEPTED)
def start(pid: str, body: StartIn, background: BackgroundTasks, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    p = _pipeline(db, member, pid)
    if p.generated_by_ai and p.approved_at is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Review and approve the AI-generated steps before running this pipeline.")
    graph = _run_graph(db, p, body.use_draft)
    datasets = _datasets(db, member)
    problems = engine.validate_graph(graph, datasets)
    if problems:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, " ".join(problems[:3]))
    if _busy(db, p):
        raise HTTPException(status.HTTP_409_CONFLICT, engine.ALREADY_RUNNING)
    if body.mode != "all" and body.node_id not in {n["id"] for n in engine.nodes_of(graph)}:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Choose a step that is in the pipeline.")
    if body.retry_of:
        prev = db.get(PipelineRun, body.retry_of)
        if prev is None or prev.pipeline_id != p.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found")
    options = {"confirm_overwrite": True} if body.confirm_overwrite else {}
    if body.backfill is not None:
        return _start_backfill(db, member, p, graph, datasets, body, options, background)
    mode = "retry" if body.retry_of else body.mode
    run = engine.start_run(db, p, "retry" if body.retry_of else "manual", member.user_id, body.only_steps, body.retry_of, options or None,
                           mode=mode, target_node=body.node_id if body.mode != "all" else None, use_draft=body.use_draft)
    record_action(db, member, "pipeline.run", "pipeline", p.id, {"run": run.id, "retry": bool(body.retry_of), "mode": mode,
                                                                  "draft": body.use_draft, "confirm_overwrite": body.confirm_overwrite})
    db.commit()
    dispatch(db, Due(PIPELINE_RUN, run.id, _second(_now())), background)
    return _runs_out(db, member, [run])[0]


def _start_backfill(db, member, p, graph, datasets, body: StartIn, options: dict, background) -> RunOut:
    """One run per window, run one after another; each window replaces only its own rows in the outputs."""
    import uuid

    b = body.backfill
    by_id = {d.id: d for d in datasets}
    sources = [by_id.get(engine.config(n).get("dataset_id")) for n in engine.nodes_of(graph) if engine.step_type(n) == "source"]
    if not any(d is not None and b.column in {c["name"] for c in d.columns or []} for d in sources):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f'No source in this pipeline has a "{b.column}" column to backfill by.')
    try:
        windows = engine.partitions(b.start, b.end, b.every)
    except engine.PipelineError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    plans.check_quota(db, plans.org_for_workspace(db, p.workspace_id), "pipeline_runs", adding=len(windows))
    backfill_id = uuid.uuid4().hex
    runs = [
        engine.start_run(db, p, "backfill", member.user_id, None, None,
                         {**options, "partition": {"column": b.column, "from": a, "to": z}, "backfill": {"start": b.start.isoformat(), "end": b.end.isoformat(), "every": b.every}},
                         mode="backfill", use_draft=body.use_draft, backfill_id=backfill_id)
        for a, z in windows
    ]
    record_action(db, member, "pipeline.backfill", "pipeline", p.id, {"backfill": backfill_id, "windows": len(runs), "column": b.column})
    db.commit()
    dispatch(db, Due(PIPELINE_RUN, runs[0].id, _second(_now())), background)
    return _runs_out(db, member, [runs[0]])[0]


def _run(db: Session, p: Pipeline, rid: str) -> PipelineRun:
    r = db.get(PipelineRun, rid)
    if r is None or r.pipeline_id != p.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found")
    return r


@router.get("/{pid}/runs", response_model=list[RunOut])
def list_runs(pid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    p = _pipeline(db, member, pid)
    return _runs_out(db, member, db.scalars(select(PipelineRun).where(PipelineRun.pipeline_id == p.id).order_by(PipelineRun.created_at.desc()).limit(50)).all())


@router.get("/{pid}/runs/compare")
def compare_runs(pid: str, a: str, b: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Two runs side by side, per step, with what changed in the definition between them."""
    p = _pipeline(db, member, pid)
    ra, rb = _run(db, p, a), _run(db, p, b)
    return history.compare(ra, rb, ra.graph, rb.graph)


@router.get("/{pid}/runs/{rid}", response_model=RunOut)
def get_run(pid: str, rid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    p = _pipeline(db, member, pid)
    return _runs_out(db, member, [_run(db, p, rid)])[0]


def _cancel(db: Session, r: PipelineRun) -> None:
    """Close a run that is still queued, or ask a running one to stop. Conditional, because a worker may start the
    run at this moment: it must stay "running" until it has really stopped, or a second run could begin beside it."""
    db.execute(update(PipelineRun).where(PipelineRun.id == r.id, PipelineRun.status == "queued").values(
        status="cancelled", finished_at=_now(), error="Cancelled before it started.", error_category="cancelled"))
    db.execute(update(PipelineRun).where(PipelineRun.id == r.id).values(cancel_requested=True))
    db.refresh(r)


@router.post("/{pid}/runs/{rid}/cancel", response_model=RunOut)
def cancel_run(pid: str, rid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Stop a queued run at once, or a running one at its current step. Finished steps keep their results."""
    require_editor(member)
    p = _pipeline(db, member, pid)
    r = _run(db, p, rid)
    if r.status not in ("queued", "running"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This run has already finished.")
    _cancel(db, r)
    record_action(db, member, "pipeline.cancel", "pipeline", p.id, {"run": r.id})
    db.commit()
    return _runs_out(db, member, [r])[0]


@router.get("/{pid}/insights")
def insights(pid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Trends, slow steps, the bottleneck and retry advice, all from this pipeline's recorded runs."""
    p = _pipeline(db, member, pid)
    runs = db.scalars(select(PipelineRun).where(PipelineRun.pipeline_id == p.id).order_by(PipelineRun.created_at.desc()).limit(history.HISTORY_RUNS)).all()
    return history.insights(list(runs), engine.published_graph(db, p) or p.graph)


# ---------- backfills ----------


def _backfill_runs(db: Session, p: Pipeline, bid: str) -> list[PipelineRun]:
    runs = db.scalars(select(PipelineRun).where(PipelineRun.pipeline_id == p.id, PipelineRun.backfill_id == bid).order_by(PipelineRun.created_at, PipelineRun.id)).all()
    if not runs:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Backfill not found")
    return list(runs)


@router.get("/{pid}/backfills/{bid}")
def get_backfill(pid: str, bid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Every window of a backfill, latest attempt first per window."""
    p = _pipeline(db, member, pid)
    runs = _backfill_runs(db, p, bid)
    latest: dict[tuple, PipelineRun] = {}
    for r in runs:
        part = (r.options or {}).get("partition") or {}
        latest[(part.get("from"), part.get("to"))] = r
    counts: dict[str, int] = {}
    for r in latest.values():
        counts[r.status] = counts.get(r.status, 0) + 1
    return {"id": bid, "windows": len(latest), "status_counts": counts, "settings": (runs[0].options or {}).get("backfill"),
            "runs": _runs_out(db, member, list(latest.values()))}


@router.post("/{pid}/backfills/{bid}/rerun", status_code=status.HTTP_202_ACCEPTED)
def rerun_backfill(pid: str, bid: str, background: BackgroundTasks, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Run again only the windows whose latest attempt failed or was cancelled."""
    require_editor(member)
    p = _pipeline(db, member, pid)
    if _busy(db, p):
        raise HTTPException(status.HTTP_409_CONFLICT, engine.ALREADY_RUNNING)
    latest: dict[tuple, PipelineRun] = {}
    for r in _backfill_runs(db, p, bid):
        part = (r.options or {}).get("partition") or {}
        latest[(part.get("from"), part.get("to"))] = r
    redo = [r for r in latest.values() if r.status in ("failed", "cancelled")]
    if not redo:
        raise HTTPException(status.HTTP_409_CONFLICT, "Every window of this backfill succeeded. Nothing to rerun.")
    plans.check_quota(db, plans.org_for_workspace(db, p.workspace_id), "pipeline_runs", adding=len(redo))
    new = []
    for r in redo:  # the same definition that window ran with: a rerun repeats it, not today's draft
        run = engine.start_run(db, p, "backfill", member.user_id, None, r.id, {k: v for k, v in (r.options or {}).items()},
                               mode="backfill", backfill_id=bid)
        run.graph, run.version_id, run.mode, run.steps = r.graph, r.version_id, "backfill", {n["id"]: {"status": "pending", "logs": []} for n in engine.nodes_of(r.graph or {})}
        new.append(run)
    record_action(db, member, "pipeline.backfill_rerun", "pipeline", p.id, {"backfill": bid, "windows": len(new)})
    db.commit()
    dispatch(db, Due(PIPELINE_RUN, new[0].id, _second(_now())), background)
    return {"queued": len(new)}


@router.post("/{pid}/backfills/{bid}/cancel")
def cancel_backfill(pid: str, bid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Cancel the windows that haven't run and stop the one that is running."""
    require_editor(member)
    p = _pipeline(db, member, pid)
    n = 0
    for r in _backfill_runs(db, p, bid):
        if r.status in engine.ACTIVE:
            _cancel(db, r)
            n += 1
    record_action(db, member, "pipeline.backfill_cancel", "pipeline", p.id, {"backfill": bid})
    db.commit()
    return {"cancelled": n}


# ---------- versions ----------


class VersionOut(BaseModel):
    model_config = {"from_attributes": True}
    id: str
    number: int
    summary: str
    note: str | None
    restored_from: int | None
    created_by: str | None
    created_at: UtcDatetime
    published: bool = False


class PublishIn(BaseModel):
    note: str | None = Field(default=None, max_length=500)


def _version(db: Session, p: Pipeline, number: int) -> PipelineVersion:
    v = db.scalar(select(PipelineVersion).where(PipelineVersion.pipeline_id == p.id, PipelineVersion.number == number))
    if v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")
    return v


@router.get("/{pid}/versions", response_model=list[VersionOut])
def list_versions(pid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    p = _pipeline(db, member, pid)
    versions = db.scalars(select(PipelineVersion).where(PipelineVersion.pipeline_id == p.id).order_by(PipelineVersion.number.desc())).all()
    return [VersionOut.model_validate(v).model_copy(update={"published": v.id == p.published_version_id}) for v in versions]


@router.get("/{pid}/versions/{number}")
def get_version(pid: str, number: int, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    p = _pipeline(db, member, pid)
    v = _version(db, p, number)
    return {**VersionOut.model_validate(v).model_dump(), "published": v.id == p.published_version_id, "graph": v.graph}


@router.get("/{pid}/diff")
def version_diff(pid: str, a: str, b: str = "draft", member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """What changed between two versions (numbers), or between a version and the draft ("draft")."""
    p = _pipeline(db, member, pid)

    def graph_of(ref: str) -> dict:
        if ref == "draft":
            return p.graph
        if not ref.isdigit():
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, 'Compare version numbers, or "draft".')
        return _version(db, p, int(ref)).graph

    d = history.diff(graph_of(a), graph_of(b))
    return {**d, "summary": history.summarize(d), "empty": history.is_empty(d)}


@router.post("/{pid}/publish", response_model=PipelineOut)
def publish_draft(pid: str, body: PublishIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Make the draft the version that schedules and runs use."""
    require_editor(member)
    p = _pipeline(db, member, pid)
    problems = engine.validate_graph(p.graph, _datasets(db, member))
    if problems:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Fix the draft before publishing: " + " ".join(problems[:3]))
    v = engine.publish(db, p, member.user_id, body.note, take_over=True)
    if v is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Nothing changed since the published version.")
    record_action(db, member, "pipeline.publish", "pipeline", p.id, {"version": v.number})
    db.commit()
    db.refresh(p)
    return _out(db, p, _datasets(db, member))


@router.post("/{pid}/versions/{number}/restore", response_model=PipelineOut)
def restore_version(pid: str, number: int, publish: bool = False, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Copy an earlier version into the draft (and publish it, when asked). Versions themselves never change."""
    import copy

    require_editor(member)
    p = _pipeline(db, member, pid)
    v = _version(db, p, number)
    p.graph = copy.deepcopy(v.graph)
    published = engine.publish(db, p, member.user_id, restored_from=number) if publish else None
    record_action(db, member, "pipeline.restore", "pipeline", p.id, {"version": number, "published": published.number if published else None})
    db.commit()
    db.refresh(p)
    return _out(db, p, _datasets(db, member))


@router.get("/{pid}/optimize")
def optimize(pid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Rule-based suggestions from the pipeline's real definition and the workspace's datasets."""
    p = _pipeline(db, member, pid)
    others = db.scalars(select(Pipeline).where(Pipeline.workspace_id == member.workspace_id)).all()
    return {"suggestions": engine.analyze(db, member.workspace_id, p, list(others), _datasets(db, member))}


# ---------- AI Data Engineer ----------

STEP_SCHEMA = {
    "type": "object",
    "properties": {
        "id": {"type": "string", "description": "short unique id like s1"},
        "type": {"type": "string", "enum": ["schedule", "source", "sql", "dedupe", "validate", "destination"]},
        "label": {"type": "string"},
        "name": {"type": "string", "description": "lowercase identifier other steps use in SQL; not a dataset table name"},
        "explanation": {"type": "string"},
        "layer": {"type": "string", "enum": ["bronze", "silver", "gold", ""]},
        "table": {"type": "string", "description": "source steps: the dataset table name to read, exactly as listed"},
        "sql": {"type": "string", "description": "sql steps: one DuckDB SELECT over upstream step names and/or dataset tables"},
        "python": {"type": "string", "description": "sql steps: the same transformation in pandas, for export"},
        "keys": {"type": "array", "items": {"type": "string"}},
        "order_by": {"type": "string"},
        "checks": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "type": {"type": "string", "enum": ["not_null", "unique", "accepted_values", "references", "row_count_min", "expression"]},
                    "column": {"type": "string"},
                    "values": {"type": "array", "items": {"type": "string"}},
                    "ref_table": {"type": "string"},
                    "ref_column": {"type": "string"},
                    "min": {"type": "integer"},
                    "sql": {"type": "string"},
                },
                "required": ["type", "column", "values", "ref_table", "ref_column", "min", "sql"],
                "additionalProperties": False,
            },
        },
        "on_fail": {"type": "string", "enum": ["fail", "warn", "drop"]},
        "target_name": {"type": "string"},
        "mode": {"type": "string", "enum": ["replace", "append", "incremental"]},
        "watermark": {"type": "string"},
    },
    "required": ["id", "type", "label", "name", "explanation", "layer", "table", "sql", "python", "keys", "order_by", "checks",
                 "on_fail", "target_name", "mode", "watermark"],
    "additionalProperties": False,
}
PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "understanding": {"type": "string"},
        "name": {"type": "string"},
        "feasible": {"type": "boolean"},
        "missing": {"type": "array", "items": {"type": "string"}, "description": "data the request needs that isn't in the workspace"},
        "steps": {"type": "array", "items": STEP_SCHEMA},
        "edges": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
        "schedule": {"type": "string", "enum": ["manual", "hourly", "daily"]},
        "hour": {"type": "integer"},
        "design": {"type": "string", "description": "why the pipeline is shaped this way: layers, checks, joins, loading"},
        "incremental": {"type": "string", "description": "whether incremental loading fits and why"},
    },
    "required": ["understanding", "name", "feasible", "missing", "steps", "edges", "schedule", "hour", "design", "incremental"],
    "additionalProperties": False,
}

PLAN_SYSTEM = """You are Vyuham's AI Data Engineer. You design ETL/ELT pipelines as a DAG of steps.

Step types:
- schedule: the start of the pipeline (one, first).
- source: reads one dataset table (set `table` to its exact name from the list).
- sql: one read-only DuckDB SELECT. It reads upstream steps by their `name` and may also read dataset tables directly.
- dedupe: keeps one row per `keys` (latest by `order_by` when given). Exactly one input.
- validate: data quality checks on its single input; `on_fail` fail stops the run, warn logs, drop removes failing rows.
  Check types: not_null(column), unique(column), accepted_values(column, values), references(column, ref_table, ref_column: the
  ref_table is a step name or dataset table), row_count_min(min), expression(sql: a boolean condition each row must meet).
- destination: writes its single input to a managed dataset `target_name` with `layer` and `mode` (replace = full refresh,
  append, incremental = append rows newer than `watermark`).

Rules:
- Use only the tables and columns listed below. Never invent a table or a column. If something the request needs is missing,
  set feasible to false and list it in `missing`, and design only what the data supports.
- Organise steps into Bronze (raw reads), Silver (cleaned, de-duplicated, validated) and Gold (business aggregates) layers.
- Add validation where the request implies it, plus sensible checks on keys.
- Recommend incremental loading only when a source has a date or increasing id column and rows are appended.
- Every step needs a one or two sentence `explanation`. Fill unused fields with empty strings, empty lists, 0 or "fail"/"replace".
- `edges` is a list of [from_id, to_id] pairs.
- Step names must be unique lowercase identifiers and must not equal a dataset table name.
""" + ENGINE_NOTES


class PlanIn(BaseModel):
    request: str = Field(min_length=5, max_length=3000)


def _to_graph(plan: dict, tables: list[dict]) -> tuple[dict, list[str]]:
    """Turn the AI's steps into a canvas graph. Unknown tables are reported, never guessed."""
    by_table = {t["table"]: t for t in tables}
    nodes, notes = [], []
    for s in plan.get("steps") or []:
        t = s.get("type")
        c: dict[str, Any] = {"type": t, "name": engine.slug(s.get("name") or s.get("label") or s["id"]) if t not in ("schedule", "destination") else None}
        if s.get("layer"):
            c["layer"] = s["layer"]
        if t == "source":
            tbl = by_table.get(s.get("table") or "")
            if tbl is None:
                notes.append(f'“{s.get("label")}” reads “{s.get("table")}”, which isn\'t a table in this workspace.')
            c["dataset_id"] = tbl["dataset_id"] if tbl else None
        elif t == "sql":
            c["sql"], c["python"] = s.get("sql") or "", s.get("python") or ""
        elif t == "dedupe":
            c["keys"], c["order_by"] = s.get("keys") or [], s.get("order_by") or None
        elif t == "validate":
            c["on_fail"] = s.get("on_fail") or "fail"
            c["checks"] = [{k: v for k, v in chk.items() if v not in ("", [], 0) or k in ("type", "column")} for chk in s.get("checks") or []]
        elif t == "destination":
            c["target_name"], c["mode"] = s.get("target_name") or "", s.get("mode") or "replace"
            c["layer"] = s.get("layer") or "gold"
            if s.get("watermark"):
                c["watermark"] = s["watermark"]
        c = {k: v for k, v in c.items() if v is not None}
        nodes.append({"id": s["id"], "type": "blueprint", "position": {"x": 0, "y": 0}, "data": {
            "label": (s.get("label") or s["id"])[:60], "detail": (s.get("explanation") or "")[:160], "kind": engine.KIND_FOR.get(t, "agent"),
            "tool": (c.get("layer") or t or "").capitalize(), "config": c, "explanation": s.get("explanation") or "",
        }})
    ids = {n["id"] for n in nodes}
    edges = [{"id": f"e-{a}-{b}", "source": a, "target": b, "type": "blueprint"} for a, b in (tuple(e[:2]) for e in plan.get("edges") or [] if len(e) >= 2)
             if a in ids and b in ids]
    return engine.layout({"nodes": nodes, "edges": edges}), notes


@router.post("/ai/plan")
def ai_plan(body: PlanIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Draft a pipeline from a plain-English request. Nothing is saved or run: the person previews, saves and approves it."""
    require_editor(member)
    plans.require_feature(db, member, "engineering.ai_pipeline_generation")
    datasets = _datasets(db, member)
    schema_text, tables = schema_context(db, member, datasets)
    system = f"{PLAN_SYSTEM}\n\n{FULL_DETAIL}\n\nDataset tables in this workspace:\n{schema_text}"
    prompt = f"Request: {redact_text(body.request)}"
    try:
        trace_id = str(uuid.uuid4())  # the first design and its repair round share one AI Observability trace
        r = ask_json(db, member, "pipeline_plan", system, prompt, PLAN_SCHEMA, effort="high", max_tokens=32000, trace_id=trace_id)
        graph, notes = _to_graph(r.data, tables)
        problems = engine.validate_graph(graph, datasets) + notes
        steps = engine.dry_run(db, member, graph)
        if problems or steps:
            issues = "\n".join(problems + [f"step {k}: {v}" for k, v in steps.items()])
            r2 = ask_json(db, member, "pipeline_plan", system,
                          f"{prompt}\n\nYour previous design failed the workspace check:\n{redact_text(issues)}\n"
                          f"Previous steps: {r.data.get('steps')}\nReturn a corrected design.", PLAN_SCHEMA, effort="high", max_tokens=32000, trace_id=trace_id)
            graph2, notes2 = _to_graph(r2.data, tables)
            problems2 = engine.validate_graph(graph2, datasets) + notes2
            steps2 = engine.dry_run(db, member, graph2)
            r, graph, problems, steps = r2, graph2, problems2, steps2
    except AiUnavailable as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from e
    except AiError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from e
    result = {
        "action_id": r.action.id,
        "name": r.data.get("name") or "New pipeline",
        "understanding": r.data["understanding"],
        "feasible": r.data["feasible"] and not problems and not steps,
        "missing": r.data.get("missing") or [],
        "design": r.data["design"],
        "incremental": r.data["incremental"],
        "schedule": r.data.get("schedule") or "manual",
        "hour": max(0, min(23, int(r.data.get("hour") or 6))),
        "graph": graph,
        "problems": problems,
        "step_problems": steps,
        "used_tables": sorted({t["name"] for t in tables if any(engine.config(n).get("dataset_id") == t["dataset_id"] for n in graph["nodes"])}),
    }
    update_output(db, r.action, {k: v for k, v in result.items() if k != "action_id"})
    return result


DEBUG_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "failed_step": {"type": "string"},
        "cause": {"type": "string"},
        "fix": {"type": "string"},
        "node_id": {"type": "string", "description": "id of the step to change, or empty"},
        "corrected_sql": {"type": "string", "description": "for a sql step: the corrected SELECT, or empty"},
        "corrected_config": {"type": "string", "description": "for other steps: corrected config as JSON text, or empty"},
    },
    "required": ["summary", "failed_step", "cause", "fix", "node_id", "corrected_sql", "corrected_config"],
    "additionalProperties": False,
}


@router.post("/{pid}/runs/{rid}/debug")
def ai_debug(pid: str, rid: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Read a failed run's logs and the failing step, explain the error and propose a checked fix (not applied)."""
    import json

    require_editor(member)
    plans.require_feature(db, member, "engineering.pipeline_debugging")
    p = _pipeline(db, member, pid)
    run = db.get(PipelineRun, rid)
    if run is None or run.pipeline_id != p.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found")
    if run.status != "failed":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Only failed runs can be debugged.")
    graph = run.graph or p.graph
    failed = [nid for nid, s in (run.steps or {}).items() if s.get("status") == "failed"]
    nodes = {n["id"]: n for n in engine.nodes_of(graph)}
    lines = []
    for nid, s in (run.steps or {}).items():
        n = nodes.get(nid)
        if not n:
            continue
        lines.append(f"- step {nid} “{n['data'].get('label')}” ({engine.step_type(n)}, name {engine.step_name(n)}): {s.get('status')}"
                     + (f"; error: {s.get('error')}" if s.get("error") else ""))
        for log_line in (s.get("logs") or [])[-8:]:
            lines.append(f"    log: {log_line}")
    defs = {nid: {"label": n["data"].get("label"), "config": engine.config(n), "inputs": engine.upstream(graph, nid)} for nid, n in nodes.items()}
    datasets = _datasets(db, member)
    schema_text, _ = schema_context(db, member, datasets)
    system = ("You are Vyuham's AI Data Engineer debugging a failed pipeline run. Use only the listed tables and columns. "
              f"{ENGINE_NOTES}\n\n{FULL_DETAIL}\n\nDataset tables:\n{schema_text}")
    prompt = (f"Run error: {redact_error_values(run.error or '')}\n\nSteps and logs:\n{redact_error_values(chr(10).join(lines))}\n\n"
              f"Step definitions (JSON):\n{redact_text(json.dumps(defs)[:12000])}\n\nFailed steps: {failed}\n"
              "Explain the failure and propose a fix for one step.")
    try:
        r = ask_json(db, member, "pipeline_debug", system, prompt, DEBUG_SCHEMA, effort="high", ref_kind="pipeline", ref_id=p.id)
    except AiUnavailable as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from e
    except AiError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from e
    fixed_graph, valid, check_problems = None, None, {}
    nid = r.data.get("node_id")
    if nid in nodes and (r.data.get("corrected_sql") or r.data.get("corrected_config")):
        fixed_graph = json.loads(json.dumps(p.graph))
        for n in fixed_graph["nodes"]:
            if n["id"] == nid:
                cfg = n.setdefault("data", {}).setdefault("config", {})
                if r.data.get("corrected_sql"):
                    cfg["sql"] = r.data["corrected_sql"]
                else:
                    try:
                        patch = json.loads(r.data["corrected_config"])
                        if isinstance(patch, dict):
                            cfg.update({k: v for k, v in patch.items() if k != "type"})
                    except json.JSONDecodeError:
                        pass
        check_problems = engine.dry_run(db, member, fixed_graph)
        valid = not check_problems and not engine.validate_graph(fixed_graph, datasets)
    result = {**r.data, "action_id": r.action.id, "graph": fixed_graph, "valid": valid, "check_problems": check_problems}
    update_output(db, r.action, {k: v for k, v in result.items() if k not in ("action_id", "graph")})
    return result
