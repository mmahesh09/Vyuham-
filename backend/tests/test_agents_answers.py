"""The check that an agent's answer only states numbers a tool returned (app/agents/answers.py)."""

import json

import pytest

from app.agents.answers import unsupported

SALES = json.dumps({
    "columns": ["month", "revenue", "change", "share"],
    "rows": [["2026-11", 1234567.89, -12.4, 0.4523], ["2026-12", 1182000, 3, 0.31]],
    "row_count": 2, "refreshed_at": "2027-01-01T09:47:31+00:00", "dataset_id": "8a" * 16,
})


@pytest.mark.parametrize("answer", [
    "Revenue was 1,234,567.89 in November 2026.",
    "Revenue was ₹12,34,567.89.",  # Indian grouping
    "Revenue was about $1.2 million, or 12.3 lakh.",
    "Revenue was 1.23M.",
    "Revenue was Rs. 1,234,568.",
    "It fell by 12.4%, so the change was -12.4%.",
    "It fell by 12%.",
    "November had a 45% share, 45.2% to be exact.",
    "About 1,200,000 in December.",
    "There are 2 months.",
    "1. November was higher.\n2. December was lower.",
    "In Q4 and H2, on the 31st, table_7 and INV-009 were fine.",
    "No numbers here.",
])
def test_numbers_from_the_data_pass(answer):
    assert unsupported(answer, [SALES]) == []


@pytest.mark.parametrize("answer, wrong", [
    ("Revenue was 1,334,567.", ["1,334,567"]),
    ("Revenue was 1.3 million.", ["1.3 million"]),
    ("Revenue was 1,200,000.", ["1,200,000"]),  # rounded, but not said to be
    ("The change was -3%.", ["-3%"]),  # it was +3
    ("Its share was 46%.", ["46%"]),
    ("There are 8 months.", ["8"]),  # 8 is only in the dataset id
    ("It took 47 days.", ["47"]),  # 47 is only in a clock time
    ("It grew 5x, by 5x.", ["5"]),  # said twice, listed once
    ("Sales rose 9% to Rs 77.", ["9%", "77"]),
])
def test_invented_numbers_are_named(answer, wrong):
    assert unsupported(answer, [SALES]) == wrong


def test_numbers_from_the_question_can_be_repeated():
    assert unsupported("In the last 30 days: 2 months.", [SALES], "What happened in the last 30 days?") == []
    assert unsupported("In the last 30 days: 2 months.", [SALES]) == ["30"]


def test_nothing_returned_supports_nothing():
    assert unsupported("You have 40 customers.", []) == ["40"]


def test_true_and_false_are_not_one_and_zero():
    assert unsupported("There is 1 problem.", [json.dumps({"checked": True})]) == ["1"]


def test_a_long_result_is_quick():
    import time

    rows = json.dumps({"rows": [[f"2026-01-{i % 28 + 1:02d}", i * 1.5] for i in range(2500)]})
    began = time.perf_counter()
    unsupported(" ".join(f"{i}.77" for i in range(100)), [rows])
    assert time.perf_counter() - began < 3
