"""ml_models: keep a model in use

A model in use has its predictions refreshed when its dataset changes (app/ml/service.py). Additive.

Revision ID: c4a9e7d2b581
Revises: b7e3d1f9c2a6
"""

import sqlalchemy as sa
from alembic import op

revision = "c4a9e7d2b581"
down_revision = "b7e3d1f9c2a6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("ml_models", sa.Column("in_use", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("ml_models", sa.Column("last_scored_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("ml_models", sa.Column("health", sa.JSON(), nullable=True))
    op.create_index(
        "uq_ml_models_in_use", "ml_models", ["dataset_id", "target"], unique=True,
        postgresql_where=sa.text("in_use"), sqlite_where=sa.text("in_use"),
    )


def downgrade() -> None:
    op.drop_index("uq_ml_models_in_use", "ml_models")
    op.drop_column("ml_models", "health")
    op.drop_column("ml_models", "last_scored_at")
    op.drop_column("ml_models", "in_use")
