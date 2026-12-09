"""login history and required two-factor sign-in for admins

Revision ID: a1d5e7c9f240
Revises: f945d8e305ab
Create Date: 2026-12-09 12:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a1d5e7c9f240"
down_revision: Union[str, None] = "f945d8e305ab"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "login_events",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("user.id", ondelete="CASCADE"), nullable=False),
        sa.Column("session_id", sa.String(64), nullable=False, unique=True),
        sa.Column("ip_address", sa.String(64)),
        sa.Column("ip_network", sa.String(64)),
        sa.Column("device", sa.String(80), nullable=False),
        sa.Column("new_device", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("suspicious", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("reasons", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_login_events_user_id", "login_events", ["user_id"])
    op.create_index("ix_login_events_created_at", "login_events", ["created_at"])
    with op.batch_alter_table("organizations") as batch:
        batch.add_column(sa.Column("require_admin_mfa", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    with op.batch_alter_table("organizations") as batch:
        batch.drop_column("require_admin_mfa")
    op.drop_index("ix_login_events_created_at", "login_events")
    op.drop_index("ix_login_events_user_id", "login_events")
    op.drop_table("login_events")
