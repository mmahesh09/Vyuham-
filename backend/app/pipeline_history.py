"""Pipeline versions and what past runs show: diffs between definitions, run comparison and run insights.

Everything here is computed from stored definitions and finished runs. Nothing is estimated: a step is
only called slow when it has enough history to compare against, and a recommendation only names what the
recorded error category supports.
"""

from __future__ import annotations

import json
from statistics import median

# A step counts as slow when it took more than SLOW_FACTOR x its own median, with at least MIN_SAMPLES earlier
# successful runs to compare and at least SLOW_MIN_MS of extra time (so 20 ms vs 8 ms isn't "slow").
SLOW_FACTOR = 2.0
MIN_SAMPLES = 5
SLOW_MIN_MS = 500
BOTTLENECK_SHARE = 0.4
HISTORY_RUNS = 30
RETRYABLE = {"resource", "dependency"}

RECOMMENDATION = {
    "resource": "The run hit a size or memory limit. Filter or aggregate earlier, or split the work, then retry.",
    "dependency": "A database, file or network call failed. This often passes on retry; retry the failed step.",
    "definition": "A step's definition doesn't match the data (a missing column or invalid SQL). Fix the step before retrying.",
    "data": "Some values couldn't be processed (types or failed checks). Fix the data or the step; a plain retry gives the same result.",
    "timeout": "The run took too long. Filter or aggregate earlier, or split it into smaller pipelines.",
    "cancelled": "Someone cancelled the run. Start it again when ready.",
    "internal": "Something failed on our side. Retrying usually works; if it doesn't, contact support with the run id.",
}


# ---------- definitions ----------


def _nodes(graph: dict | None) -> dict[str, dict]:
    return {n["id"]: n for n in (graph or {}).get("nodes") or [] if isinstance(n, dict) and n.get("id")}


def _edges(graph: dict | None) -> set[tuple[str, str, str]]:
    return {
        (e["source"], e["target"], e.get("sourceHandle") or "main")
        for e in (graph or {}).get("edges") or [] if isinstance(e, dict) and e.get("source") and e.get("target")
    }


def _config(n: dict) -> dict:
    return ((n.get("data") or {}).get("config")) or {}


def _meaningful(c: dict) -> dict:
    """A step's settings minus what the engine fills in itself (the dataset a write step created)."""
    return {k: v for k, v in c.items() if not (k == "dataset_id" and c.get("type") == "destination")}


def _label(n: dict) -> str:
    return (n.get("data") or {}).get("label") or n["id"]


def diff(before: dict | None, after: dict | None) -> dict:
    """What changed between two definitions: steps added, removed and changed (with the settings that changed), and links."""
    a, b = _nodes(before), _nodes(after)
    changed = []
    for i in sorted(set(a) & set(b)):
        ca, cb = _meaningful(_config(a[i])), _meaningful(_config(b[i]))
        keys = sorted(k for k in set(ca) | set(cb) if ca.get(k) != cb.get(k))
        renamed = _label(a[i]) != _label(b[i])
        if keys or renamed:
            changed.append({"id": i, "label": _label(b[i]), "fields": keys, "renamed": renamed,
                            "before": {k: ca.get(k) for k in keys}, "after": {k: cb.get(k) for k in keys}})
    ea, eb = _edges(before), _edges(after)
    return {
        "added": [{"id": i, "label": _label(b[i]), "type": _config(b[i]).get("type")} for i in sorted(set(b) - set(a))],
        "removed": [{"id": i, "label": _label(a[i]), "type": _config(a[i]).get("type")} for i in sorted(set(a) - set(b))],
        "changed": changed,
        "links_added": sorted([list(e) for e in eb - ea]),
        "links_removed": sorted([list(e) for e in ea - eb]),
    }


def is_empty(d: dict) -> bool:
    return not any(d[k] for k in ("added", "removed", "changed", "links_added", "links_removed"))


def summarize(d: dict) -> str:
    """One line a person can read in the version list."""
    parts = []
    if d["added"]:
        parts.append("added " + ", ".join(f"“{x['label']}”" for x in d["added"][:3]) + (" and more" if len(d["added"]) > 3 else ""))
    if d["removed"]:
        parts.append("removed " + ", ".join(f"“{x['label']}”" for x in d["removed"][:3]) + (" and more" if len(d["removed"]) > 3 else ""))
    if d["changed"]:
        parts.append("changed " + ", ".join(f"“{x['label']}”" for x in d["changed"][:3]) + (" and more" if len(d["changed"]) > 3 else ""))
    links = len(d["links_added"]) + len(d["links_removed"])
    if links and not (d["added"] or d["removed"]):
        parts.append(f"rewired {links} connection{'s' if links != 1 else ''}")
    text = "; ".join(parts) or "no step changes"
    return (text[:1].upper() + text[1:])[:300]  # keep step names as written


def same_graph(a: dict | None, b: dict | None) -> bool:
    return is_empty(diff(a, b))


def fingerprint(graph: dict, node_id: str, _memo: dict | None = None) -> str:
    """A step's definition together with everything upstream of it: equal fingerprints produce equal rows."""
    memo = {} if _memo is None else _memo
    if node_id in memo:
        return memo[node_id]
    nodes = _nodes(graph)
    ups = sorted((s, h) for s, t, h in _edges(graph) if t == node_id)
    cfg = _meaningful(_config(nodes[node_id])) if node_id in nodes else {}
    memo[node_id] = json.dumps({"c": cfg, "u": [[fingerprint(graph, s, memo), h] for s, h in ups]}, sort_keys=True, default=str)
    return memo[node_id]


# ---------- runs ----------


def _steps(run) -> dict:
    return run.steps or {}


def compare(a, b, graph_a: dict | None, graph_b: dict | None) -> dict:
    """Two runs side by side: run totals and, per step, status, rows and time with the difference."""
    def total(r):
        return {
            "id": r.id, "status": r.status, "version_id": r.version_id, "duration_ms": r.duration_ms, "rows_read": r.rows_read,
            "rows_written": r.rows_written, "rows_rejected": r.rows_rejected, "bytes_read": r.bytes_read,
            "peak_memory_bytes": r.peak_memory_bytes, "created_at": r.created_at.isoformat() if r.created_at else None,
        }

    na, nb = _nodes(graph_a), _nodes(graph_b)
    steps = []
    for i in list(dict.fromkeys([*na, *nb])):
        sa, sb = _steps(a).get(i) or {}, _steps(b).get(i) or {}
        def delta(key):
            x, y = sa.get(key), sb.get(key)
            return y - x if isinstance(x, (int, float)) and isinstance(y, (int, float)) else None
        steps.append({
            "id": i, "label": _label(nb.get(i) or na.get(i)), "in": [i in na, i in nb],
            "a": {k: sa.get(k) for k in ("status", "rows", "duration_ms", "rows_rejected")},
            "b": {k: sb.get(k) for k in ("status", "rows", "duration_ms", "rows_rejected")},
            "rows_change": delta("rows"), "duration_change_ms": delta("duration_ms"),
        })
    return {"a": total(a), "b": total(b), "steps": steps, "definition": None if a.version_id == b.version_id else diff(graph_a, graph_b)}


def insights(runs: list, graph: dict | None) -> dict:
    """Trends, slow steps, the bottleneck and a retry recommendation, from the pipeline's recent finished runs (newest first)."""
    done = [r for r in runs if r.status in ("success", "failed", "cancelled")][:HISTORY_RUNS]
    nodes = _nodes(graph)
    trend = [
        {"id": r.id, "created_at": r.created_at.isoformat() if r.created_at else None, "status": r.status, "duration_ms": r.duration_ms,
         "rows_read": r.rows_read, "rows_written": r.rows_written, "rows_rejected": r.rows_rejected}
        for r in reversed(done)
    ]
    def ran(r) -> dict[str, int]:
        return {i: s["duration_ms"] for i, s in _steps(r).items()
                if s.get("status") == "success" and not s.get("reused") and isinstance(s.get("duration_ms"), int)}

    timings: dict[str, list[int]] = {}
    for r in done:
        for i, ms in ran(r).items():
            timings.setdefault(i, []).append(ms)
    stats = {i: {"median_ms": median(v), "max_ms": max(v), "samples": len(v)} for i, v in timings.items()}

    slow, bottleneck = [], None
    latest = next((r for r in done if r.status == "success"), None)
    if latest is not None:
        older = done[done.index(latest) + 1:]  # the baseline: runs before the one being judged
        for i, ms in ran(latest).items():
            history = [x for r in older if (x := ran(r).get(i)) is not None]
            if len(history) >= MIN_SAMPLES:
                base = median(history)
                if ms > SLOW_FACTOR * base and ms - base >= SLOW_MIN_MS:
                    slow.append({"id": i, "label": _label(nodes[i]) if i in nodes else i, "duration_ms": ms, "median_ms": base,
                                 "times_slower": round(ms / base, 1) if base else None, "samples": len(history)})
        busy = {i: s.get("duration_ms") for i, s in _steps(latest).items() if isinstance(s.get("duration_ms"), int) and not s.get("reused")}
        total = sum(busy.values())
        if total > 0:
            top = max(busy, key=busy.get)
            share = busy[top] / total
            if share >= BOTTLENECK_SHARE and len(busy) > 1:
                bottleneck = {"id": top, "label": _label(nodes[top]) if top in nodes else top, "duration_ms": busy[top], "share": round(share, 2)}

    recommendation = None
    last = done[0] if done else None
    if last is not None and last.status in ("failed", "cancelled"):
        category = last.error_category or ("cancelled" if last.status == "cancelled" else "internal")
        failed = [i for i, s in _steps(last).items() if s.get("status") == "failed"]
        recommendation = {"run_id": last.id, "category": category, "retry": category in RETRYABLE or category == "internal",
                          "failed_steps": failed, "text": RECOMMENDATION.get(category, RECOMMENDATION["internal"])}
    finished = [r for r in done if r.status in ("success", "failed")]
    return {
        "runs": len(done), "trend": trend, "steps": stats, "slow_steps": slow, "bottleneck": bottleneck, "recommendation": recommendation,
        "failure_rate": round(sum(r.status == "failed" for r in finished) / len(finished), 2) if finished else None,
        "rules": {"slow_factor": SLOW_FACTOR, "min_samples": MIN_SAMPLES, "slow_min_ms": SLOW_MIN_MS, "bottleneck_share": BOTTLENECK_SHARE},
    }
