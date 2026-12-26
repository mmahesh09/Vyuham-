"""Incremental sync for connected datasets: strategies, checkpoints, merging and reconciliation.

Strategies (what the UI offers; `LIMITATIONS` is what it shows for each):

    full     Read everything, replace the dataset. Always right; slowest for large tables.
    append   Read rows whose cursor (an increasing id or "created at") is past the checkpoint; add them.
             With a primary key, rows already in the dataset are skipped instead of added twice.
    upsert   Read rows whose cursor ("updated at") is at or past the checkpoint, minus a lookback window
             for late-arriving rows; replace rows with the same primary key, add the rest. Optionally
             detects deletes by comparing every primary key at the source with the dataset's.

Change data capture (reading the database's own change log) isn't offered: it needs replication rights
customers rarely grant to a read-only user. `Capabilities.cdc` is where a connector would declare it.

Safety, in order:
- A sync never changes the dataset until it has read everything: batches go to a staging folder, the
  merge writes a new file, and the file replaces the old one atomically. A failed or cancelled sync
  leaves the last good data in place.
- The checkpoint (watermark) is stored in the new file's own metadata *and* on the dataset. If the
  process dies after replacing the file but before the database commit, the next sync reads the
  checkpoint from the file, so rows are neither lost nor read twice (`recover_checkpoint`).
- Reads are idempotent: re-reading a window either replaces rows by primary key or, without one, starts
  strictly after the checkpoint.
- Deletes are applied only when the source's keys line up with the dataset's; otherwise nothing is
  deleted and the run says why.

Merging runs in DuckDB with a memory cap, spilling to disk, so the dataset is never loaded into Python.
"""

from __future__ import annotations

import json
import logging
import shutil
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import duckdb
import numpy as np
import pandas as pd

from app.config import get_settings
from app.ingest import ColumnProfile, clean_headers, profile_frame

log = logging.getLogger("app.incremental")

STRATEGIES = ("full", "append", "upsert")
META_KEY = "vyuham_sync"
MAX_ERROR_SAMPLES = 20
# Deletes are skipped when more source keys than this are missing from the dataset: the keys don't line up.
KEY_MISMATCH_TOLERANCE = (10, 0.01)  # absolute, share of source keys
MAX_LOOKBACK_MINUTES = 7 * 24 * 60
SEQ = "__vyuham_seq"

LIMITATIONS = {
    "full": {
        "label": "Full refresh",
        "summary": "Reads the whole table every time and replaces the dataset.",
        "detects": ["new rows", "updated rows", "deleted rows", "schema changes"],
        "limits": [
            "Reads every row on every sync, so large tables are slow and load the database most.",
            "Capped at the plan's row limit.",
        ],
        "needs": [],
    },
    "append": {
        "label": "Append new rows",
        "summary": "Reads only rows whose cursor is past the last sync and adds them.",
        "detects": ["new rows", "new columns"],
        "limits": [
            "Updated and deleted rows are not picked up. Use it for logs and events that never change.",
            "The cursor must only ever increase (an auto-increment id, or a created-at time).",
            "Without a primary key, a row that arrives late with an older cursor value is missed.",
            "With a primary key, rows already synced are skipped, so nothing is added twice.",
        ],
        "needs": ["cursor"],
    },
    "upsert": {
        "label": "Update changed rows",
        "summary": "Reads rows changed since the last sync and replaces them by primary key.",
        "detects": ["new rows", "updated rows", "deleted rows (optional)", "new columns"],
        "limits": [
            "Needs a cursor that changes whenever a row changes, such as an updated-at time kept by the database.",
            "Changes that don't touch the cursor (for example a bulk update that skips it) are missed until a backfill.",
            "Late-arriving rows are caught within the lookback window; older ones need a backfill.",
            "Deleted rows are only found with “Detect deletes”, which reads every primary key on each sync.",
            "Hard deletes only: rows marked deleted with a flag stay, with the flag.",
        ],
        "needs": ["cursor", "primary_key"],
    },
}


class IncrementalError(ValueError):
    """A sync setting that can't work with this source; the message is shown as-is."""


class SyncCancelled(Exception):
    """Someone cancelled the sync. Nothing was changed."""


@dataclass(frozen=True)
class Plan:
    strategy: str = "full"
    cursor: str | None = None
    primary_key: tuple[str, ...] = ()
    detect_deletes: bool = False
    lookback_minutes: int = 0
    columns: tuple[str, ...] = ()

    @classmethod
    def for_dataset(cls, ds) -> Plan:
        c = ds.sync_config or {}
        return cls(
            strategy=ds.sync_strategy or "full",
            cursor=c.get("cursor") or None,
            primary_key=tuple(c.get("primary_key") or ()),
            detect_deletes=bool(c.get("detect_deletes")),
            lookback_minutes=int(c.get("lookback_minutes") or 0),
            columns=tuple(c.get("columns") or ()),
        )

    def needed(self) -> list[str]:
        """The chosen columns, always with the cursor and the key; empty = every column."""
        if not self.columns:
            return []
        return list(dict.fromkeys([*self.columns, *([self.cursor] if self.cursor else []), *self.primary_key]))

    def picked(self, source: list[str]) -> list[str]:
        """The source columns to read, in the source's order."""
        need = self.needed()
        return [c for c in source if c in need] if need else list(source)


def validate_plan(plan: Plan, source: list[str], profiles: dict[str, str] | None = None) -> None:
    """Reject settings that can't work, in words the customer can act on. `profiles`: column -> type in the dataset."""
    if plan.strategy not in STRATEGIES:
        raise IncrementalError("Choose full refresh, append or update.")
    missing = [c for c in [*plan.columns, *([plan.cursor] if plan.cursor else []), *plan.primary_key] if c not in source]
    if missing:
        raise IncrementalError(f"The source has no column called “{missing[0]}”. Pick from its current columns.")
    if plan.strategy in ("append", "upsert") and not plan.cursor:
        raise IncrementalError("Pick a cursor column: one whose value grows for new or changed rows, like an id or an updated-at time.")
    if plan.strategy == "upsert" and not plan.primary_key:
        raise IncrementalError("Pick the primary key, so changed rows replace their old version instead of being added twice.")
    if plan.detect_deletes and plan.strategy != "upsert":
        raise IncrementalError("Delete detection works with “Update changed rows”. Full refresh already removes deleted rows.")
    if not 0 <= plan.lookback_minutes <= MAX_LOOKBACK_MINUTES:
        raise IncrementalError("The lookback window must be between 0 minutes and 7 days.")
    if plan.lookback_minutes and not plan.primary_key:
        raise IncrementalError("A lookback window re-reads rows, so it needs a primary key to avoid adding them twice.")
    if plan.cursor and plan.cursor in plan.primary_key and plan.strategy == "upsert":
        pass  # an increasing id as both: fine, just never sees updates
    if profiles:
        names = dict(zip(source, clean_headers(source)))
        for k in plan.primary_key:
            if profiles.get(names[k]) == "category":
                raise IncrementalError(
                    f"“{k}” holds a few repeated values, so it can't identify rows. Pick a column that is unique for each row."
                )


# ---------- watermarks ----------


def watermark_of(values: pd.Series) -> dict | None:
    """The largest cursor value read, in a form that survives JSON and binds back to the same type."""
    present = values.dropna()
    if present.empty:
        return None
    top = present.max()
    if isinstance(top, pd.Timestamp):
        top = top.to_pydatetime()
    if isinstance(top, datetime):
        return {"type": "datetime", "value": top.isoformat()}
    if isinstance(top, date):
        return {"type": "date", "value": top.isoformat()}
    if isinstance(top, (bool, np.bool_)):
        raise IncrementalError("A yes/no column can't be a cursor. Pick an id or a time.")
    if isinstance(top, (int, np.integer)):
        return {"type": "int", "value": str(int(top))}
    if isinstance(top, (float, np.floating, Decimal)):
        return {"type": "float", "value": repr(float(top))}
    return {"type": "str", "value": str(top)}


def watermark_value(wm: dict | None, lookback_minutes: int = 0) -> Any:
    if not wm:
        return None
    kind, raw = wm["type"], wm["value"]
    if kind == "datetime":
        return datetime.fromisoformat(raw) - timedelta(minutes=lookback_minutes)
    if kind == "date":
        return date.fromisoformat(raw) - timedelta(days=lookback_minutes // (24 * 60))
    if kind == "int":
        return int(raw)
    if kind == "float":
        return float(raw)
    return raw


def later(a: dict | None, b: dict | None) -> dict | None:
    """The later of two watermarks (a lookback re-read must never move the checkpoint back)."""
    if not a or not b or a["type"] != b["type"]:
        return b or a
    return a if watermark_value(a) >= watermark_value(b) else b


def watermark_text(wm: dict | None) -> str | None:
    return wm["value"][:64] if wm else None


# ---------- checkpoints in the file ----------


def file_checkpoint(path: Path) -> dict | None:
    import pyarrow.parquet as pq

    if not path.exists():
        return None
    try:
        meta = pq.read_metadata(path).metadata or {}
    except Exception:  # an unreadable footer: treated as no checkpoint, and logged
        log.warning("couldn't read the sync checkpoint from %s", path.name, exc_info=True)
        return None
    raw = meta.get(META_KEY.encode())
    return json.loads(raw) if raw else None


def recover_checkpoint(state: dict | None, path: Path) -> tuple[dict, bool]:
    """The checkpoint to resume from, and whether it came from the file because the database missed a commit."""
    state = dict(state or {})
    in_file = file_checkpoint(path)
    if in_file and in_file.get("run_id") and in_file.get("run_id") != state.get("run_id"):
        log.warning("sync checkpoint recovered from the data file (run %s); the last sync was interrupted before saving it", in_file["run_id"])
        return {**state, "watermark": in_file.get("watermark"), "run_id": in_file["run_id"]}, True
    return state, False


def checkpoint_metadata(watermark: dict | None, run_id: str) -> dict[str, str]:
    return {META_KEY: json.dumps({"watermark": watermark, "run_id": run_id})}


# ---------- merging ----------


@dataclass
class MergeResult:
    path: Path  # the new file, not yet in place
    rows: int
    inserted: int = 0
    updated: int = 0
    deleted: int = 0
    duplicates: int = 0
    rows_with_errors: int = 0
    error_samples: list[dict] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    column_stats: dict[str, tuple[float, list[str]]] = field(default_factory=dict)
    types: dict[str, str] = field(default_factory=dict)


INT_TYPES = {"TINYINT", "SMALLINT", "INTEGER", "BIGINT", "HUGEINT", "UTINYINT", "USMALLINT", "UINTEGER", "UBIGINT"}


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _lit(text: str) -> str:
    return "'" + text.replace("'", "''") + "'"


def _target(base: str, incoming: str) -> str:
    """The type a column keeps after the merge: the dataset's, widened from whole numbers to decimals if needed."""
    if base in INT_TYPES and (incoming in ("FLOAT", "DOUBLE") or incoming.startswith("DECIMAL")):
        return "DOUBLE"
    return base


def _connect(workdir: Path) -> duckdb.DuckDBPyConnection:
    return duckdb.connect(config={
        "memory_limit": get_settings().duckdb_memory_limit, "threads": 2, "temp_directory": str(workdir / "spill"),
        "autoinstall_known_extensions": False, "autoload_known_extensions": False,
    })


def merge(
    *, base: Path, parts: list[Path], key_parts: list[Path] | None, out: Path, workdir: Path, plan_names: Plan,
    metadata: dict[str, str],
) -> MergeResult:
    """Merge staged batches into the dataset's file, writing `out`. `plan_names` uses the dataset's column names."""
    con = _connect(workdir)
    try:
        con.execute(f"CREATE VIEW base AS SELECT * FROM read_parquet({_lit(str(base))})")  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
        base_types = {r[0]: r[1] for r in con.execute("DESCRIBE base").fetchall()}
        if parts:
            files = ", ".join(_lit(str(p)) for p in parts)
            con.execute(f"CREATE TEMP TABLE raw AS SELECT * FROM read_parquet([{files}], union_by_name = true)")  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
        else:  # nothing new, but deletes to check
            con.execute(f"CREATE TEMP TABLE raw AS SELECT *, 0::BIGINT AS {SEQ} FROM base LIMIT 0")  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
        raw_types = {r[0]: r[1] for r in con.execute("DESCRIBE raw").fetchall() if r[0] != SEQ}
        res = MergeResult(path=out, rows=0)

        targets = {c: _target(t, raw_types[c]) if c in raw_types else t for c, t in base_types.items()}
        new_cols = [c for c in raw_types if c not in base_types]
        delta_exprs = []
        for c, t in base_types.items():
            if c in raw_types:
                delta_exprs.append(f"TRY_CAST({_q(c)} AS {targets[c]}) AS {_q(c)}" if raw_types[c] != targets[c] else _q(c))
            else:
                delta_exprs.append(f"CAST(NULL AS {t}) AS {_q(c)}")
        delta_exprs += [_q(c) for c in new_cols]

        # Type conversion: a value present at the source that doesn't fit the dataset's column type.
        failing = {
            c: f"({_q(c)} IS NOT NULL AND TRY_CAST({_q(c)} AS {targets[c]}) IS NULL)"
            for c in base_types if c in raw_types and raw_types[c] != targets[c]
        }
        if failing:
            res.rows_with_errors = con.execute(f"SELECT COUNT(*) FROM raw WHERE {' OR '.join(failing.values())}").fetchone()[0]  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
            for c, cond in failing.items():
                if len(res.error_samples) >= MAX_ERROR_SAMPLES:
                    break
                label = "a number" if targets[c] in INT_TYPES | {"DOUBLE"} else ("a date" if "TIMESTAMP" in targets[c] or targets[c] == "DATE" else targets[c].lower())
                for (value,) in con.execute(f"SELECT CAST({_q(c)} AS VARCHAR) FROM raw WHERE {cond} LIMIT {MAX_ERROR_SAMPLES - len(res.error_samples)}").fetchall():  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
                    res.error_samples.append({"column": c, "value": (value or "")[:100], "problem": f"isn't {label}; kept as empty"})
            if res.rows_with_errors:
                res.notes.append(f"{res.rows_with_errors:,} rows had values that didn't fit their column's type; those cells are empty.")

        pk = list(plan_names.primary_key)
        order = f"{_q(plan_names.cursor)} DESC NULLS LAST, " if plan_names.cursor else ""
        dedupe = f"QUALIFY row_number() OVER (PARTITION BY {', '.join(_q(k) for k in pk)} ORDER BY {order}{SEQ} DESC) = 1" if pk else ""
        con.execute(f"CREATE TEMP TABLE delta AS SELECT {', '.join(delta_exprs)} FROM raw {dedupe}")  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
        raw_count = con.execute("SELECT COUNT(*) FROM raw").fetchone()[0]
        delta_count = con.execute("SELECT COUNT(*) FROM delta").fetchone()[0]
        res.duplicates = raw_count - delta_count
        delta_types = {r[0]: r[1] for r in con.execute("DESCRIBE delta").fetchall()}
        res.types = delta_types

        cols = list(base_types) + new_cols
        base_select = ", ".join(
            [f"CAST(b.{_q(c)} AS {targets[c]}) AS {_q(c)}" if targets[c] != base_types[c] else f"b.{_q(c)}" for c in base_types]
            + [f"CAST(NULL AS {delta_types[c]}) AS {_q(c)}" for c in new_cols]
        )
        delta_select = ", ".join(f"d.{_q(c)}" for c in cols)
        # Null-safe: a key with an empty part is still the same row, and `=` would add it again on every read.
        match = " AND ".join(f"d.{_q(k)} IS NOT DISTINCT FROM b.{_q(k)}" for k in pk)
        if plan_names.strategy == "upsert":
            res.updated = con.execute(f"SELECT COUNT(*) FROM delta d WHERE EXISTS (SELECT 1 FROM base b WHERE {match})").fetchone()[0]  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
            res.inserted = delta_count - res.updated
            con.execute(
                f"CREATE TEMP TABLE result AS SELECT {base_select} FROM base b WHERE NOT EXISTS (SELECT 1 FROM delta d WHERE {match}) "  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
                f"UNION ALL SELECT {delta_select} FROM delta d"
            )
        elif pk:  # append, skipping rows already in the dataset
            skipped = con.execute(f"SELECT COUNT(*) FROM delta d WHERE EXISTS (SELECT 1 FROM base b WHERE {match})").fetchone()[0]  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
            res.duplicates += skipped
            res.inserted = delta_count - skipped
            con.execute(
                f"CREATE TEMP TABLE result AS SELECT {base_select} FROM base b "  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
                f"UNION ALL SELECT {delta_select} FROM delta d WHERE NOT EXISTS (SELECT 1 FROM base b WHERE {match})"
            )
        else:
            res.inserted = delta_count
            con.execute(f"CREATE TEMP TABLE result AS SELECT {base_select} FROM base b UNION ALL SELECT {delta_select} FROM delta d")  # nosec B608 - identifiers quoted by _q, literals escaped by _lit

        final = "result"
        if key_parts is not None:
            final = _apply_deletes(con, key_parts, pk, res)

        res.rows = con.execute(f"SELECT COUNT(*) FROM {final}").fetchone()[0]  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
        res.column_stats = _stats(con, final, cols, delta_types | {c: targets[c] for c in base_types})
        meta = ", ".join(f"{_lit(k)}: {_lit(v)}" for k, v in metadata.items())
        con.execute(f"COPY (SELECT * FROM {final}) TO {_lit(str(out))} (FORMAT parquet, KV_METADATA {{{meta}}})")  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
        return res
    finally:
        con.close()


def _apply_deletes(con, key_parts: list[Path], pk: list[str], res: MergeResult) -> str:
    files = ", ".join(_lit(str(p)) for p in key_parts)
    types = {r[0]: r[1] for r in con.execute(f"DESCRIBE SELECT {', '.join(_q(k) for k in pk)} FROM result").fetchall()}  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
    if key_parts:
        casts = ", ".join(f"TRY_CAST({_q(k)} AS {types[k]}) AS {_q(k)}" for k in pk)
        con.execute(f"CREATE TEMP TABLE keys AS SELECT DISTINCT {casts} FROM read_parquet([{files}], union_by_name = true)")  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
    else:
        con.execute(f"CREATE TEMP TABLE keys AS SELECT {', '.join(f'CAST(NULL AS {types[k]}) AS {_q(k)}' for k in pk)} WHERE false")
    match = " AND ".join(f"k.{_q(c)} IS NOT DISTINCT FROM r.{_q(c)}" for c in pk)
    key_count = con.execute("SELECT COUNT(*) FROM keys").fetchone()[0]
    stored = con.execute("SELECT COUNT(*) FROM result").fetchone()[0]
    unmatched = con.execute(f"SELECT COUNT(*) FROM keys k WHERE NOT EXISTS (SELECT 1 FROM result r WHERE {match})").fetchone()[0]  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
    tolerance = max(KEY_MISMATCH_TOLERANCE[0], int(key_count * KEY_MISMATCH_TOLERANCE[1]))
    if key_count == 0 and stored:
        res.notes.append("The source returned no rows, so nothing was deleted. Run a full refresh if the table really is empty now.")
        return "result"
    if unmatched > tolerance:
        res.notes.append(
            f"Deletes skipped: {unmatched:,} keys at the source aren't in the dataset, so the keys don't line up. "
            "Nothing was deleted. Run a backfill to rebuild the dataset."
        )
        return "result"
    res.deleted = con.execute(f"SELECT COUNT(*) FROM result r WHERE NOT EXISTS (SELECT 1 FROM keys k WHERE {match})").fetchone()[0]  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
    con.execute(f"CREATE TEMP TABLE kept AS SELECT r.* FROM result r WHERE EXISTS (SELECT 1 FROM keys k WHERE {match})")  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
    return "kept"


def _stats(con, table: str, cols: list[str], types: dict[str, str]) -> dict[str, tuple[float, list[str]]]:
    """Empty share and a few example values per column, computed in DuckDB."""
    total = con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
    out: dict[str, tuple[float, list[str]]] = {}
    if not cols:
        return out
    present = ", ".join(
        f"COUNT(NULLIF(TRIM({_q(c)}), ''))" if types.get(c) == "VARCHAR" else f"COUNT({_q(c)})" for c in cols
    )
    counts = con.execute(f"SELECT {present} FROM {table}").fetchone()  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
    for c, n in zip(cols, counts):
        examples = [str(v) for (v,) in con.execute(
            f"SELECT DISTINCT CAST({_q(c)} AS VARCHAR) FROM (SELECT {_q(c)} FROM {table} WHERE {_q(c)} IS NOT NULL LIMIT 200) LIMIT 3"  # nosec B608 - identifiers quoted by _q, literals escaped by _lit
        ).fetchall()]
        out[c] = (round(1 - n / total, 4) if total else 1.0, examples)
    return out


# ---------- staging ----------


class Staging:
    """A folder per sync attempt for batches read from the source; always removed afterwards."""

    def __init__(self, data_dir: Path, workspace_id: str, dataset_id: str, run_id: str, text: frozenset[str] = frozenset()) -> None:
        """`text`: the dataset's text columns. A batch of them that happens to be all digits stays text, so
        "00123" and "1.10" keep their exact value and still match their key."""
        self.text = text
        root = data_dir / workspace_id / ".staging"
        for stale in root.glob(f"{dataset_id}-*"):  # a crashed attempt's leftovers
            shutil.rmtree(stale, ignore_errors=True)
        self.dir = root / f"{dataset_id}-{run_id}-{uuid.uuid4().hex[:6]}"
        (self.dir / "spill").mkdir(parents=True, exist_ok=True)
        self.parts: list[Path] = []
        self.key_parts: list[Path] = []
        self.profiles: dict[str, ColumnProfile] = {}
        self._seq = 0

    def add(self, raw: pd.DataFrame, names: dict[str, str], max_rows: int) -> None:
        """Type one batch exactly like a full load would, and stage it."""
        batch = raw.rename(columns=names)
        typed = profile_frame(batch, max_rows=max_rows, keep_text=self.text)
        frame = typed.frame
        frame[SEQ] = np.arange(self._seq, self._seq + len(frame), dtype="int64")
        self._seq += len(frame)
        for p in typed.columns:
            self.profiles.setdefault(p.name, p)
        path = self.dir / f"part-{len(self.parts):05d}.parquet"
        frame.to_parquet(path, index=False)
        self.parts.append(path)

    def add_keys(self, raw: pd.DataFrame, names: dict[str, str]) -> None:
        typed = profile_frame(raw.rename(columns=names), max_rows=len(raw) + 1, keep_text=self.text).frame
        path = self.dir / f"keys-{len(self.key_parts):05d}.parquet"
        typed.to_parquet(path, index=False)
        self.key_parts.append(path)

    def close(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)


def schema_change(old: list[dict], new: list[dict]) -> dict | None:
    """Columns added, removed, or whose type changed (category and text count as the same)."""
    def kind(t: str) -> str:
        return "text" if t == "category" else t

    before = {c["name"]: kind(c["type"]) for c in old}
    after = {c["name"]: kind(c["type"]) for c in new}
    change = {
        "added": [c for c in after if c not in before],
        "removed": [c for c in before if c not in after],
        "type_changed": [{"name": c, "from": before[c], "to": after[c]} for c in after if c in before and before[c] != after[c]],
    }
    return change if any(change.values()) else None
