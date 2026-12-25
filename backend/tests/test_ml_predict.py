"""Predict a column: the engine on generated data, real scikit-learn, nothing mocked."""

import numpy as np
import pandas as pd
import pytest

from app.ml.predict import Refused, check_inputs, live_score, predict_frame, preview, score, train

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


# ---------- new rows ----------


def _warned(r, df) -> dict[str, str]:
    return {w["column"]: w["kind"] for w in check_inputs(r.profile, df, r.importances)}


def test_unchanged_data_is_not_called_drift():
    r = train(category_frame(), "churned", masked={"email"})
    for n in (60, 200, 800, 5000):  # small samples differ by chance; that must not raise a warning
        assert _warned(r, category_frame(n)) == {}


def test_shifted_data_names_the_right_column():
    r = train(category_frame(), "churned", masked={"email"})
    new = category_frame()
    new["a"] += 1.5
    assert _warned(r, new) == {"a": "drift"}
    new = category_frame()
    new.loc[:300, "b"] = None
    assert _warned(r, new) == {"b": "blanks"}


def test_new_text_values_warn_and_still_get_a_prediction():
    n = 600
    region = RNG.choice(["North", "South", "East"], n)
    df = pd.DataFrame({"region": region, "x": RNG.normal(size=n), "y": np.where(region == "North", 10.0, 1.0) + RNG.normal(0, 3, n)})
    r = train(df, "y")
    new = df.copy()
    new.loc[:100, "region"] = "West"
    assert _warned(r, new) == {"region": "unseen"}
    assert score(r.model, r.inputs, r.task, new)["prediction"].notna().all()


def test_rows_the_model_cannot_read_are_refused():
    r = train(numbers_frame(), "y")
    with pytest.raises(Refused, match="x is missing"):
        check_inputs(r.profile, numbers_frame().drop(columns="x"), r.importances)
    with pytest.raises(Refused, match="was a number .* now a text"):
        check_inputs(r.profile, numbers_frame().assign(x="high"), r.importances)


def test_scoring_in_chunks_gives_the_same_answer(monkeypatch):
    from app.ml import predict

    df = category_frame()
    r = train(df, "churned", masked={"email"})
    whole = score(r.model, r.inputs, r.task, df)
    monkeypatch.setattr(predict, "SCORE_CHUNK", 77)
    pd.testing.assert_frame_equal(score(r.model, r.inputs, r.task, df), whole)
    assert len(score(r.model, r.inputs, r.task, df.iloc[:0])) == 0


@pytest.mark.parametrize("values", [("Yes", "No"), (1, 0)])
def test_live_accuracy_counts_only_newer_rows(values):
    n = 600
    a = RNG.normal(size=n)
    df = pd.DataFrame({"a": a, "b": RNG.normal(size=n), "day": pd.date_range("2026-01-01", periods=n), "t": np.where(a + RNG.normal(0, 0.2, n) > 0, *values)})
    r = train(df, "t", split_by="day")
    through = r.profile["trained_through"]
    assert through == df["day"].max()
    preds = score(r.model, r.inputs, r.task, df)["prediction"]
    assert live_score(preds, df, "t", r.task, "day", through) is None  # nothing newer yet
    new = df.assign(day=df["day"] + pd.Timedelta(days=n))
    new.loc[n - 100:, "t"] = np.where(new["a"][n - 100:] > 0, values[1], values[0])  # the world turned around for 100 rows
    new["t"] = new["t"].where(np.arange(n) >= 50)  # and 50 have no answer yet, which makes 1 and 0 into 1.0 and 0.0
    both = pd.concat([df, new], ignore_index=True)
    live = live_score(score(r.model, r.inputs, r.task, both)["prediction"], both, "t", r.task, "day", through)
    assert live["rows"] == n - 50 and 0.68 < live["accuracy"] < 0.87
    assert live_score(preds, df, "t", r.task, None, None) is None  # a random split can't say


def test_the_profile_stays_out_of_the_stored_result():
    r = train(numbers_frame(), "y")
    assert r.profile and "profile" not in r.to_dict() and r.to_dict()["sklearn"]
