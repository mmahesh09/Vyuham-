"""merge connection disabled_at and pipeline custom schedules

Revision ID: f945d8e305ab
Revises: b4d8e1f2a937, b8d4f1a2c6e9
Create Date: 2026-12-06 21:57:41.152118

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f945d8e305ab'
down_revision: Union[str, None] = ('b4d8e1f2a937', 'b8d4f1a2c6e9')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
