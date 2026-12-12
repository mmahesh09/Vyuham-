import os
from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from app import models  # noqa: F401  (registers tables on Base.metadata)
from app.config import get_settings
from app.db import Base

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata
def _migrations_url() -> str:
    """Migrations run as the schema owner. The API itself connects as a role without BYPASSRLS
    (DEPLOY.md, "Render"), which can't create tables, so MIGRATIONS_DATABASE_URL may name the owner."""
    url = os.environ.get("MIGRATIONS_DATABASE_URL") or get_settings().database_url
    for prefix in ("postgres://", "postgresql://"):  # managed Postgres URLs, as Settings does
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


DATABASE_URL = _migrations_url()
# One migrator at a time: every API container runs `alembic upgrade head` when it starts (Dockerfile), so with
# several replicas the others wait here and then find nothing to do.
MIGRATION_LOCK_ID = 720_261_212
# A migration that can't get a table lock quickly fails instead of queueing: while it waits, every query on that
# table queues behind it, which is an outage. A failed migration stops the deploy; the old version keeps serving.
LOCK_TIMEOUT = os.environ.get("MIGRATION_LOCK_TIMEOUT", "10s")


def run_migrations_offline() -> None:
    context.configure(
        url=DATABASE_URL,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=DATABASE_URL.startswith("sqlite"),
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = create_engine(DATABASE_URL, poolclass=pool.NullPool)
    with connectable.connect() as connection:
        if connection.dialect.name == "postgresql":
            # Session-level, so they hold across every migration, including CONCURRENTLY steps run outside the
            # transaction. The advisory lock is taken first: lock_timeout would cut that wait short too.
            # Needs a direct (unpooled) connection, as MIGRATIONS_DATABASE_URL is (DEPLOY.md, "Render").
            connection.exec_driver_sql(f"SELECT pg_advisory_lock({MIGRATION_LOCK_ID})")
            connection.exec_driver_sql("SELECT set_config('lock_timeout', %s, false)", (LOCK_TIMEOUT,))
            connection.commit()
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            render_as_batch=connection.dialect.name == "sqlite",
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
