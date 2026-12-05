"""Pipelines: custom schedules (every N minutes, cron)

Revision ID: b8d4f1a2c6e9
Revises: a7c2e5d8b913
Create Date: 2026-12-03 12:00:00.000000

Additive: two nullable columns. Existing pipelines keep their manual/hourly/daily/weekly schedule.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b8d4f1a2c6e9'
down_revision: Union[str, Sequence[str], None] = 'a7c2e5d8b913'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('pipelines') as batch:
        batch.add_column(sa.Column('interval_minutes', sa.Integer(), nullable=True))
        batch.add_column(sa.Column('cron', sa.String(100), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('pipelines') as batch:
        batch.drop_column('cron')
        batch.drop_column('interval_minutes')
