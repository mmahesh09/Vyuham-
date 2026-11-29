"""incremental sync for connected datasets: strategies, checkpoints and sync history

Revision ID: b8d1f4a2c937
Revises: a4c8e2f61d07
Create Date: 2026-11-30 12:00:00.000000

Additive only: three nullable columns on datasets (NULL = full refresh, the behaviour so far) and a new
sync_runs table, so the previous release keeps working against this schema during a rollout.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b8d1f4a2c937'
down_revision: Union[str, Sequence[str], None] = 'a4c8e2f61d07'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

POLICY = "tenant_isolation"


def upgrade() -> None:
    with op.batch_alter_table('datasets') as batch:
        batch.add_column(sa.Column('sync_strategy', sa.String(length=16), nullable=True))
        batch.add_column(sa.Column('sync_config', sa.JSON(), nullable=True))
        batch.add_column(sa.Column('sync_state', sa.JSON(), nullable=True))
    op.create_table(
        'sync_runs',
        sa.Column('id', sa.String(length=32), primary_key=True),
        sa.Column('workspace_id', sa.String(length=32), sa.ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False),
        sa.Column('dataset_id', sa.String(length=32), sa.ForeignKey('datasets.id', ondelete='CASCADE'), nullable=False),
        sa.Column('strategy', sa.String(length=16), nullable=False),
        sa.Column('trigger', sa.String(length=16), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('cancel_requested', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('finished_at', sa.DateTime(timezone=True)),
        sa.Column('duration_ms', sa.Integer()),
        sa.Column('rows_read', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('rows_inserted', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('rows_updated', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('rows_deleted', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('duplicates_skipped', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('rows_with_errors', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('error_samples', sa.JSON()),
        sa.Column('watermark_before', sa.String(length=64)),
        sa.Column('watermark_after', sa.String(length=64)),
        sa.Column('source_rows', sa.Integer()),
        sa.Column('target_rows', sa.Integer()),
        sa.Column('reconciliation', sa.String(length=16)),
        sa.Column('schema_change', sa.JSON()),
        sa.Column('notes', sa.JSON()),
        sa.Column('attempts', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('error', sa.String(length=500)),
    )
    op.create_index('ix_sync_runs_workspace_id', 'sync_runs', ['workspace_id'])
    op.create_index('ix_sync_runs_dataset_started', 'sync_runs', ['dataset_id', 'started_at'])
    if op.get_bind().dialect.name == "postgresql":  # the same tenant wall as the other workspace tables
        op.execute('ALTER TABLE "sync_runs" ENABLE ROW LEVEL SECURITY')
        op.execute('ALTER TABLE "sync_runs" FORCE ROW LEVEL SECURITY')
        op.execute(
            f'CREATE POLICY {POLICY} ON "sync_runs" '
            "USING (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)) "
            "WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true))"
        )


def downgrade() -> None:
    op.drop_index('ix_sync_runs_dataset_started', table_name='sync_runs')
    op.drop_index('ix_sync_runs_workspace_id', table_name='sync_runs')
    op.drop_table('sync_runs')  # sync history only; the datasets' data is untouched
    with op.batch_alter_table('datasets') as batch:
        batch.drop_column('sync_state')
        batch.drop_column('sync_config')
        batch.drop_column('sync_strategy')
