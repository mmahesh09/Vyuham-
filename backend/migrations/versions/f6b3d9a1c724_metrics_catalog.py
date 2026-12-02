"""Metrics catalog: tags, deprecation, favorites and recorded uses

Revision ID: f6b3d9a1c724
Revises: e4a1c8f5b207
Create Date: 2026-12-01 12:00:00.000000

Additive: nullable columns on semantic_metrics and two new tables, each with the tenant policy.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f6b3d9a1c724'
down_revision: Union[str, Sequence[str], None] = 'e4a1c8f5b207'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

POLICY = "tenant_isolation"
TABLES = ("metric_favorites", "metric_uses")


def upgrade() -> None:
    with op.batch_alter_table('semantic_metrics') as batch:
        batch.add_column(sa.Column('tags', sa.JSON(), nullable=True))
        batch.add_column(sa.Column('deprecated_at', sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column('deprecation_note', sa.String(300), nullable=True))
        batch.add_column(sa.Column('replaced_by_id', sa.String(32), nullable=True))
        batch.create_foreign_key('fk_semantic_metrics_replaced_by', 'semantic_metrics', ['replaced_by_id'], ['id'], ondelete='SET NULL')
    op.create_table(
        'metric_favorites',
        sa.Column('id', sa.String(32), primary_key=True),
        sa.Column('workspace_id', sa.String(32), sa.ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False),
        sa.Column('metric_id', sa.String(32), sa.ForeignKey('semantic_metrics.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', sa.String(64), sa.ForeignKey('user.id', ondelete='CASCADE'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('metric_id', 'user_id'),
    )
    op.create_index('ix_metric_favorites_workspace_id', 'metric_favorites', ['workspace_id'])
    op.create_index('ix_metric_favorites_metric_id', 'metric_favorites', ['metric_id'])
    op.create_index('ix_metric_favorites_user_id', 'metric_favorites', ['user_id'])
    op.create_table(
        'metric_uses',
        sa.Column('id', sa.String(32), primary_key=True),
        sa.Column('workspace_id', sa.String(32), sa.ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False),
        sa.Column('metric_id', sa.String(32), sa.ForeignKey('semantic_metrics.id', ondelete='CASCADE'), nullable=False),
        sa.Column('source', sa.String(16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_metric_uses_workspace_id', 'metric_uses', ['workspace_id'])
    op.create_index('ix_metric_uses_metric_created', 'metric_uses', ['metric_id', 'created_at'])
    if op.get_bind().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY')
            op.execute(f'ALTER TABLE "{table}" FORCE ROW LEVEL SECURITY')
            op.execute(
                f'CREATE POLICY {POLICY} ON "{table}" '
                "USING (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)) "
                "WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true))"
            )


def downgrade() -> None:
    op.drop_index('ix_metric_uses_metric_created', table_name='metric_uses')
    op.drop_index('ix_metric_uses_workspace_id', table_name='metric_uses')
    op.drop_table('metric_uses')
    op.drop_index('ix_metric_favorites_user_id', table_name='metric_favorites')
    op.drop_index('ix_metric_favorites_metric_id', table_name='metric_favorites')
    op.drop_index('ix_metric_favorites_workspace_id', table_name='metric_favorites')
    op.drop_table('metric_favorites')
    with op.batch_alter_table('semantic_metrics') as batch:
        batch.drop_constraint('fk_semantic_metrics_replaced_by', type_='foreignkey')
        batch.drop_column('replaced_by_id')
        batch.drop_column('deprecation_note')
        batch.drop_column('deprecated_at')
        batch.drop_column('tags')
