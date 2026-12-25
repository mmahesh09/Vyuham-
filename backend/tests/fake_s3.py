"""An in-memory S3 bucket with the few calls app/files.py makes, and a disk that forgets."""

from __future__ import annotations

import hashlib
import io
import shutil
from pathlib import Path

from botocore.exceptions import ClientError, EndpointConnectionError


class FakeS3:
    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, dict]] = {}
        self.calls: list[str] = []
        self.down = False
        self.fail: set[str] = set()  # operations that fail
        self.page = 1000

    def _op(self, name: str) -> None:
        self.calls.append(name)
        if self.down or name in self.fail:
            raise EndpointConnectionError(endpoint_url="http://fake")

    def _etag(self, key: str) -> str:
        return '"' + hashlib.md5(self.objects[key][0]).hexdigest() + '"'  # noqa: S324 - what S3 uses

    def _need(self, op: str, key: str, code: str) -> tuple[bytes, dict]:
        if key not in self.objects:
            raise ClientError({"Error": {"Code": code}}, op)
        return self.objects[key]

    def put_object(self, Bucket, Key, Body, Metadata=None):
        self._op("put_object")
        self.objects[Key] = (Body.read(), dict(Metadata or {}))
        return {"ETag": self._etag(Key)}

    def get_object(self, Bucket, Key):
        self._op("get_object")
        data, meta = self._need("GetObject", Key, "NoSuchKey")
        return {"Body": io.BytesIO(data), "ContentLength": len(data), "Metadata": meta, "ETag": self._etag(Key)}

    def head_object(self, Bucket, Key):
        self._op("head_object")
        self._need("HeadObject", Key, "404")
        return {"ETag": self._etag(Key)}

    def copy_object(self, Bucket, Key, CopySource):
        self._op("copy_object")
        self.objects[Key] = self._need("CopyObject", CopySource["Key"], "NoSuchKey")
        return {}

    def delete_object(self, Bucket, Key):
        self._op("delete_object")
        self.objects.pop(Key, None)
        return {}

    def delete_objects(self, Bucket, Delete):
        self._op("delete_objects")
        for o in Delete["Objects"]:
            self.objects.pop(o["Key"], None)
        return {}

    def list_objects_v2(self, Bucket, Prefix, Delimiter="", ContinuationToken=None, MaxKeys=1000):
        self._op("list_objects_v2")
        keys = sorted(k for k in self.objects if k.startswith(Prefix) and not (Delimiter and Delimiter in k[len(Prefix):]))
        start = int(ContinuationToken or 0)
        part = keys[start:start + self.page]
        more = start + self.page < len(keys)
        return {"Contents": [{"Key": k, "ETag": self._etag(k)} for k in part], "IsTruncated": more,
                **({"NextContinuationToken": str(start + self.page)} if more else {})}


def use_fake_s3(monkeypatch) -> FakeS3:
    from app import files
    from app.config import get_settings

    s3 = FakeS3()
    monkeypatch.setattr(get_settings(), "dataset_storage", "s3")
    monkeypatch.setattr(get_settings(), "s3_bucket", "test")
    files.reset()
    monkeypatch.setattr(files, "_client", lambda *a: s3)
    return s3


OWN_STORAGE = ("reports", "support")  # these have their own setting, REPORT_STORAGE


def wipe(data: Path) -> None:
    """What a restart does to a server with no persistent disk."""
    for ws in data.iterdir() if data.exists() else ():
        if ws.name not in OWN_STORAGE:
            shutil.rmtree(ws, ignore_errors=True)


def forgetful_disk(monkeypatch, data: Path, s3: FakeS3) -> None:
    """Every request starts on a disk with no data files. Pipeline step results stay: they are a cache the app rebuilds,
    and some tests are about reusing them (test_files.py covers losing them). Afterwards the stored files are put back, only so a test's own checks,
    which read the disk directly, see what the app stored."""
    from fastapi.testclient import TestClient

    real = TestClient.request

    def request(self, *a, **k):
        for f in [f for f in data.rglob("*") if f.is_file()] if data.exists() else ():
            if f.relative_to(data).parts[0] not in OWN_STORAGE and "_pipeline_runs" not in f.parts:
                f.unlink(missing_ok=True)
        try:
            return real(self, *a, **k)
        finally:
            for key, (body, _) in s3.objects.items():
                f = data / key.removeprefix("data/")
                f.parent.mkdir(parents=True, exist_ok=True)
                f.write_bytes(body)

    monkeypatch.setattr(TestClient, "request", request)
