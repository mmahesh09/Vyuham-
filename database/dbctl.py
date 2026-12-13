"""Local Postgres for Vyuham: start it, set up roles, migrate, seed, reset and open psql.

Run with the backend's Python (it has SQLAlchemy, psycopg and Alembic):

    backend/.venv/Scripts/python database/dbctl.py up --email you@example.com     # Windows
    backend/.venv/bin/python     database/dbctl.py up --email you@example.com     # macOS / Linux

Commands
    up       start db + redis (Docker), apply database/init, migrate, and seed when --email is given
    init     apply database/init/*.sql (extensions, the vyuham_api role and its grants); idempotent
    migrate  alembic upgrade head, as the owner
    seed     load the demo workspace for an account that already signed up (--email)
    reset    drop every table and start over (local servers only; asks first unless --yes)
    psql     open psql as the owner
    docs     regenerate database/docs from the models
    check    read-only safety check as the API's role (tools/check.py): RLS, grants, migrations
    backup   pg_dump -Fc into BACKUP_DIR, verified, kept KEEP_DAYS days; copied to BACKUP_S3_URI if set
    restore  pg_restore a backup (asks first); --to NAME restores into another database instead

Two modes:
    Docker (default when `docker compose` works): the `db` service from docker-compose.yml. The seed runs inside
        the backend container, so its Parquet files land in the app's data volume.
    Native (--native, or when Docker isn't available): any Postgres you point at with DB_ADMIN_URL. The seed
        writes Parquet files under the backend's DATA_DIR.

Connection settings (environment):
    DB_PORT       host port of the compose db (default 5432); set e.g. 5433 when a native Postgres has 5432
    DB_ADMIN_URL  the owner, used for roles and migrations   default postgresql://app:app@localhost:5432/app
    DB_API_URL    what the API connects as (RLS applies)     default postgresql://vyuham_api:vyuham_api@localhost:5432/app
    BACKUP_DIR    where backups go (default database/backups, git-ignored); KEEP_DAYS (default 14)
    BACKUP_S3_URI also copy each backup there with the aws CLI, e.g. s3://bucket/vyuham/db
"""

from __future__ import annotations

import argparse
import os
import time
from datetime import datetime, timezone
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
INIT = ROOT / "database" / "init"
PORT = os.environ.get("DB_PORT", "5432")  # the compose db's host port (docker-compose.yml)
ADMIN_URL = os.environ.get("DB_ADMIN_URL", f"postgresql://app:app@localhost:{PORT}/app")
API_URL = os.environ.get("DB_API_URL", f"postgresql://vyuham_api:vyuham_api@localhost:{PORT}/app")
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "db"}
BACKUP_DIR = Path(os.environ.get("BACKUP_DIR", ROOT / "database" / "backups"))
KEEP_DAYS = int(os.environ.get("KEEP_DAYS", "14"))


def _sa(url: str) -> str:
    """SQLAlchemy URL with the psycopg 3 driver the backend uses."""
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _run(cmd: list[str], **kw) -> None:
    print("$ " + " ".join(cmd))
    subprocess.run(cmd, check=True, **kw)


def _docker() -> bool:
    if not shutil.which("docker"):
        return False
    return subprocess.run(["docker", "compose", "version"], capture_output=True).returncode == 0 and \
        subprocess.run(["docker", "info"], capture_output=True).returncode == 0


def _mode(args) -> str:
    if args.native:
        return "native"
    if _docker():
        return "docker"
    print("Docker isn't running: using native mode (DB_ADMIN_URL). Pass --native to skip this check.")
    return "native"


def _engine(url: str):
    from sqlalchemy import create_engine

    return create_engine(_sa(url), isolation_level="AUTOCOMMIT")


def cmd_init(args) -> None:
    from sqlalchemy import text

    eng = _engine(ADMIN_URL)
    with eng.connect() as c:
        for f in sorted(INIT.glob("*.sql")):
            try:
                c.exec_driver_sql(f.read_text(encoding="utf-8"))
                print(f"applied {f.name}")
            except Exception as e:  # pgvector may be missing on a native server; nothing needs it yet
                if f.name.startswith("01-extensions"):
                    print(f"warning: {f.name} failed ({str(e).splitlines()[0]}); continuing without it")
                else:
                    raise
        who = c.execute(text("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'vyuham_api'")).first()
    eng.dispose()
    if who is None or who.rolsuper or who.rolbypassrls:
        sys.exit("vyuham_api is missing or can bypass row-level security: check database/init/02-roles.sql")
    print("vyuham_api ready (no SUPERUSER, no BYPASSRLS)")


def cmd_migrate(args) -> None:
    env = {**os.environ, "DATABASE_URL": _sa(API_URL), "MIGRATIONS_DATABASE_URL": _sa(ADMIN_URL)}
    _run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BACKEND, env=env)


def cmd_seed(args) -> None:
    if not args.email:
        sys.exit("seed needs --email: an account that already signed up in the app")
    if _mode(args) == "docker":
        # Inside the backend container: same DATABASE_URL (vyuham_api) and data volume as the running API.
        _run(["docker", "compose", "up", "-d", "--wait", "backend"], cwd=ROOT)
        _run(["docker", "compose", "exec", "-T", "backend", "python", "/database/seed/demo.py",
              "--email", args.email, "--demo-dir", "/demo"], cwd=ROOT)
    else:
        env = {**os.environ, "DATABASE_URL": _sa(API_URL)}
        _run([sys.executable, str(ROOT / "database" / "seed" / "demo.py"), "--email", args.email], cwd=BACKEND, env=env)


def cmd_up(args) -> None:
    if _mode(args) == "docker":
        # db-init (a compose service) applies database/init before the backend starts.
        _run(["docker", "compose", "up", "-d", "--wait", "db", "redis", "db-init"], cwd=ROOT)
    else:
        cmd_init(args)
    cmd_migrate(args)
    if args.email:
        cmd_seed(args)
    else:
        print("Skipped the seed: sign up in the app, then run `dbctl.py seed --email you@example.com`.")
    print(f"\nPostgres ready. Point the backend at it:\n  DATABASE_URL={_sa(API_URL)}\n  MIGRATIONS_DATABASE_URL={_sa(ADMIN_URL)}")


def cmd_reset(args) -> None:
    host = urlsplit(ADMIN_URL).hostname or ""
    if host not in LOCAL_HOSTS:
        sys.exit(f"reset only runs against a local server, not {host}")
    db = urlsplit(ADMIN_URL).path.lstrip("/")
    if not args.yes and input(f"Drop every table in '{db}' on {host}? Type the database name to confirm: ").strip() != db:
        sys.exit("cancelled")
    eng = _engine(ADMIN_URL)
    with eng.connect() as c:
        owner = c.exec_driver_sql("SELECT current_user").scalar()
        c.exec_driver_sql("DROP SCHEMA public CASCADE")
        c.exec_driver_sql(f'CREATE SCHEMA public AUTHORIZATION "{owner}"')
        c.exec_driver_sql("GRANT USAGE ON SCHEMA public TO PUBLIC")
    eng.dispose()
    print(f"dropped and recreated schema public in {db}")
    cmd_init(args)
    cmd_migrate(args)


def cmd_psql(args) -> None:
    if _mode(args) == "docker":
        os.execvp("docker", ["docker", "compose", "exec", "db", "psql", "-U", "app", "app"])
    psql = shutil.which("psql") or sys.exit("psql isn't on PATH")
    sys.exit(subprocess.call([psql, ADMIN_URL]))


def cmd_docs(args) -> None:
    _run([sys.executable, str(ROOT / "database" / "tools" / "gen_docs.py")], cwd=BACKEND)


def cmd_check(args) -> None:
    sys.exit(subprocess.call([sys.executable, str(ROOT / "database" / "tools" / "check.py"), "--api-url", API_URL], cwd=BACKEND))


def _db_name() -> str:
    return urlsplit(ADMIN_URL).path.lstrip("/")


def _pg(tool: str, docker: bool, args: list[str], **kw) -> subprocess.CompletedProcess:
    """Run pg_dump / pg_restore / psql: inside the db container (no host port needed) or from PATH."""
    if docker:
        cmd = ["docker", "compose", "exec", "-T", "db", tool, "-U", "app", *args]
    else:
        exe = shutil.which(tool) or sys.exit(f"{tool} isn't on PATH (it comes with the PostgreSQL client tools)")
        cmd = [exe, *args]
    return subprocess.run(cmd, cwd=ROOT, **kw)


def cmd_backup(args) -> None:
    docker = _mode(args) == "docker"
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    db = _db_name()
    path = BACKUP_DIR / f"{db}-{datetime.now(timezone.utc):%Y-%m-%dT%H%MZ}.dump"
    with open(path, "wb") as f:
        r = _pg("pg_dump", docker, ["-Fc", db] if docker else ["-Fc", ADMIN_URL], stdout=f)
    # A backup that can't be read back is worse than none: it looks fine until the day it's needed.
    ok = r.returncode == 0 and path.stat().st_size > 0
    if ok:
        with open(path, "rb") as f:
            ok = _pg("pg_restore", docker, ["--list"] if docker else ["--list", str(path)], stdin=f, capture_output=True).returncode == 0
    if not ok:
        path.unlink(missing_ok=True)
        sys.exit(f"backup failed or unreadable; removed {path.name}. Check disk space and that the database is up.")
    print(f"wrote {path} ({path.stat().st_size / 1e6:.1f} MB), verified")
    cutoff = time.time() - KEEP_DAYS * 86400
    for old in BACKUP_DIR.glob(f"{db}-*.dump"):
        if old.stat().st_mtime < cutoff:
            old.unlink()
            print(f"removed {old.name} (older than {KEEP_DAYS} days)")
    s3 = os.environ.get("BACKUP_S3_URI")
    if s3:
        aws = shutil.which("aws") or sys.exit("BACKUP_S3_URI is set but the aws CLI isn't on PATH")
        _run([aws, "s3", "cp", str(path), f"{s3.rstrip('/')}/{path.name}"])


def cmd_restore(args) -> None:
    if not args.file:
        sys.exit("restore needs --file: a .dump written by `dbctl.py backup`")
    path = Path(args.file)
    if not path.is_file():
        sys.exit(f"no such file: {path}")
    host = urlsplit(ADMIN_URL).hostname or ""
    if host not in LOCAL_HOSTS:
        sys.exit(f"restore only runs against a local server, not {host}. Managed Postgres restores from its own backups (Neon: branch from a point in time).")
    docker = _mode(args) == "docker"
    target = args.to or _db_name()
    if args.to:
        r = _pg("psql", docker, (["-d", _db_name()] if docker else [ADMIN_URL]) + ["-qAtc", f"SELECT 1 FROM pg_database WHERE datname = '{target}'"],
                capture_output=True, text=True)
        if r.stdout.strip() != "1":
            _pg("psql", docker, (["-d", _db_name()] if docker else [ADMIN_URL]) + ["-qc", f'CREATE DATABASE "{target}"'], check=True)
    elif not args.yes and input(f"Replace everything in '{target}' with {path.name}? Type the database name to confirm: ").strip() != target:
        sys.exit("cancelled")
    dest = ["-d", target] if docker else ["-d", ADMIN_URL.rsplit("/", 1)[0] + "/" + target]
    with open(path, "rb") as f:
        r = _pg("pg_restore", docker, ["--clean", "--if-exists", "--single-transaction", "--exit-on-error", *dest] + ([] if docker else [str(path)]),
                stdin=f if docker else None)
    if r.returncode != 0:
        sys.exit("restore failed; with --single-transaction nothing was changed")
    print(f"restored {path.name} into {target}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["up", "init", "migrate", "seed", "reset", "psql", "docs", "check", "backup", "restore"])
    ap.add_argument("--email", help="seed the demo workspace for this (already signed-up) account")
    ap.add_argument("--native", action="store_true", help="use DB_ADMIN_URL instead of the compose db service")
    ap.add_argument("--yes", action="store_true", help="reset or restore without asking")
    ap.add_argument("--file", help="restore: the .dump to restore")
    ap.add_argument("--to", help="restore: into this database (created if missing) instead of the main one")
    args = ap.parse_args()
    {"up": cmd_up, "init": cmd_init, "migrate": cmd_migrate, "seed": cmd_seed, "reset": cmd_reset,
     "psql": cmd_psql, "docs": cmd_docs, "check": cmd_check, "backup": cmd_backup, "restore": cmd_restore}[args.command](args)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as e:
        sys.exit(e.returncode)
