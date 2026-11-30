"""SQL Workbench: private query history with text, bookmarks, comments and tags on saved queries

Revision ID: e4a1c8f5b207
Revises: d9e2b6c4a813
Create Date: 2026-12-01 10:00:00.000000

Additive: new tables (each with the tenant policy) and a nullable tags column.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e4a1c8f5b207'
down_revision: Union[str, Sequence[str], None] = 'd9e2b6c4a813'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

POLICY = "tenant_isolation"
TABLES = ("saved_query_stars", "saved_query_comments", "sql_history")


def upgrade() -> None:
    with op.batch_alter_table('saved_queries') as batch:
        batch.add_column(sa.Column('tags', sa.JSON(), nullable=True))
    op.create_table(
        'saved_query_stars',
        sa.Column('id', sa.String(32), primary_key=True),
        sa.Column('workspace_id', sa.String(32), sa.ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False),
        sa.Column('query_id', sa.String(32), sa.ForeignKey('saved_queries.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', sa.String(64), sa.ForeignKey('user.id', ondelete='CASCADE'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('query_id', 'user_id'),
    )
    op.create_index('ix_saved_query_stars_workspace_id', 'saved_query_stars', ['workspace_id'])
    op.create_index('ix_saved_query_stars_query_id', 'saved_query_stars', ['query_id'])
    op.create_index('ix_saved_query_stars_user_id', 'saved_query_stars', ['user_id'])
    op.create_table(
        'saved_query_comments',
        sa.Column('id', sa.String(32), primary_key=True),
        sa.Column('workspace_id', sa.String(32), sa.ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False),
        sa.Column('query_id', sa.String(32), sa.ForeignKey('saved_queries.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', sa.String(64), sa.ForeignKey('user.id', ondelete='SET NULL')),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_saved_query_comments_workspace_id', 'saved_query_comments', ['workspace_id'])
    op.create_index('ix_saved_query_comments_query_id', 'saved_query_comments', ['query_id'])
    op.create_table(
        'sql_history',
        sa.Column('id', sa.String(32), primary_key=True),
        sa.Column('workspace_id', sa.String(32), sa.ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', sa.String(64), sa.ForeignKey('user.id', ondelete='CASCADE'), nullable=False),
        sa.Column('sql', sa.Text(), nullable=False),
        sa.Column('params', sa.JSON()),
        sa.Column('status', sa.String(10), nullable=False),
        sa.Column('rows', sa.Integer()),
        sa.Column('duration_ms', sa.Integer()),
        sa.Column('error', sa.String(500)),
        sa.Column('saved_id', sa.String(32)),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_sql_history_workspace_id', 'sql_history', ['workspace_id'])
    op.create_index('ix_sql_history_user_created', 'sql_history', ['user_id', 'created_at'])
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
    op.drop_index('ix_sql_history_user_created', table_name='sql_history')
    op.drop_index('ix_sql_history_workspace_id', table_name='sql_history')
    op.drop_table('sql_history')
    op.drop_index('ix_saved_query_comments_query_id', table_name='saved_query_comments')
    op.drop_index('ix_saved_query_comments_workspace_id', table_name='saved_query_comments')
    op.drop_table('saved_query_comments')
    op.drop_index('ix_saved_query_stars_user_id', table_name='saved_query_stars')
    op.drop_index('ix_saved_query_stars_query_id', table_name='saved_query_stars')
    op.drop_index('ix_saved_query_stars_workspace_id', table_name='saved_query_stars')
    op.drop_table('saved_query_stars')
    with op.batch_alter_table('saved_queries') as batch:
        batch.drop_column('tags')
