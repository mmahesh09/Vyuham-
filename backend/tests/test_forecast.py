from datetime import date

import pytest

from app.forecast import ForecastError, forecast_series, next_labels
from tests.test_dashboards import add, new_dashboard, spec
from tests.test_query import sign_in, upload

TODAY = date(2026, 12, 9)


def months(n, start=(2025, 1)):
    y, m = start
    out = []
    for _ in range(n):
        out.append(f"{y}-{m:02d}")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def test_linear_series_is_continued():
    labels = months(12)
    f = forecast_series(labels, [100 + 10 * i for i in range(12)], "month", 3, TODAY)
    assert f.labels == ["2026-01", "2026-02", "2026-03"]
    assert f.values == pytest.approx([220, 230, 240], abs=1)
    assert all(lo <= v <= hi for lo, v, hi in zip(f.low, f.values, f.high))
    assert f.anomalies == []


def test_spike_is_flagged_and_range_widens():
    values = [100 + 5 * i + (3 if i % 2 else -3) for i in range(18)]
    values[9] = 400
    f = forecast_series(months(18), values, "month", 6, TODAY)
    assert "2025-10" in f.anomalies
    widths = [hi - lo for lo, hi in zip(f.low, f.high)]
    assert widths == sorted(widths)


def test_current_bucket_left_out_and_too_short_refused():
    labels = months(7, start=(2026, 6))  # ends with 2026-12, the month in progress
    f = forecast_series(labels, [10, 20, 30, 40, 50, 60, 1], "month", 1, TODAY)
    assert f.labels == ["2026-12"] and f.values[0] == pytest.approx(70, abs=1)
    with pytest.raises(ForecastError):
        forecast_series(months(5), [1, 2, 3, 4, 5], "month", 3, TODAY)


def test_next_labels_per_bucket():
    assert next_labels("2025-Q4", "quarter", 2) == ["2026-Q1", "2026-Q2"]
    assert next_labels("2025", "year", 1) == ["2026"]
    assert next_labels("2025-12-29", "week", 1) == ["2026-01-05"]
    assert next_labels("2025-12-31", "day", 1) == ["2026-01-01"]


LONG = ("Date,Region,Amount\n" + "\n".join(f"{m}-15,North,{100 + 10 * i}" for i, m in enumerate(months(10)))).encode()


def test_forecast_endpoint(client, engine):
    sign_in(client, engine)
    ds = upload(client, LONG, "long.csv")
    d = new_dashboard(client)
    line = add(client, d, spec=spec(ds["id"], groupBy="Date", dateBucket="month", chartType="line"))
    bar = add(client, d, spec=spec(ds["id"], groupBy="Region"))

    r = client.post(f"/charts/{line['id']}/forecast", json={"horizon": 2})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["metric"] == "sum_Amount" and [p["label"] for p in out["points"]] == ["2025-11", "2025-12"]
    assert out["points"][0]["value"] == pytest.approx(200, abs=1)
    assert client.post(f"/charts/{bar['id']}/forecast", json={}).status_code == 422
    assert client.post(f"/charts/{line['id']}/forecast", json={"horizon": 99}).status_code == 422
