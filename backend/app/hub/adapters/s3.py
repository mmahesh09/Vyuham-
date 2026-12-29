"""Amazon S3: list buckets and folders, look inside a CSV, JSON or Parquet file, and import one as a dataset.

Talks to AWS's own addresses only: the region is checked against AWS's naming, because it becomes part of the host name.
Another endpoint (MinIO, a local test server) works only where private addresses are already allowed. The keys are always
the ones someone entered; the server's own AWS credentials are never used.
"""

from __future__ import annotations

import re
from pathlib import PurePosixPath

from pydantic import Field

from app.config import get_settings
from app.hub.sdk import Button, Column, Fetched, Health, Link, Params, Plugin, PluginError, Row, Table, action

PAGE = 100
READABLE = (".csv", ".tsv", ".json", ".jsonl", ".ndjson", ".parquet", ".xlsx")
_REGION = re.compile(r"^[a-z]{2}(-[a-z]+){1,3}-\d$")
_BUCKET = re.compile(r"^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$")
_SAYS = {
    "InvalidAccessKeyId": "AWS doesn't know that access key.",
    "SignatureDoesNotMatch": "The secret key doesn't match the access key.",
    "InvalidClientTokenId": "AWS doesn't know that access key.",
    "ExpiredToken": "Those temporary credentials have expired.",
    "NoSuchBucket": "There is no bucket with that name.",
    "NoSuchKey": "That file is no longer there.",
    "404": "That file or bucket isn't there.",
    "PermanentRedirect": "That bucket is in a different region. Change the region in the settings.",
    "AuthorizationHeaderMalformed": "That bucket is in a different region. Change the region in the settings.",
    "301": "That bucket is in a different region. Change the region in the settings.",
}


class Folder(Params):
    bucket: str = Field(max_length=63)
    prefix: str = Field("", max_length=1024)
    token: str | None = Field(None, max_length=2048)


class File(Params):
    bucket: str = Field(max_length=63)
    key: str = Field(min_length=1, max_length=1024)


class S3(Plugin):
    home = "buckets"
    address_fields = ("endpoint", "access_key_id")

    def validate_configuration(self) -> None:
        c = self.ctx.config
        if not _REGION.match(c["region"]):
            raise PluginError("Enter a region such as us-east-1 or ap-south-1.")
        if c.get("bucket") and not _BUCKET.match(c["bucket"]):
            raise PluginError("That isn't a valid bucket name. Enter only the name, without s3://.")
        if c.get("endpoint") and not get_settings().connections_allow_private:
            raise PluginError("Another endpoint only works when you run Vyuham yourself. Leave it empty to use AWS.")

    def _client(self):
        import boto3
        from botocore.config import Config

        self.validate_configuration()
        c = self.ctx.config
        return boto3.session.Session().client(
            "s3", region_name=c["region"], endpoint_url=c.get("endpoint") or None,
            aws_access_key_id=c["access_key_id"], aws_secret_access_key=self.ctx.secrets["secret_access_key"],
            aws_session_token=self.ctx.secrets.get("session_token") or None,
            config=Config(connect_timeout=5, read_timeout=20, retries={"max_attempts": 2}, proxies={}, s3={"addressing_style": "path" if c.get("endpoint") else "virtual"}))

    def _run(self, fn):
        from botocore.exceptions import BotoCoreError, ClientError

        try:
            return fn(self._client())
        except ClientError as e:
            code = str(e.response.get("Error", {}).get("Code", ""))
            if code in ("AccessDenied", "403", "AllAccessDisabled"):
                raise PluginError("AWS signed us in, but this key isn't allowed to do that. Check its policy.") from None
            raise PluginError(_SAYS.get(code, "AWS refused that request.")) from None
        except (BotoCoreError, OSError):
            raise PluginError("We couldn't reach Amazon S3. Try again in a moment.") from None

    def _bucket(self, name: str) -> str:
        only = self.ctx.config.get("bucket")
        if not _BUCKET.match(name) or (only and name != only):
            raise PluginError("This plugin is set up for a different bucket.")
        return name

    def test_connection(self) -> Health:
        if only := self.ctx.config.get("bucket"):
            self._run(lambda s: s.list_objects_v2(Bucket=only, MaxKeys=1))
            return Health(ok=True, detail=f"Connected to the bucket {only}.", facts={"Bucket": only, "Region": self.ctx.config["region"]})
        n = len(self._run(lambda s: s.list_buckets()).get("Buckets", []))
        return Health(ok=True, detail=f"Connected. {n} bucket{'' if n == 1 else 's'} found.", facts={"Buckets": str(n), "Region": self.ctx.config["region"]})

    @action("Buckets", "metadata.read")
    def buckets(self) -> Table:
        only = self.ctx.config.get("bucket")
        found = [{"Name": only}] if only else self._run(lambda s: s.list_buckets()).get("Buckets", [])
        return Table(
            title="Buckets", empty="This key can't see any buckets.",
            columns=[Column(id="name", label="Bucket"), Column(id="created", label="Created")],
            rows=[Row(cells={"name": b["Name"], "created": b["CreationDate"].isoformat() if b.get("CreationDate") else None},
                      open=Link(action="files", params={"bucket": b["Name"]})) for b in found])

    @action("Files", "metadata.read")
    def files(self, p: Folder) -> Table:
        bucket = self._bucket(p.bucket)
        args = {"Bucket": bucket, "Prefix": p.prefix, "Delimiter": "/", "MaxKeys": PAGE}
        if p.token:
            args["ContinuationToken"] = p.token
        d = self._run(lambda s: s.list_objects_v2(**args))
        rows = [Row(cells={"name": x["Prefix"][len(p.prefix):], "size": None, "changed": None},
                    open=Link(action="files", params={"bucket": bucket, "prefix": x["Prefix"]})) for x in d.get("CommonPrefixes", [])]
        may_read = "data.read" in self.ctx.scopes
        for o in d.get("Contents", []):
            if o["Key"] == p.prefix:  # the folder's own marker
                continue
            ok = may_read and o["Key"].lower().endswith(READABLE) and o["Size"] <= get_settings().max_upload_bytes
            where = {"bucket": bucket, "key": o["Key"]}
            rows.append(Row(
                cells={"name": o["Key"][len(p.prefix):], "size": o["Size"], "changed": o["LastModified"].isoformat() if o.get("LastModified") else None},
                open=Link(action="preview", params=where) if ok else None, buttons=[Button(action="fetch", params=where, label="Import")] if ok else []))
        return Table(
            title=f"{bucket}/{p.prefix}", rows=rows, empty="This folder is empty.",
            columns=[Column(id="name", label="Name"), Column(id="size", label="Bytes", numeric=True), Column(id="changed", label="Changed")],
            next=Link(action="files", params={**p.model_dump(exclude_none=True), "token": d["NextContinuationToken"]}) if d.get("NextContinuationToken") else None,
            note=f"Files you can open: CSV, JSON, Excel and Parquet, up to {get_settings().max_upload_bytes // 1_048_576} MB.")

    def _read(self, p: File) -> bytes:
        bucket, limit = self._bucket(p.bucket), get_settings().max_upload_bytes
        if not p.key.lower().endswith(READABLE):
            raise PluginError("Vyuham can open CSV, JSON, Excel and Parquet files.")

        def get(s) -> bytes:
            o = s.get_object(Bucket=bucket, Key=p.key)
            if o["ContentLength"] > limit:
                raise PluginError(f"That file is larger than {limit // 1_048_576} MB, the most Vyuham imports at once.")
            return o["Body"].read(limit + 1)

        return self._run(get)

    @action("Look inside a file", "data.read")
    def preview(self, p: File) -> Table:
        from app.hub.adapters import frames

        name = PurePosixPath(p.key).name
        return frames.preview(name, frames.parse(self._read(p), name).frame)

    @action("Import a file", "data.read")
    def fetch(self, p: File) -> Fetched:
        name = PurePosixPath(p.key).name
        return Fetched(name=PurePosixPath(name).stem, filename=name, source=f"s3://{p.bucket}/{p.key}", raw=self._read(p))
