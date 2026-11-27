"""merge two factor and plan credits

Revision ID: 371136dd3653
Revises: c5d2e8f1a3b7, d7a2e4b9c613
Create Date: 2026-11-28 04:42:06.497919

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '371136dd3653'
down_revision: Union[str, None] = ('c5d2e8f1a3b7', 'd7a2e4b9c613')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
