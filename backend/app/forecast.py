"""Forecasts and anomaly flags for time-series charts (line and area charts grouped by a date).

The model is Holt's linear trend method (double exponential smoothing): a level and a trend, each updated
by a smoothing weight. The weights are picked by grid search to minimise the one-step-ahead squared error
on the chart's own history, so there's nothing to train or store: a forecast is computed from the rows
the chart already shows, in milliseconds. Prediction intervals come from the spread of the one-step
errors and widen with the horizon. A point is flagged as unusual when its one-step error is far from the
typical error (robust z-score: median and MAD, |z| > 3.5).

No seasonality: with a few dozen points a seasonal model mostly fits noise. The bucket that contains
today is left out of the fit, because a half-finished month always looks like a drop.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, timedelta

import numpy as np

MIN_POINTS = 6
MAX_HORIZON = 24
ANOMALY_Z = 3.5
_GRID = np.linspace(0.05, 0.95, 19)


class ForecastError(ValueError):
    """The series can't be forecast (too short, not numeric, unknown labels)."""


@dataclass
class Forecast:
    labels: list[str]
    values: list[float]
    low: list[float]
    high: list[float]
    anomalies: list[str] = field(default_factory=list)
    alpha: float = 0.0
    beta: float = 0.0
    mape: float | None = None  # in-sample one-step error, % (None when the series touches 0)


def _holt(y: np.ndarray, alpha: float, beta: float) -> tuple[float, float, np.ndarray]:
    """Run Holt's method over y. Returns the final level and trend and the one-step-ahead errors (y[t] - forecast of y[t])."""
    level, trend = y[0], y[1] - y[0]
    errors = np.empty(len(y) - 1)
    for t in range(1, len(y)):
        predicted = level + trend
        errors[t - 1] = y[t] - predicted
        new_level = alpha * y[t] + (1 - alpha) * predicted
        trend = beta * (new_level - level) + (1 - beta) * trend
        level = new_level
    return level, trend, errors


def fit(y: list[float], horizon: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, float, float, np.ndarray]:
    """Fit on y and forecast `horizon` steps. Returns (forecast, low, high, alpha, beta, one-step errors)."""
    arr = np.asarray(y, dtype=float)
    best = None
    for a in _GRID:
        for b in _GRID:
            level, trend, err = _holt(arr, a, b)
            sse = float(np.dot(err, err))
            if best is None or sse < best[0]:
                best = (sse, a, b, level, trend, err)
    _, a, b, level, trend, err = best
    steps = np.arange(1, horizon + 1)
    point = level + steps * trend
    sigma = float(np.std(err, ddof=1)) if len(err) > 1 else 0.0
    # Variance of an h-step Holt forecast grows with h; this is the standard closed form for the linear method.
    spread = sigma * np.sqrt(1 + (steps - 1) * (a**2) * (1 + steps * b + steps * (2 * steps - 1) * b**2 / 6))
    return point, point - 1.96 * spread, point + 1.96 * spread, float(a), float(b), err


def anomalies(labels: list[str], err: np.ndarray) -> list[str]:
    """Labels whose one-step error is unusually large (robust z-score). The first point has no error."""
    med = float(np.median(err))
    mad = float(np.median(np.abs(err - med)))
    if mad == 0:
        return []
    z = 0.6745 * (err - med) / mad
    return [labels[i + 1] for i in np.flatnonzero(np.abs(z) > ANOMALY_Z)]


def next_labels(last: str, bucket: str, n: int) -> list[str]:
    """The n bucket labels after `last`, in the format compile_spec writes them."""
    out: list[str] = []
    if bucket == "year":
        y = int(last)
        return [str(y + i) for i in range(1, n + 1)]
    if bucket == "quarter":
        m = re.fullmatch(r"(\d{4})-Q([1-4])", last)
        if not m:
            raise ForecastError(f"Unexpected quarter label {last!r}")
        y, q = int(m[1]), int(m[2])
        for _ in range(n):
            y, q = (y + 1, 1) if q == 4 else (y, q + 1)
            out.append(f"{y}-Q{q}")
        return out
    if bucket == "month":
        m = re.fullmatch(r"(\d{4})-(\d{2})", last)
        if not m:
            raise ForecastError(f"Unexpected month label {last!r}")
        y, mo = int(m[1]), int(m[2])
        for _ in range(n):
            y, mo = (y + 1, 1) if mo == 12 else (y, mo + 1)
            out.append(f"{y}-{mo:02d}")
        return out
    step = 7 if bucket == "week" else 1
    try:
        d = date.fromisoformat(last)
    except ValueError as e:
        raise ForecastError(f"Unexpected date label {last!r}") from e
    return [(d + timedelta(days=step * i)).isoformat() for i in range(1, n + 1)]


def forecast_series(labels: list[str], values: list[float | None], bucket: str, horizon: int, today: date) -> Forecast:
    """Forecast a chart's series. `labels` are ascending bucket labels; missing values are skipped."""
    from app.insights import is_current_bucket

    pairs = [(lab, float(v)) for lab, v in zip(labels, values) if v is not None and np.isfinite(v)]
    if pairs and is_current_bucket(pairs[-1][0], bucket, today):
        pairs = pairs[:-1]  # the bucket in progress isn't finished yet
    if len(pairs) < MIN_POINTS:
        raise ForecastError(f"A forecast needs at least {MIN_POINTS} complete periods; this chart has {len(pairs)}.")
    horizon = max(1, min(horizon, MAX_HORIZON))
    labs, ys = [p[0] for p in pairs], [p[1] for p in pairs]
    point, low, high, a, b, err = fit(ys, horizon)
    actual = np.asarray(ys[1:])
    mape = float(np.mean(np.abs(err / actual)) * 100) if np.all(actual != 0) else None
    return Forecast(
        labels=next_labels(labs[-1], bucket, horizon),
        values=[round(float(v), 4) for v in point],
        low=[round(float(v), 4) for v in low],
        high=[round(float(v), 4) for v in high],
        anomalies=anomalies(labs, err),
        alpha=round(a, 2),
        beta=round(b, 2),
        mape=None if mape is None else round(mape, 1),
    )


def check_latest(values: list[float], z: float = ANOMALY_Z) -> dict:
    """Is the newest value unusual, given the ones before it? For quality checks that learn what's normal.

    Holt's method is fitted on the history (everything but the newest value) and predicts the newest one.
    The normal range is that prediction ± z robust standard deviations of the history's own one-step errors
    (median and MAD, like `anomalies`), so a series that always wobbles gets a wide range and a steady one
    a narrow range. Needs MIN_POINTS values of history. Returns the newest value's expected value and range,
    its z-score, whether it is flagged, and per history point the value the model expected (for the chart).
    """
    ys = np.asarray(values, dtype=float)
    hist = ys[:-1]
    if len(hist) < MIN_POINTS:
        raise ForecastError(f"Needs {MIN_POINTS} earlier values to learn what's normal; has {len(hist)}.")
    point, _, _, _, _, err = fit(list(hist), 1)
    med = float(np.median(err))
    scale = 1.4826 * float(np.median(np.abs(err - med))) or float(np.std(err))
    expected = float(point[0]) + med
    diff = float(ys[-1]) - expected
    band = z * scale
    # A series that never varied: any real change is unusual (a tiny tolerance ignores float noise).
    flagged = abs(diff) > band if band > 0 else abs(diff) > 1e-9 * max(1.0, abs(expected))
    history_expected = [None, *[float(hist[t] - err[t - 1]) + med for t in range(1, len(hist))]]
    history_flagged = [False, *[bool(band > 0 and abs(e - med) > band) for e in err]]
    return {
        "expected": expected,
        "low": expected - band,
        "high": expected + band,
        "spread": band,
        "z": round(diff / scale, 2) if scale else None,
        "flagged": bool(flagged),
        "history_expected": history_expected,
        "history_flagged": history_flagged,
    }
