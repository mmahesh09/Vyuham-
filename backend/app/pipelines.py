"""ETL/ELT pipelines: a DAG of steps that read datasets, transform them in SQL, check them and write
managed datasets. Runs happen on the background worker (app/jobs.py), never inside a web request.

A pipeline's `graph` is the canvas document ({nodes, edges}). Each node's `data.config.type` is one of:

    schedule     marks how the pipeline starts (the schedule itself is on the pipeline)
    source       {dataset_id}                                read one dataset
    sql          {sql, python?}                              a SELECT over upstream steps and/or datasets
    dedupe       {keys: [..], order_by?}                     keep one row per key (the latest by order_by)
    validate     {checks: [..], on_fail: fail|warn|drop}     data quality checks; passes rows through
    destination  {target_name, layer, mode, watermark?, lookback_minutes?, keys?} write the input to a managed dataset

Steps are referred to in SQL by their `name` (config.name, an identifier). Every step's result is a
DuckDB temp table in one sandboxed connection for the run, and is also saved under the run's folder
so "retry selected steps" can reuse what already succeeded. Python code on a sql step is generated for
export (to run in your own orchestrator); Vyuham executes the SQL, and says so.

Writes: `replace` rebuilds the target (a full refresh), `append` adds every row, `incremental` adds only
rows whose watermark column is newer than the target's current maximum (or, with `lookback_minutes`, late
rows that far behind it too, replacing their old version by `keys`), `merge` upserts by `keys`
(rows whose key is already in the target replace it, the rest are added). Overwriting a dataset that
this pipeline didn't create needs explicit confirmation when the run is started. After a write, the
target's own quality rules run, and a failed blocking rule stops whatever reads it next.

Triggers: a pipeline can run after others succeed (`Pipeline.triggers`); app/jobs.py finds those runs
each scheduler pass, and `trigger_cycle` refuses a loop.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import shutil
import threading
import time
from collections import deque
from collections.abc import Iterator
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import duckdb
import pandas as pd
import pyarrow.parquet as pq
from sqlalchemy import and_, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app import files
from app import pipeline_steps as ps
from app.incremental import MAX_LOOKBACK_MINUTES
from app.models import Dataset, Pipeline, PipelineRun, PipelineVersion, WorkspaceMember
from app.pipeline_history import diff, fingerprint, is_empty, summarize
from app.query import FILE_LIKE, QueryError, connect, duckdb_message, quote, table_names, validate_select, view_name, workspace_dir

STEP_TYPES = tuple(ps.ARITY)
KIND_FOR = {
    "schedule": "trigger", "source": "integration", "sql": "agent", "dedupe": "agent", "validate": "review", "destination": "delivery",
    **{t: "transform" for t in ps.TRANSFORMS},
}
MAX_NODES = 20
# Independent steps of a run at the same time. They share the run's DuckDB database and its limits
# (threads, memory; see query.connect), so this spreads the run's budget rather than adding to it. 1 = one at a time.
MAX_PARALLEL_STEPS = 4
SCHEDULES = ("manual", "hourly", "daily", "weekly", "interval", "cron")
MIN_SCHEDULE_MINUTES = 5  # the same floor as dynamic tables
MAX_INTERVAL_MINUTES = 1440
logger = logging.getLogger("app.pipelines")
NAME_RX = re.compile(r"^[a-z_][a-z0-9_]{0,39}$")
CHECKS = ("not_null", "unique", "accepted_values", "references", "row_count_min", "expression")


class PipelineError(ValueError):
    """A problem with the pipeline definition or a step; shown to the person as-is."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def slug(text: str) -> str:
    s = "_".join(re.findall(r"[a-z0-9]+", (text or "").lower()))[:40] or "step"
    return f"s_{s}" if s[0].isdigit() else s


# ---------- graph ----------


def nodes_of(graph: dict) -> list[dict]:
    return [n for n in (graph or {}).get("nodes") or [] if isinstance(n, dict) and n.get("id")]


def edges_of(graph: dict) -> list[dict]:
    return [e for e in (graph or {}).get("edges") or [] if isinstance(e, dict) and e.get("source") and e.get("target")]


def config(node: dict) -> dict:
    return ((node.get("data") or {}).get("config")) or {}


def step_type(node: dict) -> str:
    return config(node).get("type") or "schedule"


def step_name(node: dict) -> str:
    return config(node).get("name") or slug((node.get("data") or {}).get("label") or node["id"])


def topo_order(graph: dict) -> list[str]:
    """Node ids in dependency order. Raises on a cycle."""
    ids = [n["id"] for n in nodes_of(graph)]
    indeg = {i: 0 for i in ids}
    out: dict[str, list[str]] = {i: [] for i in ids}
    for e in edges_of(graph):
        if e["source"] in indeg and e["target"] in indeg:
            out[e["source"]].append(e["target"])
            indeg[e["target"]] += 1
    q = deque(i for i in ids if indeg[i] == 0)
    order = []
    while q:
        i = q.popleft()
        order.append(i)
        for t in out[i]:
            indeg[t] -= 1
            if indeg[t] == 0:
                q.append(t)
    if len(order) != len(ids):
        raise PipelineError("The pipeline has a cycle. Remove a connection so every step runs after the ones it reads.")
    return order


def upstream(graph: dict, node_id: str) -> list[str]:
    return [e["source"] for e in edges_of(graph) if e["target"] == node_id]


def downstream_closure(graph: dict, ids: list[str]) -> set[str]:
    seen = set(ids)
    q = deque(ids)
    while q:
        i = q.popleft()
        for e in edges_of(graph):
            if e["source"] == i and e["target"] not in seen:
                seen.add(e["target"])
                q.append(e["target"])
    return seen


def data_inputs(graph: dict, nodes: dict[str, dict], node_id: str) -> list[tuple[str, str]]:
    """(input node id, output handle) for each data connection into a step, in edge order. Schedule links aren't data."""
    out = []
    for e in edges_of(graph):
        if e["target"] == node_id and e["source"] in nodes and step_type(nodes[e["source"]]) != "schedule":
            out.append((e["source"], e.get("sourceHandle") or "main"))
    return out


def output_table(nodes: dict[str, dict], node_id: str, handle: str = "main") -> str:
    """The temp table a step's output (main, or a branch's else) lives in."""
    name = step_name(nodes[node_id])
    return name + ps.ELSE_SUFFIX if handle == "else" and step_type(nodes[node_id]) == "branch" else name


def input_refs(graph: dict, nodes: dict[str, dict], node_id: str) -> list[str]:
    return [quote(output_table(nodes, src, handle)) for src, handle in data_inputs(graph, nodes, node_id)]


def ancestors(graph: dict, ids) -> set[str]:
    seen: set[str] = set()
    q = deque(ids)
    while q:
        for u in upstream(graph, q.popleft()):
            if u not in seen:
                seen.add(u)
                q.append(u)
    return seen


def validate_graph(graph: dict, datasets: list[Dataset]) -> list[str]:
    """Problems that stop a pipeline from running, in plain words (empty = runnable)."""
    problems: list[str] = []
    nodes = nodes_of(graph)
    if not nodes:
        return ["Add at least one step."]
    if len(nodes) > MAX_NODES:
        problems.append(f"A pipeline can have up to {MAX_NODES} steps.")
    try:
        topo_order(graph)
    except PipelineError as e:
        problems.append(str(e))
    by_id = {d.id: d for d in datasets}
    aliases = set(table_names(datasets).values())
    names: dict[str, str] = {}
    by_node = {x["id"]: x for x in nodes}
    for n in nodes:
        t, c, label = step_type(n), config(n), (n.get("data") or {}).get("label") or n["id"]
        if t not in STEP_TYPES:
            problems.append(f'"{label}" has an unknown step type.')
            continue
        name = step_name(n)
        if t not in ("schedule", "destination"):
            if not NAME_RX.match(name):
                problems.append(f'"{label}": its name must be lowercase letters, digits and _ (for example clean_orders).')
            elif name in names:
                problems.append(f'Two steps are called "{name}". Give each its own name.')
            elif name in aliases:
                problems.append(f'"{label}": the name "{name}" is already a dataset table. Choose another name.')
            elif name.endswith(ps.ELSE_SUFFIX):
                problems.append(f'"{label}": names can\'t end in "{ps.ELSE_SUFFIX}" (that is the second output of a branch).')
            names[name] = n["id"]
        ups = data_inputs(graph, by_node, n["id"])
        low, high = ps.ARITY[t]
        if t in ps.TRANSFORMS and (len(ups) < low or (high is not None and len(ups) > high)):
            need = {(2, 2): "exactly two inputs", (2, None): "at least two inputs"}.get((low, high), "exactly one incoming connection")
            problems.append(f'"{label}" needs {need}.')
        if t in ps.TRANSFORMS:
            try:
                ps.check_config(t, c)
            except ps.StepConfigError as e:
                problems.append(f'"{label}": {e}')
        if t == "source":
            if c.get("dataset_id") not in by_id:
                problems.append(f'"{label}": choose a dataset that exists.')
        elif t == "sql":
            sql = (c.get("sql") or "").strip()
            if not sql:
                problems.append(f'"{label}": write the SQL for this step.')
            else:
                try:
                    validate_select(sql)
                except QueryError as e:
                    problems.append(f'"{label}": {e}')
        elif t in ("dedupe", "validate", "destination"):
            if len(ups) != 1:
                problems.append(f'"{label}" needs exactly one incoming connection.')
            if t == "dedupe" and not c.get("keys"):
                problems.append(f'"{label}": choose the columns that identify a duplicate.')
            if t == "validate":
                for chk in c.get("checks") or []:
                    if chk.get("type") not in CHECKS:
                        problems.append(f'"{label}": unknown check "{chk.get("type")}".')
                    if chk.get("type") == "expression":
                        try:
                            validate_select(f"SELECT 1 WHERE {chk.get('sql') or 'TRUE'}")
                        except QueryError as e:
                            problems.append(f'"{label}": {e}')
            if t == "destination":
                if not (c.get("target_name") or "").strip() and not c.get("dataset_id"):
                    problems.append(f'"{label}": name the table to write.')
                if c.get("mode") == "incremental" and not c.get("watermark"):
                    problems.append(f'"{label}": incremental writes need a watermark column (a date or increasing id).')
                back = c.get("lookback_minutes") or 0
                if c.get("mode") == "incremental" and back:
                    if type(back) is not int or not 0 <= back <= MAX_LOOKBACK_MINUTES:
                        problems.append(f'"{label}": the look back for late rows must be between 0 minutes and 7 days.')
                    elif not merge_keys(c):
                        problems.append(f'"{label}": looking back reads rows again, so it needs key columns to avoid adding them twice.')
                if c.get("mode") == "merge" and not merge_keys(c):
                    problems.append(f'"{label}": merge writes need at least one key column.')
    return problems


# ---------- step SQL ----------


def step_select(node: dict, graph: dict, nodes: dict[str, dict]) -> str | None:
    """The SELECT that produces this step's rows (None for steps that produce nothing)."""
    t, c = step_type(node), config(node)
    refs = input_refs(graph, nodes, node["id"])
    src = refs[0] if refs else None
    if t in ps.TRANSFORMS:
        inputs = [i for i, _ in data_inputs(graph, nodes, node["id"])]
        left = inputs.index(c["left"]) if t == "join" and c.get("left") in inputs else 0
        try:
            return ps.compile_transform(t, c, refs, left)
        except ps.StepConfigError as e:
            raise PipelineError(str(e)) from e
    if t == "source":
        cols = c.get("columns")
        sel = ", ".join(quote(x) for x in cols) if cols else "*"
        return f"SELECT {sel} FROM {view_name(c['dataset_id'])}"  # nosec B608 - server-built identifiers
    if t == "sql":
        return c["sql"].strip().rstrip(";")
    if t == "dedupe":
        keys = ", ".join(quote(k) for k in c["keys"])
        order = f"{quote(c['order_by'])} DESC NULLS LAST" if c.get("order_by") else "1"
        return (f"SELECT * EXCLUDE (__vy_rn) FROM (SELECT *, row_number() OVER (PARTITION BY {keys} ORDER BY {order}) AS __vy_rn "
                f"FROM {src}) WHERE __vy_rn = 1")  # nosec B608
    if t == "validate":
        return f"SELECT * FROM {src}"  # nosec B608
    return None


def check_sql(chk: dict, src: str) -> tuple[str, str]:
    """(SQL counting failing rows, SQL predicate a row fails) for one check."""
    col = quote(chk.get("column") or "")
    t = chk["type"]
    if t == "not_null":
        bad = f"{col} IS NULL"
    elif t == "unique":
        # No predicate: which copy to keep depends on the other checks, so run_checks_step drops these itself.
        return (f"SELECT COALESCE(SUM(n - 1), 0) FROM (SELECT COUNT(*) n FROM {src} WHERE {col} IS NOT NULL "
                f"GROUP BY {col} HAVING COUNT(*) > 1)", "FALSE")  # nosec B608
    elif t == "accepted_values":
        vals = ", ".join("'" + str(v).replace("'", "''") + "'" for v in (chk.get("values") or [])) or "NULL"
        bad = f"{col} IS NOT NULL AND CAST({col} AS VARCHAR) NOT IN ({vals})"
    elif t == "references":
        if FILE_LIKE.search(chk.get("ref_table") or ""):  # a quoted path would read the file, around masking
            raise QueryError("Point the check at a step or a dataset table, not a file.")
        ref_table = quote(chk.get("ref_table") or "")
        ref_col = quote(chk.get("ref_column") or chk.get("column") or "")
        bad = f"{col} IS NOT NULL AND {col} NOT IN (SELECT {ref_col} FROM {ref_table} WHERE {ref_col} IS NOT NULL)"
    elif t == "row_count_min":
        n = int(chk.get("min") or 1)
        return f"SELECT CASE WHEN COUNT(*) < {n} THEN 1 ELSE 0 END FROM {src}", "FALSE"  # nosec B608
    else:  # expression: rows must satisfy it
        bad = f"NOT COALESCE(({chk.get('sql') or 'TRUE'}), FALSE)"
    return f"SELECT COUNT(*) FROM {src} WHERE {bad}", bad  # nosec B608


def describe_check(chk: dict) -> str:
    c = chk.get("column")
    return {
        "not_null": f"{c} is never empty",
        "unique": f"{c} is unique",
        "accepted_values": f"{c} is one of {', '.join(map(str, chk.get('values') or []))}",
        "references": f"every {c} exists in {chk.get('ref_table')}.{chk.get('ref_column') or c}",
        "row_count_min": f"at least {chk.get('min') or 1} rows",
        "expression": f"rows satisfy {chk.get('sql')}",
    }.get(chk.get("type"), str(chk.get("type")))


# ---------- running ----------


def run_dir(workspace_id: str, run_id: str) -> Path:
    return Path(workspace_dir(workspace_id)) / "_pipeline_runs" / run_id


class _Log:
    def __init__(self, run: PipelineRun, db: Session):
        self.run, self.db = run, db

    def step(self, node_id: str) -> dict:
        steps = dict(self.run.steps or {})
        return dict(steps.get(node_id) or {"status": "pending", "logs": []})

    def put(self, node_id: str, entry: dict, commit: bool = True) -> None:
        steps = dict(self.run.steps or {})
        steps[node_id] = entry
        self.run.steps = steps
        if commit:
            self.db.commit()

    def line(self, node_id: str, text: str) -> None:
        e = self.step(node_id)
        e["logs"] = [*(e.get("logs") or []), f"{_now().strftime('%H:%M:%S')} {text}"][-50:]
        self.put(node_id, e)


def runs_as(db: Session, p: Pipeline) -> str | None:
    """Whose access a run nobody started by hand (a schedule, an upstream pipeline) reads with: whoever published the
    version it runs. A pipeline that was never published runs its draft, as the last person to change that draft
    (`created_by`, see routers/pipelines.py). None when that person's account is gone: a viewer's access."""
    v = db.get(PipelineVersion, p.published_version_id) if p.published_version_id else None
    return v.created_by if v is not None else p.created_by


ACCESS_FILE = "access"  # beside a run's saved step results: which access rules they were read under


def _access_key(access: dict) -> str:
    rules = {i: [a.hidden, sorted(a.columns.items())] for i, a in access.items() if a.hidden or a.columns}
    return hashlib.sha256(json.dumps(rules, sort_keys=True).encode()).hexdigest()


def _access_note(run: PipelineRun, graph: dict, datasets: list[Dataset], access: dict) -> str:
    """Why a column or table a step names may be missing, when the run reads with less than full access. Never names it."""
    used = {d.id for n in nodes_of(graph) if step_type(n) == "destination" for d in _source_datasets(graph, n["id"], datasets)}
    if not any(i in access and (access[i].hidden or "hide" in access[i].columns.values()) for i in used):
        return ""
    if run.trigger in ("schedule", "upstream"):
        return (" This run reads with the access of the person who published it, and some of this data is hidden from them."
                " Someone who can see all of it needs to publish the pipeline again.")
    return " This run reads with the access of the person who started it, and some of this data is hidden from them."


ACTIVE = ("queued", "running")
ALREADY_RUNNING = "This pipeline is already running."


def has_active_run(db: Session, pipeline_id: str) -> bool:
    """Queued or running. An automatic retry waiting for its time doesn't count: a new run replaces it."""
    return db.scalar(select(PipelineRun.id).where(PipelineRun.pipeline_id == pipeline_id, PipelineRun.status.in_(ACTIVE),
                                                  ~WAITING_RETRY).limit(1)) is not None


WAITING_RETRY = and_(PipelineRun.status == "queued", PipelineRun.not_before.is_not(None))


def drop_waiting_retry(db: Session, pipeline_id: str, why: str) -> None:
    db.execute(update(PipelineRun).where(PipelineRun.pipeline_id == pipeline_id, WAITING_RETRY).values(
        status="cancelled", finished_at=_now(), error=f"Cancelled: {why}", error_category="cancelled").execution_options(synchronize_session=False))


def start_run(
    db: Session, p: Pipeline, trigger: str, user_id: str | None, only_steps: list[str] | None = None, retry_of: str | None = None,
    options: dict | None = None, *, mode: str | None = None, target_node: str | None = None, use_draft: bool = False,
    backfill_id: str | None = None, not_before: datetime | None = None, repeat: PipelineRun | None = None,
) -> PipelineRun:
    """Queue a run. Over the plan's daily run allowance, a person gets 402; a scheduled run is recorded as
    skipped with the reason (and never executed), so the schedule's history shows what happened. The same goes
    for a pipeline that already has an active run (409 for a person): the database allows only one.

    It runs the published version (frozen here, so later edits never change a run in progress), or the draft
    when `use_draft` (testing an edit before publishing), or exactly what `repeat` ran. With `not_before` it waits
    until then for the scheduler (an automatic retry); any other start replaces a retry that is waiting.
    """
    from fastapi import HTTPException

    from app import plans

    status, error = "queued", None
    try:
        plans.check_quota(db, plans.org_for_workspace(db, p.workspace_id), "pipeline_runs")
    except HTTPException as e:
        if trigger != "schedule":
            raise
        status, error = "skipped", e.detail["message"][:500]
    version = None if use_draft or not p.published_version_id else db.get(PipelineVersion, p.published_version_id)
    graph = version.graph if version is not None else p.graph
    version_id = version.id if version is not None else None
    if repeat is not None:
        graph, version_id = repeat.graph or graph, repeat.version_id
    prev = db.get(PipelineRun, retry_of) if retry_of else None
    run = PipelineRun(
        workspace_id=p.workspace_id, pipeline_id=p.id, trigger=trigger, status=status, created_by=user_id,
        only_steps=only_steps, retry_of=retry_of, graph=graph, options=options or None, error=error,
        version_id=version_id, not_before=not_before,
        mode=mode or ("retry" if retry_of else "all"), target_node=target_node, backfill_id=backfill_id,
        attempt=(prev.attempt or 1) + 1 if prev is not None else 1,
        steps={n["id"]: {"status": "pending", "logs": []} for n in nodes_of(graph)},
    )
    pipeline_id = p.id
    if status == "queued":
        drop_waiting_retry(db, pipeline_id, "a newer run was started instead.")
    db.add(run)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if not has_active_run(db, pipeline_id):
            raise
        if trigger not in ("schedule", "upstream"):
            raise HTTPException(409, ALREADY_RUNNING) from None
        run.status, run.error = "skipped", "Skipped: another run of this pipeline was still in progress."
        db.add(run)
        db.commit()
    db.refresh(run)
    return run


CANCEL_POLL_SECONDS = 1.0
REUSE_LOOKBACK_RUNS = 20


class _CancelWatch:
    """Watches the clock and the run's cancel flag, and interrupts DuckDB when time is up or someone cancels,
    so a long step stops mid-way. Between steps the executor also checks both itself.

    The flag is read in a database session of its own, except on a single shared test connection (StaticPool):
    a second session on it would end the run's own transaction.
    """

    def __init__(self, db: Session, run_id: str, con) -> None:
        from sqlalchemy.pool import StaticPool

        self.bind, self.run_id, self.con = db.get_bind(), run_id, con
        self.requested = False
        self.deadline = time.monotonic() + get_settings().pipeline_max_seconds
        self.timed_out = False
        self._cursors: set = set()  # connections of steps running in parallel; interrupted with `con`
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._own_session = not isinstance(getattr(self.bind, "pool", None), StaticPool)
        self._thread = threading.Thread(target=self._loop, daemon=True)

    def start(self) -> "_CancelWatch":
        self._thread.start()
        return self

    def _out_of_time(self) -> bool:
        if not self.requested and time.monotonic() >= self.deadline:
            self.timed_out = True
        return self.timed_out

    def _loop(self) -> None:
        while not self._stop.wait(CANCEL_POLL_SECONDS):
            if not self._out_of_time() and not self.requested and self._own_session:
                try:
                    with Session(self.bind) as s:
                        s.info["rls_bypass"] = True  # trusted background code, like the worker
                        self.requested = bool(s.scalar(select(PipelineRun.cancel_requested).where(PipelineRun.id == self.run_id)))
                except Exception:  # a missed poll is retried; the between-steps check still applies
                    logger.warning("couldn't check whether run %s was cancelled", self.run_id, exc_info=True)
            if self.requested or self.timed_out:  # until the run ends: a step has several queries, and one interrupt stops one
                self.interrupt()

    def track(self, cur) -> None:
        with self._lock:
            self._cursors.add(cur)

    def untrack(self, cur) -> None:
        with self._lock:
            self._cursors.discard(cur)

    def interrupt(self) -> None:
        with self._lock:
            targets = [self.con, *self._cursors]
        for c in targets:
            try:
                c.interrupt()
            except Exception:
                logger.warning("couldn't interrupt run %s", self.run_id, exc_info=True)

    def check(self, db: Session) -> bool:
        """Someone cancelled. (`timed_out` is kept up to date too.)"""
        if not self.requested and not self._out_of_time():
            self.requested = bool(db.scalar(select(PipelineRun.cancel_requested).where(PipelineRun.id == self.run_id)))
        return self.requested

    def stop(self) -> None:
        self._stop.set()


def _quality_gate(db: Session, node: dict, datasets: list[Dataset]) -> None:
    """Stop a step that reads a dataset whose latest quality checks failed a blocking rule."""
    from app.materialize import referenced
    from app.quality import blocked_datasets

    t = step_type(node)
    if t == "source":
        ids = [config(node).get("dataset_id")]
    elif t == "sql":
        ids = [d.id for d in referenced(config(node).get("sql") or "", datasets)]
    else:
        return
    gate = blocked_datasets(db, ids)
    if gate:
        raise PipelineError(next(iter(gate.values())))


EXPECTED = (PipelineError, QueryError, duckdb.Error, ValueError, OSError)  # failures with a message for the person
OUT_OF_TIME = "The run took longer than the {} it may take, so it was stopped. Filter or aggregate earlier, or split it into smaller pipelines."


def _time_limit() -> str:
    s = get_settings().pipeline_max_seconds
    return f"{round(s / 60, 1):g} minutes" if s >= 60 else f"{s} seconds"


def _step_message(err: BaseException) -> str:
    """What the person reads about a failed step. An unexpected error is reported to us, and they get its reference."""
    if isinstance(err, duckdb.Error):
        return duckdb_message(err)
    if isinstance(err, EXPECTED) and not isinstance(err, OSError):
        return str(err)
    from app.errors import capture

    what = "A file couldn't be read or written" if isinstance(err, OSError) else "Something went wrong on our side"
    return f"{what}. If it happens again, send support this reference: {capture(err, 'app.pipelines')}"


def safe_to_repeat(run: PipelineRun, unfinished: tuple[str, ...] = ("running",)) -> bool:
    """Whether running the unfinished steps again can't write rows twice. Every write mode but append replaces or
    skips what is there already, and nobody can tell whether an append that broke off had written its rows."""
    steps = run.steps or {}
    return not any(step_type(n) == "destination" and config(n).get("mode") == "append" and (steps.get(n["id"]) or {}).get("status") in unfinished
                   for n in nodes_of(run.graph or {}))


def error_category(err: BaseException) -> str:
    """What kind of failure a step had, for recommendations: definition | data | resource | dependency | internal."""
    if isinstance(err, duckdb.OutOfMemoryException):
        return "resource"
    if isinstance(err, (duckdb.ConversionException, duckdb.InvalidInputException, duckdb.ConstraintException)):
        return "data"
    if isinstance(err, (duckdb.CatalogException, duckdb.BinderException, duckdb.ParserException, QueryError)):
        return "definition"
    if isinstance(err, duckdb.IOException) or isinstance(err, OSError):
        return "dependency"
    if isinstance(err, PipelineError):
        text = str(err).lower()
        if "rows, more than" in text or "limit" in text:
            return "resource"
        if "checks failed" in text or "didn't convert" in text or "quality gate" in text:
            return "data"
        return "definition"
    if isinstance(err, duckdb.Error):
        return "data"
    return "internal"


def _memory_bytes(con) -> int | None:
    try:
        return int(con.execute("SELECT COALESCE(SUM(memory_usage_bytes), 0) FROM duckdb_memory()").fetchone()[0])
    except duckdb.Error:  # older DuckDB without duckdb_memory(): not reported rather than guessed
        return None


def _partition_filter(con, sql: str, partition: dict) -> tuple[str, bool]:
    """Limit a source to one backfill window [from, to) on `column`, when the source has that column."""
    from datetime import date

    col, start, end = partition["column"], date.fromisoformat(partition["from"]), date.fromisoformat(partition["to"])
    cols = [r[0] for r in con.execute(f"DESCRIBE SELECT * FROM ({sql})").fetchall()]  # nosec B608
    if col not in cols:
        return sql, False
    cond = f"TRY_CAST({quote(col)} AS TIMESTAMP) >= TIMESTAMP '{start.isoformat()}' AND TRY_CAST({quote(col)} AS TIMESTAMP) < TIMESTAMP '{end.isoformat()}'"
    return f"SELECT * FROM ({sql}) WHERE {cond}", True  # nosec B608 - validated dates, quoted column


def build_step(con, node: dict, graph: dict, nodes: dict[str, dict], *, probe: bool = False, partition: dict | None = None) -> dict:
    """Create the table(s) for one step (a branch makes two). With `probe`, only the shape (no rows).

    Shared by runs, previews and dry runs, so every path computes a step the same way. Returns measurements.
    """
    t, c, name = step_type(node), config(node), step_name(node)
    sql = step_select(node, graph, nodes)
    if t == "sql":
        validate_select(sql)
    info: dict = {}
    if t == "source" and partition:
        sql, info["partitioned"] = _partition_filter(con, sql, partition)
    def shape(q: str) -> str:
        return f"SELECT * FROM ({q}) LIMIT 0" if probe else q  # nosec B608
    con.execute(f"CREATE OR REPLACE TABLE {quote(name)} AS {shape(sql)}")  # nosec B608 - validated SELECT / server-built SQL
    if t == "branch":
        src = input_refs(graph, nodes, node["id"])[0]
        con.execute(f"CREATE OR REPLACE TABLE {quote(name + ps.ELSE_SUFFIX)} AS {shape(ps.else_select(c, src))}")  # nosec B608
    if t == "cast" and not probe:
        src = input_refs(graph, nodes, node["id"])[0]
        rejected = int(con.execute(ps.cast_rejects_sql(c, src)).fetchone()[0])
        info["rows_rejected"] = rejected
        if rejected and (c.get("on_error") or "null") == "fail":
            raise PipelineError(f"{rejected} rows have values that didn't convert to their new type.")
    return info


def _count(con, table: str) -> int:
    return int(con.execute(f"SELECT COUNT(*) FROM {quote(table)}").fetchone()[0])  # nosec B608


def _targets(run: PipelineRun, graph: dict, order: list[str], nodes: dict[str, dict]) -> tuple[set[str], set[str]]:
    """(steps this run must compute, steps needed as their inputs). Everything else is not part of the run."""
    if run.mode == "node" and run.target_node in nodes:
        targets = {run.target_node}
    elif run.mode == "from" and run.target_node in nodes:
        targets = downstream_closure(graph, [run.target_node])
    elif run.only_steps:  # a retry of selected steps: they and everything downstream; the rest is reused
        targets = downstream_closure(graph, [s for s in run.only_steps if s in nodes])
        return targets, set(order) - targets
    else:
        targets = set(order)
    return targets, ancestors(graph, targets) - targets


def _reusable(db: Session, run: PipelineRun, graph: dict, node_id: str, access_key: str) -> PipelineRun | None:
    """An earlier run whose result for this step is still on disk, was made by the same definition, and was read
    under the same access rules (or its rows could show this run's reader what is hidden from them)."""
    want = fingerprint(graph, node_id)
    if run.retry_of:
        candidates = [db.get(PipelineRun, run.retry_of)]
    else:
        candidates = list(db.scalars(
            select(PipelineRun).where(PipelineRun.pipeline_id == run.pipeline_id, PipelineRun.id != run.id)
            .order_by(PipelineRun.created_at.desc()).limit(REUSE_LOOKBACK_RUNS)
        ))
    for prev in candidates:
        if prev is None or (prev.steps or {}).get(node_id, {}).get("status") != "success":
            continue
        saved = run_dir(run.workspace_id, prev.id)
        if not (saved / f"{node_id}.parquet").exists() or not (saved / ACCESS_FILE).exists():
            continue
        if (saved / ACCESS_FILE).read_text() != access_key:
            continue
        if prev.graph and node_id in {n["id"] for n in nodes_of(prev.graph)} and fingerprint(prev.graph, node_id) == want:
            return prev
    return None


class _BufferLog:
    """The `_Log` interface over one step's entry in memory: a step running in a worker thread can't use
    the database session, so its lines are kept here and written by the main thread when it finishes."""

    def __init__(self, entry: dict):
        self.entry = dict(entry)

    def step(self, node_id: str) -> dict:
        return dict(self.entry)

    def put(self, node_id: str, entry: dict, commit: bool = True) -> None:
        self.entry = dict(entry)

    def line(self, node_id: str, text: str) -> None:
        self.entry["logs"] = [*(self.entry.get("logs") or []), f"{_now().strftime('%H:%M:%S')} {text}"][-50:]


def _runs_inline(node: dict, node_id: str, targets: set[str], inputs_needed: set[str]) -> bool:
    """Steps the main thread settles itself (they don't take a parallel slot)."""
    return (node_id not in targets and node_id not in inputs_needed) or step_type(node) in ("schedule", "destination")


def _compute_step(con, watch: "_CancelWatch", node: dict, graph: dict, nodes: dict[str, dict], partition: dict | None,
                  out_dir: Path, buf: _BufferLog) -> dict:
    """Compute one step on its own connection to the run's database. Runs in a worker thread, so it touches
    only DuckDB and the run's folder; the caller applies the result. Raises like the steps it runs."""
    t0 = time.perf_counter()
    cur = con.cursor()
    watch.track(cur)
    try:
        if watch.requested:
            raise duckdb.InterruptException("The run was cancelled.")
        if watch.timed_out:
            raise duckdb.InterruptException("The run is out of time.")
        node_id, t, c, name = node["id"], step_type(node), config(node), step_name(node)
        label = (node.get("data") or {}).get("label") or name
        ins = [output_table(nodes, s, h) for s, h in data_inputs(graph, nodes, node_id)]
        rows_in = sum(_count(cur, x) for x in ins) if ins else None
        info = build_step(cur, node, graph, nodes, partition=partition)
        rows = _count(cur, name)
        if rows > get_settings().report_max_rows:
            raise PipelineError(f"This step produced {rows} rows, more than the {get_settings().report_max_rows} allowed.")
        rejected = info.get("rows_rejected") or 0
        if t == "validate":
            before = rows
            rows = run_checks_step(cur, node, name, buf)
            rejected = before - rows
        if t == "dedupe":
            buf.line(node_id, f"Removed {rows_in - rows} duplicate rows ({rows_in} → {rows}).")
        if t == "cast" and rejected:
            action = {"drop": "dropped", "fail": "failed"}.get(c.get("on_error") or "null", "kept with empty values")
            buf.line(node_id, f"{rejected} rows had values that didn't convert ({action}).")
        if t == "branch":
            other = _count(cur, name + ps.ELSE_SUFFIX)
            _save_table(cur, name + ps.ELSE_SUFFIX, out_dir / f"{node_id}{ps.ELSE_SUFFIX}.parquet")
            buf.line(node_id, f"{rows} rows matched (main), {other} didn't (else).")
        _save_table(cur, name, out_dir / f"{node_id}.parquet")
        buf.line(node_id, f"{label}: {rows} rows.")
        return {"rows": rows, "rows_in": rows_in, "rejected": rejected, "partitioned": info.get("partitioned"), "log": buf,
                "duration_ms": int((time.perf_counter() - t0) * 1000)}
    finally:
        watch.untrack(cur)
        cur.close()


def execute(db: Session, run: PipelineRun) -> PipelineRun:
    """Run a queued pipeline run to the end. Errors are recorded on the run and its steps, not raised.

    Whatever goes wrong, a run this call started never stays "running": that would block the pipeline's next run.
    """
    run_id, started = run.id, time.perf_counter()
    try:
        return _execute(db, run)
    except Exception as err:
        db.rollback()
        run = db.get(PipelineRun, run_id, populate_existing=True)
        p = db.get(Pipeline, run.pipeline_id) if run is not None else None
        if p is None or run.status != "running":
            raise
        message, again = _step_message(err), safe_to_repeat(run)
        _close_steps(run, message)
        run.error_category = error_category(err) if isinstance(err, EXPECTED) else "internal"
        return _finish(db, run, p, "failed", message, started, can_retry=again)


def _close_steps(run: PipelineRun, message: str) -> None:
    """No step of a run that is over stays "running" or "pending"."""
    run.steps = {i: {**s, "status": "failed", "error": message} if s.get("status") == "running"
                 else {**s, "status": "skipped"} if s.get("status") == "pending" else s for i, s in (run.steps or {}).items()}


def close_stopped(db: Session, run: PipelineRun, message: str, now: datetime) -> None:
    """End a run that nothing is working on any more (its server restarted), and retry it if the pipeline does that."""
    again = safe_to_repeat(run)
    _close_steps(run, message)
    run.status, run.error, run.error_category, run.finished_at = "failed", message, "internal", now
    p = db.get(Pipeline, run.pipeline_id)
    if p is not None:
        p.last_run_at, p.last_status = now, "failed"
    db.commit()
    if p is not None:
        after_failure(db, p, run, again)


def _execute(db: Session, run: PipelineRun) -> PipelineRun:
    if run.status == "skipped":  # over the plan's daily allowance: recorded, not run
        return run
    from app.audit import log_query
    from app.governance import access_for, role_for_user

    if run.status not in ("queued", "retry"):
        return run
    p = db.get(Pipeline, run.pipeline_id)
    if p is None:
        run.status, run.error = "failed", "The pipeline was deleted."
        db.commit()
        return run
    graph = run.graph or p.graph
    log = _Log(run, db)
    started = time.perf_counter()
    # Claimed in one conditional UPDATE, so two workers holding the same run can't both execute it.
    run_id = run.id
    try:
        taken = db.execute(
            update(PipelineRun).where(PipelineRun.id == run_id, PipelineRun.status.in_(("queued", "retry")))
            .values(status="running", started_at=_now()).execution_options(synchronize_session=False)
        ).rowcount
        db.commit()
    except IntegrityError:  # a backfill window and another run of this pipeline, started at the same moment
        db.rollback()
        run.error_category = "resource"
        return _finish(db, run, p, "failed", "Another run of this pipeline was still in progress. Run this one again.", started)
    db.refresh(run)
    if not taken:  # cancelled, or running elsewhere
        return run
    datasets = list(db.scalars(select(Dataset).where(Dataset.workspace_id == run.workspace_id)))
    problems = validate_graph(graph, datasets)
    if problems:
        run.error_category = "definition"
        return _finish(db, run, p, "failed", " ".join(problems[:3]), started)

    nodes = {n["id"]: n for n in nodes_of(graph)}
    order = topo_order(graph)
    targets, inputs_needed = _targets(run, graph, order, nodes)
    partition = (run.options or {}).get("partition")
    by_id = {d.id: d for d in datasets}
    # The person who started it (or published it, when nobody did) decides what the steps may read.
    access = access_for(db, run.workspace_id, role_for_user(db, run.workspace_id, run.created_by or runs_as(db, p)))
    access_key = _access_key(access)
    con = connect(run.workspace_id, datasets, access=access)
    watch = _CancelWatch(db, run.id, con).start()
    out_dir = run_dir(run.workspace_id, run.id)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / ACCESS_FILE).write_text(access_key)
    total_written = rows_read = rows_rejected = bytes_read = 0
    peak_memory: int | None = None
    failed: str | None = None
    category: str | None = None
    can_retry = False  # the failure can clear by itself, so running it again may work
    cancelled = False
    partitioned_any = False
    try:
        with ThreadPoolExecutor(max_workers=MAX_PARALLEL_STEPS, thread_name_prefix=f"run-{run.id[:8]}") as pool:
            parents = {i: {e["source"] for e in edges_of(graph) if e["target"] == i and e["source"] in nodes} for i in order}
            pending = list(order)  # not started yet, in dependency order
            done: set[str] = set()  # finished, or settled without running (not part of the run)
            running: dict[Future, tuple[str, float]] = {}

            def settle(node_id: str, entry: dict) -> None:
                log.put(node_id, entry)
                done.add(node_id)

            def fail(node_id: str, err: BaseException, t0: float) -> None:
                nonlocal cancelled, failed, category, can_retry
                ms = int((time.perf_counter() - t0) * 1000)
                e = log.step(node_id)
                late = watch.timed_out and isinstance(err, duckdb.InterruptException)
                if not late and (watch.requested or isinstance(err, duckdb.InterruptException)):
                    cancelled = True
                    log.put(node_id, {**e, "status": "cancelled", "logs": [*(e.get("logs") or []), "Stopped: the run was cancelled."],
                                      "duration_ms": ms})
                    return
                label = (nodes[node_id].get("data") or {}).get("label") or step_name(nodes[node_id])
                kind = "timeout" if late else error_category(err)
                msg = OUT_OF_TIME.format(_time_limit()) if late else _step_message(err)
                if isinstance(err, (duckdb.BinderException, duckdb.CatalogException)):
                    msg += _access_note(run, graph, datasets, access)
                if not failed:  # the first failure is the run's
                    category, can_retry = kind, kind in ("dependency", "internal") or isinstance(err, duckdb.OutOfMemoryException)
                    if step_type(nodes[node_id]) == "destination" and config(nodes[node_id]).get("mode") == "append":
                        can_retry = False  # it may have written its rows already (`safe_to_repeat`)
                e["logs"] = [*(e.get("logs") or []), f"Error: {msg}"]
                log.put(node_id, {**e, "status": "failed", "error": msg[:1000], "error_category": kind, "duration_ms": ms})
                failed = failed or f'"{label}": {msg}'[:900]

            def start(node_id: str) -> None:
                """Run the step here if it's quick or touches the database session; else hand it to the pool."""
                nonlocal total_written
                node = nodes[node_id]
                t = step_type(node)
                if node_id not in targets and node_id not in inputs_needed:
                    return settle(node_id, {"status": "not_run", "logs": ["Not part of this run."]})
                if t == "schedule":
                    return settle(node_id, {"status": "success", "logs": [f"Run started ({run.trigger})."], "rows": None, "duration_ms": 0})
                log.put(node_id, {"status": "running", "logs": [], "started_at": _now().isoformat()})
                t0 = time.perf_counter()
                try:
                    # A retry writes only what the run it retries didn't: appending a finished table again repeats its rows.
                    if t == "destination" and run.retry_of and (node_id in inputs_needed or run.trigger == "schedule" or run.not_before):
                        before = db.get(PipelineRun, run.retry_of)
                        entry = ((before.steps if before else None) or {}).get(node_id) or {}
                        if entry.get("status") == "success":
                            log.line(node_id, "Already written by the run this one retries, so it wasn't written again.")
                            return settle(node_id, {**log.step(node_id), "status": "success", "rows": entry.get("rows"), "reused": True,
                                                    "reused_from": before.id, "duration_ms": 0})
                    prev = _reusable(db, run, graph, node_id, access_key) if node_id in inputs_needed else None
                    if prev is not None:
                        name = step_name(node)
                        for suffix in ("", ps.ELSE_SUFFIX):
                            path = run_dir(run.workspace_id, prev.id) / f"{node_id}{suffix}.parquet"
                            if path.exists():
                                _load_table(con, name + suffix, path)
                                shutil.copyfile(path, out_dir / f"{node_id}{suffix}.parquet")
                        rows = _count(con, name)
                        log.line(node_id, f"Reused the result of an earlier run ({rows} rows).")
                        return settle(node_id, {**log.step(node_id), "status": "success", "rows": rows, "reused": True,
                                                "reused_from": prev.id, "duration_ms": int((time.perf_counter() - t0) * 1000)})
                    if node_id in inputs_needed and run.mode in ("node", "from"):
                        log.line(node_id, "Computed as an input for this run (no matching earlier result to reuse).")
                    if t == "destination":
                        src = output_table(nodes, *data_inputs(graph, nodes, node_id)[0])
                        rows_in = _count(con, src)
                        written, note = write_destination(db, run, p, node, src, con, datasets)
                        total_written += written
                        log.line(node_id, note)
                        return settle(node_id, {**log.step(node_id), "status": "success", "rows": written, "rows_in": rows_in,
                                                "duration_ms": int((time.perf_counter() - t0) * 1000)})
                    if t == "sql" and config(node).get("python"):
                        log.line(node_id, "Ran the SQL version of this step (the Python version is for export).")
                    _quality_gate(db, node, datasets)
                except Exception as err:  # noqa: BLE001 - recorded on the step, and reported when it's ours
                    return fail(node_id, err, t0)
                fut = pool.submit(_compute_step, con, watch, node, graph, nodes, partition, out_dir, _BufferLog(log.step(node_id)))
                running[fut] = (node_id, t0)

            def finish(fut: Future) -> None:
                nonlocal rows_read, rows_rejected, bytes_read, peak_memory, partitioned_any
                node_id, t0 = running.pop(fut)
                try:
                    res = fut.result()
                except Exception as err:  # noqa: BLE001 - as above
                    return fail(node_id, err, t0)
                node = nodes[node_id]
                t = step_type(node)
                buf = res["log"]
                if t == "source":
                    rows_read += res["rows"]
                    ds = by_id.get(config(node).get("dataset_id"))
                    bytes_read += (ds.file_size or 0) if ds else 0
                    if ds is not None and ds.id in access and set(access[ds.id].columns.values()) - {"hide"}:
                        buf.line(node_id, "Some columns are masked for the person this run reads as, so their masked values are used.")
                    if partition:
                        partitioned_any = partitioned_any or bool(res["partitioned"])
                        buf.line(node_id, f"Backfill window {partition['from']} to {partition['to']} on {partition['column']}."
                                 if res["partitioned"] else f"Not filtered: this source has no {partition['column']} column.")
                rows_rejected += res["rejected"]
                memory = _memory_bytes(con)
                if memory is not None:
                    peak_memory = max(peak_memory or 0, memory)
                settle(node_id, {**buf.entry, "status": "success", "rows": res["rows"], "rows_in": res["rows_in"],
                                 "rows_rejected": res["rejected"] or None, "memory_bytes": memory, "duration_ms": res["duration_ms"]})

            while pending or running:
                if not cancelled and watch.check(db):
                    cancelled = True
                if watch.timed_out and not cancelled and not failed:
                    failed, category = OUT_OF_TIME.format(_time_limit()), "timeout"
                if not cancelled and not failed:
                    for node_id in list(pending):
                        if parents[node_id] <= done and (len(running) < MAX_PARALLEL_STEPS or _runs_inline(nodes[node_id], node_id, targets, inputs_needed)):
                            pending.remove(node_id)
                            start(node_id)
                            if cancelled or failed:
                                break
                if running:
                    for fut in wait(running, return_when=FIRST_COMPLETED).done:
                        finish(fut)
                elif cancelled or failed or not any(parents[i] <= done for i in pending):
                    break
            for node_id in pending:  # never started
                if cancelled:
                    log.put(node_id, {"status": "cancelled", "logs": ["Not run: the run was cancelled."]}, commit=False)
                else:
                    log.put(node_id, {"status": "skipped", "logs": [f"Skipped: an earlier step failed ({failed})."]}, commit=False)
            db.commit()
    finally:
        watch.stop()
        con.close()
    if partition and not partitioned_any and not failed and not cancelled:
        failed, category = f"No source has a {partition['column']} column, so the backfill window couldn't be applied.", "definition"
    run.rows_written, run.rows_read, run.rows_rejected = total_written, rows_read, rows_rejected
    run.bytes_read, run.peak_memory_bytes = bytes_read, peak_memory
    if cancelled:
        run.error_category = "cancelled"
        status, error = "cancelled", "Cancelled. Steps that finished before it was cancelled kept their results."
    else:
        run.error_category = category if failed else None
        status, error = ("failed" if failed else "success"), failed
    log_query(db, run.workspace_id, run.created_by, "pipeline", started, "error" if failed else "ok", total_written,
              ref_kind="pipeline", ref_id=p.id, error_category=run.error_category if failed else None)
    return _finish(db, run, p, status, error, started, can_retry=can_retry and not cancelled)


def _finish(db: Session, run: PipelineRun, p: Pipeline, status: str, error: str | None, started: float, can_retry: bool = False) -> PipelineRun:
    run.status, run.error = status, error
    run.finished_at = _now()
    run.duration_ms = int((time.perf_counter() - started) * 1000)
    p.last_run_at, p.last_status = run.finished_at, status
    db.commit()
    if status == "failed":
        after_failure(db, p, run, can_retry)
    elif status == "success" and p.notify_on_success:
        notify_success(db, p, run)
    return run


def after_failure(db: Session, p: Pipeline, run: PipelineRun, can_retry: bool) -> None:
    """Queue the pipeline's next automatic retry, or tell people the run failed when there isn't one."""
    if not (can_retry and _retry_later(db, p, run)):
        notify_failure(db, p, run)


def _retry_later(db: Session, p: Pipeline, run: PipelineRun) -> PipelineRun | None:
    """The run that repeats this failed one after the pipeline's delay. It redoes only the steps that didn't
    succeed, with the same definition and the same person's access. None when the pipeline doesn't retry, has
    used up its retries, or this was one step or a backfill window that someone is looking at themselves."""
    from fastapi import HTTPException

    policy = p.retry_policy or {}
    if not p.enabled or run.backfill_id or run.mode in ("node", "from") or (run.attempt or 1) > int(policy.get("max_retries") or 0):
        return None
    steps = run.steps or {}
    redo = [i for i, s in steps.items() if s.get("status") not in ("success", "not_run")]
    run_id = run.id
    try:
        nxt = start_run(db, p, "retry", run.created_by, redo if len(redo) < len(steps) else None, run.id, run.options, mode=run.mode, repeat=run,
                        not_before=_now() + timedelta(minutes=int(policy.get("delay_minutes") or 5)))
        nxt.triggered_by_run_id = run.triggered_by_run_id
        db.commit()
        return nxt
    except HTTPException:  # over the plan's runs for today, or another run has started: that one is the retry
        db.rollback()
        logger.info("no automatic retry for run %s", run_id)
        return None


def retry_is_stale(p: Pipeline | None, run: PipelineRun) -> str | None:
    """Why a retry whose time has come should not run after all."""
    if p is None or not p.enabled:
        return "the pipeline was paused."
    if run.version_id and run.version_id != p.published_version_id:
        return "a newer version of the pipeline was published."
    if p.generated_by_ai and p.approved_at is None:
        return "the pipeline is waiting for approval."
    return None


def drop_stale_retry(db: Session, run: PipelineRun) -> bool:
    """Cancel a retry that shouldn't run after all, and send the failure notice that was held back for it."""
    p = db.get(Pipeline, run.pipeline_id)
    why = retry_is_stale(p, run)
    if why is None:
        return False
    run.status, run.error, run.error_category, run.finished_at = "cancelled", f"Cancelled: {why}", "cancelled", _now()
    db.commit()
    failed = db.get(PipelineRun, run.retry_of) if run.retry_of else None
    if p is not None and failed is not None:
        notify_failure(db, p, failed)
    return True


def notify_success(db: Session, p: Pipeline, run: PipelineRun) -> None:
    """In-app notice that a run finished, for pipelines that ask for it. Never breaks the run."""
    from app.notify import deliver

    try:
        deliver(db, p.workspace_id, {"inapp": True, "emails": []}, f"Pipeline “{p.name}” succeeded",
                f"{run.rows_written or 0} rows written in {round((run.duration_ms or 0) / 1000, 1)} s.", f"/pipelines/{p.id}", "pipeline")
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("couldn't send the success notice for pipeline %s", p.id)


def notify_failure(db: Session, p: Pipeline, run: PipelineRun) -> None:
    """In-app notice for the workspace and an email to the pipeline's creator, if they are still a member.

    Each person's access decides how much of the error they see: in the app when they read it (routers/alerts.py), in an
    email when it is sent. Never breaks the run."""
    if not p.notify_on_failure:
        return
    from app.auth_tables import user_table
    from app.governance import error_for, member_access
    from app.notify import deliver

    try:
        creator = db.scalar(select(WorkspaceMember).where(WorkspaceMember.workspace_id == p.workspace_id, WorkspaceMember.user_id == p.created_by))
        how = {"schedule": "scheduled run", "retry": "retry"}.get(run.trigger, "run")
        title, link = f"Pipeline “{p.name}” failed", f"/pipelines/{p.id}"

        def body(restricted: bool) -> str:
            return f"The {how} failed: {error_for(run.error, restricted) or 'see the run for details.'}"[:500]

        deliver(db, p.workspace_id, {"inapp": True}, title, body(False), link, "pipeline")
        if creator is not None:
            email = db.scalar(select(user_table.c.email).where(user_table.c.id == creator.user_id))
            restricted = run.created_by != creator.user_id and bool(member_access(db, creator))
            deliver(db, p.workspace_id, {"inapp": False, "emails": [email]}, title, body(restricted), link, "pipeline")
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("couldn't send the failure notice for pipeline %s", p.id)


def _save_table(con: duckdb.DuckDBPyConnection, name: str, path: Path) -> None:
    table = con.execute(f"SELECT * FROM {quote(name)}").to_arrow_table()  # nosec B608
    pq.write_table(table, path)


def _load_table(con: duckdb.DuckDBPyConnection, name: str, path: Path) -> None:
    literal = str(path).replace("'", "''")
    con.execute(f"CREATE OR REPLACE TABLE {quote(name)} AS SELECT * FROM read_parquet('{literal}')")  # nosec B608 - server path


def run_checks_step(con: duckdb.DuckDBPyConnection, node: dict, name: str, log: "_Log | _BufferLog") -> int:
    """Run a validate step's checks on its table. Fails, warns or drops bad rows. Returns rows kept."""
    c = config(node)
    on_fail = c.get("on_fail", "fail")
    src = quote(name)
    bad_preds: list[str] = []
    unique_cols: list[str] = []
    failures: list[str] = []
    results = []
    for chk in c.get("checks") or []:
        count_sql, pred = check_sql(chk, src)
        n = int(con.execute(count_sql).fetchone()[0] or 0)
        ok = n == 0
        results.append({"check": describe_check(chk), "failed_rows": n, "passed": ok})
        log.line(node["id"], f"{'✓' if ok else '✗'} {describe_check(chk)}" + ("" if ok else f" ({n} rows fail)"))
        if not ok:
            failures.append(f"{describe_check(chk)} ({n} rows)")
            if chk["type"] == "unique":
                unique_cols.append(quote(chk.get("column") or ""))
            elif pred != "FALSE":
                bad_preds.append(f"({pred})")
    e = log.step(node["id"])
    e["checks"] = results
    log.put(node["id"], e)
    if failures and on_fail == "fail":
        raise PipelineError("Checks failed: " + "; ".join(failures))
    if failures and on_fail == "drop" and (bad_preds or unique_cols):
        if bad_preds:
            con.execute(f"CREATE OR REPLACE TABLE {src} AS SELECT * FROM {src} WHERE NOT ({' OR '.join(bad_preds)})")  # nosec B608
        for col in unique_cols:  # after the other checks, so the copy kept is the first good one; blanks aren't duplicates
            con.execute(
                f"CREATE OR REPLACE TABLE {src} AS SELECT * EXCLUDE (__vyuham_row) "  # nosec B608
                f"FROM (SELECT *, row_number() OVER () AS __vyuham_row FROM {src}) "
                f"QUALIFY {col} IS NULL OR row_number() OVER (PARTITION BY {col} ORDER BY __vyuham_row) = 1 ORDER BY __vyuham_row"
            )
        log.line(node["id"], "Dropped the rows that failed.")
    elif failures:
        log.line(node["id"], "Continuing despite failed checks (warn mode).")
    return int(con.execute(f"SELECT COUNT(*) FROM {src}").fetchone()[0])  # nosec B608


WRITE_WAIT_SECONDS = 600  # how long a run waits for another run that is writing the same table
_write_locks: dict[str, threading.Lock] = {}
_write_locks_guard = threading.Lock()


@contextmanager
def _write_lock(db: Session, key: str) -> Iterator[None]:
    """One writer at a time for a table (its dataset id) or for a name about to become one.

    A write reads the table, changes it and saves it whole, so two at once would lose one run's rows. The
    thread lock covers this process; on Postgres an advisory lock covers the other API and worker processes.
    That one ends with the transaction, so commit the write inside the block, and only once. Don't nest these.
    """
    db.commit()  # wait without holding a transaction or a pooled connection
    with _write_locks_guard:
        lock = _write_locks.setdefault(key, threading.Lock())
    deadline = time.monotonic() + WRITE_WAIT_SECONDS
    busy = "Another run is still writing this table. Try again when it has finished."
    if not lock.acquire(timeout=WRITE_WAIT_SECONDS):
        raise PipelineError(busy)
    try:
        if db.get_bind().dialect.name == "postgresql":
            while not db.scalar(select(func.pg_try_advisory_xact_lock(func.hashtextextended(key, 0)))):
                db.commit()
                if time.monotonic() > deadline:
                    raise PipelineError(busy)
                time.sleep(0.2)
        yield
    finally:
        lock.release()


def _find_target(db: Session, run: PipelineRun, c: dict) -> Dataset | None:
    """The dataset a destination writes to, looked up now: another run may have created it since this one started."""
    target = db.get(Dataset, c["dataset_id"]) if c.get("dataset_id") else None
    if target is not None and target.workspace_id != run.workspace_id:
        target = None
    if target is None and c.get("target_name"):
        target = db.scalar(select(Dataset).where(Dataset.workspace_id == run.workspace_id, Dataset.name == c["target_name"].strip())
                           .order_by(Dataset.created_at).limit(1))
    return target


def write_destination(db: Session, run: PipelineRun, p: Pipeline, node: dict, src: str, con: duckdb.DuckDBPyConnection,
                      datasets: list[Dataset]) -> tuple[int, str]:
    """Write the upstream step's rows to the target dataset. Returns (rows written, log line)."""
    target, rows, line = _locked_write(db, run, p, node, src, con, datasets)
    # Outside the write lock, because storing the checks commits.
    from app.quality import run_checks

    try:
        checks = run_checks(db, target, "refresh")
    except Exception as err:  # the rows are written: failing the step now would have a retry write them again
        db.rollback()
        return rows, f"{line} Its quality checks couldn't run. {_step_message(err)}"
    if checks is not None and checks.status in ("fail", "error"):
        line += " Its quality checks failed" + ("; what reads it is stopped until they pass." if checks.blocked else ".")
    elif checks is not None and checks.blocked:
        line += " A blocking quality check didn't pass; what reads it is stopped until it does."
    return rows, line


def _locked_write(db: Session, run: PipelineRun, p: Pipeline, node: dict, src: str, con: duckdb.DuckDBPyConnection,
                  datasets: list[Dataset]) -> tuple[Dataset, int, str]:
    c = config(node)
    target = _find_target(db, run, c)
    if target is None:
        with _write_lock(db, f"{run.workspace_id}:{(c.get('target_name') or '').strip()}"):
            target = _find_target(db, run, c)
            if target is None:
                try:
                    return _write_target(db, run, p, node, src, con, datasets, None)
                except Exception:
                    db.rollback()  # or the new dataset would stay in the list, empty
                    raise
        # Another run created it while this one waited: write to that table instead of making a second.
    with _write_lock(db, target.id):
        target = db.get(Dataset, target.id, populate_existing=True)
        if target is None:
            raise PipelineError("The target dataset was deleted while this run was waiting to write to it.")
        return _write_target(db, run, p, node, src, con, datasets, target)


def _write_target(db: Session, run: PipelineRun, p: Pipeline, node: dict, src: str, con: duckdb.DuckDBPyConnection,
                  datasets: list[Dataset], target: Dataset | None) -> tuple[Dataset, int, str]:
    """The write itself, under the target's lock. No target means create it.

    The rows are decided from the key, watermark or window columns alone. Then the result is built one column at a
    time, so a large table is never in memory as Python objects all at once.
    """
    from fastapi import HTTPException

    from app.column_rules import carry_rules
    from app.ingest import typed_table, write_parquet
    from app.materialize import quota_message, record_lineage
    from app.routers.datasets import _unique_name, check_quota, parquet_path

    c = config(node)
    mode = c.get("mode", "replace")
    columns = [d[0] for d in con.execute(f"SELECT * FROM {quote(src)} LIMIT 0").description]  # nosec B608
    if len(set(columns)) != len(columns):
        raise PipelineError("Two columns have the same name. Rename one with AS.")

    def new(names: list[str]) -> pd.DataFrame:  # a step's output is a table, so its rows always come in the same order
        names = [n for n in names if n in columns]
        if not names:
            return pd.DataFrame()
        return con.execute(f"SELECT {', '.join(quote(n) for n in names)} FROM {quote(src)}").df()  # nosec B608

    created = False
    if target is None:
        try:
            check_quota(db, run.workspace_id, new_datasets=1)
        except HTTPException as e:
            raise PipelineError(quota_message(e)) from e
        target = Dataset(workspace_id=run.workspace_id, created_by=run.created_by, name=_unique_name(db, run.workspace_id, c["target_name"].strip()[:190]),
                         source_filename="Pipeline", source_kind="pipeline", row_count=0, columns=[], file_size=0,
                         layer=c.get("layer"), description=f"Written by the pipeline “{p.name}”.", refresh="manual",
                         origin={"kind": "pipeline", "pipeline_id": p.id})
        db.add(target)
        db.flush()
        created = True
    elif (target.origin or {}).get("pipeline_id") != p.id and mode == "replace" and not (run.options or {}).get("confirm_overwrite"):
        raise PipelineError(f'This would replace the dataset “{target.name}”, which this pipeline didn\'t create. Start the run with “Confirm overwrite” to allow it.')
    path = files.local(parquet_path(run.workspace_id, target.id), fresh=True)  # the write builds on exactly this file
    if mode == "merge":
        keys, updated = merge_keys(c), 0
        check_merge_keys(new(keys), keys)
    lookback = int(c.get("lookback_minutes") or 0) if mode == "incremental" else 0
    if lookback:
        keys = merge_keys(c)
        if c["watermark"] in columns and pd.api.types.is_numeric_dtype(new([c["watermark"]])[c["watermark"]]):
            raise PipelineError(LOOKBACK_NEEDS_DATE.format(c["watermark"]))
    notes = ""
    added = int(con.execute(f"SELECT COUNT(*) FROM {quote(src)}").fetchone()[0])  # nosec B608
    partition = (run.options or {}).get("partition")
    had: list[str] | None = None  # the target's columns, when its rows are kept
    take = keep = None  # which new rows go in and which of the target's stay (None = all)
    if path.exists() and not created and (partition or mode in ("merge", "append", "incremental")):
        had = pq.read_schema(path).names

    def old(names: list[str]) -> pd.DataFrame:
        return pd.read_parquet(path, columns=names)

    def both(names: list[str]) -> tuple[pd.DataFrame, pd.DataFrame]:
        """These columns of the target and of the new rows being taken, with matching types."""
        rows = new(names)
        return same_types(old(names), rows if take is None else rows[take])

    if partition and had is not None:
        # A backfill window replaces exactly its own rows in the target and leaves every other row alone.
        col = partition["column"]
        if col not in columns or col not in had:
            raise PipelineError(f'The backfill column "{col}" must be in both the rows written and the target table.')
        if set(had) != set(columns):
            raise PipelineError("The new rows have different columns from the target. Run the whole pipeline once to change its shape.")
        def in_window(values: pd.Series) -> pd.Series:
            when = pd.to_datetime(values, errors="coerce")
            return (when >= pd.Timestamp(partition["from"])) & (when < pd.Timestamp(partition["to"]))

        # A source without the column isn't filtered: its rows from outside the window are in the target already.
        take = in_window(new([col])[col])
        added = int(take.sum())
        inside = in_window(both([col])[0][col])
        replaced = int(inside.sum())
        keep = ~inside
        mode = "partition"
    elif mode == "merge" and had is not None:
        if set(had) != set(columns):
            raise PipelineError("The new rows have different columns from the target. Use replace mode once to change its shape.")
        missing = [k for k in keys if k not in had]
        if missing:
            raise PipelineError(f'The target “{target.name}” has no {", ".join(missing)} column to match on.')
        matched = _has_key(*both(keys), keys)
        updated = int(matched.sum())
        keep = ~matched
    elif had is not None:
        if mode == "incremental":
            wm = c["watermark"]
            if wm not in columns:
                raise PipelineError(f'The watermark column "{wm}" isn\'t in the rows being written.')
            if wm in had and target_rows(path):
                take, notes = past_watermark(new([wm])[wm], old([wm])[wm].dropna(), wm, lookback)
                added = int(take.sum())
        if set(had) != set(columns):
            raise PipelineError("The new rows have different columns from the target. Use replace mode once to change its shape.")
        if lookback:
            existing, frame = both([k for k in keys if k in columns])
            check_merge_keys(frame, keys)
            matched = _has_key(existing, frame, keys)
            keep = ~matched
            notes = f" {int(matched.sum())} of them replaced a row." + notes

    def column(name: str) -> pd.Series:
        if had is None:
            return new([name])[name]
        existing, frame = both([name])
        return pd.concat([existing if keep is None else existing[keep], frame], ignore_index=True)[name]

    total = added if had is None else added + (target_rows(path) if keep is None else int(keep.sum()))
    table, profiles = typed_table(columns if had is None else had, column, total, get_settings().report_max_rows)
    made_from = _column_sources(con, run.graph or p.graph, node["id"], datasets)  # before the write: it can be interrupted
    target.file_size = write_parquet(table, path)
    before = target.columns
    target.columns = [profile.as_dict() for profile in profiles]
    target.row_count = table.num_rows
    target.layer = c.get("layer") or target.layer
    target.last_synced_at = target.sync_started_at = target.sync_finished_at = _now()
    target.sync_error = None
    sources = _source_datasets(run.graph or p.graph, node["id"], datasets)
    record_lineage(db, target, sources, "pipeline", added=c.get("mode", "replace") != "replace")
    carry_rules(db, target, made_from, before)
    # Remember the target so later runs write the same dataset.
    graph = dict(p.graph or {})
    for n in graph.get("nodes") or []:
        if n.get("id") == node["id"]:
            n.setdefault("data", {}).setdefault("config", {})["dataset_id"] = target.id
    p.graph = {**graph}
    db.commit()
    if mode == "partition":
        return target, added, (f"Backfilled {partition['from']} to {partition['to']}: replaced {replaced} rows with {added} in “{target.name}”; "
                       f"it now has {target.row_count} rows.")
    if mode == "merge":
        return target, added, (f"Merged {added} rows into “{target.name}” on {', '.join(keys)}: {updated} updated, {added - updated} added; "
                       f"it now has {target.row_count} rows.")
    verb = {"replace": "Replaced", "append": "Appended", "incremental": "Incrementally appended"}.get(mode, "Wrote")
    full = " (full refresh)" if mode == "replace" else ""
    return target, added, f"{verb} {added} rows into “{target.name}”{full}; it now has {target.row_count} rows.{notes}"


def target_rows(path: Path) -> int:
    return pq.read_metadata(path).num_rows


def _has_key(existing: pd.DataFrame, frame: pd.DataFrame, keys: list[str]) -> pd.Series:
    """Which of the target's rows share a key with a new one."""
    return pd.Series(pd.MultiIndex.from_frame(existing[keys]).isin(pd.MultiIndex.from_frame(frame[keys])), index=existing.index)


LOOKBACK_NEEDS_DATE = 'Looking back for late rows needs a date or time watermark, and "{}" isn\'t one.'


def past_watermark(values: pd.Series, known: pd.Series, wm: str, lookback: int) -> tuple[pd.Series, str]:
    """Which new rows an incremental write takes, and a note on the ones it skips.

    `known` is the target's non-empty watermarks. Rows past the largest are taken; with a look back, so are
    rows up to that many minutes behind it.
    """
    if known.empty:  # nothing to compare with yet
        empty = values.isna()
        return ~empty, _skipped(empty, wm)
    top = known.max()
    try:
        if not pd.api.types.is_numeric_dtype(values):
            values, top = pd.to_datetime(values, errors="coerce", utc=True), pd.to_datetime(top, utc=True)
        if lookback:
            top -= pd.Timedelta(minutes=lookback)
        keep = values >= top if lookback else values > top
    except (TypeError, ValueError):
        if lookback:
            raise PipelineError(LOOKBACK_NEEDS_DATE.format(wm)) from None
        top = str(top)
        keep = values.astype(str) > top
    empty = values.isna()
    keep = keep.fillna(False).astype(bool) & ~empty
    old = int((~keep & ~empty).sum())
    if isinstance(top, pd.Timestamp):
        top = f"{top:%Y-%m-%d}" if top == top.normalize() else f"{top:%Y-%m-%d %H:%M:%S}"
    note = f" Skipped {old} rows {'before' if lookback else 'at or before'} {top}." if old else ""
    return keep, note + _skipped(empty, wm)


def _skipped(empty: pd.Series, wm: str) -> str:
    return f" Skipped {int(empty.sum())} rows with an empty {wm}." if empty.any() else ""


def same_types(existing: pd.DataFrame, frame: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """The target's rows and the new ones with matching column types, so keys compare and columns don't mix.

    Saving types text that reads as numbers or dates, so a step's "1" can be 1 in the target. The new rows
    take the target's type when every value converts; otherwise both sides become text.
    """
    from app.ingest import _cell_text, profile_frame

    def is_text(s: pd.Series) -> bool:
        return not (pd.api.types.is_numeric_dtype(s) or pd.api.types.is_datetime64_any_dtype(s))

    existing, frame = existing.copy(deep=False), frame.copy(deep=False)
    for col in existing.columns.intersection(frame.columns):
        old, new = existing[col], frame[col]
        if is_text(old) == is_text(new) or not new.notna().any() or not old.notna().any():
            continue
        if is_text(new):
            typed = profile_frame(new.reset_index(drop=True).to_frame("v"), len(new)).frame["v"].set_axis(new.index)
            both = pd.api.types.is_numeric_dtype if pd.api.types.is_numeric_dtype(old) else pd.api.types.is_datetime64_any_dtype
            if both(typed) and typed.notna().equals(new.notna()):
                frame[col] = typed
                continue
        for side in (existing, frame):
            if not is_text(side[col]):
                side[col] = side[col].map(_cell_text, na_action="ignore").astype("object")
    return existing, frame


def merge_keys(c: dict) -> list[str]:
    """A destination's merge key columns, without blanks or repeats."""
    return list(dict.fromkeys(k.strip() for k in c.get("keys") or [] if isinstance(k, str) and k.strip()))


def check_merge_keys(frame: pd.DataFrame, keys: list[str]) -> list[str]:
    """The keys, after checking every row has one and no two rows share one (a merge would pick one at random)."""
    if not keys:
        raise PipelineError("A merge needs at least one key column.")
    missing = [k for k in keys if k not in frame.columns]
    if missing:
        raise PipelineError(f"The rows being written have no key column {', '.join(missing)}.")
    empty = int(frame[keys].isna().any(axis=1).sum())
    if empty:
        raise PipelineError(f"{empty} rows have an empty key ({', '.join(keys)}). Filter them out or pick other keys.")
    dupes = int(frame.duplicated(keys).sum())
    if dupes:
        raise PipelineError(f"{dupes} rows share a key with another row ({', '.join(keys)}). Add a dedupe step before the destination.")
    return keys


# ---------- triggers: run after other pipelines ----------

TRIGGER_MAX_UPSTREAM = 10


def trigger_after(p: Pipeline) -> list[str]:
    return list((p.triggers or {}).get("after") or [])


def trigger_cycle(db: Session, p: Pipeline, after: list[str]) -> list[str] | None:
    """The loop (as pipeline names) that making `p` run after `after` would create, or None."""
    rows = db.scalars(select(Pipeline).where(Pipeline.workspace_id == p.workspace_id)).all()
    names = {q.id: q.name for q in rows}
    g = {q.id: set(trigger_after(q)) for q in rows}
    g[p.id] = set(after)
    for start in after:
        q, parent = deque([start]), {start: None}
        while q:
            cur = q.popleft()
            if cur == p.id:
                path = [cur]
                while parent[path[-1]] is not None:
                    path.append(parent[path[-1]])
                return [names.get(i, i) for i in [*path, p.id]]  # in run order: each one starts the next
            for nxt in g.get(cur, ()):
                if nxt not in parent:
                    parent[nxt] = cur
                    q.append(nxt)
    return None


def upstream_success(db: Session, p: Pipeline) -> PipelineRun | None:
    """The newest successful full run of a pipeline `p` runs after, finished since the trigger was set and
    after `p`'s last upstream-triggered run, or None. Retries, single steps and backfill windows don't count."""
    from app.alerts import _aware

    after = trigger_after(p)
    since = (p.triggers or {}).get("since")
    if not after or not since:
        return None
    floor = datetime.fromisoformat(since)
    last = db.scalar(select(PipelineRun.created_at).where(PipelineRun.pipeline_id == p.id, PipelineRun.trigger == "upstream")
                     .order_by(PipelineRun.created_at.desc()).limit(1))
    run = db.scalar(select(PipelineRun).where(
        PipelineRun.workspace_id == p.workspace_id, PipelineRun.pipeline_id.in_(after), PipelineRun.status == "success",
        PipelineRun.mode == "all", PipelineRun.backfill_id.is_(None), PipelineRun.finished_at.is_not(None),
    ).order_by(PipelineRun.finished_at.desc()).limit(1))
    if run is None:
        return None
    finished = _aware(run.finished_at)
    if finished <= _aware(floor) or (last is not None and finished <= _aware(last)):
        return None
    return run


def _source_datasets(graph: dict, node_id: str, datasets: list[Dataset]) -> list[Dataset]:
    """Datasets read by source steps upstream of a node (for lineage)."""
    from app.materialize import referenced

    nodes = {n["id"]: n for n in nodes_of(graph)}
    seen, q, out = set(), deque([node_id]), {}
    by_id = {d.id: d for d in datasets}
    while q:
        i = q.popleft()
        for u in upstream(graph, i):
            if u in seen or u not in nodes:
                continue
            seen.add(u)
            q.append(u)
            n = nodes[u]
            if step_type(n) == "source" and config(n).get("dataset_id") in by_id:
                out[config(n)["dataset_id"]] = by_id[config(n)["dataset_id"]]
            if step_type(n) == "sql":
                for d in referenced(config(n).get("sql") or "", datasets):
                    out[d.id] = d
    return list(out.values())


def _column_sources(con: duckdb.DuckDBPyConnection, graph: dict, node_id: str, datasets: list[Dataset]) -> dict:
    """Which dataset columns each column reaching a write step was made from (app/column_rules.py). Reads only the
    names of the steps' columns, from the run's own tables."""
    from app.column_rules import joined, merged, of_datasets, trace

    nodes = {n["id"]: n for n in nodes_of(graph)}
    tables = of_datasets(datasets, con)
    before = ancestors(graph, [node_id])
    for i in topo_order(graph):
        node = nodes[i]
        t = step_type(node)
        if i not in before or t == "schedule":
            continue
        inputs = [tables[output_table(nodes, *x).lower()] for x in data_inputs(graph, nodes, i)]
        if t in ("filter", "branch", "sort", "dedupe", "validate"):  # the same columns, fewer rows
            feeds = inputs[0]
        elif t == "union":
            feeds = merged(inputs)
        else:
            names = [r[0] for r in con.execute(f"DESCRIBE {quote(step_name(node))}").fetchall()]
            feeds = joined(inputs, names) if t == "join" else trace(step_select(node, graph, nodes), tables, names)
        for handle in ps.OUTPUTS.get(t, ["main"]):
            tables[output_table(nodes, i, handle).lower()] = feeds
    return tables[output_table(nodes, *data_inputs(graph, nodes, node_id)[0]).lower()]


def preview_step(db: Session, member, p_graph: dict, node_id: str, limit: int = 50) -> dict:
    """Rows a step would produce, computed now (upstream steps included), without writing anything."""
    from app.governance import connect_as
    from app.query import records

    datasets = list(db.scalars(select(Dataset).where(Dataset.workspace_id == member.workspace_id)))
    graph = p_graph
    nodes = {n["id"]: n for n in nodes_of(graph)}
    if node_id not in nodes:
        raise PipelineError("That step isn't in the pipeline.")
    order = topo_order(graph)
    needed = {node_id}
    q = deque([node_id])
    while q:
        for u in upstream(graph, q.popleft()):
            if u not in needed:
                needed.add(u)
                q.append(u)
    con = connect_as(db, member, datasets)
    started = time.perf_counter()
    try:
        name = None
        for i in order:
            if i not in needed:
                continue
            n = nodes[i]
            t = step_type(n)
            if t in ("schedule",):
                continue
            if t == "destination":
                ins = data_inputs(graph, nodes, i)
                name = output_table(nodes, *ins[0]) if ins else None
                continue
            build_step(con, n, graph, nodes)
            name = step_name(n)
        if name is None:
            return {"columns": [], "rows": [], "row_count": 0, "elapsed_ms": 0}
        total = con.execute(f"SELECT COUNT(*) FROM {quote(name)}").fetchone()[0]  # nosec B608
        cur = con.execute(f"SELECT * FROM {quote(name)} LIMIT {int(limit)}")  # nosec B608
        cols = [d[0] for d in cur.description]
        rows = records(cols, cur.fetchall())
        out = {"columns": cols, "rows": rows, "row_count": int(total), "elapsed_ms": int((time.perf_counter() - started) * 1000)}
        if step_type(nodes[node_id]) == "branch":
            out["else_row_count"] = _count(con, name + ps.ELSE_SUFFIX)
        return out
    except (duckdb.Error, QueryError) as e:
        raise PipelineError(duckdb_message(e) if isinstance(e, duckdb.Error) else str(e)) from e
    finally:
        con.close()


def dry_run(db: Session, member, graph: dict) -> dict[str, str]:
    """Bind every step against the real tables without reading rows. {node_id: problem} (empty = all good).

    Proves that every table and column a step uses exists, which is how AI-written steps are checked.
    """
    from app.governance import connect_as

    datasets = list(db.scalars(select(Dataset).where(Dataset.workspace_id == member.workspace_id)))
    problems: dict[str, str] = {}
    nodes = {n["id"]: n for n in nodes_of(graph)}
    try:
        order = topo_order(graph)
    except PipelineError as e:
        return {"__graph__": str(e)}
    con = connect_as(db, member, datasets)
    try:
        for i in order:
            n = nodes[i]
            t = step_type(n)
            if t == "schedule":
                continue
            if any(u in problems for u in upstream(graph, i)):
                problems[i] = "An earlier step has a problem."
                continue
            try:
                ins = data_inputs(graph, nodes, i)
                low, high = ps.ARITY.get(t, (0, None))
                if len(ins) < low or (high is not None and len(ins) > high):
                    need = {(2, 2): "exactly two inputs", (2, None): "at least two inputs"}.get((low, high), "exactly one incoming connection")
                    raise PipelineError(f"needs {need}.")
                if t == "destination":
                    src = output_table(nodes, *ins[0])
                    wm = config(n).get("watermark")
                    keys = merge_keys(config(n)) if config(n).get("mode") == "merge" or (config(n).get("mode") == "incremental" and config(n).get("lookback_minutes")) else []
                    if wm or keys:
                        cols = [r[0] for r in con.execute(f"DESCRIBE {quote(src)}").fetchall()]
                        if wm and wm not in cols:
                            raise PipelineError(f'the watermark column "{wm}" isn\'t in its input.')
                        missing = [k for k in keys if k not in cols]
                        if missing:
                            raise PipelineError(f"its input has no key column {', '.join(missing)}.")
                    continue
                if t == "source" and config(n).get("dataset_id") not in {d.id for d in datasets}:
                    raise PipelineError("its dataset doesn't exist.")
                build_step(con, n, graph, nodes, probe=True)
                if t == "validate":
                    for chk in config(n).get("checks") or []:
                        count_sql, _ = check_sql(chk, quote(step_name(n)))
                        con.execute(count_sql).fetchone()
            except (PipelineError, QueryError, duckdb.Error, KeyError, ValueError) as e:
                problems[i] = duckdb_message(e) if isinstance(e, duckdb.Error) else str(e)
    finally:
        con.close()
    return problems


def layout(graph: dict) -> dict:
    """Place nodes left to right by dependency depth (for AI drafts)."""
    nodes = nodes_of(graph)
    try:
        order = topo_order(graph)
    except PipelineError:
        order = [n["id"] for n in nodes]
    depth: dict[str, int] = {}
    for i in order:
        depth[i] = 1 + max((depth.get(u, 0) for u in upstream(graph, i)), default=-1)
    rows: dict[int, int] = {}
    for n in nodes:
        d = depth.get(n["id"], 0)
        r = rows.get(d, 0)
        rows[d] = r + 1
        n["position"] = {"x": 20 + d * 250, "y": 40 + r * 200}
        n["type"] = "blueprint"
    return graph


# ---------- schedules ----------


def schedule_slot(p: Pipeline, now: datetime) -> datetime | None:
    """The most recent scheduled time at or before `now` (in the pipeline's time zone), or None for manual pipelines."""
    from app.alerts import _zone, last_occurrence

    if not p.enabled or p.schedule not in ("hourly", "daily", "weekly", "interval", "cron"):
        return None
    zone = _zone(p.timezone or "UTC")
    local = now.astimezone(zone)
    if p.schedule == "hourly":  # the top of the local hour (zones like UTC+5:30 aren't on UTC's hour)
        return local.replace(minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    if p.schedule == "interval":
        n = p.interval_minutes or 0
        if not MIN_SCHEDULE_MINUTES <= n <= MAX_INTERVAL_MINUTES:
            return None
        # Every N minutes counted from local midnight, so "every 2 hours" is 00:00, 02:00… and the count
        # restarts each day: the same times on every worker, whatever the server's clock zone.
        midnight = local.replace(hour=0, minute=0, second=0, microsecond=0)
        slot = midnight + timedelta(minutes=(local.hour * 60 + local.minute) // n * n)
        return min(slot.astimezone(timezone.utc), now.astimezone(timezone.utc))
    if p.schedule == "cron":
        if schedule_problem("cron", None, p.cron) is not None:
            return None
        from croniter import croniter

        return croniter(p.cron, local).get_prev(datetime).astimezone(timezone.utc)
    return last_occurrence(p, now)  # daily / weekly, same rules as scheduled reports


def schedule_problem(kind: str, interval_minutes: int | None, cron: str | None) -> str | None:
    """Why this schedule can't be saved, in words for the person, or None when it's fine."""
    if kind == "interval":
        if interval_minutes is None or not MIN_SCHEDULE_MINUTES <= interval_minutes <= MAX_INTERVAL_MINUTES:
            return f"Choose an interval from {MIN_SCHEDULE_MINUTES} minutes to 24 hours."
    elif kind == "cron":
        from croniter import croniter

        expr = (cron or "").strip()
        if len(expr.split()) != 5 or not croniter.is_valid(expr):
            return "That isn't a valid cron expression. Use 5 fields: minute hour day-of-month month day-of-week, e.g. 30 9 * * 1-5."
        it = croniter(expr, datetime(2026, 1, 5, tzinfo=timezone.utc))  # a fixed Monday: the same answer every time
        times = [it.get_next(datetime) for _ in range(20)]
        if any((b - a) < timedelta(minutes=MIN_SCHEDULE_MINUTES) for a, b in zip(times, times[1:])):
            return f"This cron runs more often than every {MIN_SCHEDULE_MINUTES} minutes. Choose a less frequent schedule."
    return None


def next_runs(p, now: datetime, count: int = 3) -> list[datetime]:
    """The next `count` scheduled times after `now` (UTC), for showing people what their schedule means.
    `p` is a Pipeline or anything with the same schedule fields."""
    from app.alerts import _zone

    if schedule_slot(p, now) is None:
        return []
    zone = _zone(p.timezone or "UTC")
    if p.schedule == "cron":
        from croniter import croniter

        it = croniter(p.cron, now.astimezone(zone))
        return [it.get_next(datetime).astimezone(timezone.utc) for _ in range(count)]
    out: list[datetime] = []
    cursor = now
    step = {"hourly": timedelta(minutes=30), "daily": timedelta(hours=12), "weekly": timedelta(days=3)}.get(
        p.schedule, timedelta(minutes=max(1, (p.interval_minutes or 60) // 2)))
    # Walk forward in steps shorter than the schedule's period and collect each new slot.
    last = schedule_slot(p, now)
    for _ in range(count * 8 + 200):
        cursor += step
        slot = schedule_slot(p, cursor)
        if slot is not None and slot != last and slot > now:
            out.append(slot)
            last = slot
            if len(out) == count:
                break
    return out


def prune_run_dirs(workspace_root: str, keep_days: int = 7) -> int:
    """Delete saved step results older than `keep_days` (they only serve retries)."""
    cutoff = time.time() - keep_days * 86400
    n = 0
    root = Path(workspace_root)
    if not root.exists():
        return 0
    for ws in root.iterdir():
        runs = ws / "_pipeline_runs"
        if not runs.is_dir():
            continue
        for d in runs.iterdir():
            try:
                if d.stat().st_mtime < cutoff:
                    shutil.rmtree(d, ignore_errors=True)
                    n += 1
            except OSError:
                continue
    return n


# ---------- optimization (rules over the real definitions; no guessing) ----------


def analyze(db: Session, workspace_id: str, p: Pipeline, others: list[Pipeline], datasets: list[Dataset]) -> list[dict]:
    """Suggestions for one pipeline: unnecessary steps, repeated scans, joins, incremental loading, redundancy."""
    from app.materialize import referenced

    out: list[dict] = []
    graph = p.graph or {}
    nodes = nodes_of(graph)
    by_id = {n["id"]: n for n in nodes}
    outgoing = {n["id"]: [e["target"] for e in edges_of(graph) if e["source"] == n["id"]] for n in nodes}
    reads: dict[str, list[str]] = {}
    for n in nodes:
        t, c, label = step_type(n), config(n), (n.get("data") or {}).get("label") or n["id"]
        if t == "source" and c.get("dataset_id"):
            reads.setdefault(c["dataset_id"], []).append(label)
        if t == "sql":
            sql = re.sub(r"\s+", " ", (c.get("sql") or "").strip().lower())
            for d in referenced(c.get("sql") or "", datasets):
                reads.setdefault(d.id, []).append(label)
            ups = upstream(graph, n["id"])
            if ups and re.fullmatch(r"select \* from \"?[a-z0-9_]+\"?;?", sql):
                out.append({"kind": "unnecessary_step", "severity": "low", "node_id": n["id"],
                            "title": f"“{label}” passes rows through unchanged",
                            "detail": "It selects every column of its input with no filter or change. Remove it and connect its input directly."})
            if " join " in f" {sql} " and " on " not in f" {sql} " and " using" not in sql:
                out.append({"kind": "join", "severity": "high", "node_id": n["id"], "title": f"“{label}” has a join without a condition",
                            "detail": "A JOIN without ON or USING multiplies rows (a cross join). Add the matching columns."})
            if "select distinct" in sql and any(step_type(by_id[u]) == "dedupe" for u in ups if u in by_id):
                out.append({"kind": "unnecessary_step", "severity": "low", "node_id": n["id"], "title": f"“{label}” de-duplicates twice",
                            "detail": "Its input already removes duplicates; DISTINCT here does extra work."})
        if t not in ("destination", "schedule") and not outgoing.get(n["id"]):
            out.append({"kind": "unnecessary_step", "severity": "medium", "node_id": n["id"], "title": f"“{label}” isn't used",
                        "detail": "Nothing reads this step's result and it doesn't write a table. Connect it or remove it."})
        if t == "destination" and c.get("mode", "replace") == "replace" and p.schedule in ("hourly", "daily", "interval", "cron"):
            src_ds = _source_datasets(graph, n["id"], datasets)
            dates = [col["name"] for d in src_ds for col in d.columns if col.get("type") == "date"]
            if dates and any(d.row_count > 50_000 for d in src_ds):
                out.append({"kind": "incremental", "severity": "medium", "node_id": n["id"], "title": f"“{label}” rewrites the whole table every run",
                            "detail": f"The sources have date columns ({', '.join(dates[:3])}). If rows are only ever added, switch to incremental mode with one of them as the watermark."})
    names = {d.id: d.name for d in datasets}
    for ds_id, labels in reads.items():
        if len(labels) > 1:
            out.append({"kind": "repeated_scan", "severity": "medium", "node_id": None,
                        "title": f"“{names.get(ds_id, ds_id)}” is read {len(labels)} times",
                        "detail": f"Steps {', '.join('“' + x + '”' for x in labels)} each scan it. Read it once in a source step and branch from there."})
    mine = _fingerprint(p, datasets)
    for o in others:
        if o.id != p.id and mine and _fingerprint(o, datasets) == mine:
            out.append({"kind": "redundant_pipeline", "severity": "medium", "node_id": None, "title": f"Same work as “{o.name}”",
                        "detail": "Both pipelines read the same datasets and write the same tables. Keep one of them."})
    return out


def _fingerprint(p: Pipeline, datasets: list[Dataset]) -> tuple | None:
    from app.materialize import referenced

    srcs, dests = set(), set()
    for n in nodes_of(p.graph or {}):
        c = config(n)
        if step_type(n) == "source" and c.get("dataset_id"):
            srcs.add(c["dataset_id"])
        if step_type(n) == "sql":
            srcs |= {d.id for d in referenced(c.get("sql") or "", datasets)}
        if step_type(n) == "destination":
            dests.add(c.get("dataset_id") or (c.get("target_name") or "").strip().lower())
    return (tuple(sorted(srcs)), tuple(sorted(dests))) if srcs and dests else None


def cleanup_run_files(workspace_id: str, run_ids: list[str]) -> None:
    for rid in run_ids:
        shutil.rmtree(run_dir(workspace_id, rid), ignore_errors=True)





# ---------- versions ----------


def published_graph(db: Session, p: Pipeline) -> dict | None:
    v = db.get(PipelineVersion, p.published_version_id) if p.published_version_id else None
    return v.graph if v is not None else None


def publish(db: Session, p: Pipeline, user_id: str | None, note: str | None = None, restored_from: int | None = None,
            take_over: bool = False) -> PipelineVersion | None:
    """Freeze the draft as the next version and make it the one that runs. None when nothing changed, unless
    `take_over` and someone else published it: then scheduled runs read with this person's access from now on."""
    current = published_graph(db, p)
    d = diff(current, p.graph)
    if current is not None and is_empty(d) and not (take_over and runs_as(db, p) != user_id):
        return None
    number = (db.scalar(select(PipelineVersion.number).where(PipelineVersion.pipeline_id == p.id).order_by(PipelineVersion.number.desc()).limit(1)) or 0) + 1
    summary = summarize(d) if current is not None else "First version"
    if restored_from is not None:
        summary = f"Restored version {restored_from}. {summary}"[:300]
    import copy

    v = PipelineVersion(workspace_id=p.workspace_id, pipeline_id=p.id, number=number, graph=copy.deepcopy(p.graph), summary=summary,
                        note=(note or None) and note[:500], restored_from=restored_from, created_by=user_id)
    db.add(v)
    db.flush()
    p.published_version_id = v.id
    return v


# ---------- backfills ----------

MAX_PARTITIONS = 92


def partitions(start, end, every: str) -> list[tuple[str, str]]:
    """Half-open [from, to) windows covering start..end inclusive, by day, week or month (or one window)."""
    from datetime import date, timedelta

    if end < start:
        raise PipelineError("The backfill ends before it starts.")
    stop = end + timedelta(days=1)
    out, cur = [], start
    while cur < stop:
        if every == "day":
            nxt = cur + timedelta(days=1)
        elif every == "week":
            nxt = cur + timedelta(days=7)
        elif every == "month":
            nxt = date(cur.year + (cur.month == 12), cur.month % 12 + 1, 1)
        else:
            nxt = stop
        nxt = min(nxt, stop)
        out.append((cur.isoformat(), nxt.isoformat()))
        cur = nxt
        if len(out) > MAX_PARTITIONS:
            raise PipelineError(f"A backfill can have up to {MAX_PARTITIONS} windows. Use a longer window or a shorter range.")
    return out


def next_in_backfill(db: Session, backfill_id: str) -> PipelineRun | None:
    return db.scalar(
        select(PipelineRun).where(PipelineRun.backfill_id == backfill_id, PipelineRun.status == "queued").order_by(PipelineRun.created_at, PipelineRun.id)
    )


def continue_backfill(db: Session, run: PipelineRun) -> None:
    """After one window finishes, start the next. One at a time, so two windows never write the same table at once.

    With a worker (Redis) each window is its own job, inside the job time limit; without one, this process runs them in turn.
    """
    from app.jobs import PIPELINE_RUN, Due, _second, dispatch

    if not run.backfill_id:
        return
    if get_settings().redis_url:
        nxt = next_in_backfill(db, run.backfill_id)
        if nxt is not None:
            dispatch(db, Due(PIPELINE_RUN, nxt.id, _second(_now())))
        return
    while (nxt := next_in_backfill(db, run.backfill_id)) is not None:
        execute(db, nxt)
