"""What a pipeline write saves, for tables that already have rows (app/pipelines.py `_write_target`)."""

from __future__ import annotations

from decimal import Decimal

import pandas as pd
import pyarrow.parquet as pq
import pytest

from app.ingest import IngestError, profile_frame, typed_table, write_parquet
from tests.test_pipelines_pro import dataset_named, edge, make, node, run, table
from tests.test_query import sign_in, upload


def write(client, name, source, **destination):
    graph = {"nodes": [node("s", "Read", {"type": "source", "name": "src", "dataset_id": source}, "integration"),
                       node("w", "Write", {"type": "destination", "target_name": "Out", **destination}, "delivery")], "edges": [edge("s", "w")]}
    return run(client, make(client, graph, name=name)["id"])


@pytest.mark.parametrize("how", [{"mode": "append"}, {"mode": "merge", "keys": ["id"]}, {"mode": "incremental", "watermark": "id"}])
def test_empty_cells_stay_empty(client, engine, how):
    """Empty text in rows the table already had used to be saved as the text "<NA>" and counted as filled."""
    ws = sign_in(client, engine)
    write(client, "First", upload(client, b"id,city\n1,Pune\n2,\n3,Delhi\n", "a.csv")["id"], mode="replace")
    out = dataset_named(client, "Out")["id"]
    assert write(client, "More", upload(client, b"id,city\n4,\n5,Agra\n", "b.csv")["id"], dataset_id=out, **how)["status"] == "success"
    saved = table(ws, out)
    assert saved["city"].isna().tolist() == [False, True, False, True, False]
    city = next(c for c in dataset_named(client, "Out")["columns"] if c["name"] == "city")
    assert city["empty_ratio"] == 0.4 and "<NA>" not in city["examples"]


def test_a_merge_without_a_usable_key_says_so(client, engine):
    sign_in(client, engine)
    source = upload(client, b"id,city\n1,Pune\n", "a.csv")["id"]
    r = write(client, "Merge", source, mode="merge", keys=["ghost"])
    assert r["status"] == "failed" and "no key column ghost" in r["error"]
    assert [d["name"] for d in client.get("/datasets").json()] == ["a"]  # no empty "Out" is left behind


def test_one_column_at_a_time_saves_the_same_file(tmp_path):
    frame = pd.DataFrame({
        "code": ["7"] * 600 + ["007"], "amount": [Decimal("1.10"), None, Decimal("3")] * 200 + [None], "state": (["Paid", "PAID", None] * 201)[:601],
        "day": pd.date_range("2026-01-01", periods=601, freq="h"), "price": ["1,200", "n/a", "$5"] * 200 + [""], " ": range(601)})
    whole = profile_frame(frame)
    write_parquet(whole.frame, tmp_path / "whole.parquet")
    asked = []
    typed, profiles = typed_table(list(frame.columns), lambda c: asked.append(c) or frame[c], len(frame), 1000)
    write_parquet(typed, tmp_path / "columns.parquet")
    assert (tmp_path / "whole.parquet").read_bytes() == (tmp_path / "columns.parquet").read_bytes()
    assert profiles == whole.columns and asked == list(frame.columns)
    assert pq.read_schema(tmp_path / "columns.parquet").names[-1] == "Column 6"  # a blank name gets one
    assert profiles[0].type != "number"  # the last value is a code, so the zeros are kept
    with pytest.raises(IngestError, match="more than 10 rows"):
        typed_table(["code"], lambda c: pytest.fail("read before the size was checked"), 601, 10)
