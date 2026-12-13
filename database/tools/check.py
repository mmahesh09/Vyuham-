"""Check a Vyuham database is safe to run the API against. Read-only: it changes nothing.

Connects as the API does (its DATABASE_URL) and checks:
  role        the role isn't SUPERUSER or BYPASSRLS, so row-level security applies to it
  grants      it can read and write every table in public
  rls         every table in backend/app/rls.py PROTECTED has RLS enabled and forced, with its policy
  probe       a transaction bound to no workspace, or to one that doesn't exist, sees no tenant rows
  migrations  the database is at the newest Alembic revision
  pgvector    the vector extension is installed (a warning only: nothing needs it yet)

    python database/tools/check.py --api-url "$DATABASE_URL"
    python database/dbctl.py check                      # the local compose or native database

Exits 1 if any check fails. Run it with the backend's Python (SQLAlchemy, psycopg, Alembic).
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from sqlalchemy import create_engine, text  # noqa: E402

from app.rls import POLICY, PROTECTED  # noqa: E402

PROBE_TABLE = "datasets"


def _sa(url: str) -> str:
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _head() -> str | None:
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    heads = ScriptDirectory.from_config(cfg).get_heads()
    return heads[0] if len(heads) == 1 else None


def run(url: str) -> list[tuple[str, str, str]]:
    """[(status, check, detail)] with status PASS | FAIL | WARN."""
    out: list[tuple[str, str, str]] = []
    eng = create_engine(_sa(url))
    try:
        with eng.connect() as c:
            who, sup, byp = c.execute(text(
                "SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user")).one()
            ok = not (sup or byp)
            out.append(("PASS" if ok else "FAIL", "role",
                        f"{who}: " + ("RLS applies" if ok else "SUPERUSER or BYPASSRLS, so RLS is skipped. Connect as vyuham_api (database/prod/roles.sql)")))

            missing = c.execute(text(
                "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                "WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') "
                "AND NOT has_table_privilege(c.oid, 'SELECT, INSERT, UPDATE, DELETE') ORDER BY 1")).scalars().all()
            out.append(("FAIL" if missing else "PASS", "grants",
                        f"no read/write on: {', '.join(missing)}. Rerun database/prod/roles.sql" if missing else "read/write on every table"))

            rows = c.execute(text(
                "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity, "
                "EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname AND p.policyname = :pol) "
                "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                "WHERE n.nspname = 'public' AND c.relname = ANY(:tables)"), {"pol": POLICY, "tables": list(PROTECTED)}).all()
            found = {r[0]: r for r in rows}
            bad = sorted(t for t in PROTECTED if t not in found or not all(found[t][1:]))
            out.append(("FAIL" if bad else "PASS", "rls",
                        f"not enabled, forced and with {POLICY}: {', '.join(bad)}" if bad else f"{len(PROTECTED)} tables protected"))

            leaks = []
            with eng.begin() as p:  # the policy lets app.bypass_rls = on see every row: is there anything to hide?
                p.execute(text("SELECT set_config('app.bypass_rls', 'on', true)"))
                total = p.execute(text(f'SELECT count(*) FROM "{PROBE_TABLE}"')).scalar()  # nosec B608 - constant table name
            for ws in ("", "check-py-no-such-workspace"):
                with eng.begin() as p:  # set_config(..., true) lasts one transaction, as in the API
                    p.execute(text("SELECT set_config('app.workspace_id', :ws, true), set_config('app.bypass_rls', 'off', true)"), {"ws": ws})
                    n = p.execute(text(f'SELECT count(*) FROM "{PROBE_TABLE}"')).scalar()  # nosec B608 - constant table name
                if n:
                    leaks.append(f"{n} {PROBE_TABLE} rows with workspace {ws or '(unset)'!s}")
            if leaks:
                out.append(("FAIL", "probe", "; ".join(leaks)))
            elif not total:
                out.append(("WARN", "probe", f"{PROBE_TABLE} is empty, so nothing was hidden or shown; the role and rls checks still apply"))
            else:
                out.append(("PASS", "probe", f"{total} {PROBE_TABLE} rows exist; none visible outside a bound workspace"))

            current = c.execute(text("SELECT version_num FROM alembic_version")).scalar()
            head = _head()
            if head is None:
                out.append(("WARN", "migrations", f"at {current}; the code has several heads, so it can't compare"))
            else:
                out.append(("PASS" if current == head else "FAIL", "migrations",
                            f"at head {head}" if current == head else f"at {current}, code head is {head}: run alembic upgrade head"))

            has_vector = c.execute(text("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')")).scalar()
            out.append(("PASS" if has_vector else "WARN", "pgvector", "installed" if has_vector else "not installed (not needed yet)"))
    finally:
        eng.dispose()
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--api-url", default=os.environ.get("DATABASE_URL"), help="the API's DATABASE_URL (default: $DATABASE_URL)")
    args = ap.parse_args()
    if not args.api_url or not args.api_url.startswith(("postgres", "postgresql")):
        print("Give the API's Postgres URL: --api-url or DATABASE_URL")
        return 2
    try:
        results = run(args.api_url)
    except Exception as e:  # can't connect, missing alembic_version, ...
        print(f"FAIL  connect     {str(e).splitlines()[0]}")
        return 1
    for status, name, detail in results:
        print(f"{status:<5} {name:<11} {detail}")
    return 1 if any(s == "FAIL" for s, _, _ in results) else 0


if __name__ == "__main__":
    sys.exit(main())
