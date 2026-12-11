"""pipeline retry policy

Pipelines can retry failed runs by themselves: pipelines.retry_policy holds the policy and
pipeline_runs.not_before holds when a waiting retry may start. Both nullable: nothing changes
for existing pipelines until someone turns the policy on.

Revision ID: e5a1c7d3f204
Revises: d4f8b2a6c913
"""

import sqlalchemy as sa
from alembic import op

revision = "e5a1c7d3f204"
down_revision = "d4f8b2a6c913"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("pipelines") as b:
        b.add_column(sa.Column("retry_policy", sa.JSON(), nullable=True))
    with op.batch_alter_table("pipeline_runs") as b:
        b.add_column(sa.Column("not_before", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("pipeline_runs") as b:
        b.drop_column("not_before")
    with op.batch_alter_table("pipelines") as b:
        b.drop_column("retry_policy")
