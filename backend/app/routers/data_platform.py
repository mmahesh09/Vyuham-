"""Data platform endpoints: profiling, quality checks, lineage, query-built and linked datasets."""

from __future__ import annotations

import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app import files, plans
from app.governance import member_access, visible_datasets
from app.quality import redact
from app.governance import connect_as
from app.audit import record_action
from app.config import get_settings
from app.db import get_db
from app.ingest import IngestError, ingest, write_parquet
from app.materialize import MaterializeError, build, lineage_for
from app.models import Dashboard, Dataset, LineageEdge, QualityRule, QualityRun, WorkspaceMember
from app.sharing import visible_clause
from app.profile import profile_dataset
from app.quality import LABEL, LIBRARY, MAX_RULES, SCORE_DOC, RuleIn, check_columns, check_reference, describe, row_history, run_checks, run_rule, suggest
from app.query import QueryError, connect
from app.routers.datasets import _unique_name, check_quota, governed_out, owned_dataset, parquet_path, queue_sync, require_editor
from app.schemas import DatasetOut, SqlParam, UtcDatetime
from app.security import current_membership
from app.url_ingest import UrlError, fetch

router = APIRouter(tags=["data-platform"])

Layer = Literal["bronze", "silver", "gold"]


def _unprocessable(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, message)


# ---------- profile + lineage ----------


@router.get("/datasets/{dataset_id}/profile")
def dataset_profile(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    ds = owned_dataset(db, member, dataset_id)
    con = connect_as(db, member, [ds])
    try:
        return profile_dataset(con, ds)
    except QueryError as e:
        raise _unprocessable(str(e)) from e
    finally:
        con.close()


@router.get("/datasets/{dataset_id}/lineage")
def dataset_lineage(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    return lineage_for(db, owned_dataset(db, member, dataset_id), member_access(db, member))


@router.get("/lineage")
def workspace_lineage(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """The whole workspace as one graph: datasets, what each is built from, and the dashboards that chart them.
    Hidden datasets and dashboards this member can't see are left out, along with their edges."""
    datasets = visible_datasets(db, member, list(db.scalars(select(Dataset).where(Dataset.workspace_id == member.workspace_id))))
    ids = {d.id for d in datasets}
    edges = [
        {"from": e.from_id, "to": e.to_id, "via": e.via}
        for e in db.scalars(select(LineageEdge).where(
            LineageEdge.workspace_id == member.workspace_id, LineageEdge.from_kind == "dataset", LineageEdge.to_kind == "dataset"))
        if e.from_id in ids and e.to_id in ids
    ]
    dashboards = []
    for d in db.scalars(
        select(Dashboard)
        .where(Dashboard.workspace_id == member.workspace_id, visible_clause(Dashboard, member))
        .options(selectinload(Dashboard.charts))
    ):
        dashboards.append({"id": d.id, "name": d.name})
        edges += [{"from": i, "to": d.id, "via": "chart"} for i in sorted({c.dataset_id for c in d.charts if c.dataset_id in ids})]
    return {
        "datasets": [{"id": d.id, "name": d.name, "layer": d.layer, "source_kind": d.source_kind, "row_count": d.row_count} for d in datasets],
        "dashboards": dashboards,
        "edges": edges,
    }


# ---------- quality ----------


class RuleOut(BaseModel):
    id: str
    kind: str
    column: str | None
    params: dict
    severity: str
    enabled: bool
    blocking: bool = False
    description: str
    created_at: UtcDatetime


class RunOut(BaseModel):
    id: str
    trigger: str
    status: str
    results: list
    row_count: int | None
    score: float | None = None
    column_scores: dict | None = None
    blocked: bool = False
    created_at: UtcDatetime


class RulePatch(BaseModel):
    severity: Literal["error", "warn"] | None = None
    enabled: bool | None = None
    blocking: bool | None = None


def _rule_out(r: QualityRule) -> RuleOut:
    return RuleOut(id=r.id, kind=r.kind, column=r.column, params=r.params or {}, severity=r.severity, enabled=r.enabled,
                   blocking=bool(r.blocking), description=describe(r), created_at=r.created_at)


def _validated_rule(db: Session, ds: Dataset, body: dict) -> RuleIn:
    try:
        rule = RuleIn.model_validate(body)
        check_columns(rule, ds)
        if rule.kind in ("references", "duplicate_rows"):
            check_reference(rule, ds, list(db.scalars(select(Dataset).where(Dataset.workspace_id == ds.workspace_id))))
    except ValidationError as e:
        raise _unprocessable(str(e.errors()[0].get("msg", "That check isn't valid.")).removeprefix("Value error, ")) from e
    except ValueError as e:
        raise _unprocessable(str(e)) from e
    return rule


def _rule(db: Session, ds: Dataset, rule_id: str) -> QualityRule:
    r = db.get(QualityRule, rule_id)
    if r is None or r.dataset_id != ds.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Check not found")
    return r


def _run_out(run: QualityRun, access: dict) -> RunOut:
    out = RunOut.model_validate(run, from_attributes=True)
    return out.model_copy(update={"results": redact(out.results, run.dataset_id, access)})


@router.get("/datasets/{dataset_id}/quality", response_model=dict)
def quality_overview(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Rules, the last 20 runs, and suggestions read off the profile."""
    ds = owned_dataset(db, member, dataset_id)
    rules = db.scalars(select(QualityRule).where(QualityRule.dataset_id == ds.id).order_by(QualityRule.created_at)).all()
    runs = db.scalars(select(QualityRun).where(QualityRun.dataset_id == ds.id).order_by(QualityRun.created_at.desc()).limit(20)).all()
    suggestions: list[dict] = []
    con = connect_as(db, member, [ds])
    try:
        suggestions = suggest(profile_dataset(con, ds), list(rules))
    except QueryError:
        suggestions = []
    finally:
        con.close()
    latest = runs[0] if runs else None
    return {
        "rules": [_rule_out(r).model_dump(mode="json") for r in rules],
        "runs": [_run_out(r, member_access(db, member)).model_dump(mode="json") for r in runs],
        "score": latest.score if latest else None,
        "column_scores": (latest.column_scores or {}) if latest else {},
        "blocked": bool(latest and latest.blocked),
        "scoring": SCORE_DOC,
        "suggestions": [{**s, "description": describe(RuleIn.model_construct(**{k: s[k] for k in ("kind", "column", "params")}))} for s in suggestions],
    }


@router.post("/datasets/{dataset_id}/quality/rules", response_model=RuleOut, status_code=status.HTTP_201_CREATED)
def add_rule(dataset_id: str, body: dict, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    plans.require_feature(db, member, "engineering.data_quality_rules")
    ds = owned_dataset(db, member, dataset_id)
    rule = _validated_rule(db, ds, body)
    count = len(db.scalars(select(QualityRule.id).where(QualityRule.dataset_id == ds.id)).all())
    if count >= MAX_RULES:
        raise _unprocessable(f"A dataset can have up to {MAX_RULES} checks.")
    r = QualityRule(workspace_id=ds.workspace_id, dataset_id=ds.id, kind=rule.kind, column=rule.column, params=rule.params,
                    severity=rule.severity, enabled=rule.enabled, blocking=rule.blocking, created_by=member.user_id)
    db.add(r)
    record_action(db, member, "quality_rule.create", "dataset", ds.id, {"kind": rule.kind, "column": rule.column})
    db.commit()
    db.refresh(r)
    return _rule_out(r)


@router.patch("/datasets/{dataset_id}/quality/rules/{rule_id}", response_model=RuleOut)
def update_rule(dataset_id: str, rule_id: str, body: RulePatch, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    r = _rule(db, owned_dataset(db, member, dataset_id), rule_id)
    if body.severity is not None:
        r.severity = body.severity
    if body.enabled is not None:
        r.enabled = body.enabled
    if body.blocking is not None:
        r.blocking = body.blocking
        record_action(db, member, "quality_rule.blocking", "dataset", r.dataset_id, {"rule": r.id, "blocking": body.blocking})
    db.commit()
    return _rule_out(r)


@router.delete("/datasets/{dataset_id}/quality/rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_rule(dataset_id: str, rule_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    ds = owned_dataset(db, member, dataset_id)
    r = _rule(db, ds, rule_id)
    record_action(db, member, "quality_rule.delete", "dataset", ds.id, {"kind": r.kind, "column": r.column})
    db.delete(r)
    db.commit()


@router.post("/datasets/{dataset_id}/quality/run", response_model=RunOut)
def run_quality(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    ds = owned_dataset(db, member, dataset_id)
    run = run_checks(db, ds, "manual")
    if run is None:
        raise _unprocessable("Add a check first.")
    return _run_out(run, member_access(db, member))


@router.post("/datasets/{dataset_id}/quality/test")
def test_rule(dataset_id: str, body: dict, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Run a check once against the current data without saving it (the wizard's preview)."""
    from datetime import date as _date

    from app.audit import log_query
    from app.models import QualityRule as _Rule
    from app.query import _run, view_name

    require_editor(member)
    ds = owned_dataset(db, member, dataset_id)
    rule = _validated_rule(db, ds, body)
    probe = _Rule(id="preview", workspace_id=ds.workspace_id, dataset_id=ds.id, kind=rule.kind, column=rule.column,
                  params=rule.params, severity=rule.severity, blocking=rule.blocking)
    readable = list(db.scalars(select(Dataset).where(Dataset.workspace_id == ds.workspace_id))) if rule.kind in ("references", "sql") else [ds]
    con = connect_as(db, member, readable)
    started, outcome = time.perf_counter(), "error"
    try:
        rows = int(_run(con, f"SELECT COUNT(*) FROM {view_name(ds.id)}", [], op="quality")[1][0][0])  # nosec B608 - server-built view name
        history = row_history(db, ds.id) if rule.kind == "anomaly" else None
        result = run_rule(con, probe, ds, rows, _date.today(), history=history)
        outcome = "error" if result.get("status") == "error" else "ok"
        return result
    except QueryError as e:
        raise _unprocessable(str(e)) from e
    finally:
        con.close()
        sql = (rule.params or {}).get("sql") if rule.kind == "sql" else None
        log_query(db, member.workspace_id, member.user_id, "quality", started, outcome, sql=sql,
                  datasets=readable if sql else None, ref_kind="dataset", ref_id=ds.id)


@router.get("/datasets/{dataset_id}/quality/history")
def quality_history(dataset_id: str, limit: int = 90, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Score and status of past runs, oldest first, for the trend chart."""
    ds = owned_dataset(db, member, dataset_id)
    runs = db.scalars(select(QualityRun).where(QualityRun.dataset_id == ds.id).order_by(QualityRun.created_at.desc()).limit(max(1, min(limit, 365)))).all()
    return [
        {"id": r.id, "created_at": r.created_at, "status": r.status, "score": r.score, "blocked": bool(r.blocked), "trigger": r.trigger,
         "failed": sum(1 for x in r.results or [] if x.get("status") == "fail"), "rules": len(r.results or [])}
        for r in reversed(runs)
    ]


@router.get("/datasets/{dataset_id}/quality/runs/{run_id}/export")
def export_quality_run(dataset_id: str, run_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """One run's results as CSV: a quality report to share."""
    import csv
    import io

    from fastapi.responses import Response

    ds = owned_dataset(db, member, dataset_id)
    run = db.get(QualityRun, run_id)
    if run is None or run.dataset_id != ds.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found")
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["dataset", ds.name])
    w.writerow(["run", run.created_at.isoformat(), "status", run.status, "score", "" if run.score is None else run.score, "rows", run.row_count or ""])
    w.writerow(["score method", SCORE_DOC])
    w.writerow([])
    w.writerow(["check", "kind", "column", "severity", "blocking", "status", "failed rows", "message"])
    for r in run.results or []:
        w.writerow([r.get("description", ""), LABEL.get(r.get("kind"), r.get("kind", "")), r.get("column") or "", r.get("severity", ""),
                    "yes" if r.get("blocking") else "no", r.get("status", ""), r.get("failed", ""), r.get("message", "")])
    record_action(db, member, "data.export", "dataset", ds.id, {"what": "quality report", "run": run.id})
    db.commit()
    name = "".join(ch if ch.isalnum() else "-" for ch in ds.name)[:60] or "dataset"
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="quality-{name}.csv"'})


class LatestRunOut(BaseModel):
    dataset_id: str
    dataset_name: str
    status: str
    created_at: UtcDatetime
    failed: int
    anomaly: bool
    blocked: bool
    first: str


@router.get("/quality/latest", response_model=list[LatestRunOut])
def quality_latest(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """The newest run of each dataset this member can see, only where it didn't pass: Home's Signals list."""
    access = member_access(db, member)
    datasets = {d.id: d for d in visible_datasets(db, member, list(db.scalars(select(Dataset).where(Dataset.workspace_id == member.workspace_id))), access)}
    if not datasets:
        return []
    runs = db.scalars(select(QualityRun).where(QualityRun.dataset_id.in_(datasets)).order_by(QualityRun.created_at.desc()).limit(1000)).all()
    latest: dict[str, QualityRun] = {}
    for r in runs:
        latest.setdefault(r.dataset_id, r)
    out = []
    for r in latest.values():
        if r.status == "pass":
            continue
        results = redact(r.results, r.dataset_id, access)
        failed = [x for x in results if x.get("status") in ("fail", "error")]
        out.append({
            "dataset_id": r.dataset_id, "dataset_name": datasets[r.dataset_id].name, "status": r.status, "created_at": r.created_at,
            "failed": len(failed), "anomaly": any(x.get("kind") == "anomaly" for x in failed), "blocked": bool(r.blocked),
            "first": (failed[0].get("description") or failed[0].get("message") or "") if failed else "",
        })
    return sorted(out, key=lambda x: x["created_at"], reverse=True)


@router.get("/quality/library")
def quality_library(member: WorkspaceMember = Depends(current_membership)):
    """Every kind of check, what it's for, and how the score is calculated."""
    return {"rules": [{**x, "label": LABEL[x["kind"]]} for x in LIBRARY], "scoring": SCORE_DOC}


# ---------- datasets built from a query ----------


class DerivedIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    sql: str = Field(min_length=1, max_length=10_000)
    params: list[SqlParam] = Field(default_factory=list, max_length=20)
    layer: Layer | None = None
    description: str | None = Field(default=None, max_length=500)
    refresh: Literal["manual", "hourly", "daily"] = "manual"


@router.post("/datasets/derived", response_model=DatasetOut, status_code=status.HTTP_201_CREATED)
def create_derived(body: DerivedIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Save a query's result as a dataset (SQL Lab "Save as dataset")."""
    require_editor(member)
    check_quota(db, member.workspace_id, new_datasets=1)
    ds = Dataset(
        workspace_id=member.workspace_id, created_by=member.user_id, name=_unique_name(db, member.workspace_id, body.name.strip()),
        source_filename="SQL query", source_kind="derived", row_count=0, columns=[], file_size=0,
        layer=body.layer, description=body.description, refresh=body.refresh,
    )
    db.add(ds)
    db.flush()
    try:
        build(db, ds, body.sql, [p.model_dump() for p in body.params])
    except (MaterializeError, QueryError) as e:
        db.rollback()
        files.remove(parquet_path(member.workspace_id, ds.id))
        raise _unprocessable(str(e)) from e
    record_action(db, member, "dataset.derive", "dataset", ds.id, {"layer": body.layer})
    db.commit()
    db.refresh(ds)
    return ds


@router.post("/datasets/{dataset_id}/rebuild", response_model=DatasetOut, status_code=status.HTTP_202_ACCEPTED)
def rebuild_now(dataset_id: str, background: BackgroundTasks, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Re-run a query-built dataset (or re-download a linked one) in the background."""
    require_editor(member)
    ds = owned_dataset(db, member, dataset_id)
    if (ds.origin or {}).get("kind") not in ("sql", "url"):
        raise _unprocessable("Only datasets built from a query or a link can be rebuilt.")
    queue_sync(db, ds, background)
    return governed_out(ds, member_access(db, member))


# ---------- datasets from a link ----------


class UrlIn(BaseModel):
    url: str = Field(min_length=8, max_length=2000)
    name: str | None = Field(default=None, max_length=200)
    layer: Layer | None = None
    refresh: Literal["manual", "hourly", "daily"] = "manual"


def download_into(db: Session, ds: Dataset, url: str) -> Dataset:
    """Fetch a link and write it as the dataset's data (first import and every refresh)."""
    s = get_settings()
    try:
        raw, filename, _ = fetch(url)
        result = ingest(raw, filename, max_rows=s.max_upload_rows)
    except (UrlError, IngestError) as e:
        raise MaterializeError(str(e)) from e
    ds.file_size = write_parquet(result.frame, parquet_path(ds.workspace_id, ds.id))
    ds.columns = [c.as_dict() for c in result.columns]
    ds.row_count = len(result.frame)
    ds.source_filename = filename[:255]
    ds.sheet = result.sheet
    return ds


@router.post("/datasets/url", response_model=DatasetOut, status_code=status.HTTP_201_CREATED)
def import_url(body: UrlIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    require_editor(member)
    check_quota(db, member.workspace_id, new_datasets=1, new_bytes=get_settings().max_upload_bytes // 4)
    ds = Dataset(
        workspace_id=member.workspace_id, created_by=member.user_id, name="import", source_filename="link",
        source_kind="url", row_count=0, columns=[], file_size=0, layer=body.layer, refresh=body.refresh,
        origin={"kind": "url", "url": body.url.strip()},
    )
    db.add(ds)
    db.flush()
    try:
        download_into(db, ds, body.url)
    except MaterializeError as e:
        db.rollback()
        files.remove(parquet_path(member.workspace_id, ds.id))
        raise _unprocessable(str(e)) from e
    ds.name = _unique_name(db, member.workspace_id, (body.name or Path(ds.source_filename).stem or "Imported data").strip()[:190])
    ds.last_synced_at = ds.sync_started_at = ds.sync_finished_at = datetime.now(timezone.utc)
    record_action(db, member, "dataset.import_url", "dataset", ds.id, None)
    db.commit()
    db.refresh(ds)
    return ds

