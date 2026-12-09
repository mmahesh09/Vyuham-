"""File sources: CSV and Parquet uploads, read with the same care as a database connection.

CSV files arrive in every encoding, delimiter and shape, so this module works out how to read one and
reports what it decided (`CsvGrid.report`), so a person can correct it before the data is saved:

- encoding: UTF-8 (with or without BOM) when it decodes cleanly, else charset-normalizer's best guess,
  else Windows-1252, else Latin-1 (which never fails).
- delimiter: comma, semicolon, tab or pipe, sniffed from the first 64 KB.
- header row: guessed from the shape of the first row against the rows below it; can be overridden.
- malformed rows: a row with more cells than the header is set aside (line number and cells kept for
  the report) instead of failing the whole file, unless so many are bad that the guess must be wrong.

Parquet files keep their own types. `parquet_metadata` reads the footer only (schema, row groups and the
per-column statistics the writer stored), so inspecting a large file costs no more than its footer.
A partitioned dataset is uploaded as a .zip of a Hive-style directory tree (`region=eu/part-0.parquet`);
every member path is checked before anything is written to disk.

Nothing here touches the network; callers enforce upload size limits before the bytes arrive here.
"""

from __future__ import annotations

import csv
import io
import re
import zipfile
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

PARQUET_MAGIC = b"PAR1"
SNIFF_BYTES = 65_536
CANDIDATE_DELIMITERS = ",;\t|"
DELIMITER_NAMES = {",": "comma", ";": "semicolon", "\t": "tab", "|": "pipe"}
# Encodings we will decode with when asked to; anything else a client sends is refused.
ENCODINGS = ("utf-8", "utf-8-sig", "cp1252", "latin-1", "utf-16", "iso-8859-15", "cp1250", "shift_jis", "gb18030", "big5")
# charset-normalizer's names for multi-byte encodings -> the names we report and accept.
MULTIBYTE = {"shift_jis": "shift_jis", "cp932": "shift_jis", "gb18030": "gb18030", "gb2312": "gb18030", "gbk": "gb18030", "big5": "big5"}
BAD_ROWS_KEPT = 20  # rows shown in the report; the count covers all of them
BAD_ROW_SHARE = 0.10  # more malformed rows than this means the delimiter or quoting guess is wrong
HEADER_SAMPLE = 50
MAX_COLUMNS = 1_000
MAX_NAME = 200

# Partitioned Parquet uploads (.zip)
MAX_ZIP_ENTRIES = 5_000
MAX_ZIP_DEPTH = 8
PARTITION_DIR_RE = re.compile(r"^[A-Za-z0-9_\-]{1,64}=[^/\\:*?\"<>|\x00-\x1f]{0,200}$")
MAPPING_TYPES = ("auto", "number", "date", "text", "category")


class FileSourceError(ValueError):
    """A problem with an uploaded file the user can fix; the message is shown as-is."""


# ---------- CSV ----------


def detect_encoding(raw: bytes) -> str:
    """The encoding to read `raw` with: UTF-8 first (most files), then a statistical guess."""
    try:
        raw.decode("utf-8")
        return "utf-8-sig" if raw.startswith(b"\xef\xbb\xbf") else "utf-8"
    except UnicodeDecodeError:
        pass
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        return "utf-16"
    try:
        raw.decode("cp1252")
        single_byte = "cp1252"
    except UnicodeDecodeError:
        single_byte = "latin-1"  # decodes anything
    # Telling one single-byte code page from another is guesswork on short files, and Windows-1252 is
    # what nearly every spreadsheet export uses, so the statistical guess only wins for multi-byte text.
    try:
        from charset_normalizer import from_bytes

        best = from_bytes(raw[: 1024 * 1024]).best()
        guess = best.encoding.replace("-", "_").lower() if best else ""
        if guess in MULTIBYTE:
            raw.decode(guess)  # the guess came from a prefix: it must decode the whole file
            return MULTIBYTE[guess]
    except (ImportError, LookupError, UnicodeDecodeError):
        pass
    return single_byte


def _decode(raw: bytes, encoding: str | None) -> tuple[str, str]:
    if encoding is not None:
        if encoding.lower() not in ENCODINGS:
            raise FileSourceError(f"Choose one of these encodings: {', '.join(ENCODINGS)}.")
        try:
            return raw.decode(encoding), encoding
        except UnicodeDecodeError as e:
            raise FileSourceError(f"This file isn't valid {encoding}. Try another encoding, or let us detect it.") from e
    enc = detect_encoding(raw)
    return raw.decode(enc), enc


def _sniff_delimiter(text: str) -> str:
    try:
        return csv.Sniffer().sniff(text[:SNIFF_BYTES], delimiters=CANDIDATE_DELIMITERS).delimiter
    except csv.Error:
        # The sniffer gives up on single-column files and very regular ones; count instead.
        first = next((line for line in text.splitlines() if line.strip()), "")
        counts = {d: first.count(d) for d in CANDIDATE_DELIMITERS}
        best = max(counts, key=lambda d: counts[d])
        return best if counts[best] else ","


_NUMBERISH = re.compile(r"^[-+(]?[$€£₹¥]?\s*\d[\d,.\s]*%?\)?$")
_DATEISH = re.compile(r"^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}([ T].*)?$")


def _typed(value: str) -> bool:
    v = value.strip()
    return bool(v) and bool(_NUMBERISH.match(v) or _DATEISH.match(v))


def detect_header(rows: list[list[str]]) -> bool:
    """True when the first row names the columns rather than holding data.

    Nearly every export has a header row, often with blank or repeated names, so the answer is no only
    on evidence that the first row is data:
    - a column that is mostly numbers or dates below has a number or date in the first row too, and no
      such column has text on top (text over numbers is the shape of a header); or
    - every column is text and a first-row value appears again below it (a header isn't repeated).
    """
    if len(rows) < 2:
        return True
    first, body = rows[0], rows[1 : HEADER_SAMPLE + 1]
    typed_over_typed = text_over_typed = False
    for i, cell in enumerate(first):
        values = [r[i].strip() for r in body if i < len(r) and r[i].strip()]
        if not values or sum(_typed(v) for v in values) / len(values) < 0.8:
            continue
        if not cell.strip():
            continue
        if _typed(cell):
            typed_over_typed = True
        else:
            text_over_typed = True
    if text_over_typed:
        return True
    if typed_over_typed:
        return False
    for i, cell in enumerate(first):
        name = cell.strip()
        if name and any(i < len(r) and r[i].strip() == name for r in body):
            return False
    return True


@dataclass
class BadRow:
    line: int  # 1-based line in the file
    cells: list[str]
    reason: str

    def as_dict(self) -> dict:
        return {"line": self.line, "cells": self.cells[:50], "reason": self.reason}


@dataclass
class CsvGrid:
    """A CSV file split into cells: header names (empty strings when the file has none) and data rows."""

    headers: list[str]
    rows: list[list[str]]
    delimiter: str
    encoding: str
    header: bool
    bad_rows: list[BadRow] = field(default_factory=list)
    bad_row_count: int = 0

    def report(self) -> dict:
        return {
            "format": "csv",
            "delimiter": self.delimiter,
            "delimiter_name": DELIMITER_NAMES.get(self.delimiter, self.delimiter),
            "encoding": self.encoding,
            "header": self.header,
            "rows": len(self.rows),
            "bad_row_count": self.bad_row_count,
            "bad_rows": [b.as_dict() for b in self.bad_rows],
        }


@dataclass(frozen=True)
class CsvOptions:
    """What the person chose in the upload wizard; None means "detect it"."""

    delimiter: str | None = None
    encoding: str | None = None
    header: bool | None = None

    def __post_init__(self) -> None:
        if self.delimiter is not None and self.delimiter not in CANDIDATE_DELIMITERS:
            raise FileSourceError("Choose comma, semicolon, tab or pipe as the delimiter.")


def read_csv_grid(raw: bytes, options: CsvOptions | None = None) -> CsvGrid:
    """Split a CSV into cells, setting aside rows with more cells than the header."""
    options = options or CsvOptions()
    text, encoding = _decode(raw, options.encoding)
    if not text.strip():
        raise FileSourceError("This file is empty.")
    if "\x00" in text:
        raise FileSourceError("This doesn't look like a CSV file: it contains binary data. Export it as CSV and try again.")
    delimiter = options.delimiter or _sniff_delimiter(text)
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=False)
    lines: list[tuple[int, list[str]]] = []
    try:
        for record in reader:
            if any(cell.strip() for cell in record):
                lines.append((reader.line_num, record))
    except csv.Error as e:  # e.g. a NUL byte, or a field over the csv module's size limit
        raise FileSourceError(f"Line {reader.line_num} of this file can't be read as CSV.") from e
    if not lines:
        raise FileSourceError("This file is empty.")

    rows = [r for _, r in lines]
    header = detect_header(rows) if options.header is None else options.header
    if header:
        width = len(rows[0])
    else:
        lengths = [len(r) for r in rows[: HEADER_SAMPLE * 4]]
        width = max(set(lengths), key=lengths.count)  # the most common row length
    if width > MAX_COLUMNS:
        raise FileSourceError(f"This file has {width:,} columns. The limit is {MAX_COLUMNS:,}.")

    headers = [c.strip() for c in rows[0]] if header else [""] * width
    body_lines = lines[1:] if header else lines
    good: list[list[str]] = []
    bad: list[BadRow] = []
    bad_count = 0
    for line, record in body_lines:
        if len(record) > width:
            extra = record[width:]
            if not any(c.strip() for c in extra):  # trailing delimiters: harmless
                record = record[:width]
            else:
                bad_count += 1
                if len(bad) < BAD_ROWS_KEPT:
                    bad.append(BadRow(line, record, f"{len(record)} cells where the header has {width}"))
                continue
        good.append(record + [""] * (width - len(record)))

    data_rows = len(body_lines)
    if bad_count and (bad_count > BAD_ROW_SHARE * data_rows or not good):
        where = f" on line {bad[0].line}" if bad else ""
        raise FileSourceError(
            f"{bad_count:,} of {data_rows:,} rows have more cells than the header row (first{where}). "
            "Check the delimiter and for stray commas, or pick the delimiter yourself."
        )
    return CsvGrid(headers, good, delimiter, encoding, header, bad, bad_count)


@dataclass(frozen=True)
class ColumnMapping:
    """One column as the person wants it saved: renamed, typed, or left out."""

    source: str
    name: str | None = None
    type: str = "auto"
    skip: bool = False

    @property
    def target(self) -> str:
        return (self.name or self.source).strip()


def check_mappings(mappings: list[ColumnMapping], columns: list[str]) -> None:
    """Refuse mappings that name unknown columns, repeat a name, or would leave nothing."""
    known = set(columns)
    seen_sources: set[str] = set()
    for m in mappings:
        if m.source not in known:
            raise FileSourceError(f"There's no column called “{m.source}” in this file.")
        if m.source in seen_sources:
            raise FileSourceError(f"“{m.source}” is mapped twice.")
        seen_sources.add(m.source)
        if m.type not in MAPPING_TYPES:
            raise FileSourceError(f"Choose one of {', '.join(MAPPING_TYPES)} as the type of “{m.source}”.")
        if not m.skip and (not m.target or len(m.target) > MAX_NAME):
            raise FileSourceError(f"Give “{m.source}” a name of 1 to {MAX_NAME} characters.")
    by_source = {m.source: m for m in mappings}
    targets = [by_source[c].target if c in by_source else c for c in columns if not (c in by_source and by_source[c].skip)]
    if not targets:
        raise FileSourceError("Keep at least one column.")
    dupes = sorted({t for t in targets if targets.count(t) > 1})
    if dupes:
        raise FileSourceError(f"Two columns would both be called “{dupes[0]}”. Give each its own name.")


# ---------- Parquet ----------


def is_parquet(raw: bytes) -> bool:
    return len(raw) >= 12 and raw[:4] == PARQUET_MAGIC and raw[-4:] == PARQUET_MAGIC


def _stat_value(v):
    """A statistic as JSON: numbers stay numbers, everything else becomes text."""
    if v is None or isinstance(v, (bool, int, float)):
        return v
    if isinstance(v, bytes):
        return v.decode("utf-8", "replace")[:200]
    return str(v)[:200]


def parquet_metadata(source) -> dict:
    """Schema, size and per-column statistics from a Parquet footer (bytes, path or file object).

    Statistics are combined across row groups: min of mins, max of maxes, sum of null counts. A column
    whose writer stored no statistics in some row group gets None rather than a partial answer.
    """
    import pyarrow as pa
    import pyarrow.parquet as pq

    if isinstance(source, (bytes, bytearray)):
        if not is_parquet(bytes(source)):
            raise FileSourceError("This isn't a Parquet file.")
        source = pa.BufferReader(source)
    try:
        pf = pq.ParquetFile(source)
    except Exception as e:  # pyarrow raises many kinds for a corrupt footer
        raise FileSourceError("This Parquet file can't be read.") from e
    meta = pf.metadata
    arrow_schema = pf.schema_arrow
    columns = []
    for i, f in enumerate(arrow_schema):
        lo = hi = None
        nulls = 0
        complete = meta.num_row_groups > 0
        compressed = 0
        leaf = _leaf_index(pf, f.name)
        for g in range(meta.num_row_groups):
            if leaf is None:
                complete = False
                break
            col = meta.row_group(g).column(leaf)
            compressed += col.total_compressed_size or 0
            st = col.statistics
            if st is None or not st.has_min_max:
                complete = False
                continue
            try:
                lo = st.min if lo is None else min(lo, st.min)
                hi = st.max if hi is None else max(hi, st.max)
            except TypeError:  # values that don't compare (mixed logical types)
                complete = False
            nulls = nulls + (st.null_count or 0) if st.has_null_count else nulls
        columns.append({
            "name": f.name,
            "type": str(f.type),
            "nullable": f.nullable,
            "min": _stat_value(lo) if complete else None,
            "max": _stat_value(hi) if complete else None,
            "null_count": nulls if complete else None,
            "compressed_bytes": compressed,
            "partition": False,
        })
    return {
        "format": "parquet",
        "rows": meta.num_rows,
        "row_groups": meta.num_row_groups,
        "created_by": meta.created_by,
        "format_version": str(meta.format_version),
        "columns": columns,
    }


def _leaf_index(pf, name: str) -> int | None:
    """The physical column index of a top-level field; None for nested fields (no single statistic)."""
    schema = pf.schema
    for j in range(len(schema)):
        if schema.column(j).path == name:
            return j
    return None


def read_parquet(raw: bytes, columns: list[str] | None = None):
    """A pyarrow Table with the file's own types; `columns` picks a subset in the order given."""
    import pyarrow as pa
    import pyarrow.parquet as pq

    if not is_parquet(raw):
        raise FileSourceError("This isn't a Parquet file.")
    try:
        names = pq.ParquetFile(pa.BufferReader(raw)).schema_arrow.names
    except Exception as e:
        raise FileSourceError("This Parquet file can't be read.") from e
    _check_columns(columns, names)
    try:
        return pq.read_table(pa.BufferReader(raw), columns=columns)
    except Exception as e:
        raise FileSourceError("This Parquet file can't be read.") from e


def _check_columns(columns: list[str] | None, names: list[str]) -> None:
    if columns is None:
        return
    if not columns:
        raise FileSourceError("Pick at least one column.")
    missing = [c for c in columns if c not in names]
    if missing:
        raise FileSourceError(f"There's no column called “{missing[0]}” in this file.")


def safe_member_path(name: str) -> PurePosixPath | None:
    """The checked relative path of a zip member, or None for directory entries and metadata files.

    Refuses absolute paths, drive letters, `..`, backslashes, deep trees and directory names that
    aren't `key=value` partitions, so extraction can never write outside its own temporary folder.
    """
    if name.endswith("/"):
        return None
    if "\\" in name or "\x00" in name or name.startswith("/") or re.match(r"^[A-Za-z]:", name):
        raise FileSourceError("This zip contains a file path that isn't allowed.")
    parts = tuple(name.split("/"))  # the raw segments: PurePosixPath would quietly drop "." and "//"
    if any(p in ("", ".", "..") for p in parts) or len(parts) > MAX_ZIP_DEPTH:
        raise FileSourceError("This zip contains a file path that isn't allowed.")
    path = PurePosixPath(name)
    if parts[0] == "__MACOSX" or path.name.startswith((".", "_")):
        return None  # Finder resource forks, _SUCCESS / _metadata markers from Spark
    if path.suffix.lower() != ".parquet":
        raise FileSourceError(f"“{path.name}” isn't a .parquet file. Zip only the dataset's folders and .parquet files.")
    dirs = parts[:-1]
    # A single top-level folder (the dataset's own name) is allowed above the partitions.
    partitions = dirs[1:] if dirs and "=" not in dirs[0] else dirs
    for d in partitions:
        if not PARTITION_DIR_RE.match(d):
            raise FileSourceError(f"The folder “{d}” isn't a partition. Partition folders are named like region=eu.")
    return path


def extract_partitioned(raw: bytes, into: Path, max_uncompressed: int) -> list[Path]:
    """Unpack a zipped Hive-partitioned Parquet dataset into `into` (an empty folder we own).

    Sizes are checked from the zip directory before anything is decompressed, and again while writing,
    since a zip can lie about its sizes.
    """
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
    except (zipfile.BadZipFile, ValueError) as e:
        raise FileSourceError("We couldn't open this zip file.") from e
    with z:
        entries = z.infolist()
        if len(entries) > MAX_ZIP_ENTRIES:
            raise FileSourceError(f"This zip has more than {MAX_ZIP_ENTRIES:,} files.")
        if sum(e.file_size for e in entries) > max_uncompressed:
            raise FileSourceError(f"This zip unpacks to more than {max_uncompressed // (1024 * 1024)} MB.")
        written: list[Path] = []
        total = 0
        root = into.resolve()
        for entry in entries:
            rel = safe_member_path(entry.filename)
            if rel is None:
                continue
            target = (root / Path(*rel.parts)).resolve()
            if root not in target.parents:  # belt and braces after the name checks
                raise FileSourceError("This zip contains a file path that isn't allowed.")
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(entry) as src, open(target, "wb") as dst:
                while chunk := src.read(1024 * 1024):
                    total += len(chunk)
                    if total > max_uncompressed:
                        raise FileSourceError(f"This zip unpacks to more than {max_uncompressed // (1024 * 1024)} MB.")
                    dst.write(chunk)
            valid = False
            if target.stat().st_size >= 12:
                with open(target, "rb") as f:
                    head = f.read(4)
                    f.seek(-4, 2)
                    valid = head == PARQUET_MAGIC and f.read(4) == PARQUET_MAGIC
            if not valid:
                raise FileSourceError(f"“{rel.name}” isn't a valid Parquet file.")
            written.append(target)
    if not written:
        raise FileSourceError("This zip has no .parquet files in it.")
    return written


def read_partitioned(root: Path, columns: list[str] | None = None):
    """A pyarrow Table of every Parquet file under `root`, with `key=value` folders as columns."""
    import pyarrow.dataset as pads

    folders = [p for p in root.iterdir() if p.is_dir()]
    base = folders[0] if len(folders) == 1 and "=" not in folders[0].name else root
    try:
        dataset = pads.dataset(base, format="parquet", partitioning="hive")
    except Exception as e:  # files whose schemas can't be merged
        raise FileSourceError("These Parquet files can't be read as one dataset. Their columns must match.") from e
    _check_columns(columns, dataset.schema.names)
    try:
        return dataset.to_table(columns=columns)
    except Exception as e:
        raise FileSourceError("These Parquet files can't be read as one dataset. Their columns must match.") from e


def partitioned_metadata(root: Path) -> dict:
    """The merged schema, row count and partition columns of an unpacked partitioned dataset."""
    import pyarrow.dataset as pads

    folders = [p for p in root.iterdir() if p.is_dir()]
    base = folders[0] if len(folders) == 1 and "=" not in folders[0].name else root
    try:
        dataset = pads.dataset(base, format="parquet", partitioning="hive")
    except Exception as e:
        raise FileSourceError("These Parquet files can't be read as one dataset. Their columns must match.") from e
    partition_names = set(dataset.partitioning.schema.names) if dataset.partitioning else set()
    files = list(dataset.files)
    return {
        "format": "parquet",
        "partitioned": True,
        "files": len(files),
        "rows": dataset.count_rows(),
        "partition_columns": sorted(partition_names),
        "columns": [
            {"name": f.name, "type": str(f.type), "nullable": f.nullable, "partition": f.name in partition_names}
            for f in dataset.schema
        ],
    }
