"""Connector catalog and uploads: connection_secrets, connection_schemas, connection_tables, uploaded_files

Revision ID: b2c6d8e0f413
Revises: a1d5e7c9f240
Create Date: 2026-12-09 22:00:00

Additive. Every existing connection's encrypted password is copied into connection_secrets. The old
column connections.secret_enc is left in place and still written by the app, so the previous release
keeps working after a rollback; dropping it is a separate, later migration.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b2c6d8e0f413"
down_revision: Union[str, Sequence[str], None] = "a1d5e7c9f240"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

POLICY = "tenant_isolation"
TABLES = ("connection_secrets", "connection_schemas", "connection_tables", "uploaded_files")


def upgrade() -> None:
    op.create_table(
        "connection_secrets",
        sa.Column("connection_id", sa.String(32), sa.ForeignKey("connections.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("password_enc", sa.Text(), nullable=False),
        sa.Column("ssl_ca_enc", sa.Text(), nullable=True),
        sa.Column("ssl_cert_enc", sa.Text(), nullable=True),
        sa.Column("ssl_key_enc", sa.Text(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_connection_secrets_workspace_id", "connection_secrets", ["workspace_id"])

    op.create_table(
        "connection_schemas",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("connection_id", sa.String(32), sa.ForeignKey("connections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("table_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("view_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("discovered_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("connection_id", "name"),
    )
    op.create_index("ix_connection_schemas_workspace_id", "connection_schemas", ["workspace_id"])
    op.create_index("ix_connection_schemas_connection_id", "connection_schemas", ["connection_id"])

    op.create_table(
        "connection_tables",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("connection_id", sa.String(32), sa.ForeignKey("connections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("schema_name", sa.String(255), nullable=False, server_default=""),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False, server_default="table"),
        sa.Column("row_estimate", sa.BigInteger(), nullable=True),
        sa.Column("columns", sa.JSON(), nullable=True),
        sa.Column("columns_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("discovered_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("connection_id", "schema_name", "name"),
    )
    op.create_index("ix_connection_tables_workspace_id", "connection_tables", ["workspace_id"])
    op.create_index("ix_connection_tables_connection_id", "connection_tables", ["connection_id"])

    op.create_table(
        "uploaded_files",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dataset_id", sa.String(32), sa.ForeignKey("datasets.id", ondelete="CASCADE"), nullable=True),
        sa.Column("uploaded_by", sa.String(64), sa.ForeignKey("user.id", ondelete="SET NULL"), nullable=True),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("format", sa.String(16), nullable=False),
        sa.Column("bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("storage_key", sa.String(255), nullable=False),
        sa.Column("options", sa.JSON(), nullable=False),
        sa.Column("report", sa.JSON(), nullable=False),
        sa.Column("rows", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_uploaded_files_workspace_id", "uploaded_files", ["workspace_id"])
    op.create_index("ix_uploaded_files_dataset_id", "uploaded_files", ["dataset_id"])
    op.create_index("ix_uploaded_files_created_at", "uploaded_files", ["created_at"])

    # Backfill: every saved password gets its row. Runs before the policies exist, so it sees every workspace.
    op.execute(
        "INSERT INTO connection_secrets (connection_id, workspace_id, password_enc, updated_at) "
        "SELECT id, workspace_id, secret_enc, created_at FROM connections"
    )

    if op.get_bind().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY')
            op.execute(f'ALTER TABLE "{table}" FORCE ROW LEVEL SECURITY')
            op.execute(
                f'CREATE POLICY {POLICY} ON "{table}" '
                "USING (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)) "
                "WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true))"
            )


def downgrade() -> None:
    # connections.secret_enc was kept up to date throughout, so nothing needs copying back.
    for index, table in (
        ("ix_uploaded_files_created_at", "uploaded_files"),
        ("ix_uploaded_files_dataset_id", "uploaded_files"),
        ("ix_uploaded_files_workspace_id", "uploaded_files"),
        ("ix_connection_tables_connection_id", "connection_tables"),
        ("ix_connection_tables_workspace_id", "connection_tables"),
        ("ix_connection_schemas_connection_id", "connection_schemas"),
        ("ix_connection_schemas_workspace_id", "connection_schemas"),
        ("ix_connection_secrets_workspace_id", "connection_secrets"),
    ):
        op.drop_index(index, table_name=table)
    for table in ("uploaded_files", "connection_tables", "connection_schemas", "connection_secrets"):
        op.drop_table(table)
