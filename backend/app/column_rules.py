"""Keeps hidden and masked columns hidden or masked in datasets made from other datasets.

A dataset built from a query, by a pipeline or by a model starts without rules of its own, so a column masked in the
original would be readable in the copy. `carry_rules` gives each column that is new to the dataset the strictest rule
of the columns it was made from. Columns it already had are left alone: nobody loses access to an existing copy, and
rules a person has set since stay as they are.

Columns are traced through the SQL, so a renamed or calculated column keeps its rules too. A count says nothing about
the values, so it carries none. SQL that can't be traced exactly fails closed: each of its columns gets the rules of
every column the query could have read. A dataset hidden as a whole doesn't hide what is built from it: a summary
of raw data is often made for the people who may not see the raw data.
"""

from __future__ import annotations

import logging
import re

import duckdb
from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlglot import exp, parse_one
from sqlglot.errors import SqlglotError
from sqlglot.lineage import lineage
from sqlglot.optimizer.qualify import qualify

from app.governance import _STRENGTH, access_for, column_method, policy_method
from app.models import AccessGrant, ColumnClassification, Dataset, GovernancePolicy
from app.query import quote, table_names, view_name

log = logging.getLogger("app.column_rules")

Source = tuple[str, str]  # (dataset id, column name)
Feeds = dict[str, set[Source]]  # a table's columns (lower case) -> the dataset columns each was made from
RESTRICTED_ROLES = ("data_engineer", "viewer", "public")  # owners and admins see everything
_LABEL_RANK = {"public": 0, "internal": 1, "confidential": 2, "restricted": 3}


def of_dataset(ds: Dataset) -> Feeds:
    names = [c["name"] for c in ds.columns or []]
    out: Feeds = {}
    for c in ds.columns or []:  # a calculated column also counts as the columns its formula reads
        read = {(ds.id, n) for n in names if quote(n) in c["sql"]} if c.get("sql") else set()
        out[c["name"].lower()] = {(ds.id, c["name"])} | read
    return out


def of_datasets(datasets: list[Dataset], con: duckdb.DuckDBPyConnection | None = None) -> dict[str, Feeds]:
    """The columns of every dataset, under each name a query may call it by. With the connection that runs the
    query, only the columns it can see: `SELECT *` leaves out the ones hidden from whoever it reads for."""
    names = table_names(datasets)
    visible = None if con is None else {(t.lower(), c.lower()) for t, c in con.execute("SELECT table_name, column_name FROM duckdb_columns()").fetchall()}
    out: dict[str, Feeds] = {}
    for d in datasets:
        view = view_name(d.id).lower()
        out[view] = out[names[d.id].lower()] = {c: s for c, s in of_dataset(d).items() if visible is None or (view, c) in visible}
    return out


def merged(tables: list[Feeds]) -> Feeds:
    out: Feeds = {}
    for t in tables:
        for column, sources in t.items():
            out[column] = out.get(column, set()) | sources
    return out


def joined(tables: list[Feeds], columns: list[str]) -> Feeds:
    """A join's result has both sides' columns. DuckDB numbers a name both have (`region`, `region_1`), so each
    such column counts as made from both."""
    both = merged(tables)
    anything = {s for sources in both.values() for s in sources}
    return {c.lower(): both.get(c.lower()) or both.get(re.sub(r"[_:]\d+$", "", c.lower()), anything) for c in columns}


def trace(sql: str, tables: dict[str, Feeds], columns: list[str]) -> Feeds:
    """What each column of a SELECT's result was made from. `columns` are the result's names as DuckDB gave them."""
    try:
        tree = parse_one(sql, read="duckdb")
    except (SqlglotError, RecursionError):  # it ran, so it read something: assume anything
        return _all(columns, {s for t in tables.values() for sources in t.values() for s in sources})
    for n in list(tree.find_all(exp.Count, exp.CountIf, exp.ApproxDistinct)):
        n.replace(exp.Count(this=exp.Star()))
    used = {t.name.lower(): tables[t.name.lower()] for t in tree.find_all(exp.Table) if t.name.lower() in tables}
    could_read = _mentioned(tree, used)
    if any(s.args.get("by_name") for s in tree.find_all(exp.SetOperation)):  # traced by position, matched by name
        return _all(columns, could_read)
    schema = {t: {c: "VARCHAR" for c in feeds} for t, feeds in used.items()}
    try:
        qualified = qualify(tree, schema=schema, dialect="duckdb", validate_qualify_columns=False)
        names = qualified.named_selects
        if len(names) != len(columns) or not all(map(_same_name, names, columns)) or len(set(names)) != len(names):
            return _all(columns, could_read)
        return {c.lower(): _leaves(lineage(n, qualified, schema=schema, dialect="duckdb"), used, could_read) for n, c in zip(names, columns)}
    except Exception:  # the tracer covers most of SQL, not all of it
        log.info("couldn't trace a query's columns; using every column it could read", exc_info=True)
        return _all(columns, could_read)


def _all(columns: list[str], sources: set[Source]) -> Feeds:
    return {c.lower(): set(sources) for c in columns}


def _same_name(traced: str, actual: str) -> bool:
    """The tracer calls an unnamed result `_col_0`; DuckDB names it after its text."""
    return traced.lower() == actual.lower() or re.fullmatch(r"_col_\d+", traced) is not None


def _mentioned(tree: exp.Expression, tables: dict[str, Feeds]) -> set[Source]:
    """Every column the query names. A star, a pattern or a whole row can be any column of its tables."""
    names = {c.name.lower() for c in tree.find_all(exp.Column)}
    rows = {t.alias_or_name.lower() for t in tree.find_all(exp.Table)}
    everything = _has_star(tree) or tree.find(exp.Columns) is not None or bool(names & rows)
    return {s for feeds in tables.values() for column, sources in feeds.items() if everything or column in names for s in sources}


def _has_star(e: exp.Expression) -> bool:
    return any(not isinstance(s.parent, exp.Count) for s in e.find_all(exp.Star))


def _reads(e: exp.Expression) -> bool:
    return _has_star(e) or e.find(exp.Column, exp.TableColumn, exp.Columns) is not None


def _leaves(node, tables: dict[str, Feeds], could_read: set[Source]) -> set[Source]:
    found: set[Source] = set()
    for n in node.walk():
        if n.downstream:
            continue
        if isinstance(n.source, exp.Table):
            column = exp.to_column(n.name, dialect="duckdb").name.lower()
            sources = tables.get(n.source.name.lower(), {}).get(column)
            if sources is None:
                return could_read
            found |= sources
        elif _reads(n.expression):  # something the tracer couldn't place
            return could_read
    return found


def carry_rules(db: Session, target: Dataset, feeds: Feeds, before: list[dict] | None = None) -> int:
    """Give the columns `target` didn't have `before` the strictest rules of what they were made from. Returns how
    many got one. The caller commits."""
    ws = target.workspace_id
    ids = {i for sources in feeds.values() for i, _ in sources}
    if not ids:
        return 0
    settled = {c["name"] for c in before or []}
    for model in (ColumnClassification, AccessGrant):  # a column that comes back keeps the rules it had
        settled |= set(db.scalars(select(model.column).where(model.dataset_id == target.id)))
    fresh = [c["name"] for c in target.columns or [] if c["name"] not in settled]
    if not fresh:
        return 0
    access = {role: access_for(db, ws, role) for role in RESTRICTED_ROLES}
    classes = {(c.dataset_id, c.column): c for c in db.scalars(select(ColumnClassification).where(
        ColumnClassification.dataset_id.in_(ids), ColumnClassification.status == "active"))}
    policies = [p.rules or {} for p in db.scalars(select(GovernancePolicy).where(
        GovernancePolicy.workspace_id == ws, GovernancePolicy.kind == "masking", GovernancePolicy.enabled.is_(True)))]

    def by_policy(c: ColumnClassification | None, role: str) -> str | None:
        found = [m for m in (policy_method(r, c.label, c.pii_type, role) for r in policies) if m] if c is not None else []
        return max(found, key=_STRENGTH.get, default=None)

    def rank(c: ColumnClassification) -> tuple:
        return (sum(_STRENGTH[m] + 1 for m in (by_policy(c, role) for role in access) if m), _LABEL_RANK.get(c.label, 0), c.pii_type or "")

    ruled = 0
    for name in fresh:
        sources = feeds.get(name.lower())
        if sources is None:  # not expected; the safe side is every rule there is
            sources = {s for all_of in feeds.values() for s in all_of}
        label = max((classes[s] for s in sources if s in classes), key=rank, default=None)
        if label is not None:
            db.add(ColumnClassification(
                workspace_id=ws, dataset_id=target.id, column=name, label=label.label, pii_type=label.pii_type, source=label.source,
                confidence=label.confidence, status="active", updated_by=label.updated_by))
        granted = False
        for role, theirs in access.items():
            want = max((m for m in (column_method(theirs, i, c) for i, c in sources) if m), key=_STRENGTH.get, default=None)
            have = by_policy(label, role)
            if want == have or (want and have and _STRENGTH[have] > _STRENGTH[want]):
                continue
            # "masked" is the strongest mask there is short of hiding, so it is never weaker than the original's.
            grant = "read" if want is None else "none" if want == "hide" else "masked"
            db.add(AccessGrant(workspace_id=ws, dataset_id=target.id, column=name, role=role, access=grant, created_by=target.created_by))
            granted = True
        ruled += bool(granted or label is not None)
    return ruled
