"""Google BigQuery through its REST API: datasets, tables and columns, and importing a table.

Rows are read with tabledata.list, which reads stored rows directly. It never starts a query job, so nothing here is billed
as a query. Views have no stored rows and can't be read this way.

A service account's key file names the address to get a token from. That value is ignored: a key file pasted by one
person must not make this server call an address of their choosing.
"""

from __future__ import annotations

import base64
import json
import re
import time
from datetime import UTC, datetime
from urllib.parse import quote, urlencode

from pydantic import Field

from app.config import get_settings
from app.hub.sdk import Button, Column, Fetched, Health, Link, Params, Plugin, PluginError, Row, Table, action
from app.ml import outbound

TOKEN_URL = "https://oauth2.googleapis.com/token"
API = "https://bigquery.googleapis.com/bigquery/v2"
SCOPE = "https://www.googleapis.com/auth/bigquery.readonly"
PAGE = 100
ROWS_AT_ONCE = 2_000
_PROJECT = re.compile(r"^([a-z][a-z0-9.-]{0,60}:)?[a-z][a-z0-9-]{4,28}[a-z0-9]$")
Name = Field(min_length=1, max_length=1024, pattern=r"^[^/\\?#\x00-\x1f]+$")


class Page(Params):
    token: str | None = Field(None, max_length=2048)


class DatasetRef(Params):
    dataset: str = Name
    token: str | None = Field(None, max_length=2048)


class TableRef(Params):
    dataset: str = Name
    table: str = Name


def _value(cell, field: dict):
    """One cell of BigQuery's JSON, as Python. Everything arrives as text, with times as seconds since 1970."""
    v = cell.get("v") if isinstance(cell, dict) else cell
    if v is None:
        return None
    if field.get("mode") == "REPEATED":
        return json.dumps([_value(x, {**field, "mode": "NULLABLE"}) for x in v], default=str, ensure_ascii=False)
    kind = field["type"].upper()
    if kind in ("RECORD", "STRUCT"):
        return json.dumps({f["name"]: _value(c, f) for f, c in zip(field["fields"], v["f"])}, default=str, ensure_ascii=False)
    if kind in ("INTEGER", "INT64"):
        return int(v)
    if kind in ("FLOAT", "FLOAT64", "NUMERIC", "BIGNUMERIC"):
        return float(v)
    if kind in ("BOOLEAN", "BOOL"):
        return str(v).lower() == "true"
    if kind == "TIMESTAMP":
        # Microseconds when asked for as integers; plain seconds from servers that ignore that.
        n = float(v)
        return datetime.fromtimestamp(n / 1e6 if abs(n) > 1e11 else n, UTC)
    return v


class BigQuery(Plugin):
    home = "datasets"
    address_fields = ()  # Google's own addresses, whatever the settings say

    def initialize(self) -> None:
        self.token = ""

    def validate_configuration(self) -> None:
        if not _PROJECT.match(self.ctx.config["project"]):
            raise PluginError("Enter the project's ID, such as my-company-data. It isn't the project's name or number.")
        try:
            key = json.loads(self.ctx.secrets["key"])
            assert isinstance(key, dict) and key["type"] == "service_account"
            self.email, self.private = str(key["client_email"]), str(key["private_key"])
        except (ValueError, KeyError, AssertionError):
            raise PluginError("Paste the whole JSON key file of a service account.") from None

    def _sign_in(self) -> None:
        from cryptography.exceptions import UnsupportedAlgorithm
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding, rsa

        self.validate_configuration()
        pack = lambda d: base64.urlsafe_b64encode(d if isinstance(d, bytes) else json.dumps(d).encode()).rstrip(b"=")  # noqa: E731
        now = int(time.time())
        head = pack({"alg": "RS256", "typ": "JWT"}) + b"." + pack({"iss": self.email, "scope": SCOPE, "aud": TOKEN_URL, "iat": now, "exp": now + 600})
        try:
            private = serialization.load_pem_private_key(self.private.encode(), None)
            assert isinstance(private, rsa.RSAPrivateKey)
        except (ValueError, TypeError, AssertionError, UnsupportedAlgorithm):
            raise PluginError("The private key in that file can't be read. Download a new key file.") from None
        signed = head + b"." + pack(private.sign(head, padding.PKCS1v15(), hashes.SHA256()))
        try:
            d = outbound.call(self._address(TOKEN_URL), TOKEN_URL, "", "POST", {"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": signed.decode()},
                              name="Google sign-in service", product="Google", form=True)
        except outbound.Answered:
            raise PluginError("Google didn't accept that key. It may have been deleted, or the service account disabled.") from None
        except outbound.OutboundError as e:
            raise PluginError(str(e)) from None
        self.token = str(d.get("access_token") or "")

    @staticmethod
    def _address(url: str) -> str | None:
        return outbound.check_url(url, "Google", "https://bigquery.googleapis.com")

    def _get(self, path: str, **query) -> dict:
        if not self.token:
            self._sign_in()
        url = f"{API}/projects/{quote(self.ctx.config['project'], safe='')}{path}"
        q = urlencode({k: v for k, v in query.items() if v is not None})
        try:
            return outbound.call(self._address(API), url + (f"?{q}" if q else ""), self.token, "GET", None, name="BigQuery service", product="BigQuery", timeout=30)
        except outbound.Answered as e:
            said = {
                401: "Google didn't accept that key.", 403: "This service account isn't allowed to read that. Give it BigQuery Data Viewer.",
                404: "BigQuery has nothing there. Check the project ID and that this service account can see it.", 429: "BigQuery is asking us to slow down. Try again in a minute.",
            }
            raise PluginError(said.get(e.status, "BigQuery refused that request.")) from None
        except outbound.OutboundError as e:
            raise PluginError(str(e)) from None

    def test_connection(self) -> Health:
        d = self._get("/datasets", maxResults=PAGE)
        n = len(d.get("datasets", []))
        more = " or more" if d.get("nextPageToken") else ""
        return Health(ok=True, detail=f"Connected. {n}{more} dataset{'' if n == 1 else 's'} found.", facts={"Project": self.ctx.config["project"], "Datasets": f"{n}{more}"})

    @action("Datasets", "metadata.read")
    def datasets(self, p: Page) -> Table:
        d = self._get("/datasets", maxResults=PAGE, pageToken=p.token)
        return Table(
            title=self.ctx.config["project"], empty="This service account can't see any datasets.",
            columns=[Column(id="name", label="Dataset"), Column(id="location", label="Location")],
            rows=[Row(cells={"name": x["datasetReference"]["datasetId"], "location": x.get("location")},
                      open=Link(action="tables", params={"dataset": x["datasetReference"]["datasetId"]})) for x in d.get("datasets", [])],
            next=Link(action="datasets", params={"token": d["nextPageToken"]}) if d.get("nextPageToken") else None)

    @action("Tables", "metadata.read")
    def tables(self, p: DatasetRef) -> Table:
        d = self._get(f"/datasets/{quote(p.dataset, safe='')}/tables", maxResults=PAGE, pageToken=p.token)
        may_read = "data.read" in self.ctx.scopes
        rows = []
        for t in d.get("tables", []):
            where = {"dataset": p.dataset, "table": t["tableReference"]["tableId"]}
            stored = t.get("type") == "TABLE"
            rows.append(Row(
                cells={"name": where["table"], "kind": {"TABLE": "Table", "VIEW": "View"}.get(t.get("type"), str(t.get("type", "")).replace("_", " ").capitalize())},
                open=Link(action="columns", params=where), buttons=[Button(action="fetch", params=where, label="Import")] if may_read and stored else []))
        return Table(
            title=p.dataset, rows=rows, empty="This dataset has no tables.", columns=[Column(id="name", label="Table"), Column(id="kind", label="Kind")],
            next=Link(action="tables", params={"dataset": p.dataset, "token": d["nextPageToken"]}) if d.get("nextPageToken") else None,
            note="Only tables can be imported. A view has no stored rows, so reading one would start a billed query.")

    def _table(self, p: TableRef) -> dict:
        return self._get(f"/datasets/{quote(p.dataset, safe='')}/tables/{quote(p.table, safe='')}")

    @action("Columns of a table", "metadata.read")
    def columns(self, p: TableRef) -> Table:
        t = self._table(p)
        stored = t.get("type") == "TABLE" and "data.read" in self.ctx.scopes
        return Table(
            title=f"{p.dataset}.{p.table}", empty="This table has no columns.",
            columns=[Column(id="name", label="Column"), Column(id="type", label="Type"), Column(id="mode", label="Can be empty"), Column(id="about", label="Description")],
            rows=[Row(cells={"name": f["name"], "type": f["type"], "mode": {"REQUIRED": "No", "REPEATED": "List"}.get(f.get("mode"), "Yes"), "about": f.get("description")})
                  for f in (t.get("schema") or {}).get("fields", [])],
            next=Link(action="preview", params=p.model_dump()) if stored else None,
            note=f"{int(t['numRows']):,} rows." if t.get("numRows") else None)

    def _rows(self, p: TableRef, limit: int):
        """(frame, truncated), reading page by page so memory stays small."""
        import pandas as pd

        t = self._table(p)
        if t.get("type") != "TABLE":
            raise PluginError("Only stored tables can be read. A view would start a billed query.")
        fields = (t.get("schema") or {}).get("fields", [])
        rows: list[list] = []
        token, ask, size, most = None, min(ROWS_AT_ONCE, limit), 0, get_settings().max_upload_bytes * 4
        path = f"/datasets/{quote(p.dataset, safe='')}/tables/{quote(p.table, safe='')}/data"
        while len(rows) < limit:
            try:
                d = self._get(path, maxResults=min(ask, limit - len(rows)), pageToken=token, **{"formatOptions.useInt64Timestamp": "true"})
            except PluginError as e:
                if "not like BigQuery" in str(e) and ask > 1:  # wide rows: the page was cut off, so ask for fewer
                    ask = max(1, ask // 4)
                    continue
                raise
            for r in d.get("rows", []):
                rows.append([_value(c, f) for c, f in zip(r["f"], fields)])
                size += sum(len(str(c.get("v") or "")) for c in r["f"])
            token = d.get("pageToken")
            if not token:
                break
            if size > most:
                raise PluginError("That table is too large to import. Make a smaller table from it in BigQuery first.")
        return pd.DataFrame(rows, columns=[f["name"] for f in fields]), bool(token)

    @action("Look inside a table", "data.read")
    def preview(self, p: TableRef) -> Table:
        from app.hub.adapters import frames

        frame, _ = self._rows(p, frames.PREVIEW_ROWS)
        return frames.preview(f"{p.dataset}.{p.table}", frame, note=f"The first {len(frame)} rows. Read directly, so no query was started.")

    @action("Import a table", "data.read")
    def fetch(self, p: TableRef) -> Fetched:
        frame, cut = self._rows(p, get_settings().max_upload_rows)
        return Fetched(name=p.table, filename=f"{p.dataset}.{p.table}"[:255], source=f"bigquery://{self.ctx.config['project']}/{p.dataset}/{p.table}", frame=frame, truncated=cut)
