"""Models trained in the customer's Kubeflow: which run made them.

Revision ID: f1d7a4c9b683
Revises: e8c3a5d7f120
"""

import sqlalchemy as sa
from alembic import op

revision = "f1d7a4c9b683"
down_revision = "e8c3a5d7f120"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("ml_models", sa.Column("remote", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("ml_models", "remote")
