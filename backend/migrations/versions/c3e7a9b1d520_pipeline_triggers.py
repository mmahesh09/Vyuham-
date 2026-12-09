"""Pipeline triggers: pipelines.triggers, pipeline_runs.triggered_by_run_id

Revision ID: c3e7a9b1d520
Revises: b2c6d8e0f413
Create Date: 2026-12-10 10:00:00

Additive and nullable: a pipeline without triggers behaves exactly as before.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c3e7a9b1d520"
down_revision: Union[str, Sequence[str], None] = "b2c6d8e0f413"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("pipelines") as batch:
        batch.add_column(sa.Column("triggers", sa.JSON(), nullable=True))
    with op.batch_alter_table("pipeline_runs") as batch:
        batch.add_column(sa.Column("triggered_by_run_id", sa.String(32), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("pipeline_runs") as batch:
        batch.drop_column("triggered_by_run_id")
    with op.batch_alter_table("pipelines") as batch:
        batch.drop_column("triggers")
