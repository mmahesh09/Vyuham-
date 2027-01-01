"""query_executions: what kind of failure a query had

Nullable, so existing rows keep null ("not recorded") rather than a guess.

Revision ID: a7c4e2f9b183
Revises: f6a3d9c1e7b2
"""

import sqlalchemy as sa
from alembic import op

revision = "a7c4e2f9b183"
down_revision = "f6a3d9c1e7b2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("query_executions", sa.Column("error_category", sa.String(16), nullable=True))


def downgrade() -> None:
    op.drop_column("query_executions", "error_category")
