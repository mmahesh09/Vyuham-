"""Pipeline schedules beyond hourly/daily/weekly: every N minutes and cron, in the pipeline's time zone."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy.orm import Session

from app import jobs
from app import pipelines as pl
from app.models import Pipeline
from tests.test_pipelines_pro import make, node
from tests.test_query import sign_in, upload

UTC = timezone.utc


def sched(kind, *, minutes=None, cron=None, tz="UTC", hour=6, weekday=0):
    return SimpleNamespace(schedule=kind, interval_minutes=minutes, cron=cron, timezone=tz, hour=hour, weekday=weekday, enabled=True)


@pytest.mark.parametrize(
    "minutes, tz, now, expected",
    [
        (15, "UTC", datetime(2026, 12, 3, 17, 7, tzinfo=UTC), datetime(2026, 12, 3, 17, 0, tzinfo=UTC)),
        (120, "UTC", datetime(2026, 12, 3, 17, 7, tzinfo=UTC), datetime(2026, 12, 3, 16, 0, tzinfo=UTC)),
        # Every 7 hours restarts at midnight: 00:00, 07:00, 14:00, 21:00, then 00:00 again.
        (420, "UTC", datetime(2026, 12, 3, 23, 30, tzinfo=UTC), datetime(2026, 12, 3, 21, 0, tzinfo=UTC)),
        # Counted on the local clock: Asia/Kolkata is UTC+5:30, so every 2 hours lands on :30 UTC.
        (120, "Asia/Kolkata", datetime(2026, 12, 3, 17, 7, tzinfo=UTC), datetime(2026, 12, 3, 16, 30, tzinfo=UTC)),
    ],
)
def test_interval_slots_count_from_local_midnight(minutes, tz, now, expected):
    assert pl.schedule_slot(sched("interval", minutes=minutes, tz=tz), now) == expected


def test_interval_slots_survive_a_daylight_saving_change():
    p = sched("interval", minutes=60, tz="America/New_York")
    # 2026-03-08: clocks go from 02:00 to 03:00. Each slot is a real instant at or before now, and never repeats.
    start = datetime(2026, 3, 8, 5, 0, tzinfo=UTC)  # 00:00 local
    slots = [pl.schedule_slot(p, start + timedelta(minutes=10 + 60 * i)) for i in range(6)]
    assert all(s <= start + timedelta(minutes=10 + 60 * i) for i, s in enumerate(slots))
    assert len(set(slots)) == len(slots)


def test_cron_slots_use_the_pipelines_time_zone():
    p = sched("cron", cron="30 9 * * 1-5", tz="Asia/Kolkata")  # 09:30 India time on weekdays = 04:00 UTC
    now = datetime(2026, 12, 3, 17, 7, tzinfo=UTC)  # a Thursday
    assert pl.schedule_slot(p, now) == datetime(2026, 12, 3, 4, 0, tzinfo=UTC)
    assert pl.next_runs(p, now) == [datetime(2026, 12, 4, 4, 0, tzinfo=UTC), datetime(2026, 12, 7, 4, 0, tzinfo=UTC),
                                    datetime(2026, 12, 8, 4, 0, tzinfo=UTC)]


def test_next_runs_for_every_kind():
    now = datetime(2026, 12, 3, 17, 7, tzinfo=UTC)
    assert pl.next_runs(sched("interval", minutes=15), now)[0] == datetime(2026, 12, 3, 17, 15, tzinfo=UTC)
    assert pl.next_runs(sched("hourly"), now)[:2] == [datetime(2026, 12, 3, 18, tzinfo=UTC), datetime(2026, 12, 3, 19, tzinfo=UTC)]
    assert pl.next_runs(sched("daily", hour=6), now)[0] == datetime(2026, 12, 4, 6, tzinfo=UTC)
    assert pl.next_runs(sched("weekly", hour=6, weekday=0), now)[0] == datetime(2026, 12, 7, 6, tzinfo=UTC)
    assert pl.next_runs(sched("manual"), now) == []


@pytest.mark.parametrize(
    "kind, minutes, cron, ok",
    [
        ("interval", 5, None, True), ("interval", 1440, None, True), ("interval", 4, None, False), ("interval", 1441, None, False),
        ("interval", None, None, False), ("cron", None, "*/5 * * * *", True), ("cron", None, "30 9 * * 1-5", True),
        ("cron", None, "* * * * *", False), ("cron", None, "0 0 * *", False), ("cron", None, "not a cron", False),
        ("cron", None, "0 0 * * * *", False),  # six fields (seconds) aren't supported
    ],
)
def test_schedule_problems(kind, minutes, cron, ok):
    assert (pl.schedule_problem(kind, minutes, cron) is None) is ok


def test_api_saves_and_previews_custom_schedules(client, engine):
    sign_in(client, engine)
    ds = upload(client)
    g = {"nodes": [node("o", "Orders", {"type": "source", "name": "src", "dataset_id": ds["id"]})], "edges": []}
    p = make(client, g)
    body = {**{k: p[k] for k in ("name", "graph", "hour", "weekday", "timezone")}, "schedule": "cron", "cron": " 30  9 * * 1-5 "}
    r = client.put(f"/pipelines/{p['id']}", json=body)
    if r.status_code in (402, 403):
        pytest.skip("scheduling isn't in the test workspace's plan")
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["cron"] == "30 9 * * 1-5" and out["interval_minutes"] is None and len(out["next_runs"]) == 3
    bad = client.put(f"/pipelines/{p['id']}", json={**body, "cron": "* * * * *"})
    assert bad.status_code == 422 and "every 5 minutes" in bad.text
    prev = client.post("/pipelines/schedule-preview", json={"schedule": "interval", "interval_minutes": 15, "timezone": "UTC"}).json()
    assert len(prev["next_runs"]) == 3 and prev["runs_per_day"] == 96
    assert client.post("/pipelines/schedule-preview", json={"schedule": "interval", "interval_minutes": 2}).status_code == 422


def test_a_custom_schedule_dispatches_each_slot_once(client, engine):
    sign_in(client, engine)
    ds = upload(client)
    p = make(client, {"nodes": [node("o", "Orders", {"type": "source", "name": "src", "dataset_id": ds["id"]})], "edges": []})
    noon = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)
    with Session(engine) as s:
        row = s.get(Pipeline, p["id"])
        row.schedule, row.interval_minutes, row.created_at = "interval", 30, noon - timedelta(days=1)
        s.commit()
        due = [d for d in jobs._pipelines_due(s, noon + timedelta(minutes=10)) if d.target_id == p["id"]]
        assert [d.scheduled_for.replace(tzinfo=UTC) for d in due] == [noon]
        later = [d for d in jobs._pipelines_due(s, noon + timedelta(minutes=40)) if d.target_id == p["id"]]
        assert [d.scheduled_for.replace(tzinfo=UTC) for d in later] == [noon + timedelta(minutes=30)]
