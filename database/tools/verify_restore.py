"""Read-only: prove a restored database holds exactly what the original does.

    SOURCE_URL=postgresql://...  RESTORED_URL=postgresql://...  python database/tools/verify_restore.py
    add  --export vyuham-export.zip  to also check a downloaded account export against the restored `datasets` rows

Compares every table in `public`: row count and a checksum over all rows. Both sessions are read-only. Point SOURCE_URL
at a Neon branch made for the backup, not at live production: rows written after the dump would show as differences.
Exit code 0 = everything matches, 1 = something differs, 2 = couldn't compare.
"""

from __future__ import annotations

import argparse
import csv
import io
import os
import sys
import zipfile

import psycopg
from psycopg import sql

csv.field_size_limit(2**31 - 1)


def connect(name: str) -> psycopg.Connection:
    url = os.environ.get(name)
    if not url:
        sys.exit(f"set {name}")
    con = psycopg.connect(url.replace("postgresql+psycopg://", "postgresql://", 1), autocommit=True)
    con.execute("SET default_transaction_read_only = on")
    con.execute("SET row_security = off")  # a role that row-level security would filter gets an error, not fewer rows
    con.execute("SET timezone = 'UTC'")  # the checksum reads timestamps as text
    return con


def tables(con: psycopg.Connection) -> list[str]:
    return [r[0] for r in con.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")]


def fingerprint(con: psycopg.Connection, table: str) -> tuple[int, str]:
    q = sql.SQL("SELECT count(*), coalesce(md5(string_agg(h, '' ORDER BY h)), '') FROM (SELECT md5(t::text) AS h FROM public.{} t) s")
    return con.execute(q.format(sql.Identifier(table))).fetchone()  # type: ignore[return-value]


def compare(a: psycopg.Connection, b: psycopg.Connection) -> int:
    left, right = tables(a), tables(b)
    if not left:
        print("SOURCE_URL has no tables in public: wrong database?")
        return 1
    bad = rows = 0
    for t in sorted({*left, *right}):
        if t not in left or t not in right:
            print(f"DIFFERS  {t}: only in the {'source' if t in left else 'restored copy'}")
            bad += 1
            continue
        x, y = fingerprint(a, t), fingerprint(b, t)
        rows += x[0]
        if x != y:
            print(f"DIFFERS  {t}: {x[0]} rows in the source, {y[0]} restored" + ("" if x[0] != y[0] else ", different contents"))
            bad += 1
    print(f"{len(left)} tables, {rows} rows compared; {bad} differ")
    return bad


def check_export(con: psycopg.Connection, path: str) -> int:
    """Each CSV in the export must have as many rows as the dataset of that name says it has."""
    want: dict[str, set[int]] = {}
    for name, n in con.execute("SELECT name, row_count FROM datasets"):
        safe = "".join(ch if ch.isalnum() or ch in " -_." else "_" for ch in name)[:80]  # as routers/account.py names them
        want.setdefault(safe, set()).add(n)
    bad = seen = 0
    with zipfile.ZipFile(path) as z:
        if z.testzip() is not None:
            print("DIFFERS  the ZIP is damaged; download it again")
            return 1
        names = [n for n in z.namelist() if n.startswith("datasets/") and n.endswith(".csv")]
        for n in names:
            with z.open(n) as f:
                rows = max(sum(1 for _ in csv.reader(io.TextIOWrapper(f, encoding="utf-8", newline=""))) - 1, 0)
            key = n.removeprefix("datasets/").removesuffix(".csv")
            seen += 1
            if rows not in want.get(key, set()):
                print(f"DIFFERS  {n}: {rows} rows, the database says {sorted(want.get(key, set())) or 'no such dataset'}")
                bad += 1
        if len(set(names)) != len(names):
            print("DIFFERS  two datasets share a name, so unzipping keeps only one; rename one and export again")
            bad += 1
    print(f"export: {seen} datasets checked; {bad} differ")
    return bad


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--export", help="an account export ZIP to check against the restored database")
    args = ap.parse_args()
    try:
        with connect("SOURCE_URL") as a, connect("RESTORED_URL") as b:
            bad = compare(a, b)
            if args.export:
                bad += check_export(b, args.export)
    except (psycopg.Error, OSError, zipfile.BadZipFile) as e:
        print(f"couldn't compare: {e}")
        return 2
    print("RESTORE VERIFIED" if not bad else "RESTORE NOT VERIFIED")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
