"""Predict a column: pick a target, train a few scikit-learn models, keep the best, and say honestly how good it is.

Pure functions on a pandas DataFrame, no web or database code. The caller reads the rows through
governance.connect_as (so masking and row filters apply) and passes the names of masked columns, which are never
used as inputs. See docs/plans/predict-a-column.md.

Flow: `preview` decides the task (category or number) and which columns can be inputs, each left-out column with a
reason. `train` splits the labelled rows (random 80/20, or older/newer by a date column), picks the best of a linear
model and gradient boosting by 5-fold cross-validation on the training rows, scores it once on the test rows next to
a baseline that always guesses, and measures which inputs mattered by permutation. `predict_frame` then predicts
every row, including the ones whose target is empty, which are usually the reason to do this.

A model kept in use predicts new rows later (app/ml/service.py). `train` therefore also records what its inputs looked
like (`profile`), and `check_inputs` compares new rows with that before `score` predicts them.

Everything is seeded, so the same data gives the same model. No user code runs anywhere in here.
"""

from __future__ import annotations

import math
import re
from dataclasses import asdict, dataclass, field
from typing import Any

import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import (
    accuracy_score,
    balanced_accuracy_score,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    r2_score,
    roc_auc_score,
)
from sklearn.model_selection import KFold, StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, OneHotEncoder, StandardScaler

from app.quality import BINS, DEFAULT_MAX_PSI, _psi

SEED = 0
MIN_LABELLED = 50  # fewer labelled rows than this can't be split into an honest test
MIN_PER_CLASS = 10
MAX_CLASSES = 20  # a whole number with at most this many values is a category
MAX_CATEGORIES = 50  # text inputs with more distinct values are left out
MAX_ENCODED = 200  # input columns after one-hot encoding and date expansion
MAX_TRAIN_ROWS = 20_000
TEST_SHARE = 0.2
LEAK_SCORE = 0.98  # one column alone this good is almost certainly the answer written down another way
MISSING = "(missing)"
DATE_PARTS = ("year", "month", "weekday")
SCORE_CHUNK = 50_000  # rows predicted at a time, so one-hot encoding a big table doesn't need it all in memory
MIN_COMPARE = 30  # fewer new rows than this say nothing about drift or accuracy
MAX_UNSEEN = 0.05  # share of rows with a text value the model never saw
MAX_MORE_BLANKS = 0.10

_ID_NAME = re.compile(r"(^|[_\s])(id|uuid|guid|key)$|^id[_\s]|_?(number|no)$", re.I)

# Shown to people as-is, so they say what happened and what to do.
REASONS = {
    "masked": "Masked for your role, so it isn't used",
    "empty": "Always empty",
    "constant": "Has the same value in every row",
    "id": "A different value in every row, like an ID, so there's nothing to learn from it",
    "many_values": f"Text with more than {MAX_CATEGORIES} different values",
    "leak": "Alone it gives the answer away; it is probably filled in after the fact. You can add it back",
    "unsupported": "A type that can't be used as an input",
}
OVERRIDABLE = {"leak"}  # reasons a person may override by ticking the column anyway


class Refused(ValueError):
    """The data can't support an honest model. The message is for the person, in plain words."""


@dataclass
class Excluded:
    column: str
    reason: str  # a key of REASONS
    message: str


@dataclass
class Preview:
    target: str
    task: str  # classification | regression
    inputs: list[str]
    excluded: list[Excluded]
    rows: int
    labelled: int
    unlabelled: int
    classes: list[dict] = field(default_factory=list)  # [{value, count}] for classification
    date_columns: list[str] = field(default_factory=list)  # columns a time-based split can use

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class TrainResult:
    task: str
    target: str
    inputs: list[str]
    algorithm: str  # gradient_boosting | linear
    metrics: dict[str, float]
    baseline: dict[str, float]
    beat_baseline: bool
    importances: list[dict]  # [{column, importance}], most important first
    rows_train: int
    rows_test: int
    rows_unlabelled: int
    sampled: bool  # labelled rows were sampled down to the row cap
    split: str  # random | time
    cv: dict[str, Any]  # selection scores per candidate
    classes: list[str] = field(default_factory=list)
    confusion: list[list[int]] = field(default_factory=list)  # rows: actual, columns: predicted, order of `classes`
    sample: list[dict] = field(default_factory=list)  # regression: [{actual, predicted}] from the test rows
    # Not serialised: the fitted pipeline and the positions (in the frame given to train) of the rows used.
    model: Any = field(default=None, repr=False)
    train_rows: np.ndarray | None = field(default=None, repr=False)
    test_rows: np.ndarray | None = field(default=None, repr=False)
    # Not serialised either: it holds real values, so it is kept only in the model file, never in the API or MLflow.
    profile: dict | None = field(default=None, repr=False)

    def to_dict(self) -> dict:
        d = {**asdict(self), "sklearn": sklearn.__version__}  # a saved model is only loaded by the version that made it
        for k in ("model", "train_rows", "test_rows", "profile"):
            d.pop(k)
        return d


# ---------- column kinds ----------


def _is_bool(s: pd.Series) -> bool:
    return pd.api.types.is_bool_dtype(s)


def _is_date(s: pd.Series) -> bool:
    return pd.api.types.is_datetime64_any_dtype(s)


def _is_number(s: pd.Series) -> bool:
    return pd.api.types.is_numeric_dtype(s) and not _is_bool(s)


def _is_whole(s: pd.Series) -> bool:
    if pd.api.types.is_integer_dtype(s):
        return True
    if not _is_number(s):
        return False
    v = s.dropna()
    return len(v) > 0 and bool(np.all(np.equal(np.mod(v.to_numpy(dtype=float), 1), 0)))


def _is_text(s: pd.Series) -> bool:
    return not (_is_bool(s) or _is_date(s) or _is_number(s))


def detect_task(target: pd.Series) -> str:
    """A category (classification) or a number (regression)."""
    if _is_bool(target) or _is_text(target) or _is_date(target):
        return "classification"
    if _is_whole(target) and target.dropna().nunique() <= MAX_CLASSES:
        return "classification"
    return "regression"


# ---------- leaks ----------


def _groups(s: pd.Series) -> pd.Series:
    """One group label per row: number and date columns in 20 quantile bins, anything else by value; empty is a group."""
    if _is_date(s):
        s = s.astype("int64", errors="ignore") if not s.isna().any() else pd.Series(
            np.where(s.isna(), np.nan, s.to_numpy(dtype="datetime64[ns]").astype("int64")), index=s.index
        )
    if _is_number(s):
        x = pd.to_numeric(s, errors="coerce")
        out = pd.Series(MISSING, index=s.index, dtype=object)
        ok = x.notna()
        if ok.any():
            out[ok] = pd.qcut(x[ok].rank(method="first"), q=min(20, int(ok.sum())), labels=False, duplicates="drop").astype(str)
        return out
    return s.astype(object).where(s.notna(), MISSING).astype(str)


def _leak_score(x: pd.Series, y: pd.Series, task: str) -> float:
    """How well this one column predicts the target on its own, 0..1 (balanced accuracy of the per-group majority,
    or the share of variance explained by group means)."""
    g = _groups(x)
    if task == "classification":
        yv = y.astype(str)
        majority = pd.crosstab(g, yv).idxmax(axis=1)
        return float(balanced_accuracy_score(yv, g.map(majority)))
    yv = pd.to_numeric(y, errors="coerce").astype(float)
    if _is_number(x) and not x.isna().any():
        r = pd.Series(pd.to_numeric(x, errors="coerce")).corr(yv, method="spearman")
        return 0.0 if pd.isna(r) else float(r * r)
    total = float(((yv - yv.mean()) ** 2).sum())
    if total == 0:
        return 0.0
    within = float(((yv - yv.groupby(g).transform("mean")) ** 2).sum())
    return 1 - within / total


# ---------- preview ----------


def _check_target(df: pd.DataFrame, target: str, task: str | None) -> tuple[str, pd.Series]:
    if target not in df.columns:
        raise Refused(f"There's no column called {target}.")
    y = df[target]
    labelled = y.dropna()
    task = task or detect_task(y)
    if task not in ("classification", "regression"):
        raise Refused("Pick either a category or a number to predict.")
    if task == "regression" and not _is_number(y):
        raise Refused(f"{target} isn't a number, so it can only be predicted as a category.")
    if len(labelled) < MIN_LABELLED:
        raise Refused(f"Only {len(labelled)} rows have a value in {target}. At least {MIN_LABELLED} are needed to train and test a model.")
    if task == "classification":
        counts = labelled.astype(str).value_counts()
        if len(counts) < 2:
            raise Refused(f"{target} has the same value in every row, so there's nothing to predict.")
        if len(counts) > MAX_CLASSES:
            raise Refused(f"{target} has {len(counts)} different values. Pick a column with at most {MAX_CLASSES}, or predict it as a number.")
        small = counts[counts < MIN_PER_CLASS]
        if len(small):
            name, n = str(small.index[0]), int(small.iloc[0])
            raise Refused(f"Only {n} rows have {target} = {name}. Each value needs at least {MIN_PER_CLASS} rows to learn from.")
    elif labelled.nunique() < 2:
        raise Refused(f"{target} has the same value in every row, so there's nothing to predict.")
    return task, y


def preview(df: pd.DataFrame, target: str, *, masked: set[str] | frozenset[str] = frozenset(), task: str | None = None) -> Preview:
    """What would be learned from what, without training anything. Raises Refused when the target can't be predicted."""
    task, y = _check_target(df, target, task)
    lab = y.notna()
    inputs: list[str] = []
    excluded: list[Excluded] = []

    def out(col: str, reason: str) -> None:
        excluded.append(Excluded(col, reason, REASONS[reason]))

    for col in df.columns:
        if col == target:
            continue
        s = df[col]
        if col in masked:
            out(col, "masked")
            continue
        v = s[lab].dropna()
        if v.empty:
            out(col, "empty")
            continue
        if s[lab].nunique(dropna=False) <= 1:  # empty-or-not still counts: a date filled in only for some rows says a lot
            out(col, "constant")
            continue
        if not (_is_bool(s) or _is_date(s) or _is_number(s) or _is_text(s)):
            out(col, "unsupported")
            continue
        unique_per_row = v.nunique() == len(v) and len(v) >= 20
        if unique_per_row and (_is_text(s) or (_is_whole(s) and (_ID_NAME.search(col) or bool((np.diff(np.sort(v.to_numpy(dtype=float))) == 1).all())))):
            out(col, "id")
            continue
        if _is_text(s) and v.nunique() > MAX_CATEGORIES:
            out(col, "many_values")
            continue
        if _leak_score(s[lab], y[lab], task) >= LEAK_SCORE:
            out(col, "leak")
            continue
        inputs.append(col)

    classes = []
    if task == "classification":
        classes = [{"value": str(k), "count": int(n)} for k, n in y.dropna().astype(str).value_counts().items()]
    dates = [c for c in df.columns if c != target and _is_date(df[c]) and df[c].notna().any()]
    return Preview(
        target=target, task=task, inputs=inputs, excluded=excluded,
        rows=len(df), labelled=int(lab.sum()), unlabelled=int((~lab).sum()), classes=classes, date_columns=dates,
    )


# ---------- features ----------


def prepare_frame(df: pd.DataFrame, numbers: list[str], categories: list[str], dates: list[str]) -> pd.DataFrame:
    """The model's view of the rows: numbers and booleans as floats, text as strings with a (missing) value,
    and each date as its year, month and weekday. Module-level so a saved model can be loaded again."""
    out = pd.DataFrame(index=df.index)
    for c in numbers:
        out[c] = pd.to_numeric(df[c].astype("float64", errors="ignore") if _is_bool(df[c]) else df[c], errors="coerce").astype("float64")
    for c in categories:
        out[c] = df[c].astype(object).where(df[c].notna(), MISSING).astype(str).to_numpy(dtype=object)
    for c in dates:
        d = pd.to_datetime(df[c], errors="coerce")
        out[f"{c} (year)"] = d.dt.year.astype("float64")
        out[f"{c} (month)"] = d.dt.month.astype("float64")
        out[f"{c} (weekday)"] = d.dt.day_of_week.astype("float64")
    return out


def _kinds(df: pd.DataFrame, inputs: list[str]) -> tuple[list[str], list[str], list[str]]:
    numbers = [c for c in inputs if _is_number(df[c]) or _is_bool(df[c])]
    dates = [c for c in inputs if _is_date(df[c])]
    categories = [c for c in inputs if c not in numbers and c not in dates]
    return numbers, categories, dates


def _pipeline(df: pd.DataFrame, inputs: list[str], estimator, *, scale: bool) -> Pipeline:
    numbers, categories, dates = _kinds(df, inputs)
    numeric = numbers + [f"{d} ({p})" for d in dates for p in DATE_PARTS]
    num_steps = [("impute", SimpleImputer(strategy="median")), ("scale", StandardScaler())] if scale else "passthrough"
    prep = ColumnTransformer(
        [
            ("num", Pipeline(num_steps) if scale else num_steps, numeric),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), categories),
        ],
        verbose_feature_names_out=False,
    )
    frame = FunctionTransformer(prepare_frame, kw_args={"numbers": numbers, "categories": categories, "dates": dates})
    return Pipeline([("frame", frame), ("prep", prep), ("model", estimator)])


def _encoded_width(df: pd.DataFrame, inputs: list[str]) -> int:
    numbers, categories, dates = _kinds(df, inputs)
    return len(numbers) + len(DATE_PARTS) * len(dates) + sum(int(df[c].nunique(dropna=False)) for c in categories)


# ---------- training ----------


def _candidates(task: str) -> dict[str, tuple[Any, bool]]:
    if task == "classification":
        return {
            "linear": (LogisticRegression(max_iter=2000, random_state=SEED), True),
            "gradient_boosting": (HistGradientBoostingClassifier(random_state=SEED), False),
        }
    return {
        "linear": (Ridge(random_state=SEED), True),
        "gradient_boosting": (HistGradientBoostingRegressor(random_state=SEED), False),
    }


def _scores(task: str, y_true, y_pred, proba=None, classes=None) -> dict[str, float]:
    if task == "classification":
        out = {
            "accuracy": accuracy_score(y_true, y_pred),
            "balanced_accuracy": balanced_accuracy_score(y_true, y_pred),
            "f1": f1_score(y_true, y_pred, average="binary" if len(classes) == 2 else "macro", pos_label=classes[-1] if len(classes) == 2 else 1, zero_division=0),
        }
        if proba is not None and len(classes) == 2 and len(set(y_true)) == 2:
            out["roc_auc"] = roc_auc_score([1 if v == classes[-1] else 0 for v in y_true], proba[:, -1])
        return {k: round(float(v), 4) for k, v in out.items()}
    y_true = np.asarray(y_true, dtype=float)
    return {
        "mae": round(float(mean_absolute_error(y_true, y_pred)), 4),
        "rmse": round(float(math.sqrt(mean_squared_error(y_true, y_pred))), 4),
        "r2": round(float(r2_score(y_true, y_pred)), 4),
    }


def _split(lab: pd.DataFrame, y: pd.Series, task: str, split_by: str | None) -> tuple[np.ndarray, np.ndarray]:
    idx = np.arange(len(lab))
    if split_by:
        when = pd.to_datetime(lab[split_by], errors="coerce")
        dated = idx[when.notna().to_numpy()]
        order = dated[np.argsort(when.iloc[dated].to_numpy(), kind="stable")]
        n_test = max(1, round(len(order) * TEST_SHARE))
        test = np.sort(order[-n_test:])
        return np.setdiff1d(idx, test), test
    strat = y.to_numpy() if task == "classification" else None
    train, test = train_test_split(idx, test_size=TEST_SHARE, random_state=SEED, stratify=strat)
    return np.sort(train), np.sort(test)


def train(
    df: pd.DataFrame,
    target: str,
    *,
    masked: set[str] | frozenset[str] = frozenset(),
    task: str | None = None,
    inputs: list[str] | None = None,
    split_by: str | None = None,
    max_rows: int = MAX_TRAIN_ROWS,
) -> TrainResult:
    """Train, pick and score a model for `target`. `inputs` defaults to the preview's; a person may add back a
    column left out as a leak, nothing else. `split_by` names a date column: train on older rows, test on newer."""
    pv = preview(df, target, masked=masked, task=task)
    task = pv.task
    allowed = set(pv.inputs) | {e.column for e in pv.excluded if e.reason in OVERRIDABLE}
    chosen = list(pv.inputs) if inputs is None else [c for c in df.columns if c in set(inputs)]
    bad = [c for c in chosen if c not in allowed]
    if bad:
        raise Refused(f"{bad[0]} can't be used as an input.")
    if not chosen:
        raise Refused("There are no columns left to learn from. Tick at least one input.")
    width = _encoded_width(df, chosen)
    if width > MAX_ENCODED:
        raise Refused(f"The inputs add up to {width} columns once text is split into its values; the limit is {MAX_ENCODED}. Untick some text columns.")
    if split_by is not None and (split_by not in df.columns or not _is_date(df[split_by])):
        raise Refused("Pick a date column to split older rows from newer ones.")

    lab_mask = df[target].notna().to_numpy()
    positions = np.flatnonzero(lab_mask)  # positions of labelled rows in df
    sampled = len(positions) > max_rows
    if sampled:
        strat = df[target].iloc[positions].astype(str).to_numpy() if task == "classification" else None
        positions, _ = train_test_split(positions, train_size=max_rows, random_state=SEED, stratify=strat)
        positions = np.sort(positions)
    lab = df.iloc[positions]
    y = lab[target]
    if task == "classification":
        y = y.astype(str)
    else:
        y = pd.to_numeric(y, errors="coerce").astype(float)
    tr, te = _split(lab, y, task, split_by)
    if task == "classification":
        if set(y.iloc[te]) - set(y.iloc[tr]):
            raise Refused("Some values only appear in the newest rows, so the model would never see them in training. Use a random split.")
        if y.iloc[tr].value_counts().min() < 5:
            raise Refused("After splitting, a value has fewer than 5 training rows. Use a random split or add more rows.")
    X_tr, X_te, y_tr, y_te = lab.iloc[tr][chosen], lab.iloc[te][chosen], y.iloc[tr], y.iloc[te]

    scoring = "balanced_accuracy" if task == "classification" else "r2"
    folds = (
        StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)
        if task == "classification"
        else KFold(n_splits=5, shuffle=True, random_state=SEED)
    )
    baseline_est = DummyClassifier(strategy="most_frequent") if task == "classification" else DummyRegressor(strategy="mean")
    baseline_pipe = _pipeline(df, chosen, baseline_est, scale=False)
    cv_base = cross_val_score(baseline_pipe, X_tr, y_tr, scoring=scoring, cv=folds)
    cv: dict[str, Any] = {"metric": scoring, "baseline": round(float(cv_base.mean()), 4)}
    best_name, best_scores = None, None
    for name, (est, scale) in _candidates(task).items():
        s = cross_val_score(_pipeline(df, chosen, est, scale=scale), X_tr, y_tr, scoring=scoring, cv=folds)
        cv[name] = round(float(s.mean()), 4)
        if best_scores is None or s.mean() > best_scores.mean():
            best_name, best_scores = name, s

    est, scale = _candidates(task)[best_name]
    model = _pipeline(df, chosen, est, scale=scale).fit(X_tr, y_tr)
    baseline_pipe.fit(X_tr, y_tr)
    classes = [str(c) for c in model.classes_] if task == "classification" else []

    pred = model.predict(X_te)
    proba = model.predict_proba(X_te) if task == "classification" else None
    metrics = _scores(task, y_te, pred, proba, classes)
    base_proba = baseline_pipe.predict_proba(X_te) if task == "classification" else None
    baseline = _scores(task, y_te, baseline_pipe.predict(X_te), base_proba, classes)

    # Better than guessing only if the gain over the baseline holds across folds (paired, about t > 2) and on the
    # test rows. Noise sometimes wins one split; it rarely wins all of them by a margin.
    gain = best_scores - cv_base
    steady = gain.mean() > 0.01 and gain.mean() > 2 * gain.std(ddof=1) / math.sqrt(len(gain))
    key = "balanced_accuracy" if task == "classification" else "r2"
    beat = bool(steady and metrics[key] > baseline[key] + 0.01)

    imp = permutation_importance(model, X_te, y_te, scoring=scoring, n_repeats=5, random_state=SEED)
    importances = sorted(
        ({"column": c, "importance": round(float(max(m, 0.0)), 4)} for c, m in zip(chosen, imp.importances_mean)),
        key=lambda r: r["importance"],
        reverse=True,
    )

    confusion, sample = [], []
    if task == "classification":
        confusion = confusion_matrix(y_te, pred, labels=classes).tolist()
    else:
        pick = np.random.default_rng(SEED).permutation(len(te))[:200]
        sample = [{"actual": round(float(y_te.iloc[i]), 4), "predicted": round(float(pred[i]), 4)} for i in sorted(pick)]

    return TrainResult(
        task=task, target=target, inputs=chosen, algorithm=best_name, metrics=metrics, baseline=baseline,
        beat_baseline=beat, importances=importances, rows_train=len(tr), rows_test=len(te),
        rows_unlabelled=int((~lab_mask).sum()), sampled=sampled, split="time" if split_by else "random", cv=cv,
        classes=classes, confusion=confusion, sample=sample,
        model=model, train_rows=positions[tr], test_rows=positions[te],
        profile=_profile(lab.iloc[tr], chosen, lab[split_by].max() if split_by else None),
    )


# ---------- new rows ----------


def _kind(s: pd.Series) -> str:
    return "number" if _is_number(s) or _is_bool(s) else "date" if _is_date(s) else "text"


def _shares(s: pd.Series, p: dict) -> list[float]:
    """The share of filled rows in each bin of the profile (numbers) or with each known value, then any other (text)."""
    v = s.dropna()
    if p["kind"] == "number":
        counts = np.bincount(np.searchsorted(p["edges"], v.to_numpy(dtype=float), side="right"), minlength=len(p["edges"]) + 1)
        return (counts / len(v)).tolist()
    by = v.astype(str).value_counts()
    known = [int(by.get(x, 0)) / len(v) for x in p["values"]]
    return [*known, max(0.0, 1 - sum(known))]


def _profile(rows: pd.DataFrame, inputs: list[str], trained_through) -> dict:
    """What each input looked like in the rows the model learned from."""
    out = {}
    for c in inputs:
        s = rows[c]
        p: dict[str, Any] = {"kind": _kind(s), "blank": float(s.isna().mean())}
        filled = s.dropna()
        if len(filled) and p["kind"] == "number":
            p["edges"] = np.unique(np.quantile(filled.to_numpy(dtype=float), np.arange(1, BINS) / BINS)).tolist()
        elif len(filled) and p["kind"] == "text":
            p["values"] = sorted(filled.astype(str).unique())
        if "edges" in p or "values" in p:
            p["shares"] = _shares(s, p)
        out[c] = p
    return {"inputs": out, "trained_through": trained_through}


def check_inputs(profile: dict, df: pd.DataFrame, importances: list[dict]) -> list[dict]:
    """How `df` differs from the training rows, for the inputs that affect predictions, most important first:
    [{column, kind, message}]. Refuses when the model can't read `df` at all. Dates only count blanks: new rows having
    newer dates is what new rows do."""
    for c, p in profile["inputs"].items():
        if c not in df.columns:
            raise Refused(f"The column {c} is missing, and the model needs it. Add it back or train again.")
        if df[c].notna().any() and _kind(df[c]) != p["kind"]:
            raise Refused(f"The column {c} was a {p['kind']} when the model was trained and is now a {_kind(df[c])}. Change its type back or train again.")
    if len(df) < MIN_COMPARE:
        return []
    out = []
    for c in (i["column"] for i in importances if i["importance"] > 0):
        p, s = profile["inputs"][c], df[c]
        blank = float(s.isna().mean())
        if blank > p["blank"] + MAX_MORE_BLANKS:
            out.append({"column": c, "kind": "blanks", "message": f"{c} is empty in {blank:.0%} of rows; it was {p['blank']:.0%} in training."})
            continue
        n = int(s.notna().sum())
        if "shares" not in p or n < MIN_COMPARE:
            continue
        now = _shares(s, p)
        if p["kind"] == "text" and now[-1] > MAX_UNSEEN:
            out.append({"column": c, "kind": "unseen", "message": f"{now[-1]:.0%} of rows have a {c} the model never saw in training."})
        # A small sample differs a little by chance; the second part is about twice what chance alone gives.
        elif _psi(p["shares"], now) > DEFAULT_MAX_PSI + 2 * len(now) / n:
            out.append({"column": c, "kind": "drift", "message": f"{c} looks different from the training data."})
    return out


def score(model: Any, inputs: list[str], task: str, df: pd.DataFrame) -> pd.DataFrame:
    """The prediction for every row of `df`, and for categories a confidence (the predicted value's probability)."""
    preds, sure = [], []
    for i in range(0, max(len(df), 1), SCORE_CHUNK):
        X = df[inputs].iloc[i:i + SCORE_CHUNK]
        if not len(X):
            break
        preds.append(model.predict(X))
        if task == "classification":
            sure.append(model.predict_proba(X).max(axis=1))
    out = pd.DataFrame(index=df.index)
    out["prediction"] = np.concatenate(preds) if preds else []
    if task == "classification":
        out["confidence"] = np.round(np.concatenate(sure), 4) if sure else []
    return out


def live_score(preds: pd.Series, df: pd.DataFrame, target: str, task: str, split_by: str | None, trained_through) -> dict | None:
    """How right the predictions were on rows newer than any the model was trained or tested on. None when that can't be
    known: a random split leaves no way to tell new rows from old, and too few new rows prove nothing."""
    if split_by is None or trained_through is None or target not in df.columns or split_by not in df.columns or not _is_date(df[split_by]):
        return None
    new = ((df[split_by] > trained_through) & df[target].notna()).to_numpy()
    actual, guess = df[target][new], preds[new]
    if task == "regression":
        actual = pd.to_numeric(actual, errors="coerce")
        actual, guess = actual[actual.notna()].astype(float), guess[actual.notna()].astype(float)
    if len(actual) < MIN_COMPARE:
        return None
    if task == "classification":
        if _is_number(actual):  # 1 and 1.0 are the same value: a blank anywhere turns whole numbers into decimals
            actual, guess = actual.astype(float), pd.to_numeric(guess, errors="coerce").astype(float)
        value = {"accuracy": round(float(accuracy_score(actual.astype(str), guess.astype(str))), 4)}
    else:
        value = {"mae": round(float(mean_absolute_error(actual, guess)), 4)}
    return {"rows": int(len(actual)), **value}


# ---------- predictions ----------


def predict_frame(result: TrainResult, df: pd.DataFrame) -> pd.DataFrame:
    """One row per row of `df` (the same frame given to train): the prediction, a confidence for categories
    (the probability of the predicted value), and which part the row played: train, test, unlabelled, or unused
    (labelled but left out by the row cap)."""
    out = score(result.model, result.inputs, result.task, df)
    role = np.where(df[result.target].notna().to_numpy(), "unused", "unlabelled").astype(object)
    if result.train_rows is not None:
        role[result.train_rows] = "train"
        role[result.test_rows] = "test"
    out["used_for"] = role
    return out
