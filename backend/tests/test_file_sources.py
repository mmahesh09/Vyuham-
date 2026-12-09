"""CSV and Parquet file sources (app/connectors/files.py) and how uploads use them (app/ingest.py)."""

import io
import zipfile

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from app.connectors.files import (
    ColumnMapping,
    CsvOptions,
    FileSourceError,
    detect_encoding,
    detect_header,
    extract_partitioned,
    parquet_metadata,
    read_csv_grid,
    safe_member_path,
)
from app.ingest import IngestError, UploadOptions, ingest


def _parquet(table: pa.Table, **kw) -> bytes:
    buf = io.BytesIO()
    pq.write_table(table, buf, **kw)
    return buf.getvalue()


# ---------- CSV: encoding, delimiter, header ----------


@pytest.mark.parametrize(
    "raw,expected",
    [
        (b"a,b\n1,2\n", "utf-8"),
        (b"\xef\xbb\xbfa,b\n1,2\n", "utf-8-sig"),
        ("city\nMünchen\nSão Paulo\n".encode("cp1252"), "cp1252"),
        ("name\nZoë\n".encode("utf-16"), "utf-16"),
    ],
)
def test_detects_encoding(raw, expected):
    assert detect_encoding(raw) == expected


def test_multibyte_encoding_is_detected():
    text = "名前,都市\n" + "\n".join(f"山田太郎{i},東京都渋谷区" for i in range(40)) + "\n"
    enc = detect_encoding(text.encode("shift_jis"))
    assert enc == "shift_jis"
    grid = read_csv_grid(text.encode("shift_jis"))
    assert grid.headers == ["名前", "都市"]


@pytest.mark.parametrize("delimiter", [",", ";", "\t", "|"])
def test_detects_delimiter(delimiter):
    raw = delimiter.join(["id", "name", "amount"]) + "\n" + delimiter.join(["1", "Ann", "9.5"]) + "\n"
    grid = read_csv_grid(raw.encode())
    assert grid.delimiter == delimiter
    assert grid.headers == ["id", "name", "amount"]
    assert grid.rows == [["1", "Ann", "9.5"]]


def test_single_column_file():
    grid = read_csv_grid(b"email\na@x.com\nb@y.com\n")
    assert grid.headers == ["email"] and len(grid.rows) == 2


@pytest.mark.parametrize(
    "rows,expected",
    [
        ([["id", "amount"], ["1", "10"], ["2", "20"]], True),  # text over numbers
        ([["1", "10"], ["2", "20"], ["3", "30"]], False),  # numbers all the way down
        ([["2026-01-01", "5"], ["2026-01-02", "6"]], False),  # dates all the way down
        ([["name", "", "name"], ["A", "1", "x"]], True),  # messy but still a header
        ([["paid", "eu"], ["unpaid", "us"], ["paid", "eu"]], False),  # first row repeats below: data
        ([["status", "region"], ["paid", "eu"], ["unpaid", "us"]], True),
        ([["only"]], True),
    ],
)
def test_header_detection(rows, expected):
    assert detect_header(rows) is expected


def test_headerless_file_gets_column_names():
    r = ingest(b"1,10\n2,20\n3,30\n", "n.csv")
    assert [c.name for c in r.columns] == ["Column 1", "Column 2"]
    assert len(r.frame) == 3
    assert r.report["header"] is False


def test_header_can_be_overridden():
    r = ingest(b"1,10\n2,20\n", "n.csv", options=UploadOptions(csv=CsvOptions(header=True)))
    assert [c.name for c in r.columns] == ["1", "10"]
    assert len(r.frame) == 1


def test_wrong_encoding_choice_is_a_clear_error():
    with pytest.raises(IngestError, match="isn't valid utf-8"):
        ingest("a\nMünchen\n".encode("cp1252"), "x.csv", options=UploadOptions(csv=CsvOptions(encoding="utf-8")))


def test_unknown_encoding_and_delimiter_are_refused():
    with pytest.raises(FileSourceError, match="encodings"):
        read_csv_grid(b"a\n1\n", CsvOptions(encoding="rot13"))
    with pytest.raises(FileSourceError, match="delimiter"):
        CsvOptions(delimiter=":")


# ---------- CSV: malformed rows and nulls ----------


def test_malformed_rows_are_set_aside_and_reported():
    body = "\n".join(f"{i},{i * 10}" for i in range(1, 40))
    raw = f"id,amount\n{body}\n40,400,oops\n41,410\n".encode()
    r = ingest(raw, "m.csv")
    assert len(r.frame) == 40
    assert r.report["bad_row_count"] == 1
    bad = r.report["bad_rows"][0]
    assert bad["line"] == 41 and bad["cells"] == ["40", "400", "oops"]


def test_trailing_delimiters_are_not_malformed():
    r = ingest(b"a,b\n1,2,\n3,4,,\n", "t.csv")
    assert len(r.frame) == 2 and r.report["bad_row_count"] == 0


def test_short_rows_are_padded_with_empty_cells():
    r = ingest(b"a,b,c\n1,2\n3,4,5\n", "s.csv")
    assert pd.isna(r.frame["c"].iloc[0])


def test_too_many_bad_rows_fail_the_file():
    with pytest.raises(IngestError, match="more cells than the header"):
        ingest(b"a,b\n1,2,3\n4,5,6\n7,8\n", "b.csv")


def test_quoted_delimiters_and_newlines_stay_in_one_cell():
    r = ingest(b'name,note\n"Smith, J","line one\nline two"\nAnn,ok\n', "q.csv")
    assert r.frame["name"].tolist()[0] == "Smith, J"
    assert "line two" in r.frame["note"].tolist()[0]


def test_null_placeholders_in_number_columns_become_empty():
    r = ingest(b"id,amount\n1,10\n2,NULL\n3,n/a\n4,40\n", "p.csv")
    assert r.columns[1].type == "number"
    assert r.frame["amount"].isna().sum() == 2


def test_nul_bytes_are_refused():
    with pytest.raises(IngestError):
        ingest(b"a,b\n1,\x002\n", "z.csv")


# ---------- CSV: column mapping ----------


def test_mapping_renames_skips_and_types():
    raw = b"Order ID,Amt,Secret,When\n001,10.5,x,03/04/2026\n002,abc,y,04/04/2026\n"
    mapping = (
        ColumnMapping("Order ID", name="order_id", type="text"),
        ColumnMapping("Amt", name="amount", type="number"),
        ColumnMapping("Secret", skip=True),
    )
    r = ingest(raw, "o.csv", options=UploadOptions(mapping=mapping))
    assert list(r.frame.columns) == ["order_id", "amount", "When"]
    assert r.frame["order_id"].tolist() == ["001", "002"]  # leading zeros kept: typed as text
    assert r.frame["amount"].iloc[0] == 10.5 and pd.isna(r.frame["amount"].iloc[1])
    amount = next(c for c in r.columns if c.name == "amount")
    assert any("couldn't be read" in n for n in amount.notes)
    assert r.report["mapping"][0] == {"source": "Order ID", "name": "order_id", "type": "text", "skip": False}


@pytest.mark.parametrize(
    "mapping,msg",
    [
        ((ColumnMapping("nope"),), "no column called"),
        ((ColumnMapping("a", name="b"),), "both be called"),
        ((ColumnMapping("a", skip=True), ColumnMapping("b", skip=True)), "at least one"),
        ((ColumnMapping("a", type="money"),), "type of"),
        ((ColumnMapping("a", name=" "),), "name of 1"),
    ],
)
def test_bad_mappings_are_refused(mapping, msg):
    with pytest.raises(IngestError, match=msg):
        ingest(b"a,b\n1,2\n", "x.csv", options=UploadOptions(mapping=mapping))


# ---------- Parquet ----------


def _orders_table() -> pa.Table:
    return pa.table({
        "id": pa.array([1, 2, 3, 4], pa.int64()),
        "code": pa.array(["007", "010", None, "011"], pa.string()),
        "amount": pa.array([10.5, 20.0, None, 7.25], pa.float64()),
        "placed_at": pa.array(pd.to_datetime(["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"]), pa.timestamp("us")),
    })


def test_parquet_metadata_reads_schema_and_statistics():
    raw = _parquet(_orders_table(), row_group_size=2)
    meta = parquet_metadata(raw)
    assert meta["rows"] == 4 and meta["row_groups"] == 2
    cols = {c["name"]: c for c in meta["columns"]}
    assert cols["id"]["type"] == "int64" and cols["id"]["min"] == 1 and cols["id"]["max"] == 4
    assert cols["amount"]["null_count"] == 1
    assert cols["code"]["min"] == "007" and cols["code"]["max"] == "011"


def test_parquet_without_statistics_reports_none_not_guesses():
    raw = _parquet(_orders_table(), write_statistics=False)
    cols = {c["name"]: c for c in parquet_metadata(raw)["columns"]}
    assert cols["id"]["min"] is None and cols["id"]["null_count"] is None


def test_parquet_keeps_its_types():
    r = ingest(_parquet(_orders_table()), "o.parquet")
    types = {c.name: c.type for c in r.columns}
    assert types["id"] == "number" and types["placed_at"] == "date"
    assert types["code"] in ("text", "category")  # a string column stays text, even when it looks numeric
    assert r.frame["code"].tolist()[:2] == ["007", "010"]
    assert r.report["format"] == "parquet"


def test_parquet_column_selection():
    r = ingest(_parquet(_orders_table()), "o.parquet", options=UploadOptions(columns=("amount", "id")))
    assert list(r.frame.columns) == ["amount", "id"]
    with pytest.raises(IngestError, match="no column called"):
        ingest(_parquet(_orders_table()), "o.parquet", options=UploadOptions(columns=("nope",)))


def test_file_that_only_claims_to_be_parquet_is_refused():
    with pytest.raises(IngestError, match="isn't a Parquet file"):
        ingest(b"id,amount\n1,2\n", "fake.parquet")


def _zip(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


def test_partitioned_parquet_dataset():
    eu = _parquet(pa.table({"id": [1, 2], "amount": [5.0, 6.0]}))
    us = _parquet(pa.table({"id": [3], "amount": [7.0]}))
    raw = _zip({
        "orders/region=eu/part-0.parquet": eu,
        "orders/region=us/part-0.parquet": us,
        "orders/_SUCCESS": b"",
        "__MACOSX/orders/._x": b"junk",
    })
    r = ingest(raw, "orders.zip")
    assert len(r.frame) == 3
    assert sorted(r.frame["region"].astype(str).unique()) == ["eu", "us"]
    assert r.report["partitioned"] is True and r.report["partition_columns"] == ["region"]
    assert r.report["files"] == 2


@pytest.mark.parametrize(
    "name",
    ["../evil.parquet", "/etc/evil.parquet", "C:/evil.parquet", "a\\..\\evil.parquet", "x/../../evil.parquet", "a/./b.parquet"],
)
def test_zip_path_traversal_is_refused(name, tmp_path):
    with pytest.raises(FileSourceError, match="isn't allowed"):
        safe_member_path(name)
    raw = _zip({name: _parquet(pa.table({"a": [1]}))})
    with pytest.raises(FileSourceError):
        extract_partitioned(raw, tmp_path, 10 * 1024 * 1024)
    assert not any(p.is_file() for p in tmp_path.parent.glob("evil.parquet"))


def test_zip_with_non_parquet_or_non_partition_folders_is_refused(tmp_path):
    with pytest.raises(FileSourceError, match="isn't a .parquet"):
        extract_partitioned(_zip({"region=eu/run.sh": b"echo hi"}), tmp_path, 1024 * 1024)
    with pytest.raises(FileSourceError, match="isn't a partition"):
        extract_partitioned(_zip({"data/nested/x.parquet": _parquet(pa.table({"a": [1]}))}), tmp_path, 1024 * 1024)


def test_zip_with_fake_parquet_member_is_refused(tmp_path):
    with pytest.raises(FileSourceError, match="isn't a valid Parquet"):
        extract_partitioned(_zip({"region=eu/x.parquet": b"not parquet at all"}), tmp_path, 1024 * 1024)


def test_zip_bomb_is_refused_before_unpacking(tmp_path):
    big = _parquet(pa.table({"a": list(range(50_000))}), compression="none")
    with pytest.raises(FileSourceError, match="unpacks to more than"):
        extract_partitioned(_zip({"region=eu/x.parquet": big}), tmp_path, 10_000)
