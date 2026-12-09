"""One interface for every place data comes from: a customer's database or an uploaded file.

    with open_source(...) as src:      # connect() ... close()
        src.test_connection()
        src.discover_schemas()
        src.discover_tables(schema)
        src.get_schema(table)          # columns: name, type, nullable, primary_key
        src.preview_data(table, 50)
        for batch in src.extract_data(table=..., columns=..., cursor=..., after=...):
            ...

`DatabaseSource` holds one read-only session for its whole life (one connection for a schema browser
request, however many calls it makes), borrowed from the connection's interactive pool, and turns every
driver error into a ConnectorError. Extraction opens its own session with the longer sync deadline, so a
long read never holds the interactive one. `FileSource` reads an uploaded CSV, Excel, JSON or Parquet
file (or a zipped partitioned Parquet dataset) with the options the person chose at upload.

Callers above this layer (routers, the sync engine, pipeline source steps) should depend on DataSource,
not on a database driver or a file format.
"""

from __future__ import annotations

import time
from abc import ABC, abstractmethod
from collections.abc import Iterator
from pathlib import Path

import pandas as pd
from sqlalchemy import inspect
from sqlalchemy.exc import SQLAlchemyError

from app.connectors.base import ConnectorError, ConnSpec, QueryProblem, interactive_session
from app.connectors.extract import CHUNK, stream
from app.connectors.introspect import MAX_TABLES, TableInfo, columns_on, preview_on, tables_on

PREVIEW_ROWS = 50
MAX_PREVIEW_ROWS = 500
FILE_TABLE = "data"  # an uploaded file is one table


class DataSource(ABC):
    """The contract every source follows. Use it as a context manager so close() always runs."""

    kind: str

    def __enter__(self) -> DataSource:
        self.connect()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close(exc)

    @abstractmethod
    def connect(self) -> None:
        """Open the source; raises ConnectorError when it can't be reached or read."""

    @abstractmethod
    def test_connection(self) -> dict:
        """{"ok", "message", "latency_ms", "schemas", "tables", "views"}: what a person sees after "Test"."""

    @abstractmethod
    def discover_schemas(self) -> list[str]:
        """Schema names ("" for a source without schemas)."""

    @abstractmethod
    def discover_tables(self, schema: str | None = None) -> list[TableInfo]:
        """Tables and views, optionally in one schema, with row estimates where the source has them."""

    @abstractmethod
    def get_schema(self, table: str) -> list[dict]:
        """Columns of `table` (its key, "schema.name" or "name"): name, type, nullable, primary_key."""

    @abstractmethod
    def preview_data(self, table: str, limit: int = PREVIEW_ROWS) -> pd.DataFrame:
        """The first `limit` rows, values as the source gives them."""

    @abstractmethod
    def extract_data(
        self, table: str | None = None, *, query: str | None = None, columns: list[str] | None = None,
        cursor: str | None = None, after=None, batch: int = CHUNK,
    ) -> Iterator[pd.DataFrame]:
        """Rows in batches. With `cursor` and `after`, only rows past `after` in cursor order (incremental)."""

    @abstractmethod
    def close(self, error: BaseException | None = None) -> None:
        """Release the source. Safe to call more than once."""


def _limit(limit: int) -> int:
    return max(1, min(int(limit), MAX_PREVIEW_ROWS))


class DatabaseSource(DataSource):
    """A customer's database through its connector (app/connectors/registry.py)."""

    def __init__(self, spec: ConnSpec) -> None:
        self.spec = spec
        self.kind = spec.kind
        self._ctx = None
        self._conn = None
        self._tables: list[TableInfo] | None = None
        self.connect_ms: int | None = None

    def connect(self) -> None:
        if self._conn is not None:
            return
        started = time.monotonic()
        ctx = interactive_session(self.spec)
        self._conn = ctx.__enter__()  # raises ConnectorError (translated) when it can't connect
        self._ctx = ctx
        self.connect_ms = int((time.monotonic() - started) * 1000)

    def close(self, error: BaseException | None = None) -> None:
        ctx, self._ctx, self._conn = self._ctx, None, None
        if ctx is not None:
            # Passing the error lets the session translate driver errors and throw away a broken connection.
            ctx.__exit__(type(error) if error else None, error, error.__traceback__ if error else None)

    def _run(self, fn):
        """Run fn(conn) on the open session; driver errors come back as ConnectorError / QueryProblem."""
        if self._conn is None:
            self.connect()
        try:
            return fn(self._conn)
        except ConnectorError:
            raise
        except (SQLAlchemyError, OSError) as e:
            self.close(e)  # re-raises the session's translation of `e`
            raise QueryProblem("The database returned an error.") from e  # not reached: close raised

    def _all_tables(self) -> list[TableInfo]:
        if self._tables is None:
            self._tables = self._run(lambda conn: tables_on(conn, self.spec, limit=None))
        return self._tables

    def test_connection(self) -> dict:
        tables = self._all_tables()
        version = getattr(self._conn.dialect, "server_version_info", None) if self._conn is not None else None
        schemas = sorted({t.schema or "" for t in tables})
        n_tables = sum(t.kind == "table" for t in tables)
        n_views = len(tables) - n_tables
        return {
            "ok": True,
            "message": f"Connected. {n_tables} tables and {n_views} views found.",
            "latency_ms": self.connect_ms,
            "server_version": ".".join(str(v) for v in version) if version else None,
            "schemas": len(schemas),
            "tables": n_tables,
            "views": n_views,
        }

    def discover_schemas(self) -> list[str]:
        connector = self.spec.connector
        names = self._run(lambda conn: connector.list_schemas(inspect(conn)))
        return sorted("" if n is None else n for n in names)

    def discover_tables(self, schema: str | None = None) -> list[TableInfo]:
        tables = self._all_tables()
        if schema is not None:
            tables = [t for t in tables if (t.schema or "") == schema]
        return tables[:MAX_TABLES] if schema is None else tables

    def get_schema(self, table: str) -> list[dict]:
        return self._run(lambda conn: columns_on(conn, self.spec, table))

    def preview_data(self, table: str, limit: int = PREVIEW_ROWS) -> pd.DataFrame:
        return self._run(lambda conn: preview_on(conn, self.spec, table, _limit(limit)))

    def extract_data(self, table=None, *, query=None, columns=None, cursor=None, after=None, batch=CHUNK):
        return stream(self.spec, table=table, query=query, columns=columns, cursor=cursor, after=after, batch=batch)


class FileSource(DataSource):
    """An uploaded file, read with the options chosen at upload (app/ingest.py UploadOptions).

    A file is one table, called "data". Types are the ones the upload would save: the same column
    rules, the same mapping, so a pipeline reading the file sees what the dataset preview showed.
    """

    def __init__(self, path: Path, filename: str, options=None, sheet: str | None = None, max_rows: int = 1_000_000) -> None:
        self.path = path
        self.filename = filename
        self.options = options
        self.sheet = sheet
        self.max_rows = max_rows
        self.kind = Path(filename).suffix.lower().lstrip(".") or "file"
        self._result = None

    def connect(self) -> None:
        if self._result is not None:
            return
        from app.ingest import IngestError, ingest

        try:
            raw = self.path.read_bytes()
        except OSError as e:
            raise ConnectorError("The uploaded file is no longer stored. Upload it again.") from e
        try:
            self._result = ingest(raw, self.filename, sheet=self.sheet, max_rows=self.max_rows, options=self.options)
        except IngestError as e:
            raise ConnectorError(str(e)) from e

    def close(self, error: BaseException | None = None) -> None:
        self._result = None

    @property
    def result(self):
        if self._result is None:
            self.connect()
        return self._result

    def _check_table(self, table: str) -> None:
        if table != FILE_TABLE:
            raise QueryProblem(f"A file has one table, “{FILE_TABLE}”.")

    def test_connection(self) -> dict:
        r = self.result
        return {
            "ok": True, "message": f"Read {len(r.frame):,} rows and {len(r.columns)} columns.",
            "latency_ms": 0, "server_version": None, "schemas": 1, "tables": 1, "views": 0,
        }

    def discover_schemas(self) -> list[str]:
        return [""]

    def discover_tables(self, schema: str | None = None) -> list[TableInfo]:
        if schema not in (None, ""):
            return []
        return [TableInfo(None, FILE_TABLE, "table", len(self.result.frame))]

    def get_schema(self, table: str) -> list[dict]:
        self._check_table(table)
        frame = self.result.frame
        return [
            {"name": c.name, "type": c.type, "nullable": bool(frame[c.name].isna().any()), "primary_key": False}
            for c in self.result.columns
        ]

    def preview_data(self, table: str, limit: int = PREVIEW_ROWS) -> pd.DataFrame:
        self._check_table(table)
        return self.result.frame.head(_limit(limit))

    def extract_data(self, table=None, *, query=None, columns=None, cursor=None, after=None, batch=CHUNK):
        if query is not None:
            raise QueryProblem("Files are read whole; write SQL in a pipeline step instead.")
        self._check_table(table or FILE_TABLE)
        frame = self.result.frame
        if columns:
            missing = [c for c in columns if c not in frame.columns]
            if missing:
                raise QueryProblem(f"There's no column called “{missing[0]}” in this file.")
            frame = frame[columns]
        if cursor is not None:
            if cursor not in frame.columns:
                raise QueryProblem(f"There's no column called “{cursor}” in this file.")
            if after is not None:
                frame = frame[frame[cursor] > after]
            frame = frame.sort_values(cursor, kind="stable")
        for start in range(0, len(frame), max(1, batch)):
            yield frame.iloc[start : start + batch].reset_index(drop=True)
