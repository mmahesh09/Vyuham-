"""Postgres row-level security: which tables are protected and the policy on them.

Migration c5e9a1f3b7d2 created these policies (with its own frozen copy of this list). A new table
that holds customer data with a `workspace_id` must be added here AND get the policy in its own
migration; tests/test_rls.py fails if a workspace-scoped table is in neither list below.
"""

from __future__ import annotations

POLICY = "tenant_isolation"

PROTECTED = (
    "datasets", "connections", "dashboards", "charts", "saved_queries", "reports", "report_runs",
    "alerts", "automations", "alert_events", "notifications", "tasks", "projects", "pipelines", "pipeline_runs",
    "dynamic_tables", "dynamic_refreshes", "semantic_metrics", "metric_versions", "metric_tests",
    "semantic_dimensions", "calculated_columns", "quality_rules", "quality_runs", "lineage_edges",
    "query_executions", "ai_actions", "cost_settings", "column_classifications", "governance_policies",
    "access_grants", "refresh_hooks", "leave_records", "feedback",
    "sync_runs", "pipeline_versions", "saved_query_stars", "saved_query_comments", "sql_history",
    "metric_favorites", "metric_uses", "chart_annotations",
    "connection_secrets", "connection_schemas", "connection_tables", "uploaded_files",
    "secrets", "ml_models", "connector_requests", "notebooks", "notebook_versions",
    "plugin_installations", "plugin_configurations", "plugin_permissions", "plugin_jobs", "plugin_events",
    "python_environments", "python_packages", "python_builds",
)
# Protected tables added after c5e9a1f3b7d2, with the migration that creates their policy.
ADDED_LATER = {
    "sync_runs": "b8d1f4a2c937_incremental_sync.py",
    "pipeline_versions": "c3f7a9d2e518_pipeline_versions_and_run_metrics.py",
    "saved_query_stars": "e4a1c8f5b207_sql_workbench_history_and_saved_query_metadata.py",
    "saved_query_comments": "e4a1c8f5b207_sql_workbench_history_and_saved_query_metadata.py",
    "sql_history": "e4a1c8f5b207_sql_workbench_history_and_saved_query_metadata.py",
    "metric_favorites": "f6b3d9a1c724_metrics_catalog.py",
    "metric_uses": "f6b3d9a1c724_metrics_catalog.py",
    "chart_annotations": "a7c2e5d8b913_dashboard_interactions.py",
    "connection_secrets": "b2c6d8e0f413_connector_catalog_and_uploads.py",
    "connection_schemas": "b2c6d8e0f413_connector_catalog_and_uploads.py",
    "connection_tables": "b2c6d8e0f413_connector_catalog_and_uploads.py",
    "uploaded_files": "b2c6d8e0f413_connector_catalog_and_uploads.py",
    "secrets": "d4f8b2a6c913_data_engineer_role_and_secrets.py",
    "ml_models": "b7e3d1f9c2a6_ml_models.py",
    "connector_requests": "e8c3a5d7f120_connector_requests.py",
    "notebooks": "c7e1b4a9f362_notebooks.py",
    "notebook_versions": "c7e1b4a9f362_notebooks.py",
    "plugin_installations": "e5d2a8c4b071_hub_installations.py",
    "plugin_configurations": "e5d2a8c4b071_hub_installations.py",
    "plugin_permissions": "e5d2a8c4b071_hub_installations.py",
    "plugin_jobs": "e5d2a8c4b071_hub_installations.py",
    "plugin_events": "e5d2a8c4b071_hub_installations.py",
    "python_environments": "e5d2a8c4b071_hub_installations.py",
    "python_packages": "e5d2a8c4b071_hub_installations.py",
    "python_builds": "e5d2a8c4b071_hub_installations.py",
}

# Have a workspace_id but are filtered by the app instead, with the reason.
NOT_PROTECTED = {
    "workspace_members": "membership itself: read before the request's workspace is known",
    "invitations": "organization-level; read by token hash before sign-in",
    "audit_logs": "organization-level rows have no workspace",
    "support_tickets": "Vyuham staff read every ticket",
    "ticket_attachments": "Vyuham staff read every ticket",
    "user_workspace_state": "a per-person preference (current_workspace_id, not workspace_id)",
}


def policy_sql(table: str) -> list[str]:
    check = (
        "current_setting('app.bypass_rls', true) = 'on' "
        "OR workspace_id = current_setting('app.workspace_id', true)"
    )
    return [
        f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY',
        f'ALTER TABLE "{table}" FORCE ROW LEVEL SECURITY',
        f'DROP POLICY IF EXISTS {POLICY} ON "{table}"',
        f'CREATE POLICY {POLICY} ON "{table}" USING ({check}) WITH CHECK ({check})',
    ]
