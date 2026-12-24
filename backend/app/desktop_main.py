"""Entry point for the desktop app (desktop/): migrate the local SQLite database, then serve the API.

The Electron shell starts this as vyuham-api.exe (a PyInstaller build, desktop/api/vyuham-api.spec) with
DATABASE_URL, DATA_DIR and the secrets in its environment, and waits for /health/ready.
It listens on 127.0.0.1 only: nothing outside this PC can reach it.
"""

import os
import sys
from pathlib import Path


def _bundle_dir() -> Path:
    """Where alembic.ini and migrations/ are: the PyInstaller bundle, or backend/ when run from source."""
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    return Path(__file__).resolve().parent.parent


def migrate() -> None:
    from alembic import command
    from alembic.config import Config

    cfg = Config()  # no ini file: its logging section would reset the app's logging
    cfg.set_main_option("script_location", str(_bundle_dir() / "migrations"))
    command.upgrade(cfg, "head")


def main() -> None:
    import uvicorn

    migrate()
    from app.main import app

    port = int(os.environ.get("VYUHAM_API_PORT", "47821"))
    uvicorn.run(app, host="127.0.0.1", port=port, workers=1, log_level="info")


if __name__ == "__main__":
    main()
