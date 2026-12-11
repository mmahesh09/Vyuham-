"""Why did it change: which segments drove the change of a chart's measure between two date buckets.

For each low-cardinality text column of the chart's dataset, the measure is computed per segment in both
buckets in one DuckDB query. A segment's contribution is its own change; its share is that change over
the total change. Only sums and counts add up across segments, so other calculations are refused.

The dimension that explains the change best is the one whose biggest mover carries the largest part of
all the movement (|top change| / sum of |changes|): a change spread evenly across segments says little.
Masked and hidden columns are never used, so a driver can't reveal a value the reader may not see.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import duckdb

from app.insights import compact, metric_label
from app.models import Dataset
from app.query import AGGS, ROW_KEY, Filters, _bucket_label, _run, _where, quote, view_name

MAX_DIMENSIONS = 12
MAX_SEGMENTS = 50
TOP = 5
EMPTY = "(empty)"


class DriverError(ValueError):
    """The chart can't be explained (not a sum or count, nothing to split by)."""


@dataclass
class Segment:
    value: str
    from_value: float
    to_value: float
    change: float
    share: float | None  # change / total change; None when the total didn't move


@dataclass
class Dimension:
    column: str
    concentration: float  # |biggest change| / sum of |changes|, 0..1
    segments: list[Segment]


@dataclass
class Explanation:
    from_value: float
    to_value: float
    change: float
    pct_change: float | None
    sentence: str
    best: str | None
    dimensions: list[Dimension] = field(default_factory=list)


def measure_sql(metric: dict) -> str:
    agg, name = metric.get("agg"), metric.get("field")
    if agg == "count":
        return "COUNT(*)" if name == ROW_KEY else f"COUNT({quote(name)})"
    if agg == "sum":
        return f"SUM({quote(name)})"
    raise DriverError("Why did it change works on sums and counts, which add up across segments. This chart uses another calculation.")


def candidate_columns(con: duckdb.DuckDBPyConnection, ds: Dataset, group_by: str, masked: set[str], fixed: set[str]) -> list[str]:
    """Text and category columns the reader can see unmasked, other than the axis and filters fixed to one value."""
    if "*" in masked:
        return []
    visible = {d[0] for d in con.execute(f"SELECT * FROM {view_name(ds.id)} LIMIT 0").description}  # server-built view name (hex id)  # nosec B608
    return [
        c["name"] for c in ds.columns
        if c["type"] in ("category", "text") and c["name"] in visible
        and c["name"] != group_by and c["name"] not in masked and c["name"] not in fixed
    ][:MAX_DIMENSIONS]


def _num(v) -> float:
    return float(v) if v is not None else 0.0


def explain(
    con: duckdb.DuckDBPyConnection, spec: dict, ds: Dataset, dash: Filters | None, bucket: str,
    frm: str, to: str, masked: set[str],
) -> Explanation:
    metric = spec["metrics"][0]
    expr = measure_sql(metric)
    group_by = spec["groupBy"]
    cols = {c["name"]: c["type"] for c in ds.columns}
    label = _bucket_label(group_by, bucket)
    view = view_name(ds.id)

    base: list = []
    where = _where(cols, spec.get("filters") or [], dash, base)
    where += (" AND " if where else " WHERE ") + f"{label} IN (?, ?)"
    base += [frm, to]

    _, totals = _run(con, f"SELECT {label} AS b, {expr} AS v FROM {view}{where} GROUP BY 1", list(base), "drivers")
    by_bucket = {b: _num(v) for b, v in totals}
    a, b = by_bucket.get(frm, 0.0), by_bucket.get(to, 0.0)
    delta = b - a

    dims: list[Dimension] = []
    fixed = {k for k, v in (dash.equals if dash else {}).items() if v not in (None, "")}
    names = candidate_columns(con, ds, group_by, masked, fixed)
    if names:
        counts = ", ".join(f"COUNT(DISTINCT {quote(n)})" for n in names)
        _, (row,) = _run(con, f"SELECT {counts} FROM {view}{where}", list(base), "drivers")
        names = [n for n, k in zip(names, row) if 2 <= (k or 0) <= MAX_SEGMENTS]
    if names:
        parts, params = [], []
        for i, n in enumerate(names):
            parts.append(f"SELECT {i} AS d, COALESCE(CAST({quote(n)} AS VARCHAR), '{EMPTY}') AS s, {label} AS b, {expr} AS v FROM {view}{where} GROUP BY 2, 3")
            params += base
        _, rows = _run(con, " UNION ALL ".join(parts), params, "drivers")
        per: dict[int, dict[str, list[float]]] = {}
        for d, s, bk, v in rows:
            pair = per.setdefault(d, {}).setdefault(s, [0.0, 0.0])
            pair[0 if bk == frm else 1] += _num(v)
        for i, n in enumerate(names):
            segs = [Segment(s, f, t, t - f, (t - f) / delta if delta else None) for s, (f, t) in per.get(i, {}).items()]
            moved = sum(abs(s.change) for s in segs)
            if not moved:
                continue
            segs.sort(key=lambda s: abs(s.change), reverse=True)
            dims.append(Dimension(n, abs(segs[0].change) / moved, segs[:TOP]))
    dims.sort(key=lambda d: (d.concentration, abs(d.segments[0].change)), reverse=True)

    pct = delta / a * 100 if a else None
    name = metric_label(metric)
    if not delta:
        sentence = f"{name} was the same in {frm} and {to} ({compact(a)})."
    else:
        moved = f"{'rose' if delta > 0 else 'fell'} {abs(pct):.0f}%" if pct is not None else ("rose" if delta > 0 else "fell")
        sentence = f"{name} {moved} from {frm} to {to} ({compact(a)} → {compact(b)})."
    if dims and delta:
        top = dims[0].segments[0]
        if top.share is not None and top.share > 1:
            sentence += f" {dims[0].column} = {top.value} moved more than the whole total; other {dims[0].column} values moved the other way."
        elif top.share is not None and top.share > 0:
            sentence += f" {dims[0].column} = {top.value} accounts for {top.share * 100:.0f}% of the change."
        else:
            sentence += f" {dims[0].column} = {top.value} moved against the total ({compact(top.change)})."
    elif delta:
        sentence += " No column splits the change into a few clear segments."
    return Explanation(a, b, delta, pct, sentence, dims[0].column if dims else None, dims)
