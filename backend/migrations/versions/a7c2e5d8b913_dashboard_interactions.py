"""Dashboards: variables, auto-refresh, theme, and chart annotations

Revision ID: a7c2e5d8b913
Revises: f6b3d9a1c724
Create Date: 2026-12-02 12:00:00.000000

Additive: nullable columns on dashboards and a new table with the tenant policy.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a7c2e5d8b913'
down_revision: Union[str, Sequence[str], None] = 'f6b3d9a1c724'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

POLICY = "tenant_isolation"


def upgrade() -> None:
    with op.batch_alter_table('dashboards') as batch:
        batch.add_column(sa.Column('variables', sa.JSON(), nullable=True))
        batch.add_column(sa.Column('refresh_seconds', sa.Integer(), nullable=True))
        batch.add_column(sa.Column('theme', sa.String(8), nullable=True))
    op.create_table(
        'chart_annotations',
        sa.Column('id', sa.String(32), primary_key=True),
        sa.Column('workspace_id', sa.String(32), sa.ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False),
        sa.Column('chart_id', sa.String(32), sa.ForeignKey('charts.id', ondelete='CASCADE'), nullable=False),
        sa.Column('x', sa.String(64), nullable=False),
        sa.Column('text', sa.String(300), nullable=False),
        sa.Column('created_by', sa.String(64), sa.ForeignKey('user.id', ondelete='SET NULL'), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_chart_annotations_workspace_id', 'chart_annotations', ['workspace_id'])
    op.create_index('ix_chart_annotations_chart_id', 'chart_annotations', ['chart_id'])
    if op.get_bind().dialect.name == "postgresql":
        op.execute('ALTER TABLE "chart_annotations" ENABLE ROW LEVEL SECURITY')
        op.execute('ALTER TABLE "chart_annotations" FORCE ROW LEVEL SECURITY')
        op.execute(
            f'CREATE POLICY {POLICY} ON "chart_annotations" '
            "USING (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)) "
            "WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true))"
        )


def downgrade() -> None:
    op.drop_index('ix_chart_annotations_chart_id', table_name='chart_annotations')
    op.drop_index('ix_chart_annotations_workspace_id', table_name='chart_annotations')
    op.drop_table('chart_annotations')
    with op.batch_alter_table('dashboards') as batch:
        batch.drop_column('theme')
        batch.drop_column('refresh_seconds')
        batch.drop_column('variables')
