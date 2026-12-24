"""ml_models: Predict a column training runs

Data science plan, Phase 3 (docs/plans/predict-a-column.md): one row per training run on a dataset, with its
status, results and the paths of the model and predictions files Vyuham wrote. Additive.

Revision ID: b7e3d1f9c2a6
Revises: a8d2f6c1e3b5
"""

import sqlalchemy as sa
from alembic import op

revision = "b7e3d1f9c2a6"
down_revision = "a8d2f6c1e3b5"
branch_labels = None
depends_on = None
POLICY = "tenant_isolation"


def upgrade() -> None:
    op.create_table(
        "ml_models",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dataset_id", sa.String(32), sa.ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dataset_updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("target", sa.String(200), nullable=False),
        sa.Column("task", sa.String(16), nullable=False),
        sa.Column("inputs", sa.JSON(), nullable=False),
        sa.Column("excluded", sa.JSON(), nullable=False),
        sa.Column("split_by", sa.String(200), nullable=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("error", sa.String(500), nullable=True),
        sa.Column("result", sa.JSON(), nullable=True),
        sa.Column("artifact_path", sa.String(500), nullable=True),
        sa.Column("predictions_path", sa.String(500), nullable=True),
        sa.Column("predictions_dataset_id", sa.String(32), sa.ForeignKey("datasets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_by", sa.String(64), sa.ForeignKey("user.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_ml_models_workspace_id", "ml_models", ["workspace_id"])
    op.create_index("ix_ml_models_dataset_id", "ml_models", ["dataset_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute('ALTER TABLE "ml_models" ENABLE ROW LEVEL SECURITY')
        op.execute('ALTER TABLE "ml_models" FORCE ROW LEVEL SECURITY')
        op.execute(
            f'CREATE POLICY {POLICY} ON "ml_models" '
            "USING (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)) "
            "WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true))"
        )


def downgrade() -> None:
    op.drop_index("ix_ml_models_dataset_id", "ml_models")
    op.drop_index("ix_ml_models_workspace_id", "ml_models")
    op.drop_table("ml_models")
