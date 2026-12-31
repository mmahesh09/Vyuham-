"""The last check on an agent's answer: every number in it must come from a tool result of the same run.

This is code, not a second model. It shows that the numbers came from the data. It can't show that the reasoning is
right, and it doesn't read numbers written as words ("twelve").
"""

from __future__ import annotations

import json
import re
from collections.abc import Collection
from dataclasses import dataclass
from decimal import Decimal

_POWER = {
    "k": 3, "thousand": 3, "lakh": 5, "lakhs": 5, "m": 6, "mn": 6, "million": 6, "cr": 7, "crore": 7, "crores": 7,
    "b": 9, "bn": 9, "billion": 9, "trillion": 12,
}
_NUMBER = re.compile(
    r"(?<!\d)(?<!\d[.,])(?P<whole>\d{1,3}(?:,\d{2,3})*,\d{3}(?!\d)|\d+)(?P<decimals>\.\d+)?"
    r"(?:\s?(?P<percent>%|percent\b|per cent\b)|\s?(?P<power>" + "|".join(sorted(_POWER, key=len, reverse=True)) + r")\b)?"
    r"(?P<ordinal>st\b|nd\b|rd\b|th\b)?",
    re.I,
)
# What can stand in front of a number, nearest first.
_CURRENCY = re.compile(r"(?:\b(?:Rs\.?|INR|USD|EUR|GBP)|[$₹€£])\s?$", re.I)
_MINUS = re.compile(r"(?<!\w)[-−]$")
_NAME = re.compile(r"[A-Za-z_]-?$")  # Q3, table_2, INV-001
_ABOUT = re.compile(r"(?:\b(?:about|around|roughly|nearly|almost|over|approximately|more than|less than|under)\s|[~≈]\s?)$", re.I)
_LOOK_BACK = 24  # characters, enough for the patterns above

_LIST_MARK = re.compile(r"^\s*\d{1,2}[.)]\s+", re.M)
_TIME = re.compile(r"(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}[\d:.+Z-]*")
_ID = re.compile(r"[0-9a-f]{32}")


@dataclass(frozen=True)
class _Stated:
    text: str
    value: Decimal
    slack: Decimal  # half of the last digit shown: 1.2 million stands for anything from 1.15 to 1.25 million
    percent: bool


def unsupported(answer: str, results: Collection[str], question: str = "") -> list[str]:
    """The numbers in `answer`, as written, that no result supports. `results` are the texts of the tool calls that
    worked. Numbers the person used in their question are theirs to repeat ("the last 30 days")."""
    known = {n.value for n in _stated(question)}
    for text in results:
        _collect(json.loads(text, parse_float=Decimal), known)
    return list(dict.fromkeys(n.text for n in _stated(_LIST_MARK.sub("", answer)) if not _found(n, known)))


def _found(n: _Stated, known: set[Decimal]) -> bool:
    for k in known:
        for v in (k, k * 100) if n.percent else (k,):  # a share is often stored as 0.45
            # "Fell by 12%" is a fair way to write -12, but -12 is not a fair way to write 12.
            if abs((v if n.value < 0 else abs(v)) - n.value) <= n.slack:
                return True
    return False


def _collect(value, known: set[Decimal]) -> None:
    if isinstance(value, str):
        if not _ID.fullmatch(value):
            known.update(n.value for n in _stated(_TIME.sub(r"\1", value)))  # clock times would match almost any number
    elif isinstance(value, list):
        known.add(Decimal(len(value)))  # "there are 4 dashboards"
        for v in value:
            _collect(v, known)
    elif isinstance(value, dict):
        for v in value.values():
            _collect(v, known)
    elif isinstance(value, int | Decimal) and not isinstance(value, bool):
        known.add(Decimal(value))


def _stated(text: str) -> list[_Stated]:
    out = []
    for m in _NUMBER.finditer(text):
        before = text[max(0, m.start() - _LOOK_BACK):m.start()]
        before = _CURRENCY.sub("", before)
        negative = bool(_MINUS.search(before))
        if negative:
            before = _CURRENCY.sub("", before[:-1])
        if m["ordinal"] or _NAME.search(before):
            continue
        whole, decimals = m["whole"].replace(",", ""), m["decimals"] or ""
        last_digit = -max(0, len(decimals) - 1)
        if _ABOUT.search(before) and not decimals:
            last_digit = len(whole) - len(whole.rstrip("0") or whole)  # "about 1,200" may stand for 1,234
        power = Decimal(10) ** _POWER.get((m["power"] or "").lower(), 0)
        value = Decimal(whole + decimals) * power
        out.append(_Stated(
            ("-" if negative else "") + m[0], -value if negative else value,
            Decimal(10) ** last_digit * power / 2, bool(m["percent"]),
        ))
    return out
