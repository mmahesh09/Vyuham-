"""Connections: what their user may do, and whose turn it is to refresh from them.

Four nullable columns, so the previous release keeps working against the new schema.

Revision ID: d6b2f8c1e974
Revises: c4a9e7d2b581
"""

import sqlalchemy as sa
from alembic import op

revision = "d6b2f8c1e974"
down_revision = "c4a9e7d2b581"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("connections", sa.Column("can_write", sa.Boolean(), nullable=True))
    op.add_column("connections", sa.Column("on_replica", sa.Boolean(), nullable=True))
    op.add_column("connections", sa.Column("sync_token", sa.String(32), nullable=True))
    op.add_column("connections", sa.Column("sync_until", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    for column in ("sync_until", "sync_token", "on_replica", "can_write"):
        op.drop_column("connections", column)
