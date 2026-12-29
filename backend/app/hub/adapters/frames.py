"""Turning fetched data into rows on a screen or a dataset, the same way uploads are read (app/ingest.py)."""

from __future__ import annotations

from app.hub.sdk import Column, PluginError, Row, Table

PREVIEW_ROWS = 50


def parse(raw: bytes, filename: str):
    from app.config import get_settings
    from app.ingest import IngestError, ingest

    try:
        return ingest(raw, filename, max_rows=get_settings().max_upload_rows)
    except IngestError as e:
        raise PluginError(str(e)) from None


def preview(title: str, frame, note: str | None = None) -> Table:
    from app.query import to_json
    from app.routers.datasets import _plain

    head = frame.head(PREVIEW_ROWS)
    ids = [f"c{i}" for i in range(len(head.columns))]  # a file may call two columns the same
    return Table(
        title=title, empty="This has no rows.",
        columns=[Column(id=i, label=str(c), numeric=head[c].dtype.kind in "iuf") for i, c in zip(ids, head.columns)],
        rows=[Row(cells={i: to_json(_plain(v)) for i, v in zip(ids, r)}) for r in head.itertuples(index=False, name=None)],
        note=note or f"The first {len(head)} of {len(frame):,} rows.")
