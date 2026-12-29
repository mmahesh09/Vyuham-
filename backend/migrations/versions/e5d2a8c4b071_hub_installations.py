"""Vyuham Hub: installations, their settings, permissions, jobs and history; Python environments. Additive.

Revision ID: e5d2a8c4b071
Revises: c7e1b4a9f362
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "e5d2a8c4b071"
down_revision = "c7e1b4a9f362"
branch_labels = None
depends_on = None
POLICY = "tenant_isolation"
JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")
TABLES = (
    "plugin_installations", "plugin_configurations", "plugin_permissions", "plugin_jobs", "plugin_events",
    "python_environments", "python_packages", "python_builds",
)


def _id() -> sa.Column:
    return sa.Column("id", sa.String(32), primary_key=True)


def _ref(name: str, target: str, ondelete: str = "CASCADE", nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.String(32), sa.ForeignKey(target, ondelete=ondelete), nullable=nullable)


def _user(name: str) -> sa.Column:
    return sa.Column(name, sa.String(64), sa.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)


def _at(name: str, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def upgrade() -> None:
    op.add_column("plugin_publishers", _at("approved_at", True))
    op.add_column("plugins", sa.Column("blocked_reason", sa.String(300), nullable=True))
    op.add_column("plugin_versions", sa.Column("review_note", sa.String(500), nullable=True))
    with op.batch_alter_table("plugin_versions") as batch:
        batch.add_column(sa.Column("submitted_by", sa.String(64), nullable=True))
        batch.create_foreign_key("fk_plugin_versions_submitted_by_user", "user", ["submitted_by"], ["id"], ondelete="SET NULL")

    op.create_table(
        "plugin_installations", _id(), _ref("workspace_id", "workspaces.id"), _ref("plugin_id", "plugins.id", "RESTRICT"),
        sa.Column("state", sa.String(20), nullable=False),
        sa.Column("version", sa.String(32), nullable=False),
        sa.Column("previous_version", sa.String(32), nullable=True),
        sa.Column("error", sa.String(500), nullable=True),
        sa.Column("health", sa.String(8), nullable=False),
        sa.Column("health_detail", sa.String(500), nullable=True),
        _at("health_checked_at", True), _user("created_by"), _at("created_at"), _at("updated_at"),
        sa.UniqueConstraint("workspace_id", "plugin_id"),
    )
    op.create_table(
        "plugin_configurations", _id(), _ref("workspace_id", "workspaces.id"), _ref("installation_id", "plugin_installations.id"),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("values", JSON, nullable=False),
        _user("created_by"), _at("created_at"),
        sa.UniqueConstraint("installation_id", "revision"),
    )
    op.create_table(
        "plugin_permissions", _id(), _ref("workspace_id", "workspaces.id"), _ref("installation_id", "plugin_installations.id"),
        sa.Column("scope", sa.String(40), nullable=False),
        _user("approved_by"), _at("approved_at", True), _at("created_at"),
        sa.UniqueConstraint("installation_id", "scope"),
    )
    op.create_table(
        "plugin_jobs", _id(), _ref("workspace_id", "workspaces.id"), _ref("plugin_id", "plugins.id"),
        _ref("installation_id", "plugin_installations.id", "SET NULL", True),
        sa.Column("action", sa.String(16), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("steps", JSON, nullable=False),
        sa.Column("error", sa.String(500), nullable=True),
        _user("created_by"), _at("created_at"), _at("started_at", True), _at("finished_at", True),
    )
    op.create_table(
        "plugin_events", _id(), _ref("workspace_id", "workspaces.id"), _ref("plugin_id", "plugins.id"),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("message", sa.String(500), nullable=False),
        _user("user_id"), _at("created_at"),
    )
    op.create_table(
        "python_environments", _id(), _ref("workspace_id", "workspaces.id"), _ref("project_id", "projects.id", "SET NULL", True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("python_version", sa.String(8), nullable=False),
        sa.Column("active_build_id", sa.String(32), nullable=True),
        _user("created_by"), _at("created_at"), _at("updated_at"),
        sa.UniqueConstraint("workspace_id", "name"),
    )
    op.create_table(
        "python_packages", _id(), _ref("workspace_id", "workspaces.id"), _ref("environment_id", "python_environments.id"),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("version", sa.String(64), nullable=False),
        sa.Column("facts", JSON, nullable=False),
        _user("added_by"), _at("created_at"),
        sa.UniqueConstraint("environment_id", "name"),
    )
    op.create_table(
        "python_builds", _id(), _ref("workspace_id", "workspaces.id"), _ref("environment_id", "python_environments.id"),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("packages", JSON, nullable=False),
        sa.Column("lock", JSON, nullable=True),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("error", sa.String(2000), nullable=True),
        sa.Column("size_bytes", sa.BigInteger(), nullable=True),
        _user("created_by"), _at("created_at"), _at("finished_at", True),
        sa.UniqueConstraint("environment_id", "number"),
    )
    for table, column in (
        *((t, "workspace_id") for t in TABLES if t != "plugin_events"),
        ("plugin_installations", "plugin_id"), ("plugin_jobs", "plugin_id"), ("plugin_jobs", "installation_id"),
        ("plugin_events", "plugin_id"), ("python_environments", "project_id"),
    ):
        op.create_index(f"ix_{table}_{column}", table, [column])
    op.create_index("ix_plugin_events_history", "plugin_events", ["workspace_id", "plugin_id", "created_at"])
    if op.get_bind().dialect.name == "postgresql":
        check = "current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)"
        for table in TABLES:
            op.execute(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY')
            op.execute(f'ALTER TABLE "{table}" FORCE ROW LEVEL SECURITY')
            op.execute(f'CREATE POLICY {POLICY} ON "{table}" USING ({check}) WITH CHECK ({check})')


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    with op.batch_alter_table("plugin_versions") as batch:
        batch.drop_constraint("fk_plugin_versions_submitted_by_user", type_="foreignkey")
        batch.drop_column("submitted_by")
        batch.drop_column("review_note")
    with op.batch_alter_table("plugins") as batch:
        batch.drop_column("blocked_reason")
    with op.batch_alter_table("plugin_publishers") as batch:
        batch.drop_column("approved_at")
