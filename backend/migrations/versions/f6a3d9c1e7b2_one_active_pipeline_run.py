"""pipeline_runs: at most one active run per pipeline

Two runs of one pipeline could be queued or running together. Runs left over from that are closed first (the one
that is running, or else the newest, is kept), then two unique indexes stop it from happening again.

Revision ID: f6a3d9c1e7b2
Revises: e5d2a8c4b071
"""

import sqlalchemy as sa
from alembic import op

revision = "f6a3d9c1e7b2"
down_revision = "e5d2a8c4b071"
branch_labels = None
depends_on = None

ACTIVE = "status IN ('queued', 'running') AND backfill_id IS NULL"
RUNNING = "status = 'running'"


def _close_extra(where: str) -> None:
    op.execute(sa.text(f"""
        UPDATE pipeline_runs SET status = 'failed', finished_at = CURRENT_TIMESTAMP,
               error = 'Closed during an update: another run of this pipeline was already active. Run it again.'
        WHERE id IN (
            SELECT id FROM (
                SELECT id, row_number() OVER (
                    PARTITION BY pipeline_id ORDER BY CASE status WHEN 'running' THEN 0 ELSE 1 END, created_at DESC, id
                ) AS place
                FROM pipeline_runs WHERE {where}
            ) AS ranked WHERE place > 1
        )
    """))


def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":  # the table's owner is held to row-level security too
        op.execute("SELECT set_config('app.bypass_rls', 'on', true)")
    _close_extra(ACTIVE)
    _close_extra(RUNNING)
    for name, where in (("uq_pipeline_runs_active", ACTIVE), ("uq_pipeline_runs_running", RUNNING)):
        op.create_index(name, "pipeline_runs", ["pipeline_id"], unique=True, postgresql_where=sa.text(where), sqlite_where=sa.text(where))


def downgrade() -> None:
    op.drop_index("uq_pipeline_runs_running", "pipeline_runs")
    op.drop_index("uq_pipeline_runs_active", "pipeline_runs")
