"""Data files that must outlive the server: datasets, their versions, original uploads and trained models.

DATASET_STORAGE=local (the default): the files under DATA_DIR are the only copy, and everything here is a thin
wrapper over the file system. DATASET_STORAGE=s3: the bucket (Neon Object Storage, Cloudflare R2 or any
S3-compatible store) holds the master copy under "data/", and DATA_DIR is a cache that may vanish at any time.

- A write is uploaded before it becomes visible locally (`upload`, then `put_in_place`), so a file anyone can read is
  already safe. A failed upload fails the write and leaves the old data in place.
- A read goes through `local()`, which downloads the file when it's missing here or another process replaced it.
  One listing per folder answers "what exists, and did it change?" for LISTING_SECONDS, so a reader can be that far
  behind another process. Anything that changes a file from its old contents passes `fresh=True`, which always asks.
- "The store can't be reached" is a StorageError, never "the file doesn't exist": mistaking one for the other would
  make a sync or a pipeline start a table over.

Pipeline step results (`_pipeline_runs`) and sync staging stay local: both are rebuilt when missing.
"""

from __future__ import annotations

import logging
import os
import shutil
import threading
import time
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.config import get_settings

log = logging.getLogger("app.files")

PREFIX = "data/"
LISTING_SECONDS = 5.0
WRITTEN_AT = "written-at"  # object metadata: the file's own modification time, which copies and downloads keep

_lock = threading.Lock()
_listings: dict[str, tuple[float, dict[str, str]]] = {}  # folder -> (when, {file name: ETag})
_changes = 0  # bumped by every change made here, so a listing that was already under way isn't kept
_tags: dict[str, tuple[str, int, int]] = {}  # local path -> (ETag it holds, mtime, size)
# One download of a file at a time: a slow download of an old file must not land on top of a newer one that a
# pipeline is about to build on. Shared between paths, so the set stays small.
_downloading = [threading.Lock() for _ in range(64)]


class StorageError(OSError):
    """The object store couldn't be reached or refused the request."""


def enabled() -> bool:
    return get_settings().dataset_storage == "s3"


@lru_cache
def _client(endpoint: str, region: str, access_key: str, secret_key: str) -> Any:
    import boto3
    from botocore.config import Config

    return boto3.client(
        "s3", endpoint_url=endpoint or None, region_name=region, aws_access_key_id=access_key or None,
        aws_secret_access_key=secret_key or None,
        config=Config(
            connect_timeout=5, read_timeout=60, retries={"max_attempts": 4, "mode": "standard"},
            s3={"addressing_style": "path"},  # Neon has no bucket.host addresses
            # Some S3-compatible stores reject the newer default checksums.
            request_checksum_calculation="when_required", response_checksum_validation="when_required",
        ),
    )


def _call(op: str, **kw: Any) -> Any:
    """One request to the bucket. None when the object isn't there; StorageError for every other failure."""
    from botocore.exceptions import BotoCoreError, ClientError

    s = get_settings()
    try:
        return getattr(_client(s.s3_endpoint_url, s.s3_region, s.s3_access_key, s.s3_secret_key), op)(Bucket=s.s3_bucket, **kw)
    except ClientError as e:
        code = str(e.response.get("Error", {}).get("Code", ""))
        if code in ("404", "NoSuchKey", "NotFound"):
            return None
        raise StorageError(f"File storage refused a request ({op}: {code}).") from e
    except BotoCoreError as e:
        raise StorageError(f"File storage couldn't be reached ({op}).") from e


def _key(path: Path) -> str:
    rel = os.path.relpath(os.path.abspath(path), os.path.abspath(get_settings().data_dir)).replace(os.sep, "/")
    if rel == "." or rel.startswith(".."):
        raise ValueError("not a data file")
    return PREFIX + rel


def _name(path: Path) -> str:
    return os.path.abspath(path)


def _changed(path: Path) -> None:
    global _changes
    with _lock:
        _changes += 1
        _listings.pop(_name(path.parent), None)


def _list(prefix: str, delimiter: str = "") -> list[dict]:
    out: list[dict] = []
    token: dict = {}
    while True:
        page = _call("list_objects_v2", Prefix=prefix, Delimiter=delimiter, **token)
        if page is None:  # no such bucket: a setup mistake, not an empty folder
            raise StorageError("The file storage bucket doesn't exist.")
        out += page.get("Contents") or []
        if not page.get("IsTruncated"):
            return out
        token = {"ContinuationToken": page["NextContinuationToken"]}


def _listing(folder: Path) -> dict[str, str]:
    """{file name: ETag} of the files directly in `folder`, at most LISTING_SECONDS old."""
    key = _name(folder)
    with _lock:
        hit, seen = _listings.get(key), _changes
    if hit and time.monotonic() - hit[0] < LISTING_SECONDS:
        return hit[1]
    prefix = _key(folder) + "/"
    now = time.monotonic()
    found = {o["Key"][len(prefix):]: o["ETag"] for o in _list(prefix, "/")}
    with _lock:
        if seen == _changes:
            _listings[key] = (now, found)
    return found


def reachable() -> bool:
    """Whether the bucket answers with these settings (the readiness check)."""
    try:
        if _call("list_objects_v2", Prefix=PREFIX, MaxKeys=1) is not None:
            return True
        log.error("readiness: the file storage bucket doesn't exist")
    except StorageError:
        log.exception("readiness: file storage check failed")
    return False


# ---------- reading ----------


def exists(path: Path) -> bool:
    path = Path(path)
    if not enabled():
        return path.exists()
    try:
        return path.name in _listing(path.parent) or path.exists()
    except StorageError:
        if path.exists():
            return True
        raise


def names(folder: Path, suffix: str) -> list[str]:
    """Names of the files in `folder` ending in `suffix`, sorted."""
    here = {f.name for f in Path(folder).glob(f"*{suffix}")}
    if enabled():
        here |= {n for n in _listing(Path(folder)) if n.endswith(suffix)}
    return sorted(here)


def local(path: Path, *, fresh: bool = False) -> Path:
    """`path`, after making sure the current file is there. The caller still checks that it exists.

    With `fresh`, ask the store about this file now rather than trust a recent listing.
    """
    path = Path(path)
    if not enabled():
        return path
    if not fresh:
        try:
            etag = _listing(path.parent).get(path.name)
        except StorageError:
            if not path.exists():
                raise
            log.warning("file storage is unreachable; reading the local copy of %s", path.name)
            return path
        if etag is None or _holds(path, etag):  # not in the store: from before it was turned on, or no file at all
            return path
    with _downloading[hash(_name(path)) % len(_downloading)]:
        head = _call("head_object", Key=_key(path))  # asked again: another thread may have just fetched it
        if head and not _holds(path, head["ETag"]):
            _download(path)
    return path


def _holds(path: Path, etag: str) -> bool:
    try:
        st = path.stat()
    except OSError:
        return False
    with _lock:
        return _tags.get(_name(path)) == (etag, st.st_mtime_ns, st.st_size)


def _download(path: Path) -> None:
    from botocore.exceptions import BotoCoreError
    from urllib3.exceptions import HTTPError

    got = _call("get_object", Key=_key(path))
    if got is None:  # deleted since it was listed
        _changed(path)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex}.part")
    try:
        try:
            with open(tmp, "wb") as f:
                shutil.copyfileobj(got["Body"], f, 1024 * 1024)
        except (BotoCoreError, HTTPError) as e:
            raise StorageError("The download from file storage was interrupted.") from e
        if tmp.stat().st_size != got["ContentLength"]:
            raise StorageError("The download from file storage was cut short.")
        written = (got.get("Metadata") or {}).get(WRITTEN_AT)
        if written:
            os.utime(tmp, ns=(int(written), int(written)))
        put_in_place(tmp, path, got["ETag"])
    finally:
        tmp.unlink(missing_ok=True)


# ---------- writing ----------


def upload(src: Path, path: Path) -> str:
    """Store the contents of `src` as `path`. Returns the ETag for `put_in_place`."""
    src = Path(src)
    with open(src, "rb") as f:
        put = _call("put_object", Key=_key(path), Body=f, Metadata={WRITTEN_AT: str(src.stat().st_mtime_ns)})
    if put is None:
        raise StorageError("The file storage bucket doesn't exist.")
    _changed(Path(path))
    return put["ETag"]


def put_in_place(tmp: Path, path: Path, etag: str) -> None:
    """Move `tmp`, which the store calls `etag`, to `path`. Together, so the ETag always describes the file there."""
    with _lock:
        os.replace(tmp, path)
        st = os.stat(path)
        _tags[_name(path)] = (etag, st.st_mtime_ns, st.st_size)


def save(path: Path) -> None:
    """Store a file that was just written at `path`. Nothing to do when the local file is the only copy."""
    if enabled():
        put_in_place(path, path, upload(path, path))


def copy(src: Path, dst: Path) -> bool:
    """Copy one stored file to another without downloading it. False when there is no `src` to copy."""
    src, dst = Path(src), Path(dst)
    s = get_settings()
    if _call("copy_object", Key=_key(dst), CopySource={"Bucket": s.s3_bucket, "Key": _key(src)}) is not None:
        _changed(dst)
        return True
    if src.exists():  # from before the store was turned on
        upload(src, dst)
        return True
    return False


# ---------- deleting ----------


def remove(path: Path) -> None:
    """Delete a file here and in the store. The caller has already dropped it from the database, so a store that
    can't be reached is logged for staff to finish by hand rather than raised."""
    path = Path(path)
    path.unlink(missing_ok=True)
    if not enabled():
        return
    with _lock:
        _tags.pop(_name(path), None)
    try:
        _call("delete_object", Key=_key(path))
    except StorageError:
        log.exception("couldn't delete %s from file storage", _key(path))
    _changed(path)


def remove_tree(folder: Path) -> None:
    """Delete a folder and everything under it, here and in the store."""
    global _changes
    folder = Path(folder)
    shutil.rmtree(folder, ignore_errors=True)
    if not enabled():
        return
    prefix = _key(folder) + "/"
    try:
        keys = [{"Key": o["Key"]} for o in _list(prefix)]
        for i in range(0, len(keys), 1000):
            done = _call("delete_objects", Delete={"Objects": keys[i:i + 1000], "Quiet": True})
            if done and done.get("Errors"):
                raise StorageError(f"{len(done['Errors'])} files weren't deleted")
    except StorageError:
        log.exception("couldn't delete everything under %s from file storage", prefix)
    root = _name(folder)
    inside = lambda p: p == root or p.startswith(root + os.sep)  # noqa: E731
    with _lock:
        _changes += 1
        for d in (_listings, _tags):
            for k in [k for k in d if inside(k)]:
                del d[k]


def reset() -> None:
    """Forget everything remembered about local files (tests)."""
    with _lock:
        _listings.clear()
        _tags.clear()
