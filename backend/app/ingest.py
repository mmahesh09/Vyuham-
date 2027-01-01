"""CSV/XLSX upload -> cleaned, typed DataFrame -> Parquet.

Type rules mirror frontend/src/features/datasets/infer-types.ts so the saved types match
what the user saw in the browser preview. One difference: a date column must parse with a
single format (so "03/04/2026" means the same thing in every row).
"""

from __future__ import annotations

import csv
import io
import math
import os
import re
import uuid
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime, time
from decimal import Decimal
from pathlib import Path
from collections.abc import Callable, Container
from typing import TYPE_CHECKING

import pandas as pd

if TYPE_CHECKING:
    import pyarrow as pa

SAMPLE = 500
CANDIDATE_DELIMITERS = ",;\t|"
# Thousands grouping (1,200,000) or Indian lakh/crore grouping (12,00,000 and 1,20,00,000).
NUMBER_RE = re.compile(r"^[-+]?(\d{1,3}(,\d{3})+|\d{1,2}(,\d{2})+,\d{3}|\d+)?(\.\d+)?$")
# What spreadsheets put in a cell that has no value. In number and date columns they count as empty;
# text columns keep them as written (there "N/A" can be a real answer).
PLACEHOLDERS = frozenset(
    {"n/a", "na", "n.a.", "-", "--", "—", "–", "null", "none", "nil", "nan", "#n/a", "#value!", "#ref!", "#div/0!", "#num!"}
)
# A whole cell that labels a summary row: "Total", "TOTAL:", "Grand total", "Subtotal", "Totals".
TOTAL_LABEL_RE = re.compile(r"^(grand\s+|sub-?\s*)?totals?\s*:?$", re.I)
MAX_TOTAL_ROWS = 3  # only a few summary rows at the very end are dropped, never rows in the middle
# Digits after a leading zero ("02134", "00123") are a code, not an amount: as a number the zeros would be lost.
CODE_RE = r"\s*0\d+\s*"
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}([T ].*)?$")
# Tried in order; the first one that parses every value in the column wins.
DATE_FORMATS = ["ISO8601", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%d %b %Y", "%b %d, %Y", "%d.%m.%Y", "%Y/%m/%d"]


class IngestError(ValueError):
    """A problem with the file the user can fix; the message is shown to them as-is."""


@dataclass
class ColumnProfile:
    name: str
    type: str  # number | date | category | text
    empty_ratio: float
    examples: list[str]
    notes: list[str] = field(default_factory=list)  # what was cleaned, in plain words, shown after upload

    def as_dict(self) -> dict:
        d = {"name": self.name, "type": self.type, "empty_ratio": self.empty_ratio, "examples": self.examples}
        if self.notes:
            d["notes"] = self.notes
        return d


@dataclass
class IngestResult:
    frame: pd.DataFrame
    columns: list[ColumnProfile]
    sheets: list[str]
    sheet: str | None
    # How the file was read (CSV: delimiter, encoding, header, set-aside rows; Parquet: schema and statistics).
    report: dict = field(default_factory=dict)


@dataclass(frozen=True)
class UploadOptions:
    """Choices from the upload wizard. Empty means "work it out", which is what a plain upload gets."""

    csv: object | None = None  # app.connectors.files.CsvOptions
    mapping: tuple = ()  # app.connectors.files.ColumnMapping, applied after the header row is read
    columns: tuple[str, ...] | None = None  # Parquet: read only these columns


# ---------- reading ----------


def _cell_text(v: object) -> str:
    """Excel cells arrive as numbers/dates/bools; turn everything into the text a user would see."""
    if v is None or v is pd.NA:
        return ""
    if isinstance(v, float):
        if math.isnan(v):
            return ""
        return str(int(v)) if v.is_integer() and abs(v) < 1e15 else repr(v)
    if isinstance(v, datetime):
        return v.date().isoformat() if v.time() == time() else v.isoformat(sep=" ")
    if isinstance(v, (date, time)):
        return v.isoformat()
    if v is pd.NaT:
        return ""
    return str(v).strip()


def clean_headers(raw: list[str]) -> list[str]:
    """Blank headers become "Column 3"; repeated headers get " (2)", " (3)"."""
    seen: dict[str, int] = {}
    out = []
    for i, h in enumerate(raw):
        base = h.strip() or f"Column {i + 1}"
        n = seen.get(base, 0) + 1
        seen[base] = n
        out.append(base if n == 1 else f"{base} ({n})")
    return out


def _decode(raw: bytes) -> str:
    for enc in ("utf-8-sig", "cp1252"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("latin-1")


def _read_csv(raw: bytes, options=None) -> tuple[pd.DataFrame, dict]:
    """Cells as text with the header row first (blank names when the file has none), and how it was read."""
    from app.connectors.files import FileSourceError, read_csv_grid

    try:
        grid = read_csv_grid(raw, options)
    except FileSourceError as e:
        raise IngestError(str(e)) from e
    return pd.DataFrame([grid.headers, *grid.rows], dtype=str), grid.report()


MAX_XLSX_ENTRIES = 2_000


def _check_xlsx_size(raw: bytes) -> None:
    """Refuse a zip bomb before openpyxl unpacks it. Sizes come from the zip directory, so nothing is
    decompressed here."""
    from app.config import get_settings

    limit = get_settings().max_xlsx_uncompressed_bytes
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            entries = z.infolist()
    except (zipfile.BadZipFile, ValueError) as e:
        raise IngestError("We couldn't open this Excel file. Is it a valid .xlsx?") from e
    if len(entries) > MAX_XLSX_ENTRIES or sum(e.file_size for e in entries) > limit:
        raise IngestError(
            f"This workbook unpacks to more than {limit // (1024 * 1024)} MB. Save the sheet you need as CSV, or split the file."
        )


def _read_xlsx(raw: bytes, sheet: str | None) -> tuple[pd.DataFrame, list[str], str]:
    _check_xlsx_size(raw)
    try:
        book = pd.ExcelFile(io.BytesIO(raw), engine="openpyxl")
    except Exception as e:  # openpyxl raises many types for corrupt files
        raise IngestError("We couldn't open this Excel file. Is it a valid .xlsx?") from e
    sheets = [str(s) for s in book.sheet_names]
    if not sheets:
        raise IngestError("This workbook has no sheets.")
    chosen = sheet or sheets[0]
    if chosen not in sheets:
        raise IngestError(f'There is no sheet called "{chosen}" in this workbook.')
    frame = pd.read_excel(book, sheet_name=chosen, header=None, dtype=object)
    return frame, sheets, chosen


# ---------- typing ----------


def _normalise_number(v: str) -> str | None:
    s = re.sub(r"\s", "", v.strip())
    s = re.sub(r"^[$€£₹¥]", "", s)
    s = re.sub(r"%$", "", s)
    if s.startswith("(") and s.endswith(")"):
        s = "-" + s[1:-1]
    return s if s and NUMBER_RE.match(s) and re.search(r"\d", s) else None


def _normalise_numbers(values: pd.Series) -> pd.Series:
    """`_normalise_number` for a whole column at once (same rules, no per-cell Python), commas removed.
    Cells that aren't numbers become ""."""
    s = values.str.replace(r"\s", "", regex=True).str.replace(r"^[$€£₹¥]", "", regex=True).str.replace(r"%$", "", regex=True)
    paren = s.str.startswith("(") & s.str.endswith(")")
    s = s.where(~paren, "-" + s.str[1:-1])
    ok = (s != "") & s.str.match(NUMBER_RE.pattern) & s.str.contains(r"\d", regex=True)
    return s.where(ok, "").str.replace(",", "", regex=False)


def _date_format(values: list[str]) -> str | None:
    if not values or any(not re.search(r"\d", v) or not 6 <= len(v.strip()) <= 30 for v in values):
        return None
    series = pd.Series(values)
    for fmt in DATE_FORMATS:
        if fmt == "ISO8601" and not all(ISO_DATE_RE.match(v.strip()) for v in values):
            continue
        parsed = pd.to_datetime(series.str.strip(), format=fmt, errors="coerce")
        if parsed.notna().all():
            return fmt
    return None


def _infer(sample: list[str], total_non_empty: int, retype: bool = True, codes: bool = False) -> tuple[str, str | None]:
    """The column's type from a sample of its text. `retype=False` (text a typed source already called
    text, e.g. a Parquet string column) only chooses between category and text. `codes`: some values start
    with a zero that matters, so the column isn't a number."""
    if not sample:
        return "text", None
    if retype and not codes and all(_normalise_number(v) is not None for v in sample):
        return "number", None
    fmt = _date_format(sample) if retype else None
    if fmt:
        return "date", fmt
    distinct = len({v.strip().lower() for v in sample})
    if total_non_empty >= 10 and (distinct <= 20 or distinct / len(sample) <= 0.2):
        return "category", None
    return "text", None


def _convert(values: pd.Series, kind: str, fmt: str | None) -> pd.Series:
    empty = values.str.strip() == ""
    if kind == "number":
        nums = pd.to_numeric(_normalise_numbers(values), errors="coerce")
        nums[empty] = None
        whole = nums.dropna()
        if len(whole) and (whole % 1 == 0).all() and whole.abs().max() < 2**53:
            return nums.astype("Int64")
        return nums.astype("float64")
    if kind == "date":
        out = pd.to_datetime(values.str.strip().where(~empty), format=fmt, errors="coerce")
        return out
    return values.where(~empty, None).astype("string")


# ---------- entry point ----------


def ingest(
    raw: bytes, filename: str, sheet: str | None = None, max_rows: int = 1_000_000, options: UploadOptions | None = None
) -> IngestResult:
    """Parse and type an uploaded file. Traced as `vyuham.ingest`: file kind, size, rows and columns only."""
    from app.telemetry import count, span

    kind = Path(filename).suffix.lower().lstrip(".") or "unknown"
    with span("vyuham.ingest", **{"vyuham.ingest.kind": kind, "vyuham.ingest.bytes": len(raw)}) as s:
        try:
            result = _ingest(raw, filename, sheet, max_rows, options or UploadOptions())
        except IngestError:
            count("vyuham.ingest.files", kind=kind, outcome="rejected")
            raise
        s.set_attribute("vyuham.ingest.rows", len(result.frame))
        s.set_attribute("vyuham.ingest.columns", len(result.columns))
        count("vyuham.ingest.files", kind=kind, outcome="ok")
        count("vyuham.ingest.rows", len(result.frame), kind=kind)
        return result


MAX_JSON_DEPTH = 2


def _read_json(raw: bytes) -> pd.DataFrame:
    """A JSON array of objects, {"data"|"rows"|"items"|"records": [...]}, or JSON Lines.
    Nested objects are flattened one level ("address.city"); lists become JSON text."""
    import json

    text = _decode(raw).strip()
    try:
        data = json.loads(text)
    except ValueError:
        try:
            data = [json.loads(line) for line in text.splitlines() if line.strip()]
        except ValueError as e:
            raise IngestError("This isn't valid JSON. Use an array of objects or one object per line.") from e
    if isinstance(data, dict):
        inner = next((data[k] for k in ("data", "rows", "items", "records", "results") if isinstance(data.get(k), list)), None)
        data = inner if inner is not None else [data]
    if not isinstance(data, list) or not data or not all(isinstance(r, dict) for r in data):
        raise IngestError("Use a JSON array of objects (one object per row).")
    frame = pd.json_normalize(data, max_level=MAX_JSON_DEPTH - 1)
    for col in frame.columns:
        if frame[col].map(lambda v: isinstance(v, (list, dict))).any():
            frame[col] = frame[col].map(lambda v: json.dumps(v, ensure_ascii=False) if isinstance(v, (list, dict)) else v)
    return frame


def _read_parquet(raw: bytes, columns: tuple[str, ...] | None) -> tuple[pd.DataFrame, dict]:
    """The file's rows with its own column types, and its footer metadata (schema, statistics)."""
    from app.connectors.files import FileSourceError, parquet_metadata, read_parquet

    try:
        report = parquet_metadata(raw)
        table = read_parquet(raw, list(columns) if columns is not None else None)
    except FileSourceError as e:
        raise IngestError(str(e)) from e
    if table.num_rows > 0 and table.num_columns == 0:
        raise IngestError("This Parquet file has no columns.")
    return table.to_pandas(), report


def _read_partitioned(raw: bytes, columns: tuple[str, ...] | None) -> tuple[pd.DataFrame, dict]:
    """A zipped Hive-partitioned Parquet dataset, unpacked into a private temporary folder."""
    import tempfile

    from app.config import get_settings
    from app.connectors.files import FileSourceError, extract_partitioned, partitioned_metadata, read_partitioned

    with tempfile.TemporaryDirectory(prefix="vyuham-parquet-") as tmp:
        root = Path(tmp)
        try:
            extract_partitioned(raw, root, get_settings().max_xlsx_uncompressed_bytes)
            report = partitioned_metadata(root)
            table = read_partitioned(root, list(columns) if columns is not None else None)
        except FileSourceError as e:
            raise IngestError(str(e)) from e
        return table.to_pandas(), report


def _ingest(
    raw: bytes, filename: str, sheet: str | None = None, max_rows: int = 1_000_000, options: UploadOptions | None = None
) -> IngestResult:
    options = options or UploadOptions()
    ext = Path(filename).suffix.lower()
    report: dict = {}
    if ext in (".json", ".jsonl", ".ndjson"):
        return profile_frame(_read_json(raw), max_rows)
    if ext in (".parquet", ".zip"):
        frame, report = (_read_parquet if ext == ".parquet" else _read_partitioned)(raw, options.columns)
        result = profile_frame(frame, max_rows, retype_text=False)
        result.report = report
        return result
    if ext == ".csv":
        (frame, report), sheets, chosen = _read_csv(raw, options.csv), [], None
    elif ext == ".xlsx":
        frame, sheets, chosen = _read_xlsx(raw, sheet)
    else:
        raise IngestError("Use a .csv, .xlsx, .json or .parquet file, or a .zip of a partitioned Parquet dataset.")

    if not len(frame):
        text = frame.astype(str)
    elif ext == ".csv":
        # CSV cells are already text (read with dtype=str); short rows leave NaN. Column-wise, not per cell.
        text = frame.fillna("").astype(str).apply(lambda col: col.str.strip())
    else:
        text = frame.map(_cell_text)  # Excel cells are numbers, dates and booleans: format each one
    if text.empty:
        raise IngestError("This sheet is empty.")

    headers = clean_headers(list(text.iloc[0]))
    body = text.iloc[1:].reset_index(drop=True)
    body.columns = headers

    # Drop rows with nothing in them, and phantom columns (no header, no values).
    body = body[(body != "").any(axis=1)].reset_index(drop=True)
    keep = [h for i, h in enumerate(headers) if text.iloc[0, i].strip() or (body[h] != "").any()]
    body = body[keep]

    if body.empty or not keep:
        raise IngestError("We found a header row but no data under it.")
    if len(body) > max_rows:
        raise IngestError(f"This file has {len(body):,} rows. The beta limit is {max_rows:,}.")

    body, forced = _apply_mapping(body[keep], options.mapping)
    body, total_notes = _drop_total_rows(body)
    frame, profiles = _profile_text_columns(body, forced)
    for p in profiles:
        if p.name in total_notes:
            p.notes.insert(0, total_notes[p.name])
    if report and options.mapping:
        report["mapping"] = [{"source": m.source, "name": m.target, "type": m.type, "skip": m.skip} for m in options.mapping]
    return IngestResult(frame=frame, columns=profiles, sheets=sheets, sheet=chosen, report=report)


def _apply_mapping(body: pd.DataFrame, mapping: tuple) -> tuple[pd.DataFrame, dict[str, str]]:
    """Rename, drop and fix the type of columns as the person chose. Returns the frame and the forced types
    by (new) column name."""
    if not mapping:
        return body, {}
    from app.connectors.files import FileSourceError, check_mappings

    try:
        check_mappings(list(mapping), list(body.columns))
    except FileSourceError as e:
        raise IngestError(str(e)) from e
    by_source = {m.source: m for m in mapping}
    body = body[[c for c in body.columns if not (c in by_source and by_source[c].skip)]]
    body = body.rename(columns={m.source: m.target for m in mapping if not m.skip})
    forced = {m.target: m.type for m in mapping if not m.skip and m.type != "auto"}
    return body, forced


def _quoted(values: list[str], limit: int = 3) -> str:
    return ", ".join(f"“{v}”" for v in values[:limit])


def _merge_case_variants(col: pd.Series) -> tuple[pd.Series, str | None]:
    """In a category column, "Paid", "PAID" and "paid" become the most common spelling ("Paid")."""
    present = col[col.str.strip() != ""]
    counts = present.value_counts(sort=False)
    by_lower: dict[str, list[str]] = {}
    for spelling in counts.index:  # first-seen order, so ties go to the spelling that appears first
        by_lower.setdefault(spelling.lower(), []).append(spelling)
    mapping: dict[str, str] = {}
    for spellings in by_lower.values():
        if len(spellings) > 1:
            keep = max(spellings, key=lambda s: counts[s])  # max() keeps the first of equal counts
            mapping.update({s: keep for s in spellings if s != keep})
    if not mapping:
        return col, None
    example_from, example_to = next(iter(mapping.items()))
    groups = len(set(mapping.values()))
    note = (
        f"Merged values that differ only in capitals: {_quoted([example_from])} is counted as {_quoted([example_to])}"
        + (f", and {groups - 1} more like it." if groups > 1 else ".")
    )
    return col.replace(mapping), note


def _has_codes(values: pd.Series) -> bool:
    """Whether any value is a code like "00123". Only text starting with a zero or a space can be one, so the
    pattern runs on that part alone."""
    first = values.str.slice(0, 1)
    starts = [c for c in first.unique() if c == "0" or c.isspace()]
    return bool(starts) and bool(values[first.isin(starts)].str.fullmatch(CODE_RE).any())


def _texts(col: pd.Series) -> pd.Series:
    """`_cell_text` for a whole column. Text only needs stripping, which skips a Python call per cell."""
    if isinstance(col.dtype, pd.StringDtype):
        return col.map(str.strip, na_action="ignore").fillna("")
    return col.map(_cell_text)


def _profile_text_column(name: str, col: pd.Series, rows: int, retype: bool = True) -> tuple[pd.Series, ColumnProfile]:
    """Type one column of text (as a user would see it) and describe it, saying what was cleaned."""
    col = col.astype(str)
    stripped = col.str.strip()
    non_empty = col[stripped != ""]
    sample = non_empty.iloc[:SAMPLE].tolist()
    codes = _has_codes(non_empty)  # the whole column, not only the sample
    kind, fmt = _infer(sample, len(non_empty), retype, codes)
    notes: list[str] = []

    # One "n/a" or "-" shouldn't stop a column of numbers or dates being one. Only when the real values
    # decide the type, and there are at least as many of them as placeholders.
    placeholder = stripped.str.lower().isin(PLACEHOLDERS)
    if kind not in ("number", "date") and placeholder.any():
        real = col[(stripped != "") & ~placeholder]
        relaxed, relaxed_fmt = _infer(real.iloc[:SAMPLE].tolist(), len(real), retype, codes)
        if relaxed in ("number", "date") and len(real) >= int(placeholder.sum()):
            kind, fmt, non_empty = relaxed, relaxed_fmt, real
            sample = real.iloc[:SAMPLE].tolist()
            found = list(dict.fromkeys(col[placeholder].str.strip()))
            n = int(placeholder.sum())
            notes.append(f"{n} {'cell' if n == 1 else 'cells'} with {_quoted(found)} read as empty.")
            col = col.where(~placeholder, "")

    if kind == "category":
        col, merged = _merge_case_variants(col)
        if merged:
            notes.append(merged)
            sample = col[col.str.strip() != ""].iloc[:SAMPLE].tolist()

    profile = ColumnProfile(
        name=name,
        type=kind,
        empty_ratio=round(1 - len(non_empty) / rows, 4) if rows else 1.0,
        examples=list(dict.fromkeys(sample))[:3],
        notes=notes,
    )
    return _convert(col, kind, fmt), profile


def _drop_total_rows(body: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, str]]:
    """Summary rows at the very end ("Total", "Grand total") aren't data: summing them doubles every total.

    A row counts only if its first non-empty cell is exactly such a label. Returns the rows kept and a note
    for the column the label was in.
    """
    dropped: list[tuple[str, str]] = []
    end = len(body)
    while end > 1 and len(dropped) < MAX_TOTAL_ROWS:
        row = body.iloc[end - 1]
        first = next(((c, v) for c, v in row.items() if str(v).strip()), None)
        if not first or not TOTAL_LABEL_RE.match(str(first[1]).strip()):
            break
        dropped.append((first[0], str(first[1]).strip()))
        end -= 1
    if not dropped:
        return body, {}
    notes: dict[str, str] = {}
    for column in dict.fromkeys(c for c, _ in dropped):
        labels = [label for c, label in dropped if c == column]
        n = len(labels)
        notes[column] = (
            f"Left out {'the summary row' if n == 1 else f'{n} summary rows'} at the end of the file "
            f"({_quoted(list(dict.fromkeys(labels)))}), so totals aren't counted twice."
        )
    return body.iloc[:end].reset_index(drop=True), notes


def _profile_text_columns(body: pd.DataFrame, forced: dict[str, str] | None = None) -> tuple[pd.DataFrame, list[ColumnProfile]]:
    typed: dict[str, pd.Series] = {}
    profiles: list[ColumnProfile] = []
    for name in body.columns:
        if forced and name in forced:
            typed[name], p = _force_column(name, body[name], forced[name], len(body))
        else:
            typed[name], p = _profile_text_column(name, body[name], len(body))
        profiles.append(p)
    return pd.DataFrame(typed), profiles


def _force_column(name: str, col: pd.Series, kind: str, rows: int) -> tuple[pd.Series, ColumnProfile]:
    """A column the person typed themselves. Values that can't be read as that type become empty, and the
    profile says how many, instead of the upload failing."""
    col = col.astype(str)
    stripped = col.str.strip()
    present = stripped != ""
    real = present & ~stripped.str.lower().isin(PLACEHOLDERS) if kind in ("number", "date") else present
    fmt = _date_format(col[real].iloc[:SAMPLE].tolist()) if kind == "date" else None
    out = _convert(col.where(real, ""), kind, fmt)
    if kind == "date" and fmt is None:  # mixed formats: parse each value on its own
        out = pd.to_datetime(stripped.where(real), errors="coerce", format="mixed", dayfirst=False)
    notes = [f"Typed as {kind} by you."]
    lost = int((real & out.isna()).sum())
    if lost:
        notes.append(f"{lost} {'value' if lost == 1 else 'values'} couldn't be read as {kind}s and were left empty.")
    sample = col[present].iloc[:SAMPLE].tolist()
    profile = ColumnProfile(
        name=name,
        type=kind,
        empty_ratio=round(1 - int(out.notna().sum()) / rows, 4) if rows else 1.0,
        examples=list(dict.fromkeys(sample))[:3],
        notes=notes,
    )
    return out, profile


def _native_kind(values: pd.Series) -> str | None:
    """"number" or "date" when a database column already has that type, else None (profile as text).

    Drivers return numeric/decimal and date columns as Python objects (Decimal, date), so object
    columns are checked value by value; booleans are left to the text rules (they become categories).
    """
    if pd.api.types.is_bool_dtype(values):
        return None
    if pd.api.types.is_numeric_dtype(values):
        return "number"
    if pd.api.types.is_datetime64_any_dtype(values):
        return "date"
    present = values.dropna()
    if present.empty:
        return None
    sample = present.iloc[:SAMPLE]
    if all(isinstance(v, (int, float, Decimal)) and not isinstance(v, bool) for v in sample):
        return "number"
    if all(isinstance(v, (date, datetime)) for v in sample):
        return "date"
    return None


def profile_frame(df: pd.DataFrame, max_rows: int = 1_000_000, retype_text: bool = True, keep_text: Container[str] = ()) -> IngestResult:
    """Type a table read from a database, with the same column rules as uploads.

    Columns the database already types (numbers, dates and timestamps) keep that type; everything else
    is turned into text and profiled exactly like a CSV column, so "paid"/"Paid" and date strings behave
    the same as in an uploaded file. `retype_text=False` keeps text columns as text (category or text),
    for sources whose column types are already right (Parquet); `keep_text` does that for the named columns.
    """
    _check_size(len(df), df.columns, max_rows)
    names = clean_headers([str(c) for c in df.columns])
    df = df.set_axis(names, axis=1)
    typed: dict[str, pd.Series] = {}
    profiles: list[ColumnProfile] = []
    for name in names:
        typed[name], p = profile_column(name, df[name], retype_text and name not in keep_text)
        profiles.append(p)
    return IngestResult(frame=pd.DataFrame(typed), columns=profiles, sheets=[], sheet=None)


def profile_column(name: str, col: pd.Series, retype_text: bool = True) -> tuple[pd.Series, ColumnProfile]:
    """One column of `profile_frame`. No column's type depends on another, so a large table can go through one by one."""
    rows = len(col)
    kind = _native_kind(col)
    if kind is None:
        return _profile_text_column(name, _texts(col), rows, retype_text)
    if kind == "number":
        plain = col if pd.api.types.is_numeric_dtype(col) else col.map(lambda v: float(v) if isinstance(v, Decimal) else v)
        nums = pd.to_numeric(plain, errors="coerce")
        nums = nums.where(~nums.isin([float("inf"), float("-inf")]))  # Infinity can't be charted or sent as JSON
        whole = nums.dropna()
        if len(whole) and (whole % 1 == 0).all() and whole.abs().max() < 2**53:
            out = nums.astype("Int64")
        else:
            out = nums.astype("float64")
    else:
        stamps = pd.to_datetime(col, errors="coerce", utc=True)
        out = stamps.dt.tz_convert(None)  # stored as UTC wall time, like uploads (naive)
    present = col.dropna()
    return out, ColumnProfile(
        name=name,
        type=kind,
        empty_ratio=round(1 - len(present) / rows, 4) if rows else 1.0,
        examples=list(dict.fromkeys(_cell_text(v) for v in present.iloc[:SAMPLE]))[:3],
    )


def typed_table(names: list[str], column: Callable[[str], pd.Series], rows: int, max_rows: int) -> tuple[pa.Table, list[ColumnProfile]]:
    """`profile_frame` for a table too big to hold twice: `column(name)` returns one column at a time, and only its
    compact typed form is kept. Writing the result gives the same file as writing that frame."""
    import pyarrow as pa

    _check_size(rows, names, max_rows)
    fields, arrays, profiles = [], [], []
    pandas_types = {}
    for source, name in zip(names, clean_headers(names)):
        values, profile = profile_column(name, column(source))
        pandas_types[name] = values.iloc[:0]
        fields.append(name)
        arrays.append(pa.array(values, from_pandas=True))
        profiles.append(profile)
    empty = pa.Table.from_pandas(pd.DataFrame(pandas_types), preserve_index=False)
    return pa.Table.from_arrays(arrays, names=fields).cast(empty.schema), profiles


def _check_size(rows: int, columns: list, max_rows: int) -> None:
    if rows > max_rows:
        raise IngestError(f"This table has more than {max_rows:,} rows. The beta limit is {max_rows:,}; add a filter with a query.")
    if not len(columns):
        raise IngestError("This table has no columns.")


def write_parquet(frame: pd.DataFrame | pa.Table, path: Path, metadata: dict[str, str] | None = None) -> int:
    """Write atomically (temp file, then rename). Returns the file size in bytes.
    `metadata` is stored in the file's key-value metadata (the sync checkpoint, app/incremental.py)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".{uuid.uuid4().hex}.tmp")  # unique: two syncs of one dataset can overlap
    try:
        if not isinstance(frame, pd.DataFrame):
            import pyarrow.parquet as pq

            pq.write_table(frame, tmp)
        elif metadata:
            import pyarrow as pa
            import pyarrow.parquet as pq

            table = pa.Table.from_pandas(frame, preserve_index=False)
            merged = {**(table.schema.metadata or {}), **{k.encode(): v.encode() for k, v in metadata.items()}}
            pq.write_table(table.replace_schema_metadata(merged), tmp)
        else:
            frame.to_parquet(tmp, index=False)
        from app.versions import replace  # keeps the old file as a version (time travel)

        replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    return path.stat().st_size
