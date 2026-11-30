"""pipelines: published versions, run modes, cancellation, backfills and run metrics

Revision ID: c3f7a9d2e518
Revises: b8d1f4a2c937
Create Date: 2026-11-30 18:00:00.000000

Additive. Every existing pipeline gets version 1 = its current definition, published, so schedules keep
running exactly what they ran before. Older runs keep version_id NULL (they predate versions).
"""
import json
import uuid
from datetime import datetime, timezone
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c3f7a9d2e518'
down_revision: Union[str, Sequence[str], None] = 'b8d1f4a2c937'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

POLICY = "tenant_isolation"


def upgrade() -> None:
    op.create_table(
        'pipeline_versions',
        sa.Column('id', sa.String(length=32), primary_key=True),
        sa.Column('workspace_id', sa.String(length=32), sa.ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False),
        sa.Column('pipeline_id', sa.String(length=32), sa.ForeignKey('pipelines.id', ondelete='CASCADE'), nullable=False),
        sa.Column('number', sa.Integer(), nullable=False),
        sa.Column('graph', sa.JSON(), nullable=False),
        sa.Column('summary', sa.String(length=300), nullable=False),
        sa.Column('note', sa.String(length=500)),
        sa.Column('restored_from', sa.Integer()),
        sa.Column('created_by', sa.String(length=64), sa.ForeignKey('user.id', ondelete='SET NULL')),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('pipeline_id', 'number'),
    )
    op.create_index('ix_pipeline_versions_workspace_id', 'pipeline_versions', ['workspace_id'])
    op.create_index('ix_pipeline_versions_pipeline_id', 'pipeline_versions', ['pipeline_id'])
    with op.batch_alter_table('pipelines') as batch:
        batch.add_column(sa.Column('notify_on_success', sa.Boolean(), server_default=sa.false(), nullable=False))
        batch.add_column(sa.Column('published_version_id', sa.String(length=32), nullable=True))
    with op.batch_alter_table('pipeline_runs') as batch:
        batch.add_column(sa.Column('version_id', sa.String(length=32), nullable=True))
        batch.add_column(sa.Column('mode', sa.String(length=10), server_default='all', nullable=False))
        batch.add_column(sa.Column('target_node', sa.String(length=64), nullable=True))
        batch.add_column(sa.Column('cancel_requested', sa.Boolean(), server_default=sa.false(), nullable=False))
        batch.add_column(sa.Column('backfill_id', sa.String(length=32), nullable=True))
        batch.add_column(sa.Column('rows_read', sa.Integer(), nullable=True))
        batch.add_column(sa.Column('rows_rejected', sa.Integer(), nullable=True))
        batch.add_column(sa.Column('bytes_read', sa.BigInteger(), nullable=True))
        batch.add_column(sa.Column('peak_memory_bytes', sa.BigInteger(), nullable=True))
        batch.add_column(sa.Column('attempt', sa.Integer(), server_default='1', nullable=False))
        batch.add_column(sa.Column('error_category', sa.String(length=16), nullable=True))
    op.create_index('ix_pipeline_runs_backfill_id', 'pipeline_runs', ['backfill_id'])

    # Version 1 for every pipeline, published: what runs today keeps running.
    bind = op.get_bind()
    pipelines = sa.table('pipelines', sa.column('id', sa.String), sa.column('workspace_id', sa.String), sa.column('graph', sa.JSON),
                         sa.column('created_by', sa.String), sa.column('published_version_id', sa.String))
    versions = sa.table('pipeline_versions', sa.column('id', sa.String), sa.column('workspace_id', sa.String), sa.column('pipeline_id', sa.String),
                        sa.column('number', sa.Integer), sa.column('graph', sa.JSON), sa.column('summary', sa.String),
                        sa.column('created_by', sa.String), sa.column('created_at', sa.DateTime(timezone=True)))
    now = datetime.now(timezone.utc)
    for pid, ws, graph, by in bind.execute(sa.select(pipelines.c.id, pipelines.c.workspace_id, pipelines.c.graph, pipelines.c.created_by)).all():
        vid = uuid.uuid4().hex
        g = graph if isinstance(graph, dict) else json.loads(graph or "{}")
        bind.execute(versions.insert().values(id=vid, workspace_id=ws, pipeline_id=pid, number=1, graph=g,
                                              summary="The definition when versions were introduced", created_by=by, created_at=now))
        bind.execute(pipelines.update().where(pipelines.c.id == pid).values(published_version_id=vid))

    if bind.dialect.name == "postgresql":
        op.execute('ALTER TABLE "pipeline_versions" ENABLE ROW LEVEL SECURITY')
        op.execute('ALTER TABLE "pipeline_versions" FORCE ROW LEVEL SECURITY')
        op.execute(
            f'CREATE POLICY {POLICY} ON "pipeline_versions" '
            "USING (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)) "
            "WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true))"
        )


def downgrade() -> None:
    op.drop_index('ix_pipeline_runs_backfill_id', table_name='pipeline_runs')
    with op.batch_alter_table('pipeline_runs') as batch:
        for col in ('error_category', 'attempt', 'peak_memory_bytes', 'bytes_read', 'rows_rejected', 'rows_read', 'backfill_id',
                    'cancel_requested', 'target_node', 'mode', 'version_id'):
            batch.drop_column(col)
    with op.batch_alter_table('pipelines') as batch:
        batch.drop_column('published_version_id')
        batch.drop_column('notify_on_success')
    op.drop_index('ix_pipeline_versions_pipeline_id', table_name='pipeline_versions')
    op.drop_index('ix_pipeline_versions_workspace_id', table_name='pipeline_versions')
    # Versions only: each pipeline keeps its latest draft in pipelines.graph, so its definition isn't lost.
    op.drop_table('pipeline_versions')
