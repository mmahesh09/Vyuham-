"""Connections can be turned off without deleting them

Revision ID: b4d8e1f2a937
Revises: a7c2e5d8b913
Create Date: 2026-12-04 12:00:00.000000

Additive: one nullable column. Existing connections stay on.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b4d8e1f2a937'
down_revision: Union[str, Sequence[str], None] = 'a7c2e5d8b913'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('connections') as batch:
        batch.add_column(sa.Column('disabled_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('connections') as batch:
        batch.drop_column('disabled_at')
