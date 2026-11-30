"""quality: blocking rules, scores per run, and the blocked flag downstream steps check

Revision ID: d9e2b6c4a813
Revises: c3f7a9d2e518
Create Date: 2026-11-30 22:00:00.000000

Additive: existing rules don't block anything (blocking = false) and existing runs have no score.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd9e2b6c4a813'
down_revision: Union[str, Sequence[str], None] = 'c3f7a9d2e518'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('quality_rules') as batch:
        batch.add_column(sa.Column('blocking', sa.Boolean(), server_default=sa.false(), nullable=False))
    with op.batch_alter_table('quality_runs') as batch:
        batch.add_column(sa.Column('score', sa.Float(), nullable=True))
        batch.add_column(sa.Column('column_scores', sa.JSON(), nullable=True))
        batch.add_column(sa.Column('blocked', sa.Boolean(), server_default=sa.false(), nullable=False))


def downgrade() -> None:
    with op.batch_alter_table('quality_runs') as batch:
        batch.drop_column('blocked')
        batch.drop_column('column_scores')
        batch.drop_column('score')
    with op.batch_alter_table('quality_rules') as batch:
        batch.drop_column('blocking')
