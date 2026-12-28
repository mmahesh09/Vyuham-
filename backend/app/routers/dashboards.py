"""Dashboards (an ordered feed of charts), charts, live previews, starter dashboards and share links."""

import json
import queue
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from opentelemetry import trace
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from app import plans
from app.db import get_db
from app.drivers import DriverError, explain
from app.forecast import ForecastError, forecast_series
from app.config import get_settings
from app.insights import chart_insight, is_current_bucket, finish_insight, insight_attributes, plan_insight, previous_period, starter_specs
from app.analytics.semantic import require_approved
from app.audit import log_query, record_action
from app.models import Chart, ChartAnnotation, Dashboard, Dataset, UserProfile, WorkspaceMember
from app.governance import access_for, connect_as, connect_recorded
from app.query import Filters, Plan, QueryError, distinct_values, metric_key, run_plan, run_spec, validate_select, view_signature
from app.permissions import Perm, require
from app.product_analytics import track
from app.sharing import ensure_visible, set_visibility, touched, visible_clause
from app.routers.datasets import CAN_UPLOAD, owned_dataset
from app.sql_params import Param, bind
from app.schemas import (
    AnnotationIn,
    AnnotationOut,
    ChartIn,
    ChartOut,
    ChartPatch,
    ChartViewOut,
    DashboardIn,
    DashboardOut,
    DashboardPatch,
    DashboardSummary,
    DashboardViewOut,
    DatasetRef,
    DrillIn,
    DrillOut,
    DriverDimension,
    DriverSegment,
    ExplainIn,
    ExplainOut,
    ForecastIn,
    ForecastOut,
    ForecastPoint,
    InsightOut,
    OrderIn,
    PeriodOut,
    PreviewIn,
    PreviewOut,
    ShareOut,
)
from app.security import current_membership
from app.telemetry import count, span, tracer

router = APIRouter(tags=["dashboards"])
public = APIRouter(prefix="/public", tags=["public"])

MAX_CHARTS = 40


# ---------- helpers ----------


def _editor(member: WorkspaceMember) -> None:
    require(member, Perm.CONTENT_WRITE, "Viewers can't change dashboards. Ask an admin for data engineer access.")


def _dashboard(db: Session, member: WorkspaceMember, dashboard_id: str) -> Dashboard:
    d = db.get(Dashboard, dashboard_id)
    if d is None or d.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dashboard not found")
    ensure_visible(d, member, "Dashboard not found")
    return d


def _chart(db: Session, member: WorkspaceMember, chart_id: str) -> Chart:
    c = db.get(Chart, chart_id)
    if c is None or c.dashboard.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Chart not found")
    ensure_visible(c.dashboard, member, "Chart not found")
    return c


def _datasets(db: Session, d: Dashboard) -> dict[str, Dataset]:
    ids = {c.dataset_id for c in d.charts if c.dataset_id}
    if not ids:
        return {}
    rows = db.scalars(select(Dataset).where(Dataset.id.in_(ids), Dataset.workspace_id == d.workspace_id))
    return {ds.id: ds for ds in rows}


DEFAULT_PAGE = {"id": "page-1", "name": "Page 1"}


def _pages(d: Dashboard) -> list[dict]:
    """The report's pages, always at least one (dashboards made before pages had none)."""
    return [p for p in (d.pages or []) if p.get("id")] or [dict(DEFAULT_PAGE)]


def _page_of(page_ids: list[str], c: Chart) -> str:
    """A chart's page; charts with no page (or a page that was deleted) sit on the first one."""
    return c.page_id if c.page_id in page_ids else page_ids[0]


def _chart_out(c: Chart, page_ids: list[str]) -> ChartOut:
    out = ChartOut.model_validate(c)
    out.page_id = _page_of(page_ids, c)
    return out


def _public_chart(c: Chart) -> ChartOut:
    """A chart for a share link or print page: no saved SQL (it names tables, columns and values)."""
    out = ChartOut.model_validate(c)
    out.spec = {k: v for k, v in (c.spec or {}).items() if k not in ("sql", "params")}
    return out


def _out(db: Session, d: Dashboard, member: WorkspaceMember | None) -> DashboardOut:
    """member=None means a share link or print page: the reader isn't in the workspace, so they get
    column names and types only (no sample values) and no chart SQL."""
    datasets = _datasets(db, d)
    pages = _pages(d)
    page_ids = [p["id"] for p in pages]
    if member is None:
        refs = [
            DatasetRef(id=ds.id, name=ds.name, columns=[{**col, "examples": []} for col in ds.columns]) for ds in datasets.values()
        ]
        charts = [_public_chart(c) for c in d.charts]
    else:
        refs = [DatasetRef(id=ds.id, name=ds.name, columns=ds.columns) for ds in datasets.values()]
        charts = [ChartOut.model_validate(c) for c in d.charts]
    for out, c in zip(charts, d.charts, strict=True):
        out.page_id = _page_of(page_ids, c)
    return DashboardOut(
        id=d.id, name=d.name, description=d.description, date_fields=d.date_fields or {},
        filter_columns=d.filter_columns or [], kpi_layout=d.kpi_layout or [], canvas_layout=d.canvas_layout or [],
        pages=pages, share_token=d.share_token if member else None, created_at=d.created_at, updated_at=d.updated_at,
        visibility=d.visibility or "workspace", created_by=d.created_by if member else None, updated_by=d.updated_by if member else None,
        charts=charts, datasets=refs, can_edit=bool(member and member.role in CAN_UPLOAD),
        variables=d.variables or [], refresh_seconds=d.refresh_seconds or 0, theme=d.theme or "auto",
    )


def _parse_filters(f: str | None) -> dict[str, str]:
    if not f:
        return {}
    try:
        data = json.loads(f)
        if not isinstance(data, dict):
            raise ValueError
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Filters must be a JSON object") from None
    return {str(k): str(v) for k, v in data.items() if v not in (None, "")}


def _cross_filter(d: Dashboard, x: str | None, xs: str | None) -> tuple[dict[str, str], str | None]:
    """A click on one visual filtering the others (Power BI's cross-filter). Only columns some chart on
    this dashboard already groups by are allowed, so it can't be used to probe any other column."""
    picked = _parse_filters(x)
    if not picked:
        return {}, None
    allowed = {c.spec.get("groupBy") for c in d.charts if not c.spec.get("sql") and c.spec.get("groupBy")}
    return {k: v for k, v in picked.items() if k in allowed}, xs


def _all_datasets(db: Session, workspace_id: str) -> dict[str, Dataset]:
    return {ds.id: ds for ds in db.scalars(select(Dataset).where(Dataset.workspace_id == workspace_id))}


def _parse_variables(d: Dashboard, v: str | dict | None) -> dict[str, str]:
    """Picked values for the dashboard's variables; names it doesn't declare are ignored."""
    picked = _parse_filters(v) if isinstance(v, str) or v is None else {str(k): str(val) for k, val in v.items()}
    out = {var["name"]: var.get("default") or "" for var in (d.variables or [])}
    out.update({k: val for k, val in picked.items() if k in out})
    return out


def _with_variables(spec: dict, variables: dict[str, str]) -> dict:
    """A SQL chart with its {{name}} values replaced by the dashboard's picked ones (types stay the chart's,
    so app/sql_params.bind still checks and binds each value)."""
    if not spec.get("sql") or not variables or not spec.get("params"):
        return spec
    return {**spec, "params": [{**prm, "value": variables[prm["name"]]} if prm["name"] in variables else prm for prm in spec["params"]]}


def _chart_filters(
    d: Dashboard, ds: Dataset, date_from: date | None, date_to: date | None, equals: dict[str, str], cross: dict[str, str] | None = None
) -> Filters:
    cols = {col["name"] for col in ds.columns}
    allowed = set(d.filter_columns or [])
    return Filters(
        date_field=(d.date_fields or {}).get(ds.id),
        date_from=date_from,
        date_to=date_to,
        equals={**{k: v for k, v in equals.items() if k in allowed and k in cols}, **{k: v for k, v in (cross or {}).items() if k in cols}},
    )


def _run_parallel(con, plans: list[Plan], parents: list[trace.Span]) -> list[tuple[list[dict] | QueryError, float | None, float]]:
    """Run chart queries side by side, each on its own cursor of the one DuckDB connection (so they share
    its views and memory limit). At most `max_concurrent_queries` at once; every query still takes a
    QUERY_SLOTS slot, so a dashboard can't crowd out other people's queries. Returns, per plan,
    (rows or the error, cached-at epoch, milliseconds).

    `parents` is the trace span for each plan: worker threads don't inherit the request's trace context,
    so each query is run inside its chart's span."""
    if not plans:
        return []
    workers = max(1, min(len(plans), get_settings().max_concurrent_queries))
    cursors: queue.SimpleQueue = queue.SimpleQueue()
    opened = [con.cursor() for _ in range(workers)]  # cursors are made here: a connection isn't thread-safe
    for cur in opened:
        cursors.put(cur)

    def work(plan: Plan, parent: trace.Span):
        cur = cursors.get()
        started = time.perf_counter()
        try:
            with trace.use_span(parent, record_exception=False, set_status_on_exception=False):
                rows, at = run_plan(cur, plan)
            return rows, at, (time.perf_counter() - started) * 1000
        except QueryError as e:
            return e, None, (time.perf_counter() - started) * 1000
        finally:
            cursors.put(cur)

    try:
        if workers == 1:
            return [work(plan, parent) for plan, parent in zip(plans, parents, strict=True)]
        with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="chart") as pool:
            return list(pool.map(work, plans, parents))
    finally:
        for cur in opened:
            cur.close()


def _view(
    db: Session,
    d: Dashboard,
    date_from: date | None,
    date_to: date | None,
    equals: dict[str, str],
    page: str | None = None,
    cross: dict[str, str] | None = None,
    cross_source: str | None = None,
    *,
    role: str,
    variables: dict[str, str] | None = None,
) -> DashboardViewOut:
    """Every chart's rows and insight (or one page's). Traced as `vyuham.dashboard.view` (counts only, no data)."""
    with span("vyuham.dashboard.view", **{"vyuham.workspace_id": d.workspace_id, "vyuham.dashboard.charts": len(d.charts)}) as s:
        started = time.perf_counter()
        workspace_id = d.workspace_id
        view = _view_impl(db, d, date_from, date_to, equals, page, cross or {}, cross_source, role=role, variables=variables or {})
        view.ms = round((time.perf_counter() - started) * 1000, 1)
        failed = sum(1 for c in view.charts if c.error)
        log_query(db, workspace_id, None, "dashboard", started, "partial" if failed else "ok", len(view.charts))
        s.set_attribute("vyuham.dashboard.failed_charts", failed)
        count("vyuham.dashboard.views", outcome="partial" if failed else "ok")
        return view


def _view_impl(
    db: Session,
    d: Dashboard,
    date_from: date | None,
    date_to: date | None,
    equals: dict[str, str],
    page: str | None = None,
    cross: dict[str, str] | None = None,
    cross_source: str | None = None,
    *,
    role: str,
    variables: dict[str, str] | None = None,
) -> DashboardViewOut:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "The start date is after the end date")
    charts = list(d.charts)
    if page:
        page_ids = [p["id"] for p in _pages(d)]
        charts = [c for c in charts if _page_of(page_ids, c) == page]
    datasets = _all_datasets(db, d.workspace_id) if any(c.spec.get("sql") for c in charts) else _datasets(db, d)
    con = connect_recorded(db, d.workspace_id, list(datasets.values()), access_for(db, d.workspace_id, role))
    cross = cross or {}
    results: dict[str, ChartViewOut] = {}
    planned = []  # (chart, InsightPlan, its `vyuham.insights` span) in chart order
    try:
        # Compile on this thread (approved metric formulas come from the database session), then run.
        signatures: dict[str, str] = {}
        for c in charts:
            ds = datasets.get(c.dataset_id or "")
            if ds is None:
                results[c.id] = ChartViewOut(id=c.id, error="The dataset behind this chart was deleted.")
                continue
            # The clicked visual keeps showing everything; the others narrow to the pick.
            filters = _chart_filters(d, ds, date_from, date_to, equals, cross if c.id != cross_source else None)
            try:
                if ds.id not in signatures:
                    signatures[ds.id] = view_signature(con, ds)
                spec = _with_variables(c.spec, variables or {})
                ip = plan_insight(con, spec, ds, filters, signatures[ds.id])
                planned.append((c, ip, tracer.start_span("vyuham.insights", attributes=insight_attributes(spec))))
            except QueryError as e:
                results[c.id] = ChartViewOut(id=c.id, error=str(e))
        flat = [p for _, ip, _ in planned for p in ip.plans]
        parents = [s for _, ip, s in planned for _ in ip.plans]
        ran = iter(_run_parallel(con, flat, parents))
        for c, ip, chart_span in planned:
            outcomes = [next(ran) for _ in ip.plans]
            ms = round(sum(o[2] for o in outcomes), 1)
            error = next((o[0] for o in outcomes if isinstance(o[0], QueryError)), None)
            if error is not None:
                results[c.id] = ChartViewOut(id=c.id, error=str(error), ms=ms)
                continue
            rows, insight = finish_insight(ip, [o[0] for o in outcomes])
            chart_span.set_attribute("vyuham.insights.compared", ip.has_prev)
            chart_span.set_attribute("vyuham.insights.trend", insight.trend)
            stamps = [o[1] for o in outcomes if o[1] is not None]
            cached_at = datetime.fromtimestamp(min(stamps), tz=timezone.utc) if len(stamps) == len(outcomes) else None
            results[c.id] = ChartViewOut(id=c.id, rows=rows, insight=InsightOut(**insight.__dict__), ms=ms, cached_at=cached_at)
    finally:
        for _, _, chart_span in planned:
            chart_span.end()
        con.close()
    out = [results[c.id] for c in charts]
    period = None
    prev = previous_period(Filters("x", date_from, date_to))
    if prev:
        period = PeriodOut(date_from=date_from, date_to=date_to, prev_from=prev.date_from, prev_to=prev.date_to)
    now = datetime.now(timezone.utc)
    as_of = min([c.cached_at for c in out if c.cached_at] or [now])
    return DashboardViewOut(charts=out, period=period, as_of=as_of)


# ---------- drill-down ----------

DATE_LEVELS = ["year", "quarter", "month", "day"]
# Drilling into these swaps to a bar chart: the next level isn't a map, a grid or a cumulative walk.
REDRAWN_AS_BAR = ("map", "heatmap", "waterfall", "bubble", "scatter")


def _bucket_range(label: str, level: str) -> tuple[str, str]:
    """[start, end) of one date bucket label as written by query._bucket_label."""
    try:
        if level == "year":
            y = int(label)
            return f"{y}-01-01", f"{y + 1}-01-01"
        if level == "quarter":
            y, q = label.split("-Q")
            start = date(int(y), (int(q) - 1) * 3 + 1, 1)
            end = date(int(y) + (start.month == 10), 1 if start.month == 10 else start.month + 3, 1)
            return start.isoformat(), end.isoformat()
        if level == "month":
            start = date.fromisoformat(f"{label}-01")
            end = date(start.year + (start.month == 12), 1 if start.month == 12 else start.month + 1, 1)
            return start.isoformat(), end.isoformat()
        day = date.fromisoformat(label)
        return day.isoformat(), (day + timedelta(days=1)).isoformat()
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f'"{label}" isn\'t a {level} on this chart') from None


def drill_spec(spec: dict, ds: Dataset, path: list[str]) -> tuple[dict, list[dict], str, bool]:
    """The chart one level down: (spec, the filters the path adds, the level shown, whether it goes deeper).

    A date column drills year, quarter, month, day from the chart's own bucket; a category drills through
    `spec.drill`, one dimension per click."""
    types = {col["name"]: col["type"] for col in ds.columns}
    group = spec.get("groupBy")
    if spec.get("sql") or not group or spec.get("chartType") == "pivot":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "This chart has no categories to drill into.")
    if types.get(group) == "date":
        bucket = spec.get("dateBucket") or "month"
        levels = DATE_LEVELS[DATE_LEVELS.index(bucket):] if bucket in DATE_LEVELS else [bucket]
        if len(path) >= len(levels):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "This is already the most detailed level.")
        added = []
        if path:
            lo, hi = _bucket_range(path[-1], levels[len(path) - 1])
            added = [{"field": group, "op": "gte", "value": lo}, {"field": group, "op": "lt", "value": hi}]
        new = {**spec, "dateBucket": levels[len(path)], "filters": [*(spec.get("filters") or []), *added]}
        new.pop("limit", None)
        return new, added, levels[len(path)], len(path) + 1 < len(levels)
    levels = [group, *(spec.get("drill") or [])]
    if len(path) >= len(levels):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "This is already the most detailed level.")
    missing = [col for col in levels if col not in types]
    if missing:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f'The column "{missing[0]}" isn\'t in this dataset any more.')
    added = [{"field": levels[i], "op": "eq", "value": v} for i, v in enumerate(path)]
    nxt = levels[len(path)]
    new = {**spec, "groupBy": nxt, "filters": [*(spec.get("filters") or []), *added]}
    if path:
        if new.get("seriesBy") == nxt:
            new.pop("seriesBy")
        if new.get("chartType") in REDRAWN_AS_BAR:
            new["chartType"] = "bar"
        if types.get(nxt) == "date":
            new["dateBucket"] = "month"
    return new, added, nxt, len(path) + 1 < len(levels)


def _check_spec_dataset(db: Session, member: WorkspaceMember, spec: dict) -> Dataset:
    ds = owned_dataset(db, member, spec["dataset"])
    if spec.get("sql"):
        # Columns are the query's own; check it's a single read-only SELECT now, not on first view.
        try:
            sql, _ = bind(spec["sql"], [Param(**p) for p in spec.get("params") or []])
            validate_select(sql)
        except QueryError as e:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
        return ds
    cols = {c["name"] for c in ds.columns}
    for m in spec["metrics"]:
        if m["agg"] == "metric":
            try:
                m["label"] = require_approved(db, ds, m["field"]).name
            except QueryError as e:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    missing = [m["field"] for m in spec["metrics"] if m["agg"] != "metric" and m["field"] != "*" and m["field"] not in cols]
    missing += [spec[k] for k in ("groupBy", "seriesBy") if spec.get(k) and spec[k] not in cols]
    missing += [col for col in spec.get("drill") or [] if col not in cols]
    if missing:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f'"{missing[0]}" isn\'t a column in {ds.name}')
    return ds


# ---------- dashboards ----------


@router.get("/dashboards", response_model=list[DashboardSummary])
def list_dashboards(member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    dashboards = db.scalars(
        select(Dashboard)
        .where(Dashboard.workspace_id == member.workspace_id, visible_clause(Dashboard, member))
        .order_by(Dashboard.updated_at.desc())
        .options(selectinload(Dashboard.charts))  # one query for every dashboard's charts, not one each
    ).all()
    names = dict(db.execute(select(Dataset.id, Dataset.name).where(Dataset.workspace_id == member.workspace_id)).all())
    return [
        DashboardSummary(
            id=d.id, name=d.name, description=d.description,
            chart_count=sum(1 for c in d.charts if c.kind == "card"), kpi_count=sum(1 for c in d.charts if c.kind == "kpi"),
            dataset_names=sorted({names[c.dataset_id] for c in d.charts if c.dataset_id in names}),
            shared=d.share_token is not None, updated_at=d.updated_at,
            visibility=d.visibility or "workspace", created_by=d.created_by, updated_by=d.updated_by,
        )
        for d in dashboards
    ]


@router.post("/dashboards", response_model=DashboardOut, status_code=status.HTTP_201_CREATED)
def create_dashboard(body: DashboardIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    plans.check_member_quota(db, member, "dashboards")
    d = Dashboard(
        workspace_id=member.workspace_id, name=body.name.strip(), description=body.description, created_by=member.user_id,
        updated_by=member.user_id, visibility=body.visibility,
    )
    db.add(d)
    db.flush()
    record_action(db, member, "dashboard.create", "dashboard", d.id, {"visibility": body.visibility})
    db.commit()
    db.refresh(d)
    track("dashboard_created", {"visibility": body.visibility})
    return _out(db, d, member)


@router.get("/dashboards/{dashboard_id}", response_model=DashboardOut)
def get_dashboard(dashboard_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    return _out(db, _dashboard(db, member, dashboard_id), member)


@router.patch("/dashboards/{dashboard_id}", response_model=DashboardOut)
def update_dashboard(
    dashboard_id: str, body: DashboardPatch, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)
):
    _editor(member)
    d = _dashboard(db, member, dashboard_id)
    data = body.model_dump(exclude_unset=True)
    if "name" in data:
        d.name = data["name"].strip()
    if "description" in data:
        d.description = data["description"]
    if "date_fields" in data:
        for ds_id, col in data["date_fields"].items():
            ds = owned_dataset(db, member, ds_id)
            if not any(c["name"] == col and c["type"] == "date" for c in ds.columns):
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f'"{col}" isn\'t a date column in {ds.name}')
        d.date_fields = dict(data["date_fields"])
    if "filter_columns" in data:
        d.filter_columns = list(dict.fromkeys(data["filter_columns"]))
    if "kpi_layout" in data:
        d.kpi_layout = data["kpi_layout"]
    if "canvas_layout" in data:
        d.canvas_layout = data["canvas_layout"]
    if "pages" in data:
        ids = [p["id"] for p in data["pages"]]
        if len(set(ids)) != len(ids):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Two pages share the same id")
        old_ids = [p["id"] for p in _pages(d)]
        for c in d.charts:
            # Pin every chart to its page now, so reordering pages doesn't move charts; charts on a
            # deleted page move to the new first page.
            current = _page_of(old_ids, c)
            c.page_id = current if current in ids else ids[0]
        d.pages = [{"id": p["id"], "name": p["name"].strip()} for p in data["pages"]]
    if "visibility" in data:
        set_visibility(d, member, data["visibility"])
    if "variables" in data:
        names = [v["name"] for v in data["variables"]]
        if len(set(names)) != len(names):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Two variables share the same name")
        d.variables = data["variables"]
    if "refresh_seconds" in data:
        d.refresh_seconds = data["refresh_seconds"] or None
    if "theme" in data:
        d.theme = None if data["theme"] in (None, "auto") else data["theme"]
    touched(d, member)
    record_action(db, member, "dashboard.update", "dashboard", d.id, {"fields": sorted(data)})
    db.commit()
    db.refresh(d)
    return _out(db, d, member)


@router.delete("/dashboards/{dashboard_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dashboard(dashboard_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    d = _dashboard(db, member, dashboard_id)
    record_action(db, member, "dashboard.delete", "dashboard", d.id, {"name": d.name})
    chart_ids = [c.id for c in d.charts]
    if chart_ids:
        db.execute(delete(ChartAnnotation).where(ChartAnnotation.chart_id.in_(chart_ids)))
    db.delete(d)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/dashboards/{dashboard_id}/duplicate", response_model=DashboardOut, status_code=status.HTTP_201_CREATED)
def duplicate_dashboard(dashboard_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    plans.check_member_quota(db, member, "dashboards")
    src = _dashboard(db, member, dashboard_id)
    copy = Dashboard(
        workspace_id=src.workspace_id, name=f"{src.name} (copy)"[:200], description=src.description,
        date_fields=dict(src.date_fields or {}), filter_columns=list(src.filter_columns or []), created_by=member.user_id,
        pages=[dict(p) for p in (src.pages or [])], variables=[dict(v) for v in (src.variables or [])],
        refresh_seconds=src.refresh_seconds, theme=src.theme,
    )
    db.add(copy)
    db.flush()
    id_map = {}
    for c in src.charts:
        new = Chart(
            dashboard_id=copy.id, dataset_id=c.dataset_id, spec=dict(c.spec), kind=c.kind, note=c.note, position=c.position, page_id=c.page_id
        )
        db.add(new)
        db.flush()
        id_map[c.id] = new.id
    copy.kpi_layout = [{**item, "i": id_map[item["i"]]} for item in (src.kpi_layout or []) if item.get("i") in id_map]
    copy.canvas_layout = [{**item, "i": id_map[item["i"]]} for item in (src.canvas_layout or []) if item.get("i") in id_map]
    db.commit()
    db.refresh(copy)
    return _out(db, copy, member)


@router.get("/dashboards/{dashboard_id}/view", response_model=DashboardViewOut)
def dashboard_view(
    dashboard_id: str,
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    f: str | None = Query(None, description="JSON object {column: value}"),
    page: str | None = Query(None, max_length=32, description="Only this report page's charts"),
    x: str | None = Query(None, description="Cross-filter: JSON object {column: value} picked on one chart"),
    xs: str | None = Query(None, max_length=32, description="The chart the cross-filter was picked on"),
    v: str | None = Query(None, description="Variables: JSON object {name: value}"),
    member: WorkspaceMember = Depends(current_membership),
    db: Session = Depends(get_db),
):
    d = _dashboard(db, member, dashboard_id)
    cross, source = _cross_filter(d, x, xs)
    return _view(db, d, date_from, date_to, _parse_filters(f), page, cross, source, role=member.role, variables=_parse_variables(d, v))


@router.post("/charts/{chart_id}/drill", response_model=DrillOut)
def drill(chart_id: str, body: DrillIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """One chart, one level down the path clicked so far, with the dashboard's filters applied."""
    chart = _chart(db, member, chart_id)
    d = chart.dashboard
    ds = db.get(Dataset, chart.dataset_id) if chart.dataset_id else None
    if ds is None or ds.workspace_id != d.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The dataset behind this chart was deleted.")
    if body.date_from and body.date_to and body.date_from > body.date_to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "The start date is after the end date")
    spec, added, level, deeper = drill_spec(chart.spec, ds, body.path)
    filters = _chart_filters(d, ds, body.date_from, body.date_to, body.filters)
    started = time.perf_counter()
    con = connect_recorded(db, d.workspace_id, [ds], access_for(db, d.workspace_id, member.role), user_id=member.user_id)
    try:
        rows, insight = chart_insight(con, spec, ds, filters)
    except QueryError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        con.close()
    log_query(db, d.workspace_id, member.user_id, "dashboard", started, "ok", len(rows))
    return DrillOut(spec=spec, rows=rows, insight=InsightOut(**insight.__dict__), level=level, can_drill=deeper, filters=added)


@router.post("/charts/{chart_id}/forecast", response_model=ForecastOut)
def forecast(chart_id: str, body: ForecastIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """The next periods of a line or area chart over a date, with a 95% range and the past points that look unusual (app/forecast.py)."""
    chart = _chart(db, member, chart_id)
    d, spec = chart.dashboard, chart.spec
    ds = db.get(Dataset, chart.dataset_id) if chart.dataset_id else None
    if ds is None or ds.workspace_id != d.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The dataset behind this chart was deleted.")
    group_by = spec.get("groupBy")
    kinds = {c["name"]: c["type"] for c in ds.columns}
    if spec.get("chartType") not in ("line", "area") or spec.get("sql") or spec.get("seriesBy") or kinds.get(group_by) != "date":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Forecasts work on line and area charts over a date, without a colour split.")
    if body.date_from and body.date_to and body.date_from > body.date_to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "The start date is after the end date")
    # Oldest first, whatever order the chart is sorted in for display.
    spec = {**spec, "sort": "label", "limit": 1000}
    filters = _chart_filters(d, ds, body.date_from, body.date_to, body.filters)
    started = time.perf_counter()
    con = connect_recorded(db, d.workspace_id, [ds], access_for(db, d.workspace_id, member.role), user_id=member.user_id)
    try:
        rows = run_spec(con, spec, ds, filters)
    except QueryError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        con.close()
    log_query(db, d.workspace_id, member.user_id, "dashboard", started, "ok", len(rows))
    key = metric_key(spec["metrics"][0])
    try:
        f = forecast_series([str(r[group_by]) for r in rows], [r.get(key) for r in rows],
                            spec.get("dateBucket") or "month", body.horizon, date.today())
    except ForecastError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    track("chart_forecast", {"horizon": body.horizon, "points": len(rows), "anomalies": len(f.anomalies)})
    return ForecastOut(
        metric=key,
        points=[ForecastPoint(label=lab, value=v, low=lo, high=hi) for lab, v, lo, hi in zip(f.labels, f.values, f.low, f.high)],
        anomalies=f.anomalies, method=f"Holt linear trend (alpha {f.alpha}, beta {f.beta})", mape=f.mape,
    )


@router.post("/charts/{chart_id}/explain", response_model=ExplainOut)
def explain_change(chart_id: str, body: ExplainIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Which segments drove the change of a line or area chart's measure between two buckets (app/drivers.py)."""
    chart = _chart(db, member, chart_id)
    d, spec = chart.dashboard, chart.spec
    ds = db.get(Dataset, chart.dataset_id) if chart.dataset_id else None
    if ds is None or ds.workspace_id != d.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The dataset behind this chart was deleted.")
    group_by = spec.get("groupBy")
    kinds = {c["name"]: c["type"] for c in ds.columns}
    if spec.get("chartType") not in ("line", "area", "bar") or spec.get("sql") or spec.get("seriesBy") or kinds.get(group_by) != "date":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Why did it change works on charts over a date, without a colour split.")
    bucket = spec.get("dateBucket") or "month"
    filters = _chart_filters(d, ds, body.date_from, body.date_to, body.filters)
    access = access_for(db, d.workspace_id, member.role)
    masked = set(access[ds.id].columns) if ds.id in access else set()
    started = time.perf_counter()
    con = connect_recorded(db, d.workspace_id, [ds], access, user_id=member.user_id)
    try:
        labels = [str(r[group_by]) for r in run_spec(con, {**spec, "sort": "label", "limit": 1000}, ds, filters)]
        if body.from_label and body.to_label:
            frm, to = body.from_label, body.to_label
        elif body.to_label in labels and labels.index(body.to_label) > 0:
            to = body.to_label
            frm = labels[labels.index(to) - 1]
        else:
            done = [lab for lab in labels if not is_current_bucket(lab, bucket, date.today())]
            if len(done) < 2:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "The chart needs at least two complete periods to compare.")
            frm, to = done[-2], done[-1]
        if frm not in labels or to not in labels:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Pick two periods the chart shows.")
        x = explain(con, spec, ds, filters, bucket, frm, to, masked)
    except DriverError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    except QueryError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        con.close()
    log_query(db, d.workspace_id, member.user_id, "dashboard", started, "ok", len(labels))
    track("chart_explain", {"dimensions": len(x.dimensions), "explained": x.best is not None})
    return ExplainOut(
        metric=metric_key(spec["metrics"][0]), from_label=frm, to_label=to, from_value=x.from_value, to_value=x.to_value,
        change=x.change, pct_change=x.pct_change, sentence=x.sentence, best=x.best,
        dimensions=[DriverDimension(column=dm.column, concentration=dm.concentration,
                                    segments=[DriverSegment(**sg.__dict__) for sg in dm.segments]) for dm in x.dimensions],
    )


@router.get("/dashboards/{dashboard_id}/filter-values/{column}", response_model=list[str])
def filter_values(dashboard_id: str, column: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    d = _dashboard(db, member, dashboard_id)
    return _filter_values(db, d, column, member.role)


def _filter_values(db: Session, d: Dashboard, column: str, role: str) -> list[str]:
    # Only the dashboard's own filter columns: otherwise a share link would list the raw values of any
    # column behind it (emails, phone numbers...).
    if column not in (d.filter_columns or []):
        return []
    datasets = [ds for ds in _datasets(db, d).values() if any(c["name"] == column for c in ds.columns)]
    if not datasets:
        return []
    con = connect_recorded(db, d.workspace_id, datasets, access_for(db, d.workspace_id, role))
    try:
        values: dict[str, None] = {}
        for ds in datasets:
            values.update(dict.fromkeys(distinct_values(con, ds, column)))
        return sorted(values)[:300]
    finally:
        con.close()


# ---------- charts ----------


@router.post("/dashboards/{dashboard_id}/charts", response_model=ChartOut, status_code=status.HTTP_201_CREATED)
def add_chart(dashboard_id: str, body: ChartIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    d = _dashboard(db, member, dashboard_id)
    if len(d.charts) >= MAX_CHARTS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"A dashboard can hold up to {MAX_CHARTS} charts.")
    spec = body.spec.model_dump(exclude_none=True)
    ds = _check_spec_dataset(db, member, spec)
    position = max((c.position for c in d.charts), default=-1) + 1
    page_ids = [p["id"] for p in _pages(d)]
    if body.page_id and body.page_id not in page_ids:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That page isn't on this dashboard")
    chart = Chart(
        dashboard_id=d.id, dataset_id=ds.id, spec=spec, kind=body.kind, note=body.note, position=position,
        page_id=body.page_id or page_ids[0],
    )
    db.add(chart)
    # First chart from a dataset with a date column: use it for the date filter.
    if ds.id not in (d.date_fields or {}):
        date_col = next((c["name"] for c in ds.columns if c["type"] == "date"), None)
        if date_col:
            d.date_fields = {**(d.date_fields or {}), ds.id: date_col}
    d.updated_at = func.now()
    db.commit()
    db.refresh(chart)
    return _chart_out(chart, page_ids)


@router.patch("/charts/{chart_id}", response_model=ChartOut)
def update_chart(chart_id: str, body: ChartPatch, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    chart = _chart(db, member, chart_id)
    data = body.model_dump(exclude_unset=True)
    if body.spec is not None:
        spec = body.spec.model_dump(exclude_none=True)
        chart.dataset_id = _check_spec_dataset(db, member, spec).id
        chart.spec = spec
    if "kind" in data and data["kind"]:
        chart.kind = data["kind"]
    if "note" in data:
        chart.note = data["note"]
    page_ids = [p["id"] for p in _pages(chart.dashboard)]
    if data.get("page_id"):
        if data["page_id"] not in page_ids:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "That page isn't on this dashboard")
        chart.page_id = data["page_id"]
    chart.dashboard.updated_at = func.now()
    db.commit()
    db.refresh(chart)
    return _chart_out(chart, page_ids)


@router.delete("/charts/{chart_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_chart(chart_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    chart = _chart(db, member, chart_id)
    d = chart.dashboard
    d.kpi_layout = [i for i in (d.kpi_layout or []) if i.get("i") != chart.id]
    d.canvas_layout = [i for i in (d.canvas_layout or []) if i.get("i") != chart.id]
    db.execute(delete(ChartAnnotation).where(ChartAnnotation.chart_id == chart.id))
    db.delete(chart)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/dashboards/{dashboard_id}/order", response_model=list[ChartOut])
def reorder(dashboard_id: str, body: OrderIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    d = _dashboard(db, member, dashboard_id)
    by_id = {c.id: c for c in d.charts}
    if set(body.chart_ids) - set(by_id):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Unknown chart in the new order")
    ordered = [by_id[i] for i in body.chart_ids] + [c for c in d.charts if c.id not in body.chart_ids]
    for n, c in enumerate(ordered):
        c.position = n
    db.commit()
    page_ids = [p["id"] for p in _pages(d)]
    return [_chart_out(c, page_ids) for c in ordered]


@router.post("/charts/preview", response_model=PreviewOut)
def preview(body: PreviewIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Live result for the chart builder, before anything is saved."""
    spec = body.spec.model_dump(exclude_none=True)
    if spec.get("sql"):
        _editor(member)  # SQL charts come from SQL Lab, which is for analysts and up
    ds = _check_spec_dataset(db, member, spec)
    date_field = body.date_field or next((c["name"] for c in ds.columns if c["type"] == "date"), None)
    filters = Filters(date_field, body.date_from, body.date_to) if date_field and (body.date_from or body.date_to) else None
    con = connect_as(db, member, list(_all_datasets(db, member.workspace_id).values()) if spec.get("sql") else [ds], sql=spec.get("sql"))
    try:
        rows, insight = chart_insight(con, spec, ds, filters)
    except QueryError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e
    finally:
        con.close()
    return PreviewOut(rows=rows, insight=InsightOut(**insight.__dict__))


@router.post("/datasets/{dataset_id}/starter-dashboard", response_model=DashboardOut, status_code=status.HTTP_201_CREATED)
def starter_dashboard(dataset_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    """Build a first dashboard from the dataset's column types (rules only; AI comes later)."""
    _editor(member)
    plans.check_member_quota(db, member, "dashboards")
    ds = owned_dataset(db, member, dataset_id)
    con = connect_as(db, member, [ds])
    try:
        charts, date_fields, filter_columns = starter_specs(con, ds)
    finally:
        con.close()
    d = Dashboard(
        workspace_id=member.workspace_id, name=f"{ds.name} overview"[:200],
        description=f"Built from {ds.source_filename}", date_fields=date_fields, filter_columns=filter_columns,
        created_by=member.user_id,
    )
    db.add(d)
    db.flush()
    for n, ch in enumerate(charts):
        db.add(Chart(dashboard_id=d.id, dataset_id=ds.id, spec=ch["spec"], kind=ch["kind"], position=n))
    db.commit()
    db.refresh(d)
    return _out(db, d, member)


# ---------- annotations ----------

MAX_ANNOTATIONS = 50


@router.get("/dashboards/{dashboard_id}/annotations", response_model=list[AnnotationOut])
def list_annotations(dashboard_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    d = _dashboard(db, member, dashboard_id)
    ids = [c.id for c in d.charts]
    if not ids:
        return []
    return db.scalars(select(ChartAnnotation).where(ChartAnnotation.chart_id.in_(ids)).order_by(ChartAnnotation.created_at)).all()


@router.post("/charts/{chart_id}/annotations", response_model=AnnotationOut, status_code=status.HTTP_201_CREATED)
def add_annotation(chart_id: str, body: AnnotationIn, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    chart = _chart(db, member, chart_id)
    n = db.scalar(select(func.count()).select_from(ChartAnnotation).where(ChartAnnotation.chart_id == chart.id)) or 0
    if n >= MAX_ANNOTATIONS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"A chart can hold up to {MAX_ANNOTATIONS} notes.")
    a = ChartAnnotation(workspace_id=member.workspace_id, chart_id=chart.id, x=body.x.strip(), text=body.text.strip(), created_by=member.user_id)
    db.add(a)
    record_action(db, member, "chart.annotate", "chart", chart.id)
    db.commit()
    db.refresh(a)
    return a


@router.delete("/annotations/{annotation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_annotation(annotation_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    a = db.get(ChartAnnotation, annotation_id)
    if a is None or a.workspace_id != member.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Note not found")
    _chart(db, member, a.chart_id)  # the dashboard must be visible to you
    db.delete(a)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- sharing ----------


def _visibility(db: Session, user_id: str | None) -> str:
    profile = db.get(UserProfile, user_id) if user_id else None
    return profile.dashboard_visibility if profile else "team"


@router.post("/dashboards/{dashboard_id}/share", response_model=ShareOut)
def share(dashboard_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    plans.require_feature(db, member, "analytics.dashboard_sharing")
    d = _dashboard(db, member, dashboard_id)
    if _visibility(db, member.user_id) != "anyone":
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            'Your dashboard sharing is set to "Team members only". Change it to "Anyone with the link" on your profile first.',
        )
    d.share_token = d.share_token or secrets.token_urlsafe(24)
    if not d.created_by:
        d.created_by = member.user_id
    record_action(db, member, "dashboard.share", "dashboard", d.id)
    db.commit()
    track("dashboard_shared")
    return ShareOut(share_token=d.share_token)


@router.delete("/dashboards/{dashboard_id}/share", response_model=ShareOut)
def unshare(dashboard_id: str, member: WorkspaceMember = Depends(current_membership), db: Session = Depends(get_db)):
    _editor(member)
    d = _dashboard(db, member, dashboard_id)
    d.share_token = None
    record_action(db, member, "dashboard.unshare", "dashboard", d.id)
    db.commit()
    return ShareOut(share_token=None)


def _shared(db: Session, token: str) -> Dashboard:
    from app import tenancy

    tenancy.bypass(db)  # find the token's workspace first; everything after is bound to it
    d = db.scalar(select(Dashboard).where(Dashboard.share_token == token)) if token else None
    if d is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This link doesn't work any more. Ask for a new one.")
    tenancy.bind(db, d.workspace_id)
    # The creator can turn link sharing off on their profile; that disables existing links too.
    if _visibility(db, d.created_by) != "anyone":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "The owner has turned off link sharing for this dashboard.")
    return d


@public.get("/dashboards/{token}", response_model=DashboardOut)
def public_dashboard(token: str, db: Session = Depends(get_db)):
    return _out(db, _shared(db, token), None)


@public.get("/dashboards/{token}/view", response_model=DashboardViewOut)
def public_view(
    token: str,
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    f: str | None = None,
    page: str | None = Query(None, max_length=32),
    x: str | None = None,
    xs: str | None = Query(None, max_length=32),
    v: str | None = None,
    db: Session = Depends(get_db),
):
    d = _shared(db, token)
    cross, source = _cross_filter(d, x, xs)
    return _view(db, d, date_from, date_to, _parse_filters(f), page, cross, source, role="public", variables=_parse_variables(d, v))


@public.get("/dashboards/{token}/filter-values/{column}", response_model=list[str])
def public_filter_values(token: str, column: str, db: Session = Depends(get_db)):
    return _filter_values(db, _shared(db, token), column, "public")


