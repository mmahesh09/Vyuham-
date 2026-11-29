"""pipelines: weekly schedules, a time zone, and failure notices

Revision ID: a4c8e2f61d07
Revises: 371136dd3653
Create Date: 2026-11-29 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a4c8e2f61d07'
down_revision: Union[str, Sequence[str], None] = '371136dd3653'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Existing pipelines keep running at the same times: their hour was UTC.
    with op.batch_alter_table('pipelines') as batch:
        batch.add_column(sa.Column('weekday', sa.Integer(), server_default='0', nullable=False))
        batch.add_column(sa.Column('timezone', sa.String(length=64), server_default='UTC', nullable=False))
        batch.add_column(sa.Column('notify_on_failure', sa.Boolean(), server_default=sa.true(), nullable=False))


def downgrade() -> None:
    with op.batch_alter_table('pipelines') as batch:
        batch.drop_column('notify_on_failure')
        batch.drop_column('timezone')
        batch.drop_column('weekday')
