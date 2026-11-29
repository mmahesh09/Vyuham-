"""Incremental sync end to end: a real SQLite source through the connector contract, the real API, the
real merge, Parquet on disk. Covers updates, deletions, duplicates, late rows, crashes, retries,
cancellation, schema changes, backfills and reconciliation."""

from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta

import pandas as pd
import pytest
from cryptography.fernet import Fernet
from sqlalchemy.orm import Session

from app import incremental, sync
from app.config import get_settings
from app.connectors import registry
from app.connectors.base import ConnectorError, ConnSpec
from app.models import Dataset, SyncRun
from app.routers.datasets import parquet_path
from tests.sqlite_source import KIND, SQLiteSource
from tests.test_query import sign_in

T0 = datetime(2026, 11, 1, 9, 0, 0)


@pytest.fixture
def source(tmp_path, monkeypatch):
    registry.register(SQLiteSource())
    monkeypatch.setattr(get_settings(), "connections_key", Fernet.generate_key().decode())
    monkeypatch.setattr(sync, "RETRY_BASE_SECONDS", 0)
    path = tmp_path / "shop.sqlite"
    db = sqlite3.connect(path, detect_types=sqlite3.PARSE_DECLTYPES)
    db.execute("CREATE TABLE orders (id INTEGER, customer TEXT, amount REAL, updated_at TIMESTAMP)")
    db.executemany(
        "INSERT INTO orders VALUES (?, ?, ?, ?)",
        [(1, "Acme", 100.0, T0), (2, "Bolt", 250.0, T0 + timedelta(minutes=1)), (3, "Acme", 75.0, T0 + timedelta(minutes=2))],
    )
    db.commit()
    yield db
    db.close()
    registry.unregister(KIND)


def run(db: sqlite3.Connection, sql: str, *params) -> None:
    db.execute(sql, params)
    db.commit()


def connect(client, engine, db_path: str) -> tuple[str, str]:
    ws = sign_in(client, engine)
    r = client.post("/connections", json={
        "name": "Shop", "kind": KIND, "host": "local", "port": 1, "database": db_path, "username": "reader",
        "password": "x", "ssl_mode": "require",
    })
    assert r.status_code == 201, r.text
    created = client.post(f"/connections/{r.json()['id']}/datasets", json={"tables": ["orders"], "refresh": "manual"})
    assert created.status_code == 201, created.text
    return ws, created.json()["datasets"][0]["id"]


def settings(client, ds_id: str, **body) -> dict:
    r = client.put(f"/datasets/{ds_id}/sync-settings", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def do_sync(engine, ds_id: str) -> SyncRun:
    with Session(engine) as s:
        sync.sync_dataset(s, s.get(Dataset, ds_id))
        return latest(engine, ds_id)


def latest(engine, ds_id: str) -> SyncRun:
    with Session(engine) as s:
        return s.query(SyncRun).filter_by(dataset_id=ds_id).order_by(SyncRun.started_at.desc(), SyncRun.id.desc()).first()


def rows(ws: str, ds_id: str) -> pd.DataFrame:
    return pd.read_parquet(parquet_path(ws, ds_id)).sort_values("id").reset_index(drop=True)


def db_path(source) -> str:
    return source.execute("PRAGMA database_list").fetchone()[2]


# ---------- the framework ----------


def test_connectors_share_one_contract_and_unknown_kinds_are_refused(client, engine, source):
    assert {"postgres", "mysql"} <= set(registry.kinds())
    with pytest.raises(ConnectorError, match="PostgreSQL"):
        ConnSpec("oracle", "h", 1, "d", "u", "p")
    sign_in(client, engine)
    listed = client.get("/connections/settings").json()
    kinds = [d["kind"] for d in listed["databases"]]
    assert kinds[:2] == ["postgres", "mysql"] and KIND not in kinds  # test connectors stay hidden
    assert listed["databases"][0]["capabilities"]["incremental"] is True
    assert set(listed["sync_strategies"]) == {"full", "append", "upsert"}
    assert all(s["limits"] for s in listed["sync_strategies"].values())


def test_full_refresh_stays_the_default_and_every_sync_is_recorded(client, engine, source):
    ws, ds_id = connect(client, engine, db_path(source))
    first = client.get(f"/datasets/{ds_id}/syncs").json()
    assert len(first) == 1 and first[0]["strategy"] == "full" and first[0]["trigger"] == "create"
    assert first[0]["status"] == "success" and first[0]["rows_read"] == 3 and first[0]["reconciliation"] == "match"
    assert client.get(f"/datasets/{ds_id}").json()["sync_strategy"] is None
    run(source, "DELETE FROM orders WHERE id = 2")
    r = do_sync(engine, ds_id)
    assert r.strategy == "full" and r.target_rows == 2 and list(rows(ws, ds_id)["id"]) == [1, 3]


# ---------- append ----------


def test_append_reads_only_new_rows_and_never_adds_twice(client, engine, source):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id")
    start = do_sync(engine, ds_id)  # a new way of reading starts with a full read that sets the checkpoint
    assert start.trigger == "backfill" and start.watermark_after == "3"
    run(source, "INSERT INTO orders VALUES (4, 'Cara', 10, ?), (5, 'Dune', 20, ?)", T0, T0)
    r = do_sync(engine, ds_id)
    assert (r.strategy, r.rows_read, r.rows_inserted, r.watermark_before, r.watermark_after) == ("append", 2, 2, "3", "5")
    again = do_sync(engine, ds_id)
    assert again.rows_read == 0 and "No rows changed" in again.notes[0]
    assert list(rows(ws, ds_id)["id"]) == [1, 2, 3, 4, 5]
    assert client.get(f"/datasets/{ds_id}").json()["sync_watermark"] == {"type": "int", "value": "5"}


def test_append_with_a_key_skips_rows_already_synced(client, engine, source):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id", primary_key=["id"])
    do_sync(engine, ds_id)
    run(source, "INSERT INTO orders VALUES (4, 'Cara', 10, ?)", T0)
    r = do_sync(engine, ds_id)  # with a key the window is inclusive: row 3 is read again, and skipped
    assert r.rows_read == 2 and r.rows_inserted == 1 and r.duplicates_skipped == 1
    assert list(rows(ws, ds_id)["id"]) == [1, 2, 3, 4]


# ---------- upsert ----------


def test_upsert_applies_updates_inserts_and_deletes(client, engine, source):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="upsert", cursor="updated_at", primary_key=["id"], detect_deletes=True)
    do_sync(engine, ds_id)
    later = T0 + timedelta(hours=1)
    run(source, "UPDATE orders SET amount = 999, updated_at = ? WHERE id = 1", later)
    run(source, "INSERT INTO orders VALUES (4, 'Cara', 10, ?)", later)
    run(source, "DELETE FROM orders WHERE id = 2")
    r = do_sync(engine, ds_id)
    assert (r.rows_updated, r.rows_inserted, r.rows_deleted) == (1, 1, 1)
    assert (r.source_rows, r.target_rows, r.reconciliation) == (3, 3, "match")
    data = rows(ws, ds_id)
    assert list(data["id"]) == [1, 3, 4] and data.loc[0, "amount"] == 999
    assert client.get(f"/datasets/{ds_id}").json()["row_count"] == 3


def test_duplicate_rows_in_one_read_keep_the_latest_version(client, engine, source):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="upsert", cursor="updated_at", primary_key=["id"])
    do_sync(engine, ds_id)
    later = T0 + timedelta(hours=1)
    run(source, "INSERT INTO orders VALUES (7, 'Old', 1, ?), (7, 'New', 2, ?)", later, later + timedelta(minutes=5))
    r = do_sync(engine, ds_id)
    assert r.duplicates_skipped == 1 and r.rows_inserted == 1
    data = rows(ws, ds_id)
    assert list(data[data["id"] == 7]["customer"]) == ["New"]


def test_late_rows_are_caught_inside_the_lookback_window(client, engine, source):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="upsert", cursor="updated_at", primary_key=["id"], lookback_minutes=30)
    do_sync(engine, ds_id)  # checkpoint: T0 + 2 min
    run(source, "INSERT INTO orders VALUES (8, 'Late', 5, ?)", T0 - timedelta(minutes=10))  # committed late, inside 30 min
    run(source, "INSERT INTO orders VALUES (9, 'Too late', 5, ?)", T0 - timedelta(hours=2))  # outside the window
    r = do_sync(engine, ds_id)
    assert r.rows_inserted == 1 and r.watermark_after == r.watermark_before  # the checkpoint never moves back
    assert 8 in set(rows(ws, ds_id)["id"]) and 9 not in set(rows(ws, ds_id)["id"])
    assert r.reconciliation == "mismatch" and any("backfill" in n for n in r.notes)  # the miss is visible


# ---------- failures ----------


def test_crash_after_the_file_was_replaced_resumes_without_duplicates(client, engine, source, monkeypatch):
    """The process dies between putting the new file in place and saving the checkpoint in the database."""
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id")
    do_sync(engine, ds_id)
    run(source, "INSERT INTO orders VALUES (4, 'Cara', 10, ?)", T0)

    def crash(*_a, **_k):
        raise RuntimeError("worker killed")

    original = sync.refresh_calculated
    monkeypatch.setattr(sync, "refresh_calculated", crash)
    with pytest.raises(RuntimeError):
        do_sync(engine, ds_id)
    assert latest(engine, ds_id).status == "failed"
    monkeypatch.setattr(sync, "refresh_calculated", original)
    run(source, "INSERT INTO orders VALUES (5, 'Dune', 20, ?)", T0)
    r = do_sync(engine, ds_id)
    assert any("Resumed from the checkpoint" in n for n in r.notes)
    assert r.watermark_before == "4" and r.rows_inserted == 1
    assert list(rows(ws, ds_id)["id"]) == [1, 2, 3, 4, 5]  # 4 once, not twice


def test_a_failure_mid_read_keeps_the_last_good_data(client, engine, source, monkeypatch):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id")
    do_sync(engine, ds_id)
    before = rows(ws, ds_id)
    run(source, "INSERT INTO orders VALUES (4, 'Cara', 10, ?), (5, 'Dune', 20, ?)", T0, T0)
    real = sync.stream

    def breaks_after_one(*a, **k):
        for i, batch in enumerate(real(*a, **{**k, "batch": 1})):
            if i == 1:
                raise ValueError("disk on fire")
            yield batch

    monkeypatch.setattr(sync, "stream", breaks_after_one)
    with pytest.raises(ValueError):
        do_sync(engine, ds_id)
    pd.testing.assert_frame_equal(rows(ws, ds_id), before)
    staging = parquet_path(ws, ds_id).parent / ".staging"
    assert not any(staging.glob(f"{ds_id}-*"))  # nothing left behind
    monkeypatch.setattr(sync, "stream", real)
    r = do_sync(engine, ds_id)
    assert r.rows_inserted == 2 and list(rows(ws, ds_id)["id"]) == [1, 2, 3, 4, 5]


def test_a_dropped_connection_is_retried_with_backoff_and_a_bad_one_is_not(client, engine, source, monkeypatch):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id")
    do_sync(engine, ds_id)
    run(source, "INSERT INTO orders VALUES (4, 'Cara', 10, ?)", T0)
    real, calls = sync.stream, []

    def flaky(*a, **k):
        calls.append(1)
        if len(calls) == 1:
            err = ConnectorError("The database closed the connection. Try again in a moment.")
            err.transient = True
            raise err
        yield from real(*a, **k)

    monkeypatch.setattr(sync, "stream", flaky)
    r = do_sync(engine, ds_id)
    assert r.status == "success" and r.attempts == 2 and r.rows_inserted == 1

    def denied(*a, **k):
        raise ConnectorError("The username or password was rejected.")
        yield  # pragma: no cover

    monkeypatch.setattr(sync, "stream", denied)
    with pytest.raises(sync.SyncError, match="rejected"):
        do_sync(engine, ds_id)
    failed = latest(engine, ds_id)
    assert failed.status == "failed" and failed.attempts == 1 and "rejected" in failed.error


def test_cancelling_stops_after_the_current_batch_and_changes_nothing(client, engine, source, monkeypatch):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id")
    do_sync(engine, ds_id)
    before = rows(ws, ds_id)
    run(source, "INSERT INTO orders VALUES (4, 'Cara', 10, ?), (5, 'Dune', 20, ?)", T0, T0)
    monkeypatch.setattr(sync, "PROGRESS_EVERY_SECONDS", 0)
    real = sync.stream

    def asks_to_cancel(*a, **k):
        for batch in real(*a, **{**k, "batch": 1}):
            running = latest(engine, ds_id)
            r = client.post(f"/datasets/{ds_id}/syncs/{running.id}/cancel")
            assert r.status_code == 200 and r.json()["cancel_requested"]
            yield batch

    monkeypatch.setattr(sync, "stream", asks_to_cancel)
    do_sync(engine, ds_id)
    r = latest(engine, ds_id)
    assert r.status == "cancelled" and "wasn't changed" in r.error
    pd.testing.assert_frame_equal(rows(ws, ds_id), before)
    assert client.post(f"/datasets/{ds_id}/syncs/{r.id}/cancel").status_code == 409


def test_new_columns_and_values_of_the_wrong_type_are_reported(client, engine, source):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id")
    do_sync(engine, ds_id)
    run(source, "ALTER TABLE orders ADD COLUMN channel TEXT")
    run(source, "INSERT INTO orders VALUES (4, 'Cara', 'twelve', ?, 'web')", T0)  # SQLite lets text into REAL
    r = do_sync(engine, ds_id)
    assert r.schema_change["added"] == ["channel"]
    assert r.rows_with_errors == 1 and r.error_samples[0]["column"] == "amount" and r.error_samples[0]["value"] == "twelve"
    data = rows(ws, ds_id)
    assert pd.isna(data.loc[3, "amount"]) and data.loc[3, "channel"] == "web" and pd.isna(data.loc[0, "channel"])
    columns = {c["name"] for c in client.get(f"/datasets/{ds_id}").json()["columns"]}
    assert "channel" in columns


def test_a_dropped_cursor_column_fails_with_a_clear_message(client, engine, source):
    _ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="append", cursor="id")
    do_sync(engine, ds_id)
    run(source, "ALTER TABLE orders RENAME COLUMN id TO order_id")
    with pytest.raises(sync.SyncError, match="no column called “id”"):
        do_sync(engine, ds_id)
    assert "no column" in client.get(f"/datasets/{ds_id}").json()["sync_error"]


def test_backfill_catches_what_an_incremental_sync_missed(client, engine, source):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="upsert", cursor="updated_at", primary_key=["id"])
    do_sync(engine, ds_id)
    run(source, "DELETE FROM orders WHERE id = 2")
    r = do_sync(engine, ds_id)
    assert r.reconciliation == "mismatch" and any("deleted there stay" in n for n in r.notes)
    assert client.post(f"/datasets/{ds_id}/backfill").status_code == 202  # also runs it (inline in tests)
    history = client.get(f"/datasets/{ds_id}/syncs").json()
    assert history[0]["trigger"] == "backfill" and history[0]["reconciliation"] == "match"
    assert list(rows(ws, ds_id)["id"]) == [1, 3]


def test_deletes_are_skipped_when_the_keys_dont_line_up(client, engine, source):
    ws, ds_id = connect(client, engine, db_path(source))
    settings(client, ds_id, strategy="upsert", cursor="updated_at", primary_key=["id"], detect_deletes=True)
    do_sync(engine, ds_id)
    many = [(100 + i, "Bulk", 1.0, T0) for i in range(40)]  # old cursor values: the read never sees them
    source.executemany("INSERT INTO orders VALUES (?, ?, ?, ?)", many)
    source.execute("DELETE FROM orders WHERE id = 3")
    source.commit()
    r = do_sync(engine, ds_id)
    assert r.rows_deleted == 0 and any("Deletes skipped" in n for n in r.notes)
    assert list(rows(ws, ds_id)["id"]) == [1, 2, 3]


# ---------- settings ----------


def test_settings_are_checked_against_the_source(client, engine, source):
    _ws, ds_id = connect(client, engine, db_path(source))
    cols = client.get(f"/datasets/{ds_id}/source-columns").json()
    assert [c["name"] for c in cols] == ["id", "customer", "amount", "updated_at"]
    assert {c["name"]: c["type"] for c in cols}["updated_at"] == "date"

    def refused(body: dict, words: str) -> None:
        r = client.put(f"/datasets/{ds_id}/sync-settings", json=body)
        assert r.status_code == 422 and words in r.json()["detail"], r.text

    refused({"strategy": "upsert", "cursor": "updated_at"}, "primary key")
    refused({"strategy": "append"}, "cursor")
    refused({"strategy": "append", "cursor": "nope"}, "no column called “nope”")
    refused({"strategy": "append", "cursor": "id", "detect_deletes": True}, "Delete detection")
    refused({"strategy": "append", "cursor": "id", "lookback_minutes": 30}, "lookback")
    with pytest.raises(incremental.IncrementalError, match="can't identify rows"):  # category values can be merged
        incremental.validate_plan(
            incremental.Plan("upsert", "updated_at", ("customer",)), ["customer", "updated_at"], {"customer": "category"}
        )
    ok = settings(client, ds_id, strategy="upsert", cursor="updated_at", primary_key=["id"], columns=["id", "amount"])
    assert ok["sync_strategy"] == "upsert" and ok["sync_config"]["columns"] == ["id", "amount"]
    r = do_sync(engine, ds_id)
    assert r.status == "success"
    assert [c["name"] for c in client.get(f"/datasets/{ds_id}").json()["columns"]] == ["id", "amount", "updated_at"]


def test_watermarks_round_trip_every_cursor_type():
    from datetime import date

    cases = [
        (pd.Series([1, 5, 3]), {"type": "int", "value": "5"}, 5),
        (pd.Series([1.5, 2.5]), {"type": "float", "value": "2.5"}, 2.5),
        (pd.Series(["a", "c", None]), {"type": "str", "value": "c"}, "c"),
        (pd.Series([pd.Timestamp("2026-11-01 10:00")]), {"type": "datetime", "value": "2026-11-01T10:00:00"}, datetime(2026, 11, 1, 10)),
        (pd.Series([date(2026, 11, 2)], dtype=object), {"type": "date", "value": "2026-11-02"}, date(2026, 11, 2)),
    ]
    for values, wm, back in cases:
        assert incremental.watermark_of(values) == wm
        assert incremental.watermark_value(wm) == back
    assert incremental.watermark_of(pd.Series([None, None])) is None
    assert incremental.later({"type": "int", "value": "9"}, {"type": "int", "value": "4"})["value"] == "9"
    with pytest.raises(incremental.IncrementalError):
        incremental.watermark_of(pd.Series([True, False]))
