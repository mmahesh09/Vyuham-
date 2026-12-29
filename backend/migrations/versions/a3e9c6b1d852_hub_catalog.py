"""Vyuham Hub: the plugin catalogue (publishers, plugins, versions). Additive.

Shared by every workspace, so there is no row-level security here. The rows are written by app/hub/registry.py.

Revision ID: a3e9c6b1d852
Revises: f1d7a4c9b683
"""

import sqlalchemy as sa
from alembic import op

from app.db import JSONType

revision = "a3e9c6b1d852"
down_revision = "f1d7a4c9b683"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "plugin_publishers",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("slug", sa.String(40), nullable=False, unique=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("organization_id", sa.String(32), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True),
        sa.Column("website", sa.String(500), nullable=True),
        sa.Column("suspended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_plugin_publishers_organization_id", "plugin_publishers", ["organization_id"])
    op.create_table(
        "plugins",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("slug", sa.String(40), nullable=False, unique=True),
        sa.Column("publisher_id", sa.String(32), sa.ForeignKey("plugin_publishers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("description", sa.String(200), nullable=False),
        sa.Column("category", sa.String(24), nullable=False),
        sa.Column("more_categories", JSONType, nullable=False),
        sa.Column("documentation_url", sa.String(500), nullable=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("today", sa.String(300), nullable=True),
        sa.Column("latest_version", sa.String(32), nullable=True),
        sa.Column("builtin", sa.Boolean(), nullable=False),
        sa.Column("listed", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_plugins_publisher_id", "plugins", ["publisher_id"])
    op.create_index("ix_plugins_category", "plugins", ["category"])
    op.create_table(
        "plugin_versions",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("plugin_id", sa.String(32), sa.ForeignKey("plugins.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version", sa.String(32), nullable=False),
        sa.Column("manifest", JSONType, nullable=False),
        sa.Column("checksum", sa.String(64), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("plugin_id", "version"),
    )


def downgrade() -> None:
    op.drop_table("plugin_versions")
    op.drop_table("plugins")
    op.drop_table("plugin_publishers")
