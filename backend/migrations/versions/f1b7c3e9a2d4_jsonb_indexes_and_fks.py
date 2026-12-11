"""DB-0: jsonb, missing indexes, real foreign keys for soft references

Schema hardening from docs/plans/database.md, Part A. Nothing about the data changes:
- Postgres: every `json` column becomes `jsonb` (same values; object keys are stored sorted, duplicate keys
  collapse to the last one, which our dicts never have). SQLite keeps JSON text.
- Indexes on foreign-key and lookup columns that had none, plus partial indexes for the bell's unread
  count and the scheduler's poll for due retries. Built CONCURRENTLY on Postgres, so writes are not blocked.
- pipelines.published_version_id, pipeline_runs.version_id, pipeline_runs.triggered_by_run_id and
  sql_history.saved_id become foreign keys (ON DELETE SET NULL). References that already point at deleted
  rows are cleared first. On Postgres the constraints are added NOT VALID and then validated, so the
  tables are not locked while existing rows are checked. SQLite gets no new constraints (it would have to
  copy each table to add one, and doesn't enforce them unless foreign_keys is on).

Revision ID: f1b7c3e9a2d4
Revises: e5a1c7d3f204
"""

import sqlalchemy as sa
from alembic import op

revision = "f1b7c3e9a2d4"
down_revision = "e5a1c7d3f204"
branch_labels = None
depends_on = None

# (index name, table, columns)
INDEXES = [
    ("ix_feedback_workspace_id", "feedback", ["workspace_id"]),
    ("ix_notifications_workspace_id", "notifications", ["workspace_id"]),
    ("ix_alert_events_alert_id", "alert_events", ["alert_id"]),
    ("ix_alert_events_automation_id", "alert_events", ["automation_id"]),
    ("ix_charts_dataset_id", "charts", ["dataset_id"]),
    ("ix_alerts_dataset_id", "alerts", ["dataset_id"]),
    ("ix_tasks_dataset_id", "tasks", ["dataset_id"]),
    ("ix_tasks_dashboard_id", "tasks", ["dashboard_id"]),
    ("ix_semantic_dimensions_dataset_id", "semantic_dimensions", ["dataset_id"]),
    ("ix_report_runs_automation_id", "report_runs", ["automation_id"]),
    ("ix_automations_dashboard_id", "automations", ["dashboard_id"]),
    ("ix_user_presence_leave_id", "user_presence", ["leave_id"]),
    ("ix_support_tickets_error_group_id", "support_tickets", ["error_group_id"]),
    ("ix_kb_deflections_article_id", "kb_deflections", ["article_id"]),
    ("ix_pipelines_published_version_id", "pipelines", ["published_version_id"]),
    ("ix_pipeline_runs_version_id", "pipeline_runs", ["version_id"]),
    ("ix_pipeline_runs_triggered_by_run_id", "pipeline_runs", ["triggered_by_run_id"]),
    ("ix_sql_history_saved_id", "sql_history", ["saved_id"]),
]
# (index name, table, columns, WHERE)
PARTIAL = [
    ("ix_notifications_unread", "notifications", ["user_id", "workspace_id"], "read_at IS NULL"),
    ("ix_pipeline_runs_retry_due", "pipeline_runs", ["not_before"], "status = 'queued' AND not_before IS NOT NULL"),
]
# (constraint name, table, column, referenced table, deferrable)
FKS = [
    ("fk_pipelines_published_version", "pipelines", "published_version_id", "pipeline_versions", True),
    ("fk_pipeline_runs_version", "pipeline_runs", "version_id", "pipeline_versions", False),
    ("fk_pipeline_runs_triggered_by_run", "pipeline_runs", "triggered_by_run_id", "pipeline_runs", False),
    ("fk_sql_history_saved", "sql_history", "saved_id", "saved_queries", False),
]


def _pg() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def _json_columns(kind: str) -> list[tuple[str, str, str | None]]:
    rows = op.get_bind().execute(sa.text(
        "SELECT table_name, column_name, column_default FROM information_schema.columns "
        "WHERE table_schema = current_schema() AND data_type = :kind ORDER BY table_name, column_name"
    ), {"kind": kind})
    return [(r[0], r[1], r[2]) for r in rows]


def _retype(src: str, dst: str) -> None:
    for table, column, default in _json_columns(src):
        if default is not None:
            op.execute(f'ALTER TABLE "{table}" ALTER COLUMN "{column}" DROP DEFAULT')
        op.execute(f'ALTER TABLE "{table}" ALTER COLUMN "{column}" TYPE {dst} USING "{column}"::{dst}')
        if default is not None:
            op.execute(f'ALTER TABLE "{table}" ALTER COLUMN "{column}" SET DEFAULT {default.rsplit("::", 1)[0]}::{dst}')


def upgrade() -> None:
    if not _pg():
        for name, table, cols in INDEXES:
            op.create_index(name, table, cols)
        for name, table, cols, where in PARTIAL:
            op.create_index(name, table, cols, sqlite_where=sa.text(where))
        return

    _retype("json", "jsonb")

    # Clear references to rows that no longer exist, then add the constraints without a long lock.
    for name, table, column, ref, deferrable in FKS:
        op.execute(
            f'UPDATE "{table}" t SET "{column}" = NULL WHERE "{column}" IS NOT NULL '
            f'AND NOT EXISTS (SELECT 1 FROM "{ref}" r WHERE r.id = t."{column}")'
        )
        defer = " DEFERRABLE INITIALLY DEFERRED" if deferrable else ""
        op.execute(
            f'ALTER TABLE "{table}" ADD CONSTRAINT {name} FOREIGN KEY ("{column}") '
            f'REFERENCES "{ref}" (id) ON DELETE SET NULL{defer} NOT VALID'
        )
    for name, table, *_ in FKS:
        op.execute(f'ALTER TABLE "{table}" VALIDATE CONSTRAINT {name}')

    with op.get_context().autocommit_block():
        for name, table, cols in INDEXES:
            op.execute(f'CREATE INDEX CONCURRENTLY IF NOT EXISTS {name} ON "{table}" ({", ".join(cols)})')
        for name, table, cols, where in PARTIAL:
            op.execute(f'CREATE INDEX CONCURRENTLY IF NOT EXISTS {name} ON "{table}" ({", ".join(cols)}) WHERE {where}')


def downgrade() -> None:
    if not _pg():
        for name, table, *_ in PARTIAL + INDEXES:
            op.drop_index(name, table_name=table)
        return
    with op.get_context().autocommit_block():
        for name, *_ in PARTIAL + INDEXES:
            op.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {name}")
    for name, table, *_ in FKS:
        op.execute(f'ALTER TABLE "{table}" DROP CONSTRAINT IF EXISTS {name}')
    _retype("jsonb", "json")
