"""trusted_companies: companies that agreed to appear on the website

Revision ID: d2f7a9c4e618
Revises: c8e1b5d3f720
"""

import sqlalchemy as sa
from alembic import op

revision = "d2f7a9c4e618"
down_revision = "c8e1b5d3f720"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "trusted_companies",
        sa.Column("id", sa.String(32), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("website_url", sa.String(2100), nullable=False),
        sa.Column("description", sa.String(300), nullable=True),
        sa.Column("case_study_url", sa.String(2100), nullable=True),
        sa.Column("logo", sa.LargeBinary(), nullable=True),
        sa.Column("logo_type", sa.String(20), nullable=True),
        sa.Column("logo_version", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("visible", sa.Boolean(), nullable=False),
        sa.Column("permission_by", sa.String(200), nullable=True),
        sa.Column("permission_on", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("trusted_companies")
