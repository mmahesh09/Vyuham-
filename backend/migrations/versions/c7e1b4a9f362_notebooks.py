"""notebooks and notebook_versions (ML Studio). Additive.

Revision ID: c7e1b4a9f362
Revises: a3e9c6b1d852
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "c7e1b4a9f362"
down_revision = "a3e9c6b1d852"
branch_labels = None
depends_on = None
POLICY = "tenant_isolation"
JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def _user(name: str) -> sa.Column:
    return sa.Column(name, sa.String(64), sa.ForeignKey("user.id", ondelete="SET NULL"), nullable=True)


def upgrade() -> None:
    op.create_table(
        "notebooks",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_id", sa.String(32), sa.ForeignKey("projects.id", ondelete="SET NULL"), nullable=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("kernel", sa.String(16), nullable=False),
        sa.Column("content", JSON, nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("outputs_role", sa.String(20), nullable=False),
        _user("created_by"),
        _user("updated_by"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_notebooks_workspace_id", "notebooks", ["workspace_id"])
    op.create_index("ix_notebooks_project_id", "notebooks", ["project_id"])
    op.create_table(
        "notebook_versions",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("notebook_id", sa.String(32), sa.ForeignKey("notebooks.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("content", JSON, nullable=False),
        _user("created_by"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("notebook_id", "version", name="uq_notebook_versions_version"),
    )
    op.create_index("ix_notebook_versions_workspace_id", "notebook_versions", ["workspace_id"])
    if op.get_bind().dialect.name == "postgresql":
        check = "current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)"
        for table in ("notebooks", "notebook_versions"):
            op.execute(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY')
            op.execute(f'ALTER TABLE "{table}" FORCE ROW LEVEL SECURITY')
            op.execute(f'CREATE POLICY {POLICY} ON "{table}" USING ({check}) WITH CHECK ({check})')


def downgrade() -> None:
    op.drop_table("notebook_versions")
    op.drop_table("notebooks")
