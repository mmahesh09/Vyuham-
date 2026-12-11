"""Role "analyst" renamed "data_engineer"; generic encrypted `secrets` table

Revision ID: d4f8b2a6c913
Revises: c3e7a9b1d520
Create Date: 2026-12-11 12:00:00

- Every stored role value "analyst" becomes "data_engineer": organization and workspace members, invitations,
  access grants and the exempt_roles list inside masking policies. Nobody's access changes: the role keeps every
  permission it had (app/permissions.py). The app still accepts "analyst" from old callers.
- access_grants.role widens from 10 to 16 characters to fit the new name.
- `secrets`: one encrypted value per (workspace, kind, name) for LLM provider keys, MLflow tokens and catalog
  credentials (app/secrets_store.py). Row-level security like every workspace table.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d4f8b2a6c913"
down_revision: Union[str, Sequence[str], None] = "c3e7a9b1d520"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

POLICY = "tenant_isolation"
ROLE_TABLES = ("organization_members", "workspace_members", "invitations", "access_grants")


def _rename(old: str, new: str) -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        # access_grants and governance_policies force row-level security; let this transaction see every workspace.
        op.execute("SELECT set_config('app.bypass_rls', 'on', true)")
    for table in ROLE_TABLES:
        op.execute(sa.text(f'UPDATE "{table}" SET role = :new WHERE role = :old').bindparams(new=new, old=old))
    # exempt_roles lives inside the JSON rules; rewrite it row by row so nothing else in the JSON changes.
    policies = sa.table("governance_policies", sa.column("id", sa.String), sa.column("rules", sa.JSON))
    for pid, rules in bind.execute(sa.select(policies.c.id, policies.c.rules)).all():
        roles = (rules or {}).get("exempt_roles") if isinstance(rules, dict) else None
        if roles and old in roles:
            rules = {**rules, "exempt_roles": [new if r == old else r for r in roles]}
            bind.execute(policies.update().where(policies.c.id == pid).values(rules=rules))


def upgrade() -> None:
    with op.batch_alter_table("access_grants") as batch:
        batch.alter_column("role", existing_type=sa.String(10), type_=sa.String(16), existing_nullable=False)
    _rename("analyst", "data_engineer")

    op.create_table(
        "secrets",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("workspace_id", sa.String(32), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("value_enc", sa.Text(), nullable=False),
        sa.Column("last4", sa.String(4), nullable=False, server_default=""),
        sa.Column("created_by", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("workspace_id", "kind", "name", name="uq_secret_name"),
    )
    op.create_index("ix_secrets_workspace_id", "secrets", ["workspace_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute('ALTER TABLE "secrets" ENABLE ROW LEVEL SECURITY')
        op.execute('ALTER TABLE "secrets" FORCE ROW LEVEL SECURITY')
        op.execute(
            f'CREATE POLICY {POLICY} ON "secrets" '
            "USING (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true)) "
            "WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR workspace_id = current_setting('app.workspace_id', true))"
        )


def downgrade() -> None:
    op.drop_index("ix_secrets_workspace_id", table_name="secrets")
    op.drop_table("secrets")
    _rename("data_engineer", "analyst")
    with op.batch_alter_table("access_grants") as batch:
        batch.alter_column("role", existing_type=sa.String(16), type_=sa.String(10), existing_nullable=False)
