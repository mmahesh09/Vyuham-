"""Predict a column: the engine on generated data, real scikit-learn, nothing mocked."""

import numpy as np
import pandas as pd
import pytest

from app.ml.predict import Refused, predict_frame, preview, train

RNG = np.random.default_rng(42)


def numbers_frame(n=600):
    x = RNG.uniform(0, 10, n)
    return pd.DataFrame({
        "x": x,
        "noise": RNG.normal(0, 1, n),
        "region": RNG.choice(["North", "South", "East"], n),
        "y": 3 * x + RNG.normal(0, 2, n),
    })


def category_frame(n=800):
    a, b = RNG.normal(0, 1, n), RNG.normal(0, 1, n)
    churned = np.where(a + b + RNG.normal(0, 0.6, n) > 0, "Yes", "No")
    df = pd.DataFrame({
        "customer_id": np.arange(1, n + 1),
        "email": [f"u{i}@x.com" for i in range(n)],
        "a": a, "b": b, "c": RNG.normal(0, 1, n),
        "plan": RNG.choice(["basic", "pro"], n),
        "churned": churned,
    })
    # Filled in only once a customer has churned: gives the answer away.
    df["churn_date"] = pd.to_datetime(np.where(churned == "Yes", "2026-06-01", None))
    return df


def test_number_is_regression_and_learned():
    df = numbers_frame()
    r = train(df, "y")
    assert r.task == "regression"
    assert r.metrics["r2"] > 0.9
    assert r.beat_baseline
    assert r.importances[0]["column"] == "x"
    assert abs(r.baseline["r2"]) < 0.05


def test_category_beats_guessing_and_finds_drivers():
    df = category_frame()
    r = train(df, "churned", masked={"email"})
    assert r.task == "classification"
    assert r.beat_baseline
    assert r.metrics["balanced_accuracy"] > r.baseline["balanced_accuracy"] + 0.2
    assert {i["column"] for i in r.importances[:2]} == {"a", "b"}
    assert "roc_auc" in r.metrics
    assert sum(map(sum, r.confusion)) == r.rows_test


def test_noise_does_not_beat_guessing():
    n = 600
    df = pd.DataFrame({"p": RNG.normal(size=n), "q": RNG.normal(size=n), "t": RNG.choice(["A", "B"], n)})
    r = train(df, "t")
    assert not r.beat_baseline


def test_left_out_columns_have_reasons():
    df = category_frame()
    df["same"] = 1
    pv = preview(df, "churned", masked={"email"})
    reasons = {e.column: e.reason for e in pv.excluded}
    assert reasons["customer_id"] == "id"
    assert reasons["email"] == "masked"
    assert reasons["churn_date"] == "leak"
    assert reasons["same"] == "constant"
    assert set(pv.inputs) == {"a", "b", "c", "plan"}
    assert pv.task == "classification"


def test_leak_can_be_added_back_but_masked_cannot():
    df = category_frame()
    r = train(df, "churned", masked={"email"}, inputs=["a", "churn_date"])
    assert r.inputs == ["a", "churn_date"]
    with pytest.raises(Refused):
        train(df, "churned", masked={"email"}, inputs=["a", "email"])


def test_time_split_tests_on_newest_rows():
    df = numbers_frame()
    df["day"] = pd.date_range("2025-01-01", periods=len(df), freq="D")
    r = train(df, "y", split_by="day")
    assert r.split == "time"
    newest_train = df["day"].iloc[r.train_rows].max()
    assert df["day"].iloc[r.test_rows].min() > newest_train


def test_same_data_same_scores():
    df = numbers_frame()
    assert train(df, "y").metrics == train(df, "y").metrics


def test_predictions_cover_every_row_including_unlabelled():
    df = category_frame()
    df.loc[df.index[:40], "churned"] = None
    r = train(df, "churned", masked={"email"})
    p = predict_frame(r, df)
    assert len(p) == len(df)
    assert (p["used_for"].iloc[:40] == "unlabelled").all()
    assert set(p["used_for"]) == {"train", "test", "unlabelled"}
    assert p["prediction"].isin(["Yes", "No"]).all()
    assert p["confidence"].between(0.5, 1).all()


def test_row_cap_samples_and_says_so():
    df = numbers_frame(900)
    r = train(df, "y", max_rows=300)
    assert r.sampled and r.rows_train + r.rows_test == 300
    p = predict_frame(r, df)
    assert (p["used_for"] == "unused").sum() == 600


@pytest.mark.parametrize(
    "frame,target,needle",
    [
        (pd.DataFrame({"x": range(30), "y": range(30)}), "y", "At least 50"),
        (pd.DataFrame({"x": range(100), "y": ["A"] * 95 + ["B"] * 5}), "y", "at least 10 rows"),
        (pd.DataFrame({"x": range(100), "y": [f"v{i % 30}" for i in range(100)]}), "y", "at most 20"),
        (pd.DataFrame({"x": range(100), "y": ["A", "B"] * 50}), "nope", "no column"),
    ],
)
def test_refusals_explain_themselves(frame, target, needle):
    with pytest.raises(Refused, match=needle):
        preview(frame, target)
