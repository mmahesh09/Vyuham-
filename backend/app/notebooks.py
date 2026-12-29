"""Notebooks: Jupyter's file format checked and tidied, and a dataset written out for a notebook to load.

Nothing here runs a notebook. The code in it runs in the person's browser, in an isolated frame that has no access to
their sign-in (docs/plans/ml-studio.md), and the page hands it the files made by `write_dataset`.
"""

from __future__ import annotations

import csv
import gzip
import json
import re
import uuid
from datetime import date, datetime

from app.config import get_settings
from app.query import stream_rows, view_name

MAX_CELLS = 1000
_CELL_ID = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
NULL = "\ue000"  # marks an empty cell in the CSV, so it isn't read as empty text (a private-use character, never in real text)


class NotebookError(ValueError):
    """The file isn't a notebook we can keep; the message is for the person."""


def _text(v: object, what: str) -> str:
    """Jupyter files keep text as a string or as a list of lines."""
    if isinstance(v, list) and all(isinstance(x, str) for x in v):
        v = "".join(v)
    if not isinstance(v, str):
        raise NotebookError(f"This isn't a valid notebook: {what} should be text.")
    return v


def _clean(v: object) -> object:
    """Without NUL characters, which Postgres can't store in JSON."""
    if isinstance(v, str):
        return v.replace("\x00", "")
    if isinstance(v, list):
        return [_clean(x) for x in v]
    if isinstance(v, dict):
        return {str(k).replace("\x00", ""): _clean(x) for k, x in v.items()}
    return v


def normalize(raw: object) -> tuple[dict, int]:
    """(a valid nbformat 4.5 notebook, its size in bytes). Raises NotebookError with what is wrong."""
    if not isinstance(raw, dict) or not isinstance(raw.get("cells"), list):
        if isinstance(raw, dict) and "worksheets" in raw:
            raise NotebookError("This notebook uses an old format (version 3). Open and save it in Jupyter first.")
        raise NotebookError("This isn't a valid notebook: it has no list of cells.")
    if raw.get("nbformat") != 4:
        raise NotebookError("Vyuham reads version 4 notebooks. Open and save this one in Jupyter first.")
    if len(raw["cells"]) > MAX_CELLS:
        raise NotebookError(f"A notebook can have up to {MAX_CELLS:,} cells.")
    cells, seen = [], set()
    for n, c in enumerate(raw["cells"], 1):
        if not isinstance(c, dict) or c.get("cell_type") not in ("code", "markdown", "raw"):
            raise NotebookError(f"This isn't a valid notebook: cell {n} has no known type.")
        cid = c.get("id")
        if not isinstance(cid, str) or not _CELL_ID.match(cid) or cid in seen:
            cid = uuid.uuid4().hex[:12]
        seen.add(cid)
        cell = {
            "id": cid, "cell_type": c["cell_type"], "source": _text(c.get("source", ""), f"cell {n}"),
            "metadata": c["metadata"] if isinstance(c.get("metadata"), dict) else {},
        }
        if c["cell_type"] == "code":
            outputs, count = c.get("outputs") or [], c.get("execution_count")
            if not isinstance(outputs, list) or not all(
                isinstance(o, dict) and o.get("output_type") in ("stream", "display_data", "execute_result", "error") for o in outputs
            ):
                raise NotebookError(f"This isn't a valid notebook: the outputs of cell {n} can't be read.")
            cell["outputs"] = outputs
            cell["execution_count"] = count if isinstance(count, int) and not isinstance(count, bool) else None
        elif isinstance(c.get("attachments"), dict):
            cell["attachments"] = c["attachments"]
        cells.append(cell)
    book = _clean({
        "nbformat": 4, "nbformat_minor": 5,
        "metadata": raw["metadata"] if isinstance(raw.get("metadata"), dict) else {}, "cells": cells,
    })
    try:
        size = len(json.dumps(book, allow_nan=False, ensure_ascii=False).encode())
    except (ValueError, UnicodeEncodeError) as e:
        raise NotebookError("This notebook has values that can't be stored (NaN, Infinity or broken text).") from e
    limit = get_settings().max_notebook_bytes
    if size > limit:
        raise NotebookError(f"A notebook can be up to {limit // (1024 * 1024)} MB. Clear large outputs, then save again.")
    return book, size


def blank() -> dict:
    return {"nbformat": 4, "nbformat_minor": 5, "metadata": {}, "cells": [
        {"id": uuid.uuid4().hex[:12], "cell_type": "code", "source": "", "metadata": {}, "outputs": [], "execution_count": None},
    ]}


def without_outputs(book: dict) -> dict:
    return {**book, "cells": [{**c, "outputs": [], "execution_count": None} if c["cell_type"] == "code" else c for c in book["cells"]]}


def has_outputs(book: dict) -> bool:
    return any(c.get("outputs") for c in book["cells"])


# ---------- loading a dataset ----------


def _kind(duck: str) -> str:
    t = duck.upper()
    if t == "BOOLEAN":
        return "bool"
    if t in ("TINYINT", "SMALLINT", "INTEGER", "BIGINT", "UTINYINT", "USMALLINT", "UINTEGER"):
        return "int"
    if t in ("FLOAT", "DOUBLE", "HUGEINT", "UHUGEINT", "UBIGINT") or t.startswith("DECIMAL"):
        return "float"
    return "date" if t == "DATE" or t.startswith("TIMESTAMP") else "text"


def _cell(v: object) -> object:
    if v is None or v != v:  # NaN too
        return NULL
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    return v


def write_dataset(con, dataset_id: str, name: str, path: str) -> int:
    """Write what `con` lets this person see to `path`; returns the rows written.

    Gzipped: one JSON line ({name, columns: [{name, type}], rows, total}), then CSV without a header. Not Parquet: the
    browser's build of pandas can't read it (docs/plans/ml-studio.md).
    """
    view = f'"{view_name(dataset_id)}"'
    cap = get_settings().notebook_max_rows
    total = con.execute(f"SELECT count(*) FROM {view}").fetchone()[0]  # nosec B608 - our own view name
    types = [(r[0], _kind(r[1])) for r in con.execute(f"DESCRIBE {view}").fetchall()]
    _, batches = stream_rows(con, f"SELECT * FROM {view} LIMIT {int(cap)}", max_rows=cap)  # nosec B608
    rows = min(total, cap)
    with gzip.open(path, "wt", encoding="utf-8", newline="", compresslevel=5) as f:
        f.write(json.dumps({"name": name, "columns": [{"name": n, "type": t} for n, t in types], "rows": rows, "total": total}) + "\n")
        out = csv.writer(f, lineterminator="\n")
        for batch in batches:
            out.writerows([_cell(v) for v in row] for row in batch)
    return rows
