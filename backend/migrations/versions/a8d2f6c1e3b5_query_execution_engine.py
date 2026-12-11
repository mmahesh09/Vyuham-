"""query_executions: which engine answered

Engines plan, E1: query_executions.engine names the engine that ran the query (duckdb today) and
fallback_from the engine it took over from after a failover (none until E2). Both nullable; older
rows stay as they are.

Revision ID: a8d2f6c1e3b5
Revises: f1b7c3e9a2d4
"""

import sqlalchemy as sa
from alembic import op

revision = "a8d2f6c1e3b5"
down_revision = "f1b7c3e9a2d4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("query_executions") as b:
        b.add_column(sa.Column("engine", sa.String(16), nullable=True))
        b.add_column(sa.Column("fallback_from", sa.String(16), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("query_executions") as b:
        b.drop_column("fallback_from")
        b.drop_column("engine")
