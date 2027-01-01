"""integration_status_changes: statuses staff set on the website's integration grid

One row per change, never edited, so the table is also the record of who changed what and why.

Revision ID: c8e1b5d3f720
Revises: a7c4e2f9b183
"""

import sqlalchemy as sa
from alembic import op

revision = "c8e1b5d3f720"
down_revision = "a7c4e2f9b183"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "integration_status_changes",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("integration_id", sa.String(40), nullable=False),
        sa.Column("status", sa.String(16), nullable=True),
        sa.Column("note", sa.String(500), nullable=False),
        sa.Column("changed_by", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["changed_by"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_integration_status_changes_integration_id", "integration_status_changes", ["integration_id"])


def downgrade() -> None:
    op.drop_table("integration_status_changes")
