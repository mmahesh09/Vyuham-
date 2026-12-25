"""connector_requests: which connectors a workspace asked for in the store. Additive.

Revision ID: e8c3a5d7f120
Revises: d6b2f8c1e974
"""

import sqlalchemy as sa
from alembic import op

revision = "e8c3a5d7f120"
down_revision = "d6b2f8c1e974"
branch_labels = None
depends_on = None
POLICY = "tenant_isolation"


def upgrade() -> None:
    op.create_table(
        "connector_requests",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("connector_id", sa.String(40), nullable=False),
        sa.Column("requested_by", sa.String(64), sa.ForeignKey("user.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("workspace_id", "connector_id"),
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute('ALTER TABLE "connector_requests" ENABLE ROW LEVEL SECURITY')
        op.execute('ALTER TABLE "connector_requests" FORCE ROW LEVEL SECURITY')
        op.execute(
            f'CREATE POLICY {POLICY} ON "connector_requests" '
            "USING (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)) "
            "WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true))"
        )


def downgrade() -> None:
    op.drop_table("connector_requests")
