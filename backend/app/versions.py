"""Dataset versions (time travel): when a dataset's file is replaced, the old file is kept for a while.

Every write of a dataset goes through `replace()`, which first keeps the current file under
`<workspace>/.versions/<dataset_id>/<version_id>.parquet` and then swaps the new file in atomically. Keeping
it is a hard link where the filesystem allows (no copy: Parquet files are never changed in place, so the
old file's bytes stay as they were), else a copy. The newest `dataset_versions_kept` versions are kept.

A version is only a file: its rows and columns are read from the Parquet footer, and the id records when it
was replaced. Restoring one goes through `replace()` too, so a restore can itself be undone. Sync checkpoints
live in the file (app/incremental.py), so a restored file carries the checkpoint it was written with.
"""

from __future__ import annotations

import os
import re
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from app import files
from app.config import get_settings

_ID = re.compile(r"^\d{8}T\d{12}-[0-9a-f]{6}$")


def folder(path: Path) -> Path:
    """Where the versions of the dataset stored at `path` are kept."""
    return path.parent / ".versions" / path.stem


def _new_id() -> str:
    return f"{datetime.now(timezone.utc):%Y%m%dT%H%M%S%f}-{uuid.uuid4().hex[:6]}"


def _keep(path: Path) -> None:
    """Keep the current file at `path` as a version, then drop versions past the limit."""
    if not path.exists():
        return
    keep = get_settings().dataset_versions_kept
    if keep <= 0:
        return
    where = folder(path)
    where.mkdir(parents=True, exist_ok=True)
    target = where / f"{_new_id()}.parquet"
    try:
        os.link(path, target)
    except OSError:  # no hard links here (some network filesystems): copy instead
        shutil.copy2(path, target)
    for old in sorted(where.glob("*.parquet"))[:-keep]:
        old.unlink(missing_ok=True)


def replace(tmp: Path, path: Path) -> None:
    """Put the finished file `tmp` in place of `path` atomically, keeping the old file as a version."""
    if files.enabled():
        return _replace_stored(tmp, path)
    _keep(path)
    os.replace(tmp, path)


def _replace_stored(tmp: Path, path: Path) -> None:
    """`replace` when the object store holds the master copy: the new file is stored before anyone here sees it,
    and versions are copied inside the store, so the old file needn't be on this server."""
    keep, version = get_settings().dataset_versions_kept, None
    if keep > 0:
        version = folder(path) / f"{_new_id()}.parquet"
        if not files.copy(path, version):
            version = None  # the first write: nothing to keep
    try:
        etag = files.upload(tmp, path)
    except Exception:
        if version is not None:
            files.remove(version)  # the current file didn't change, so it isn't an old version of anything
        raise
    files.put_in_place(tmp, path, etag)
    if version is not None:
        for name in files.names(folder(path), ".parquet")[:-keep]:
            files.remove(folder(path) / name)


def remove_all(path: Path) -> None:
    """Delete every version of a deleted dataset."""
    files.remove_tree(folder(path))


def version_file(path: Path, version_id: str) -> Path | None:
    """The file of one version, or None. The id is checked, so it can't name a path outside the folder."""
    if not _ID.match(version_id):
        return None
    f = files.local(folder(path) / f"{version_id}.parquet")
    return f if f.exists() else None


def _describe(f: Path, version_id: str | None) -> dict:
    import pyarrow.parquet as pq

    meta = pq.ParquetFile(f).metadata
    stat = f.stat()
    return {
        "id": version_id,
        "current": version_id is None,
        # When this data was written, and (for a kept version) when a newer write replaced it.
        "written_at": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(),
        "replaced_at": (
            datetime.strptime(version_id.split("-")[0],"%Y%m%dT%H%M%S%f").replace(tzinfo=timezone.utc).isoformat()
            if version_id else None
        ),
        "row_count": meta.num_rows,
        "columns": [meta.schema.column(i).name for i in range(meta.num_columns)],
        "file_size": stat.st_size,
    }


def list_versions(path: Path) -> list[dict]:
    """The current file first, then kept versions, newest first."""
    out = [_describe(path, None)] if files.local(path).exists() else []
    for name in reversed(files.names(folder(path), ".parquet")):
        f = folder(path) / name
        if _ID.match(f.stem) and files.local(f).exists():
            out.append(_describe(f, f.stem))
    return out
