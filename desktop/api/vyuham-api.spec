# PyInstaller build of the API for the desktop app: one folder, vyuham-api.exe plus its libraries.
# Built by `npm run build:api` (desktop/scripts/build.mjs) with backend/.venv; output goes to desktop/resources/api.
# The app imports many modules lazily (routers, connectors, engines, SQL dialects), so whole packages are collected.
from pathlib import Path

from PyInstaller.utils.hooks import collect_all, collect_submodules

backend = Path(SPECPATH).resolve().parent.parent / "backend"

datas = [
    (str(backend / "migrations"), "migrations"),
    (str(backend / "app" / "plans.json"), "app"),
    (str(backend / "app" / "site_content.json"), "app"),
]
binaries = []
hiddenimports = collect_submodules("app") + collect_submodules("uvicorn") + collect_submodules("sqlglot")
hiddenimports += ["pymysql", "pymssql", "psycopg", "sqlalchemy.dialects.sqlite", "sqlalchemy.dialects.postgresql",
                  "sqlalchemy.dialects.mysql", "sqlalchemy.dialects.mssql", "alembic.runtime.migration"]
for pkg in ("datafusion", "duckdb", "croniter"):
    d, b, h = collect_all(pkg)
    datas += d
    binaries += b
    hiddenimports += h

a = Analysis(
    [str(backend / "app" / "desktop_main.py")],
    pathex=[str(backend)],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    # Chromium PDF fallback is off in the desktop app; the rest are never used there.
    excludes=["playwright", "tkinter", "flower", "pytest", "IPython"],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="vyuham-api", console=True, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name="api", upx=False)
