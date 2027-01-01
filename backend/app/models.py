"""App-owned tables.

Users, sessions and sign-in accounts live in Better Auth's tables ("user", "session",
"account", "verification"). Better Auth (in the Next.js app) writes them; this app only
reads them, so they have no ORM models here — see app/security.py.
"""

import uuid
from datetime import date, datetime, timezone

from sqlalchemy import BigInteger, Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, LargeBinary, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app import auth_tables  # noqa: F401  (Better Auth tables referenced below)
from app.db import Base, JSONType


def _uuid() -> str:
    return uuid.uuid4().hex


def _now() -> datetime:
    return datetime.now(timezone.utc)


ROLES = ("owner", "admin", "data_engineer", "viewer")  # highest first; see app/permissions.py
# The data_engineer role was called "analyst" before 2026-12 (migration d4f8b2a6c913 renames stored rows).
# Old API callers, invitations and policy rules may still say "analyst"; canonical_role maps it.
LEGACY_ROLES = {"analyst": "data_engineer"}


def canonical_role(role):
    """The current name for a role; "analyst" becomes "data_engineer", anything else is unchanged."""
    return LEGACY_ROLES.get(role, role) if isinstance(role, str) else role


class Organization(Base):
    """A company. Owns workspaces, members, invitations and (later) the subscription."""

    __tablename__ = "organizations"
    __table_args__ = (UniqueConstraint("created_by", "creation_key", name="uq_organizations_creation_key"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120))
    company_size: Mapped[str | None] = mapped_column(String(16))
    industry: Mapped[str | None] = mapped_column(String(60))
    intended_use: Mapped[list] = mapped_column(JSONType, default=list)
    # Billing is organization-level. No payment provider yet: these only drive limits (app/plans.py).
    plan: Mapped[str] = mapped_column(String(16), default="free")  # free | starter | pro | business | enterprise (app/plans.json)
    plan_status: Mapped[str] = mapped_column(String(12), default="active")  # active | trialing | past_due | canceled
    trial_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    seat_limit: Mapped[int | None] = mapped_column(Integer)  # None = the plan's default
    # Owners and admins must have authenticator-app sign-in on to use the organization (app/security.py).
    require_admin_mfa: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set by onboarding so a retried "create" returns the same organization instead of a second one.
    creation_key: Mapped[str | None] = mapped_column(String(64))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    workspaces: Mapped[list["Workspace"]] = relationship(back_populates="organization")


class OrganizationMember(Base):
    """A person's place in an organization. Owners and admins get every workspace in it."""

    __tablename__ = "organization_members"
    __table_args__ = (
        # One owner per organization; ownership moves with a transfer.
        Index(
            "uq_organization_owner", "organization_id", unique=True,
            postgresql_where=text("role = 'owner' AND status = 'active'"),
            sqlite_where=text("role = 'owner' AND status = 'active'"),
        ),
    )

    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(String(16))  # owner | admin | data_engineer | viewer
    status: Mapped[str] = mapped_column(String(10), default="active")  # active | removed
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class Workspace(Base):
    __tablename__ = "workspaces"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(500))
    logo_url: Mapped[str | None] = mapped_column(String(500))
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    # Onboarding answers and workspace switches: departments, data_sources, use_cases, workflows,
    # analysts_can_connect_sources.
    preferences: Mapped[dict] = mapped_column(JSONType, default=dict)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    organization: Mapped[Organization | None] = relationship(back_populates="workspaces")
    members: Mapped[list["WorkspaceMember"]] = relationship(back_populates="workspace", cascade="all, delete-orphan")


class WorkspaceMember(Base):
    """Links a Better Auth user to a workspace. A person can be in several workspaces.

    `role` is the effective role in this workspace. Organization owners and admins have a row in every
    workspace of their organization with that role (kept in sync by app/tenancy.py).
    """

    __tablename__ = "workspace_members"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(String(16), default="viewer")  # owner | admin | data_engineer | viewer
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    workspace: Mapped[Workspace] = relationship(back_populates="members")

    @property
    def organization_id(self) -> str | None:
        return self.workspace.organization_id if self.workspace else None


class UserWorkspaceState(Base):
    """The workspace someone last switched to. Only a preference: access is re-checked on every request."""

    __tablename__ = "user_workspace_state"

    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True)
    current_workspace_id: Mapped[str | None] = mapped_column(ForeignKey("workspaces.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class Connection(Base):
    """A customer's external database (any kind in app/connectors) that datasets sync from.

    The password is stored encrypted (app/crypto.py) and never returned by the API.
    """

    __tablename__ = "connections"
    __table_args__ = (UniqueConstraint("workspace_id", "name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(16))  # a connector kind: postgres | mysql | sqlserver | redshift
    host: Mapped[str] = mapped_column(String(255))
    port: Mapped[int] = mapped_column(Integer)
    database: Mapped[str] = mapped_column(String(255))
    username: Mapped[str] = mapped_column(String(255))
    secret_enc: Mapped[str] = mapped_column(Text)
    ssl_mode: Mapped[str] = mapped_column(String(16), default="require")  # require | verify-full | disable
    status: Mapped[str] = mapped_column(String(8), default="ok")  # ok | error
    last_error: Mapped[str | None] = mapped_column(String(500))
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # What the last check found about its user and server (app/connectors/introspect.py `check_access`); null = unknown.
    can_write: Mapped[bool | None] = mapped_column(Boolean)
    on_replica: Mapped[bool | None] = mapped_column(Boolean)
    # Whoever holds this is refreshing from it; the turn runs out by itself if they die (app/sync.py `connection_turn`).
    sync_token: Mapped[str | None] = mapped_column(String(32))
    sync_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Turned off by someone: kept with its credentials, but nothing connects to it until turned on again.
    disabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # The encrypted credentials (password, certificates). `secret_enc` above is the password's old home: it is
    # still written while connection_secrets is new, so a rollback to the previous release keeps working.
    secret: Mapped["ConnectionSecret | None"] = relationship(
        back_populates="connection", uselist=False, lazy="selectin", cascade="all, delete-orphan"
    )


class ConnectionSecret(Base):
    """A connection's credentials, encrypted with app/crypto.py and never returned by the API."""

    __tablename__ = "connection_secrets"

    connection_id: Mapped[str] = mapped_column(ForeignKey("connections.id", ondelete="CASCADE"), primary_key=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    password_enc: Mapped[str] = mapped_column(Text)
    ssl_ca_enc: Mapped[str | None] = mapped_column(Text)  # PEM: the server's CA
    ssl_cert_enc: Mapped[str | None] = mapped_column(Text)  # PEM: a client certificate
    ssl_key_enc: Mapped[str | None] = mapped_column(Text)  # PEM: the client certificate's key
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    connection: Mapped[Connection] = relationship(back_populates="secret")


class Secret(Base):
    """A workspace secret (LLM provider key, MLflow token, catalog credential), encrypted with app/crypto.py.

    Read and written only through app/secrets_store.py; the API returns `last4` at most, never the value.
    """

    __tablename__ = "secrets"
    __table_args__ = (UniqueConstraint("workspace_id", "kind", "name", name="uq_secret_name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(32))  # llm_provider | mlflow | catalog | ...
    name: Mapped[str] = mapped_column(String(120))
    value_enc: Mapped[str] = mapped_column(Text)
    last4: Mapped[str] = mapped_column(String(4), default="")
    created_by: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    rotated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class ConnectionSchema(Base):
    """A schema found in a connection's database the last time it was discovered (app/connectors/source.py)."""

    __tablename__ = "connection_schemas"
    __table_args__ = (UniqueConstraint("connection_id", "name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    connection_id: Mapped[str] = mapped_column(ForeignKey("connections.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(255))  # "" for databases without schemas (MySQL: the database itself)
    table_count: Mapped[int] = mapped_column(Integer, default=0)
    view_count: Mapped[int] = mapped_column(Integer, default=0)
    discovered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class ConnectionTable(Base):
    """A table or view found by discovery, with its columns once someone has looked at them."""

    __tablename__ = "connection_tables"
    __table_args__ = (UniqueConstraint("connection_id", "schema_name", "name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    connection_id: Mapped[str] = mapped_column(ForeignKey("connections.id", ondelete="CASCADE"), index=True)
    schema_name: Mapped[str] = mapped_column(String(255), default="")
    name: Mapped[str] = mapped_column(String(255))
    kind: Mapped[str] = mapped_column(String(8), default="table")  # table | view
    row_estimate: Mapped[int | None] = mapped_column(BigInteger)  # the database's own estimate; None when it doesn't say
    columns: Mapped[list | None] = mapped_column(JSONType)  # [{"name", "type", "nullable", "primary_key"}]
    columns_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    discovered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    @property
    def key(self) -> str:
        return f"{self.schema_name}.{self.name}" if self.schema_name else self.name


class UploadedFile(Base):
    """An uploaded file as it arrived, kept so a dataset can be re-read (new options, replay into Bronze).

    The bytes are at <data_dir>/<workspace_id>/_uploads/<id><suffix>; `storage_key` is that path relative
    to the data directory, built only from ids. The newest UPLOADS_KEPT per dataset are kept.
    """

    __tablename__ = "uploaded_files"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str | None] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    uploaded_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    filename: Mapped[str] = mapped_column(String(255))  # the name it had on the uploader's computer, for display only
    format: Mapped[str] = mapped_column(String(16))  # csv | xlsx | json | parquet | zip
    bytes: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[str] = mapped_column(String(64))
    storage_key: Mapped[str] = mapped_column(String(255))
    options: Mapped[dict] = mapped_column(JSONType, default=dict)  # what the person chose (delimiter, mapping, columns)
    report: Mapped[dict] = mapped_column(JSONType, default=dict)  # what was detected (encoding, header, set-aside rows, schema)
    rows: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


class Dataset(Base):
    """A table in a workspace. Data lives in Parquet at <data_dir>/<workspace_id>/<id>.parquet.

    Uploaded datasets (csv | xlsx | json | parquet | url) get their file from the upload or link.
    Database-backed datasets (postgres | mysql) get it from a sync of `source_table` or `source_query`
    (app/sync.py). Derived datasets are built from a query over other datasets (app/materialize.py).
    """

    __tablename__ = "datasets"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(200))
    source_filename: Mapped[str] = mapped_column(String(255))
    source_kind: Mapped[str] = mapped_column(String(16))  # csv | xlsx | json | parquet | url | postgres | mysql | derived
    sheet: Mapped[str | None] = mapped_column(String(255))
    row_count: Mapped[int] = mapped_column(Integer)
    # [{name, type, empty_ratio, examples}] in file order
    columns: Mapped[list[dict]] = mapped_column(JSONType)
    file_size: Mapped[int] = mapped_column(Integer)  # Parquet bytes
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)
    # Database-backed datasets only. A deleted connection leaves the dataset as a frozen snapshot.
    connection_id: Mapped[str | None] = mapped_column(ForeignKey("connections.id", ondelete="SET NULL"), index=True)
    source_table: Mapped[str | None] = mapped_column(String(255))  # "schema"."table" as picked
    source_query: Mapped[str | None] = mapped_column(Text)  # a single SELECT, instead of a table
    refresh: Mapped[str | None] = mapped_column(String(8))  # manual | hourly | daily
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # last successful sync
    sync_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # last attempt, successful or not
    sync_finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sync_error: Mapped[str | None] = mapped_column(String(500))
    # Medallion layer (bronze | silver | gold), set by the person or a pipeline; None = not tagged.
    layer: Mapped[str | None] = mapped_column(String(8))
    description: Mapped[str | None] = mapped_column(String(500))
    # How a derived dataset is rebuilt: {"kind": "sql", "sql": ..., "params": [...]} or {"kind": "url", "url": ...}.
    origin: Mapped[dict | None] = mapped_column(JSONType)
    # Connected datasets: how each sync reads the source (app/incremental.py). None = full refresh, as before.
    sync_strategy: Mapped[str | None] = mapped_column(String(16))  # full | append | upsert
    # {"cursor": col, "primary_key": [cols], "detect_deletes": bool, "lookback_minutes": int, "columns": [cols]}
    sync_config: Mapped[dict | None] = mapped_column(JSONType)
    # The checkpoint: {"watermark": {"value", "type"}, "run_id"}. Also written into the Parquet file's metadata,
    # so a crash between replacing the file and committing here can't lose or repeat rows.
    sync_state: Mapped[dict | None] = mapped_column(JSONType)

    @property
    def sync_watermark(self) -> dict | None:
        return (self.sync_state or {}).get("watermark")


class SyncRun(Base):
    """One sync of a connected dataset: what it read and changed, how it checked out, and how it ended."""

    __tablename__ = "sync_runs"
    __table_args__ = (Index("ix_sync_runs_dataset_started", "dataset_id", "started_at"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"))
    strategy: Mapped[str] = mapped_column(String(16))  # full | append | upsert (what actually ran)
    trigger: Mapped[str] = mapped_column(String(16), default="schedule")  # schedule | manual | backfill | create
    status: Mapped[str] = mapped_column(String(16), default="running")  # running | success | failed | cancelled
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    rows_read: Mapped[int] = mapped_column(Integer, default=0)
    rows_inserted: Mapped[int] = mapped_column(Integer, default=0)
    rows_updated: Mapped[int] = mapped_column(Integer, default=0)
    rows_deleted: Mapped[int] = mapped_column(Integer, default=0)
    duplicates_skipped: Mapped[int] = mapped_column(Integer, default=0)
    rows_with_errors: Mapped[int] = mapped_column(Integer, default=0)
    error_samples: Mapped[list | None] = mapped_column(JSONType)  # [{"column", "value", "problem"}], at most 20
    watermark_before: Mapped[str | None] = mapped_column(String(64))
    watermark_after: Mapped[str | None] = mapped_column(String(64))
    source_rows: Mapped[int | None] = mapped_column(Integer)  # reconciliation: rows at the source
    target_rows: Mapped[int | None] = mapped_column(Integer)  # rows in the dataset afterwards
    reconciliation: Mapped[str | None] = mapped_column(String(16))  # match | mismatch | not_checked
    schema_change: Mapped[dict | None] = mapped_column(JSONType)  # {"added", "removed", "type_changed"}
    notes: Mapped[list | None] = mapped_column(JSONType)  # plain-language notes, e.g. why deletes were skipped
    attempts: Mapped[int] = mapped_column(Integer, default=1)
    error: Mapped[str | None] = mapped_column(String(500))


class LineageEdge(Base):
    """Something was made from something else: dataset -> dataset (a query or pipeline), dataset -> chart.

    Written whenever a derived dataset is (re)built; read by the catalog and the lineage view.
    """

    __tablename__ = "lineage_edges"
    __table_args__ = (UniqueConstraint("from_kind", "from_id", "to_kind", "to_id", name="uq_lineage_edge"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    from_kind: Mapped[str] = mapped_column(String(16))  # dataset
    from_id: Mapped[str] = mapped_column(String(32), index=True)
    to_kind: Mapped[str] = mapped_column(String(16))  # dataset | chart | metric
    to_id: Mapped[str] = mapped_column(String(32), index=True)
    via: Mapped[str | None] = mapped_column(String(16))  # sql | pipeline
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class QualityRule(Base):
    """A data quality check on one dataset (see app/quality.py for the kinds and what they test)."""

    __tablename__ = "quality_rules"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(16))  # not_null | unique | accepted_values | range | regex | freshness | row_count | sql
    column: Mapped[str | None] = mapped_column(String(255))
    params: Mapped[dict] = mapped_column(JSONType, default=dict)
    severity: Mapped[str] = mapped_column(String(8), default="error")  # error | warn
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    # A failing blocking rule stops pipelines, derived datasets and dynamic tables that read this dataset.
    blocking: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class QualityRun(Base):
    """One run of every enabled rule on a dataset; `results` holds each rule's outcome."""

    __tablename__ = "quality_runs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    trigger: Mapped[str] = mapped_column(String(10))  # manual | refresh | schedule
    status: Mapped[str] = mapped_column(String(8))  # pass | warn | fail | error
    # [{rule_id, kind, column, severity, status: pass|fail|error, failed: int, message, sample: [rows]}]
    results: Mapped[list] = mapped_column(JSONType, default=list)
    row_count: Mapped[int | None] = mapped_column(Integer)
    score: Mapped[float | None] = mapped_column(Float)  # app/quality.py SCORE_DOC; None when no rule ran
    column_scores: Mapped[dict | None] = mapped_column(JSONType)
    blocked: Mapped[bool] = mapped_column(Boolean, default=False)  # a blocking rule failed in this run
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


class UserProfile(Base):
    """Profile details shown on /profile. One row per Better Auth user, created on first save."""

    __tablename__ = "user_profiles"

    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True)
    job_role: Mapped[str] = mapped_column(String(280))  # what the person does; required on save
    phone: Mapped[str | None] = mapped_column(String(32))
    timezone: Mapped[str | None] = mapped_column(String(64))
    work_start: Mapped[str | None] = mapped_column(String(5))  # "HH:MM"
    work_end: Mapped[str | None] = mapped_column(String(5))
    signature: Mapped[str | None] = mapped_column(Text)  # PNG data URL
    # Who can open this person's dashboards: "team" (workspace members) or "anyone" (with the link)
    dashboard_visibility: Mapped[str] = mapped_column(String(16), default="team")
    notify_email: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_weekly: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class Feedback(Base):
    __tablename__ = "feedback"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    rating: Mapped[int] = mapped_column(Integer)  # 1..5
    comment: Mapped[str | None] = mapped_column(String(2000))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class UserPresence(Base):
    """Teams-style status. One row per user; absent row means "available"."""

    __tablename__ = "user_presence"

    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True)
    # available | away | busy | dnd | appear_offline | out_of_office | on_leave
    status: Mapped[str] = mapped_column(String(16), default="available")
    message: Mapped[str | None] = mapped_column(String(280))
    leave_id: Mapped[str | None] = mapped_column(ForeignKey("leave_records.id", ondelete="SET NULL"), index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    leave: Mapped["LeaveRecord | None"] = relationship()


class LeaveRecord(Base):
    """Every leave a person takes, kept as history. The backup covers their work meanwhile."""

    __tablename__ = "leave_records"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    leave_type: Mapped[str] = mapped_column(String(16))  # sick | casual | paid
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    backup_user_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    backup_name: Mapped[str | None] = mapped_column(String(200))  # someone outside the workspace
    note: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(16), default="active")  # active | ended | cancelled
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Dashboard(Base):
    """An ordered feed of charts. Filters apply to every chart whose dataset has the column."""

    __tablename__ = "dashboards"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(String(500))
    # {dataset_id: date column} used by the date-range filter
    date_fields: Mapped[dict] = mapped_column(JSONType, default=dict)
    # column names offered as dropdown filters
    filter_columns: Mapped[list] = mapped_column(JSONType, default=list)
    # react-grid-layout positions of the KPI tiles: [{i, x, y, w, h}]
    kpi_layout: Mapped[list] = mapped_column(JSONType, default=list)
    # Dashboard Lab: free-form grid positions of every chart [{i, x, y, w, h}]
    canvas_layout: Mapped[list | None] = mapped_column(JSONType, default=list)
    # Report pages shown as tabs: [{id, name}]. Empty/None means one page (see routers/dashboards._pages).
    pages: Mapped[list | None] = mapped_column(JSONType, default=list)
    share_token: Mapped[str | None] = mapped_column(String(64), unique=True)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    updated_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    # workspace = everyone in the workspace can find it; private = only its creator (and owners/admins).
    visibility: Mapped[str] = mapped_column(String(10), default="workspace", server_default="workspace")
    # Values people pick that fill the SQL charts' {{name}} placeholders: [{name, label, type, default, options}]
    variables: Mapped[list | None] = mapped_column(JSONType, default=list)
    # Re-run the view every N seconds while it's open (0/None: off).
    refresh_seconds: Mapped[int | None] = mapped_column(Integer)
    # auto (follow the app), light or dark: how the charts are drawn on this dashboard.
    theme: Mapped[str | None] = mapped_column(String(8))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    charts: Mapped[list["Chart"]] = relationship(
        back_populates="dashboard", cascade="all, delete-orphan", order_by="Chart.position"
    )


class Chart(Base):
    """One chart on a dashboard: a chart spec (see app/query.py) plus how it's shown."""

    __tablename__ = "charts"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    dashboard_id: Mapped[str] = mapped_column(ForeignKey("dashboards.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[str | None] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str | None] = mapped_column(ForeignKey("datasets.id", ondelete="SET NULL"), index=True)
    spec: Mapped[dict] = mapped_column(JSONType)
    kind: Mapped[str] = mapped_column(String(8), default="card")  # card | kpi
    note: Mapped[str | None] = mapped_column(String(500))
    position: Mapped[int] = mapped_column(Integer, default=0)
    # Which report page it sits on; None or an unknown id means the first page.
    page_id: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    dashboard: Mapped[Dashboard] = relationship(back_populates="charts")


class ChartAnnotation(Base):
    """A note pinned to one point of a chart: a date bucket or category label ("2025-03", "North")."""

    __tablename__ = "chart_annotations"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    chart_id: Mapped[str] = mapped_column(ForeignKey("charts.id", ondelete="CASCADE"), index=True)
    x: Mapped[str] = mapped_column(String(64))
    text: Mapped[str] = mapped_column(String(300))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Invitation(Base):
    """An email invitation to an organization (and one of its workspaces) with a role.

    Only a SHA-256 of the token is stored; the token itself is in the emailed link and shown once.
    """

    __tablename__ = "invitations"
    __table_args__ = (
        # One open invitation per person per organization.
        Index(
            "uq_invitations_pending_email", "organization_id", "email", unique=True,
            postgresql_where=text("status = 'pending'"), sqlite_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[str | None] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(320))  # lowercased
    role: Mapped[str] = mapped_column(String(16))  # admin | data_engineer | viewer (never owner)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    status: Mapped[str] = mapped_column(String(10), default="pending")  # pending | accepted | revoked | expired
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    invited_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    accepted_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    send_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class Task(Base):
    """A data task: "Update the March sales file", assigned to someone, linked to a dataset or dashboard."""

    __tablename__ = "tasks"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(String(2000))
    status: Mapped[str] = mapped_column(String(16), default="todo")  # todo | in_progress | review | done
    priority: Mapped[str] = mapped_column(String(8), default="medium")  # low | medium | high | urgent
    assignee_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"), index=True)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    start_date: Mapped[date | None] = mapped_column(Date)
    due_date: Mapped[date | None] = mapped_column(Date)
    dataset_id: Mapped[str | None] = mapped_column(ForeignKey("datasets.id", ondelete="SET NULL"), index=True)
    dashboard_id: Mapped[str | None] = mapped_column(ForeignKey("dashboards.id", ondelete="SET NULL"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SavedQuery(Base):
    """A SQL Lab query someone saved to reuse."""

    __tablename__ = "saved_queries"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    sql: Mapped[str] = mapped_column(Text)
    # Values for the query's {{name}} placeholders: [{"name", "type", "value"}] (app/sql_params.py).
    params: Mapped[list[dict]] = mapped_column(JSONType, default=list, server_default="[]")
    # The visual builder's state when the query was made in Builder mode (frontend/src/features/sql-lab/builder),
    # so it reopens there. The SQL above is always what runs.
    builder_state: Mapped[dict | None] = mapped_column(JSONType)
    # SQL Workbench organisation: the project it belongs to and a folder path inside it ("Finance/Monthly").
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), index=True)
    folder: Mapped[str | None] = mapped_column(String(200))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    updated_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    # workspace = everyone in the workspace can find it; private = only its creator (and owners/admins).
    visibility: Mapped[str] = mapped_column(String(10), default="workspace", server_default="workspace")
    tags: Mapped[list | None] = mapped_column(JSONType)  # free-form labels, lowercase, for finding queries
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class SavedQueryStar(Base):
    """A person's bookmark on a saved query (their own list; nobody else sees it)."""

    __tablename__ = "saved_query_stars"
    __table_args__ = (UniqueConstraint("query_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    query_id: Mapped[str] = mapped_column(ForeignKey("saved_queries.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class SavedQueryComment(Base):
    """A comment on a saved query, visible to whoever can see the query."""

    __tablename__ = "saved_query_comments"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    query_id: Mapped[str] = mapped_column(ForeignKey("saved_queries.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class SqlHistory(Base):
    """A SQL Workbench run, with its text, for the person who ran it only. Deleted by the workspace's
    query-history retention policy (QueryExecution, by design, never stores text)."""

    __tablename__ = "sql_history"
    __table_args__ = (Index("ix_sql_history_user_created", "user_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"))
    sql: Mapped[str] = mapped_column(Text)
    params: Mapped[list | None] = mapped_column(JSONType)
    status: Mapped[str] = mapped_column(String(10))  # ok | error | cancelled
    rows: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(String(500))
    saved_id: Mapped[str | None] = mapped_column(ForeignKey("saved_queries.id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Alert(Base):
    """Watch one number (e.g. total Amount over the last 7 days) and notify when a condition is met."""

    __tablename__ = "alerts"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    dataset_id: Mapped[str | None] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    # {"field": "Amount", "agg": "sum"} and optional chart-style filters
    metric: Mapped[dict] = mapped_column(JSONType)
    filters: Mapped[list] = mapped_column(JSONType, default=list)
    date_field: Mapped[str | None] = mapped_column(String(255))
    window_days: Mapped[int] = mapped_column(Integer, default=7)  # 0 = all time
    # above | below | change_up | change_down (change = % vs the previous window)
    condition: Mapped[str] = mapped_column(String(16))
    threshold: Mapped[float] = mapped_column(Float)
    schedule: Mapped[str] = mapped_column(String(8), default="daily")  # hourly | daily | weekly
    channels: Mapped[dict] = mapped_column(JSONType, default=dict)  # {inapp: bool, emails: [..], webhook: url|None}
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    state: Mapped[str] = mapped_column(String(10), default="ok")  # ok | triggered | error
    last_value: Mapped[float | None] = mapped_column(Float)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_triggered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(String(500))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Automation(Base):
    """A scheduled job: a dashboard's headlines every Monday at 9:00 (kind "dashboard_digest"), or a saved
    SQL Lab query exported and emailed on a schedule (kind "saved_query")."""

    __tablename__ = "automations"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(24), default="dashboard_digest")
    dashboard_id: Mapped[str | None] = mapped_column(ForeignKey("dashboards.id", ondelete="CASCADE"), index=True)
    saved_query_id: Mapped[str | None] = mapped_column(ForeignKey("saved_queries.id", ondelete="CASCADE"), index=True)
    # saved_query: {"format": "csv" | "xlsx", "only_if_rows": bool}
    options: Mapped[dict | None] = mapped_column(JSONType, default=dict)
    schedule: Mapped[str] = mapped_column(String(8), default="weekly")  # daily | weekly | monthly
    hour: Mapped[int] = mapped_column(Integer, default=9)  # 0-23, in `timezone`
    weekday: Mapped[int] = mapped_column(Integer, default=0)  # 0 = Monday, for weekly
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    period_days: Mapped[int] = mapped_column(Integer, default=7)  # data window the digest covers
    channels: Mapped[dict] = mapped_column(JSONType, default=dict)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_status: Mapped[str | None] = mapped_column(String(500))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class AlertEvent(Base):
    """History: each time an alert fired or an automation ran."""

    __tablename__ = "alert_events"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    alert_id: Mapped[str | None] = mapped_column(ForeignKey("alerts.id", ondelete="CASCADE"), index=True)
    automation_id: Mapped[str | None] = mapped_column(ForeignKey("automations.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(300))
    body: Mapped[str] = mapped_column(Text)
    value: Mapped[float | None] = mapped_column(Float)
    delivery: Mapped[dict] = mapped_column(JSONType, default=dict)  # {inapp: n, email: n, webhook: "ok"|error}
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Notification(Base):
    """An in-app notification for one person (the bell)."""

    __tablename__ = "notifications"
    __table_args__ = (
        # The bell's unread count and list.
        Index("ix_notifications_unread", "user_id", "workspace_id",
              postgresql_where=text("read_at IS NULL"), sqlite_where=text("read_at IS NULL")),
    )

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(300))
    body: Mapped[str] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(String(500))
    kind: Mapped[str] = mapped_column(String(16), default="alert")  # alert | digest
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class JobRun(Base):
    """One scheduled run of a background job, claimed before it is queued.

    The unique (kind, target_id, scheduled_for) row is the lock: two scheduler passes, or a pass
    that runs while the previous run is still queued, can't send the same alert or digest twice.
    `scheduled_for` vs `started_at` is the schedule lag shown in monitoring.
    """

    __tablename__ = "job_runs"
    __table_args__ = (UniqueConstraint("kind", "target_id", "scheduled_for", name="uq_job_runs_slot"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    kind: Mapped[str] = mapped_column(String(16))  # alert | automation
    target_id: Mapped[str] = mapped_column(String(32), index=True)
    scheduled_for: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(10), default="queued")  # queued | running | retry | done | failed
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Report(Base):
    """A report definition: what to export (a dashboard, saved query or dataset) and in which format."""

    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    source: Mapped[str] = mapped_column(String(16))  # dashboard | saved_query | dataset
    source_id: Mapped[str] = mapped_column(String(32))
    format: Mapped[str] = mapped_column(String(8))  # pdf | csv | xlsx
    # {period_days, filters: {col: value}, orientation: portrait|landscape, page_size: A4|Letter}
    options: Mapped[dict] = mapped_column(JSONType, default=dict)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    updated_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    # workspace = everyone in the workspace can find it; private = only its creator (and owners/admins).
    visibility: Mapped[str] = mapped_column(String(10), default="workspace", server_default="workspace")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class ReportRun(Base):
    """One generated file (or an attempt at one).

    It keeps its own copy of what to export, so a quick "Export" from a dashboard needs no saved
    Report, and editing or deleting a report doesn't change the history of files already made.
    """

    __tablename__ = "report_runs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    report_id: Mapped[str | None] = mapped_column(ForeignKey("reports.id", ondelete="SET NULL"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    source: Mapped[str] = mapped_column(String(16))
    source_id: Mapped[str] = mapped_column(String(32))
    format: Mapped[str] = mapped_column(String(8))
    options: Mapped[dict] = mapped_column(JSONType, default=dict)
    status: Mapped[str] = mapped_column(String(10), default="queued")  # queued | running | retry | done | failed
    trigger: Mapped[str] = mapped_column(String(10), default="manual")  # manual | schedule
    automation_id: Mapped[str | None] = mapped_column(ForeignKey("automations.id", ondelete="SET NULL"), index=True)
    file_key: Mapped[str | None] = mapped_column(String(300))
    file_name: Mapped[str | None] = mapped_column(String(255))
    size_bytes: Mapped[int | None] = mapped_column(Integer)
    rows: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(String(500))
    requested_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# --- Support: tickets, knowledge base, error groups, status page ---------------------------------


class KbArticle(Base):
    """A help-center article. Drafts are staff-only; published ones are public at /help/<slug>."""

    __tablename__ = "kb_articles"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    slug: Mapped[str] = mapped_column(String(120), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str] = mapped_column(String(300), default="")
    body: Mapped[str] = mapped_column(Text, default="")  # markdown
    tags: Mapped[list] = mapped_column(JSONType, default=list)
    status: Mapped[str] = mapped_column(String(10), default="draft", index=True)  # draft | published
    source_ticket_id: Mapped[str | None] = mapped_column(String(32))
    views: Mapped[int] = mapped_column(Integer, default=0)
    helpful_yes: Mapped[int] = mapped_column(Integer, default=0)
    helpful_no: Mapped[int] = mapped_column(Integer, default=0)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def read_minutes(self) -> int:
        """Estimated reading time at ~200 words a minute, never less than one."""
        return max(1, round(len((self.body or "").split()) / 200))


class ErrorGroup(Base):
    """One distinct error, as grouped by GlitchTip (one GlitchTip issue). Staff link it to a KB article."""

    __tablename__ = "error_groups"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    glitchtip_issue_id: Mapped[str] = mapped_column(String(64), unique=True)
    title: Mapped[str] = mapped_column(String(300))
    culprit: Mapped[str | None] = mapped_column(String(300))
    level: Mapped[str] = mapped_column(String(16), default="error")
    url: Mapped[str | None] = mapped_column(String(500))  # the issue in GlitchTip
    status: Mapped[str] = mapped_column(String(10), default="new", index=True)  # new | known | fixed
    count: Mapped[int] = mapped_column(Integer, default=1)  # webhook deliveries (alerts) seen
    kb_article_id: Mapped[str | None] = mapped_column(ForeignKey("kb_articles.id", ondelete="SET NULL"))
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # Groundwork for error intelligence: which release and code module it comes from, and the latest trace.
    # `release` and `module` come from the GlitchTip webhook; `last_trace_id` is filled by a future job that
    # reads event details (where the trace_id tag lives) from GlitchTip's API.
    release: Mapped[str | None] = mapped_column(String(100))
    module: Mapped[str | None] = mapped_column(String(200))
    last_trace_id: Mapped[str | None] = mapped_column(String(32))


class SupportTicket(Base):
    __tablename__ = "support_tickets"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"), index=True)
    subject: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(16), default="question")  # bug | question | billing | feature
    priority: Mapped[str] = mapped_column(String(8), default="normal")  # low | normal | high | urgent
    status: Mapped[str] = mapped_column(String(10), default="open", index=True)  # open | pending | resolved | closed
    error_event_id: Mapped[str | None] = mapped_column(String(64))  # Sentry/GlitchTip event id from the error screen
    error_group_id: Mapped[str | None] = mapped_column(ForeignKey("error_groups.id", ondelete="SET NULL"), index=True)
    kb_article_id: Mapped[str | None] = mapped_column(ForeignKey("kb_articles.id", ondelete="SET NULL"))
    page_url: Mapped[str | None] = mapped_column(String(500))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)
    first_response_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    messages: Mapped[list["TicketMessage"]] = relationship(
        back_populates="ticket", cascade="all, delete-orphan", order_by="TicketMessage.created_at"
    )


class TicketMessage(Base):
    __tablename__ = "ticket_messages"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    ticket_id: Mapped[str] = mapped_column(ForeignKey("support_tickets.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    author_name: Mapped[str] = mapped_column(String(200), default="")
    is_staff: Mapped[bool] = mapped_column(Boolean, default=False)
    internal: Mapped[bool] = mapped_column(Boolean, default=False)  # staff-only note, never shown to the customer
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    ticket: Mapped[SupportTicket] = relationship(back_populates="messages")
    attachments: Mapped[list["TicketAttachment"]] = relationship(back_populates="message", order_by="TicketAttachment.created_at")


class TicketAttachment(Base):
    """A file someone added to a support message. Uploaded first (unlinked), then linked when the
    message is sent; unlinked uploads are pruned after a day. The file lives in attachment storage."""

    __tablename__ = "ticket_attachments"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    uploader_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    ticket_id: Mapped[str | None] = mapped_column(ForeignKey("support_tickets.id", ondelete="CASCADE"), index=True)
    message_id: Mapped[str | None] = mapped_column(ForeignKey("ticket_messages.id", ondelete="CASCADE"), index=True)
    filename: Mapped[str] = mapped_column(String(200))
    content_type: Mapped[str] = mapped_column(String(100))
    size: Mapped[int] = mapped_column(Integer)
    storage_key: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)

    message: Mapped[TicketMessage | None] = relationship(back_populates="attachments")


class KbDeflection(Base):
    """Someone on the new-ticket form opened a suggested article instead of (or before) filing."""

    __tablename__ = "kb_deflections"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    article_id: Mapped[str] = mapped_column(ForeignKey("kb_articles.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


class StatusCheck(Base):
    """One health check of one component, written every minute; the status page's uptime history."""

    __tablename__ = "status_checks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    component: Mapped[str] = mapped_column(String(32))
    ok: Mapped[bool] = mapped_column(Boolean)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


class Incident(Base):
    __tablename__ = "incidents"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(200))
    impact: Mapped[str] = mapped_column(String(12), default="minor")  # minor | major | maintenance
    status: Mapped[str] = mapped_column(String(16), default="investigating")  # investigating | identified | monitoring | resolved
    components: Mapped[list] = mapped_column(JSONType, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    updates: Mapped[list["IncidentUpdate"]] = relationship(
        back_populates="incident", cascade="all, delete-orphan", order_by="IncidentUpdate.created_at.desc()"
    )


class IncidentUpdate(Base):
    __tablename__ = "incident_updates"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    incident_id: Mapped[str] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(16))  # same values as Incident.status
    message: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    incident: Mapped[Incident] = relationship(back_populates="updates")


# --- Semantic layer and audit trails -------------------------------------------------------------


class SemanticMetric(Base):
    """A business metric, defined once. Its formulas live in MetricVersion."""

    __tablename__ = "semantic_metrics"
    __table_args__ = (UniqueConstraint("workspace_id", "name", name="uq_semantic_metrics_name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(1000))
    format: Mapped[str] = mapped_column(String(12), default="number")  # number | currency | percent
    currency: Mapped[str | None] = mapped_column(String(3))
    unit: Mapped[str | None] = mapped_column(String(24))
    default_date_column: Mapped[str | None] = mapped_column(String(255))
    synonyms: Mapped[list] = mapped_column(JSONType, default=list)  # other names people use for it
    owner_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    # Versions up to this one are official. None: still a draft, invisible to charts and Ask.
    approved_version: Mapped[int | None] = mapped_column(Integer)
    tags: Mapped[list | None] = mapped_column(JSONType)
    # Deprecated metrics keep computing (charts don't break) but leave Ask and the pickers.
    deprecated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deprecation_note: Mapped[str | None] = mapped_column(String(300))
    replaced_by_id: Mapped[str | None] = mapped_column(String(32), ForeignKey("semantic_metrics.id", ondelete="SET NULL"))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class MetricFavorite(Base):
    """A person's favorite metric (their own list)."""

    __tablename__ = "metric_favorites"
    __table_args__ = (UniqueConstraint("metric_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    metric_id: Mapped[str] = mapped_column(ForeignKey("semantic_metrics.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class MetricUse(Base):
    """One recorded run that computed a metric (a dashboard view, a chart query). Counted, never estimated."""

    __tablename__ = "metric_uses"
    __table_args__ = (Index("ix_metric_uses_metric_created", "metric_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    metric_id: Mapped[str] = mapped_column(ForeignKey("semantic_metrics.id", ondelete="CASCADE"))
    source: Mapped[str] = mapped_column(String(16))  # the run's kind: dashboard | sql | ...
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class MetricVersion(Base):
    """One formula for a metric. Never edited: a change adds a new version."""

    __tablename__ = "metric_versions"
    __table_args__ = (UniqueConstraint("metric_id", "version", name="uq_metric_versions_number"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    metric_id: Mapped[str] = mapped_column(ForeignKey("semantic_metrics.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    formula: Mapped[str] = mapped_column(Text)
    effective_from: Mapped[date] = mapped_column(Date)
    note: Mapped[str | None] = mapped_column(String(300))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class MetricTest(Base):
    """An expected result for a metric, optionally on filtered rows. All must pass before approval."""

    __tablename__ = "metric_tests"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    metric_id: Mapped[str] = mapped_column(ForeignKey("semantic_metrics.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    filters: Mapped[list] = mapped_column(JSONType, default=list)
    expected: Mapped[float | None] = mapped_column(Float)
    tolerance: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class SemanticDimension(Base):
    """A business name for a column ("Territory" is the region column), which Ask understands."""

    __tablename__ = "semantic_dimensions"
    __table_args__ = (UniqueConstraint("workspace_id", "name", name="uq_semantic_dimensions_name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    column: Mapped[str] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(String(1000))
    synonyms: Mapped[list] = mapped_column(JSONType, default=list)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class CalculatedColumn(Base):
    """A formula column. Its compiled form is kept in Dataset.columns (app/analytics/semantic.py)."""

    __tablename__ = "calculated_columns"
    __table_args__ = (UniqueConstraint("dataset_id", "name", name="uq_calculated_columns_name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    formula: Mapped[str] = mapped_column(Text)
    type: Mapped[str | None] = mapped_column(String(12))
    error: Mapped[str | None] = mapped_column(String(500))  # why it no longer works, after the data changed
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class QueryExecution(Base):
    """That an analytics query ran, and how it went. Never its text or values."""

    __tablename__ = "query_executions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(16))  # sql | formula | dashboard | ask
    status: Mapped[str] = mapped_column(String(10), default="ok")  # ok | partial | error
    rows: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    # Workload analysis. `fingerprint` hashes the normalised SQL (never the text) so repeats can be counted;
    # `scanned_bytes` is the Parquet size of the datasets read (an upper bound, labelled as such);
    # `dataset_ids` doubles as the data-access log; `ref_*` ties a run to a saved query, pipeline or dynamic table.
    fingerprint: Mapped[str | None] = mapped_column(String(16), index=True)
    scanned_bytes: Mapped[int | None] = mapped_column(Integer)
    dataset_ids: Mapped[list | None] = mapped_column(JSONType)
    ref_kind: Mapped[str | None] = mapped_column(String(16))
    ref_id: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    # Which engine answered (app/engines/router.py) and, after a failover, which one it took over from.
    engine: Mapped[str | None] = mapped_column(String(16))
    fallback_from: Mapped[str | None] = mapped_column(String(16))
    # What kind of failure it was (app/audit.py `failure_kind`); null = it worked, or it ran before this was recorded.
    error_category: Mapped[str | None] = mapped_column(String(16))


class AuditLog(Base):
    """Who changed something important in a workspace."""

    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[str | None] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(40))
    target_type: Mapped[str] = mapped_column(String(24))
    target_id: Mapped[str | None] = mapped_column(String(64))
    detail: Mapped[dict] = mapped_column(JSONType, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


class LoginEvent(Base):
    """One row per sign-in (one Better Auth session), written the first time the API sees that session.

    Kept after the session is signed out, so it is the account's login history (app/logins.py).
    """

    __tablename__ = "login_events"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("user.id", ondelete="CASCADE"), index=True)
    session_id: Mapped[str] = mapped_column(String(64), unique=True)  # no foreign key: the session row is deleted at sign-out
    ip_address: Mapped[str | None] = mapped_column(String(64))
    ip_network: Mapped[str | None] = mapped_column(String(64))  # /24 for IPv4, /48 for IPv6
    device: Mapped[str] = mapped_column(String(80))  # "Chrome on Windows"
    new_device: Mapped[bool] = mapped_column(Boolean, default=False)
    suspicious: Mapped[bool] = mapped_column(Boolean, default=False)
    reasons: Mapped[list] = mapped_column(JSONType, default=list)  # new_device | new_network | many_networks
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


class RefreshHook(Base):
    """A secret URL a customer's pipeline (Airflow, Airbyte, Kubeflow, cron) calls to refresh datasets.

    Only a hash of the token is stored; the token itself is shown once, when the hook is created.
    """

    __tablename__ = "refresh_hooks"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    dataset_ids: Mapped[list] = mapped_column(JSONType, default=list)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    token_hint: Mapped[str] = mapped_column(String(8))  # last characters, so people can tell hooks apart
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_called_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ---------- projects (SQL Workbench, pipelines, dynamic tables) ----------


class Project(Base):
    """A named group of queries, pipelines and dynamic tables; usage is reported per project."""

    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(500))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# ---------- pipelines ----------


class Pipeline(Base):
    """An ETL/ELT DAG. `graph` is the canvas ({nodes, edges}); each node's `data.config` says what it does.

    Steps run on a background worker (app/pipelines.py), never inside a web request.
    """

    __tablename__ = "pipelines"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    graph: Mapped[dict] = mapped_column(JSONType, default=dict)
    schedule: Mapped[str] = mapped_column(String(8), default="manual")  # manual | hourly | daily | weekly | interval | cron
    hour: Mapped[int] = mapped_column(Integer, default=6)  # hour in `timezone` for daily and weekly runs
    interval_minutes: Mapped[int | None] = mapped_column(Integer)  # for "interval": every N minutes from local midnight
    cron: Mapped[str | None] = mapped_column(String(100))  # for "cron": a 5-field expression in `timezone`
    weekday: Mapped[int] = mapped_column(Integer, default=0)  # 0 = Monday, for weekly
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    # A failed run tells the workspace in the app and emails the person who made the pipeline.
    notify_on_failure: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_on_success: Mapped[bool] = mapped_column(Boolean, default=False)
    # Retry failed runs by themselves: {"max_retries": 1-5, "delay_minutes": 1-60}. None = off.
    # Only failures that can clear up on their own are retried (app/pipelines.py `after_failure`).
    retry_policy: Mapped[dict | None] = mapped_column(JSONType)
    # Run after other pipelines succeed: {"after": [pipeline ids], "since": iso time the list was set}.
    # Only upstream runs that finish after `since` count, so setting a trigger never replays old runs.
    triggers: Mapped[dict | None] = mapped_column(JSONType)
    # The definition schedules and normal runs use. `graph` is the draft being edited.
    # pipelines <-> pipeline_versions is a cycle: added after both tables, checked at commit.
    published_version_id: Mapped[str | None] = mapped_column(
        ForeignKey("pipeline_versions.id", ondelete="SET NULL", use_alter=True, name="fk_pipelines_published_version",
                   deferrable=True, initially="DEFERRED"), index=True)
    # AI-generated pipelines can't run until someone approves them (and again after an AI edit).
    generated_by_ai: Mapped[bool] = mapped_column(Boolean, default=False)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approved_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_status: Mapped[str | None] = mapped_column(String(10))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class PipelineRun(Base):
    """One execution of a pipeline. `steps` holds per-node status, rows, timing, logs and errors."""

    __tablename__ = "pipeline_runs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    pipeline_id: Mapped[str] = mapped_column(ForeignKey("pipelines.id", ondelete="CASCADE"), index=True)
    trigger: Mapped[str] = mapped_column(String(10))  # manual | schedule | retry | backfill | upstream
    status: Mapped[str] = mapped_column(String(10), default="queued")  # queued | running | success | failed | skipped (over plan quota)
    # {node_id: {status, rows, duration_ms, error, logs: [..]}}
    steps: Mapped[dict] = mapped_column(JSONType, default=dict)
    only_steps: Mapped[list | None] = mapped_column(JSONType)  # a retry of selected steps
    options: Mapped[dict | None] = mapped_column(JSONType)  # {"confirm_overwrite": true}
    retry_of: Mapped[str | None] = mapped_column(String(32))
    error: Mapped[str | None] = mapped_column(String(1000))
    rows_written: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    graph: Mapped[dict | None] = mapped_column(JSONType)  # the graph as it ran
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The version that ran (None = an unsaved draft, or a run from before versions existed).
    version_id: Mapped[str | None] = mapped_column(ForeignKey("pipeline_versions.id", ondelete="SET NULL"), index=True)
    # all | node (one step) | from (a step and what's downstream) | retry | backfill
    mode: Mapped[str] = mapped_column(String(10), default="all")
    target_node: Mapped[str | None] = mapped_column(String(64))
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False)
    backfill_id: Mapped[str | None] = mapped_column(String(32), index=True)
    # Measured while running (app/pipelines.py): nothing here is estimated.
    rows_read: Mapped[int | None] = mapped_column(Integer)
    rows_rejected: Mapped[int | None] = mapped_column(Integer)
    bytes_read: Mapped[int | None] = mapped_column(BigInteger)  # Parquet bytes of the datasets the sources read
    peak_memory_bytes: Mapped[int | None] = mapped_column(BigInteger)  # DuckDB's own accounting, sampled after each step
    attempt: Mapped[int] = mapped_column(Integer, default=1)  # 1 + how many runs this one retries in a chain
    error_category: Mapped[str | None] = mapped_column(String(16))  # definition | data | resource | dependency | timeout | cancelled | internal
    # trigger "upstream": the other pipeline's successful run that started this one.
    triggered_by_run_id: Mapped[str | None] = mapped_column(ForeignKey("pipeline_runs.id", ondelete="SET NULL"), index=True)
    # An automatic retry waits until then; the scheduler starts it (app/jobs.py).
    not_before: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        # The scheduler's poll for automatic retries that are due (app/jobs.py).
        Index("ix_pipeline_runs_retry_due", "not_before",
              postgresql_where=text("status = 'queued' AND not_before IS NOT NULL"),
              sqlite_where=text("status = 'queued' AND not_before IS NOT NULL")),
        # One active run per pipeline, however many requests or scheduler passes try to start one. A backfill
        # queues many windows, so only the second index covers it: whatever the run is, one executes at a time.
        Index("uq_pipeline_runs_active", "pipeline_id", unique=True,
              postgresql_where=text("status IN ('queued', 'running') AND backfill_id IS NULL"),
              sqlite_where=text("status IN ('queued', 'running') AND backfill_id IS NULL")),
        Index("uq_pipeline_runs_running", "pipeline_id", unique=True,
              postgresql_where=text("status = 'running'"), sqlite_where=text("status = 'running'")),
    )


class PipelineVersion(Base):
    """A published pipeline definition. Never changed once written; runs link to the version they ran."""

    __tablename__ = "pipeline_versions"
    __table_args__ = (UniqueConstraint("pipeline_id", "number"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    pipeline_id: Mapped[str] = mapped_column(ForeignKey("pipelines.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    graph: Mapped[dict] = mapped_column(JSONType)
    summary: Mapped[str] = mapped_column(String(300))  # what changed, generated from the diff
    note: Mapped[str | None] = mapped_column(String(500))  # the person's own description
    restored_from: Mapped[int | None] = mapped_column(Integer)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# ---------- dynamic tables ----------


class DynamicTable(Base):
    """A managed table kept up to date from a SQL query. Its data is the dataset `dataset_id`."""

    __tablename__ = "dynamic_tables"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    sql: Mapped[str] = mapped_column(Text)
    params: Mapped[list] = mapped_column(JSONType, default=list)
    upstream_ids: Mapped[list] = mapped_column(JSONType, default=list)  # dataset ids the query reads
    # Target freshness: refresh every N minutes (None = manual only).
    interval_minutes: Mapped[int | None] = mapped_column(Integer)
    on_upstream_change: Mapped[bool] = mapped_column(Boolean, default=False)
    # "full" always works. "incremental" adds rows past the largest `watermark_column` and replaces those at it.
    refresh_mode: Mapped[str] = mapped_column(String(12), default="full")
    watermark_column: Mapped[str | None] = mapped_column(String(200))
    watermark_value: Mapped[str | None] = mapped_column(String(64))
    paused: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(12), default="pending")  # pending | refreshing | ok | failed
    last_refresh_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_refresh_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(String(1000))
    failures: Mapped[int] = mapped_column(Integer, default=0)  # consecutive, for retry backoff
    schema_hash: Mapped[str | None] = mapped_column(String(16))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class DynamicRefresh(Base):
    """One refresh of a dynamic table: history, duration, rows, errors and schema changes."""

    __tablename__ = "dynamic_refreshes"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    table_id: Mapped[str] = mapped_column(ForeignKey("dynamic_tables.id", ondelete="CASCADE"), index=True)
    trigger: Mapped[str] = mapped_column(String(12))  # manual | schedule | upstream | retry | create
    mode: Mapped[str] = mapped_column(String(12))  # full | incremental
    status: Mapped[str] = mapped_column(String(10), default="queued")  # queued | running | success | failed
    attempt: Mapped[int] = mapped_column(Integer, default=1)
    rows: Mapped[int | None] = mapped_column(Integer)
    rows_added: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(String(1000))
    schema_change: Mapped[dict | None] = mapped_column(JSONType)  # {added: [], removed: [], retyped: []}
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ---------- AI ----------


class AiAction(Base):
    """Every AI request: what kind, tokens used, what it proposed, and what became of it.

    The prompt itself is not stored; the generated output is, so people can review what the AI proposed
    and whether it was applied, approved or executed.
    """

    __tablename__ = "ai_actions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(24))  # sql_write | sql_explain | sql_fix | sql_optimize | sql_python | pipeline_plan | pipeline_debug
    model: Mapped[str | None] = mapped_column(String(48))
    status: Mapped[str] = mapped_column(String(12), default="ok")  # pending | ok | error | refused
    # AI credits charged (app/plans.py AI_CREDIT_COSTS). Held while pending, kept on ok, 0 on any failure.
    credits: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    output: Mapped[dict | None] = mapped_column(JSONType)
    outcome: Mapped[str | None] = mapped_column(String(16))  # proposed | applied | approved | executed | rejected
    ref_kind: Mapped[str | None] = mapped_column(String(16))
    ref_id: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


# ---------- workload and cost ----------


class CostSettings(Base):
    """A workspace's own estimated rates and budget. Vyuham never sees a cloud bill: costs are estimates."""

    __tablename__ = "cost_settings"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    compute_per_hour: Mapped[float] = mapped_column(Float, default=0.0)
    storage_per_gb_month: Mapped[float] = mapped_column(Float, default=0.0)
    scan_per_gb: Mapped[float] = mapped_column(Float, default=0.0)
    ai_input_per_mtok: Mapped[float] = mapped_column(Float, default=0.0)
    ai_output_per_mtok: Mapped[float] = mapped_column(Float, default=0.0)
    monthly_budget: Mapped[float | None] = mapped_column(Float)
    alert_threshold_pct: Mapped[int] = mapped_column(Integer, default=80)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


# ---------- governance ----------


class ColumnClassification(Base):
    """What a column holds and how sensitive it is, from the scanner or a person. Stores counts, never values."""

    __tablename__ = "column_classifications"
    __table_args__ = (UniqueConstraint("dataset_id", "column", name="uq_column_classification"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    column: Mapped[str] = mapped_column(String(200))
    label: Mapped[str] = mapped_column(String(14), default="internal")  # public | internal | confidential | restricted
    pii_type: Mapped[str | None] = mapped_column(String(24))  # email | phone | person_name | address | financial | government_id | sensitive
    source: Mapped[str] = mapped_column(String(8), default="scanner")  # scanner | manual
    confidence: Mapped[float | None] = mapped_column(Float)
    matched: Mapped[int | None] = mapped_column(Integer)
    sampled: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(10), default="active")  # active | dismissed
    updated_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class GovernancePolicy(Base):
    """A masking, classification or retention policy, configured as JSON `rules`."""

    __tablename__ = "governance_policies"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(14))  # masking | classification | retention
    name: Mapped[str] = mapped_column(String(120))
    rules: Mapped[dict] = mapped_column(JSONType, default=dict)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class PilotRequest(Base):
    """Someone asked to join the guided pilot from the website (no account needed). Staff work these by status."""

    __tablename__ = "pilot_requests"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254), index=True)
    company: Mapped[str] = mapped_column(String(160))
    database: Mapped[str] = mapped_column(String(10))  # postgres | mysql | other
    team_size: Mapped[str] = mapped_column(String(10))  # 1-10 | 11-50 | 51-200 | 200+
    need: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), default="new", index=True)  # new | contacted | active | declined
    note: Mapped[str | None] = mapped_column(String(1000))  # staff only
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class AccessGrant(Base):
    """Dataset- or column-level access for a role. No row means the role's default (read)."""

    __tablename__ = "access_grants"
    __table_args__ = (UniqueConstraint("dataset_id", "column", "role", name="uq_access_grant"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    column: Mapped[str] = mapped_column(String(200), default="")  # "" = the whole dataset
    role: Mapped[str] = mapped_column(String(16))  # data_engineer | viewer | public (shared links)
    access: Mapped[str] = mapped_column(String(8))  # none | masked | read
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class ConnectorRequest(Base):
    """A workspace asking for a connector we don't have yet (app/connectors/catalog.json), once per connector."""

    __tablename__ = "connector_requests"
    __table_args__ = (UniqueConstraint("workspace_id", "connector_id"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    connector_id: Mapped[str] = mapped_column(String(40))
    requested_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class IntegrationStatusChange(Base):
    """A status staff set on the website's integration grid (app/connectors/integrations.py). Rows are only added: the
    newest one counts, and together they are the record of who changed what and why."""

    __tablename__ = "integration_status_changes"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    integration_id: Mapped[str] = mapped_column(String(40), index=True)
    status: Mapped[str | None] = mapped_column(String(16))  # null = back to what the evidence says
    note: Mapped[str] = mapped_column(String(500))  # why, for staff only
    changed_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class TrustedCompany(Base):
    """A company on the website's "Trusted by" section (app/routers/showcase.py). Shown only with its logo and a
    recorded permission."""

    __tablename__ = "trusted_companies"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120))
    website_url: Mapped[str] = mapped_column(String(2100))
    description: Mapped[str | None] = mapped_column(String(300))
    case_study_url: Mapped[str | None] = mapped_column(String(2100))
    logo: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)  # up to 200 KB; read only to serve it
    logo_type: Mapped[str | None] = mapped_column(String(20))  # null = no logo yet
    logo_version: Mapped[int] = mapped_column(Integer, default=0)
    position: Mapped[int] = mapped_column(Integer, default=0)
    visible: Mapped[bool] = mapped_column(Boolean, default=False)
    permission_by: Mapped[str | None] = mapped_column(String(200))  # staff only
    permission_on: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class PluginPublisher(Base):
    """Who a Hub plugin comes from: Vyuham itself, or an organization that submits manifests (app/hub)."""

    __tablename__ = "plugin_publishers"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    slug: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)  # null: Vyuham
    website: Mapped[str | None] = mapped_column(String(500))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # Vyuham staff checked who they are
    suspended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Plugin(Base):
    """A plugin in the Hub's catalogue, the same for every workspace. A planned one has no version."""

    __tablename__ = "plugins"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    slug: Mapped[str] = mapped_column(String(40), unique=True)
    publisher_id: Mapped[str] = mapped_column(ForeignKey("plugin_publishers.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(24), index=True)
    more_categories: Mapped[list] = mapped_column(JSONType, default=list)
    documentation_url: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(16))  # production | beta | experimental | planned
    today: Mapped[str | None] = mapped_column(String(300))  # planned: what Vyuham already does with this tool elsewhere
    latest_version: Mapped[str | None] = mapped_column(String(32))
    builtin: Mapped[bool] = mapped_column(Boolean, default=False)  # shipped with Vyuham: kept in step by registry.sync
    listed: Mapped[bool] = mapped_column(Boolean, default=True)
    blocked_reason: Mapped[str | None] = mapped_column(String(300))  # staff stopped it everywhere: nothing installs or runs it
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    publisher: Mapped[PluginPublisher] = relationship(lazy="joined")


class PluginVersion(Base):
    """One version of a plugin and its whole manifest (app/hub/manifest.py)."""

    __tablename__ = "plugin_versions"
    __table_args__ = (UniqueConstraint("plugin_id", "version"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    plugin_id: Mapped[str] = mapped_column(ForeignKey("plugins.id", ondelete="CASCADE"))
    version: Mapped[str] = mapped_column(String(32))
    manifest: Mapped[dict] = mapped_column(JSONType)
    checksum: Mapped[str] = mapped_column(String(64))  # sha256 of the manifest
    state: Mapped[str] = mapped_column(String(16), default="in_review")  # in_review | rejected | published | deprecated
    review_note: Mapped[str | None] = mapped_column(String(500))
    submitted_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PluginInstallation(Base):
    """A plugin in one workspace. Only app/hub/lifecycle.py changes `state`."""

    __tablename__ = "plugin_installations"
    __table_args__ = (UniqueConstraint("workspace_id", "plugin_id"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    plugin_id: Mapped[str] = mapped_column(ForeignKey("plugins.id", ondelete="RESTRICT"), index=True)
    # draft | awaiting_approval | installing | installed | failed | disabled | upgrading | uninstalling
    state: Mapped[str] = mapped_column(String(20))
    version: Mapped[str] = mapped_column(String(32))
    previous_version: Mapped[str | None] = mapped_column(String(32))  # what a rollback goes back to
    error: Mapped[str | None] = mapped_column(String(500))
    health: Mapped[str] = mapped_column(String(8), default="unknown")  # unknown | ok | failing
    health_detail: Mapped[str | None] = mapped_column(String(500))
    health_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    plugin: Mapped[Plugin] = relationship(lazy="joined")


class PluginConfiguration(Base):
    """One saved revision of an installation's settings. Secrets are in `secrets` (kind "hub"), never here."""

    __tablename__ = "plugin_configurations"
    __table_args__ = (UniqueConstraint("installation_id", "revision"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    installation_id: Mapped[str] = mapped_column(ForeignKey("plugin_installations.id", ondelete="CASCADE"))
    revision: Mapped[int] = mapped_column(Integer)
    values: Mapped[dict] = mapped_column(JSONType, default=dict)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class PluginPermission(Base):
    """One scope an installation asked for, and who allowed it. Not allowed until `approved_at` is set."""

    __tablename__ = "plugin_permissions"
    __table_args__ = (UniqueConstraint("installation_id", "scope"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    installation_id: Mapped[str] = mapped_column(ForeignKey("plugin_installations.id", ondelete="CASCADE"))
    scope: Mapped[str] = mapped_column(String(40))
    approved_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class PluginJob(Base):
    """One piece of lifecycle work and how far it got. Outlives the installation, so an uninstall keeps its record."""

    __tablename__ = "plugin_jobs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    plugin_id: Mapped[str] = mapped_column(ForeignKey("plugins.id", ondelete="CASCADE"), index=True)
    installation_id: Mapped[str | None] = mapped_column(ForeignKey("plugin_installations.id", ondelete="SET NULL"), index=True)
    action: Mapped[str] = mapped_column(String(16))  # install | upgrade | rollback | uninstall
    status: Mapped[str] = mapped_column(String(10), default="queued")  # queued | running | done | failed
    steps: Mapped[list] = mapped_column(JSONType, default=list)  # [{id, label, status, detail}]
    error: Mapped[str | None] = mapped_column(String(500))
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PluginEvent(Base):
    """What happened to a plugin in a workspace: its history, kept after it is uninstalled."""

    __tablename__ = "plugin_events"
    __table_args__ = (Index("ix_plugin_events_history", "workspace_id", "plugin_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    plugin_id: Mapped[str] = mapped_column(ForeignKey("plugins.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(32))
    message: Mapped[str] = mapped_column(String(500))
    user_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class PythonEnvironment(Base):
    """A named set of pinned Python packages for a project. The packages live in the runner, never in this server."""

    __tablename__ = "python_environments"
    __table_args__ = (UniqueConstraint("workspace_id", "name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    python_version: Mapped[str] = mapped_column(String(8))
    active_build_id: Mapped[str | None] = mapped_column(String(32))  # the build in use; null: nothing installed yet
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class PythonPackage(Base):
    """A package someone chose for an environment, pinned to one version. What it needs in turn is in the build's lock."""

    __tablename__ = "python_packages"
    __table_args__ = (UniqueConstraint("environment_id", "name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    environment_id: Mapped[str] = mapped_column(ForeignKey("python_environments.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(120))  # PEP 503 normalised
    version: Mapped[str] = mapped_column(String(64))
    # What PyPI said about this version when it was pinned: license, requires, requires_python, vulnerabilities, wheel.
    facts: Mapped[dict] = mapped_column(JSONType, default=dict)
    added_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class PythonBuild(Base):
    """One installation of an environment in the runner: what was asked for, exactly what was installed, and how it went."""

    __tablename__ = "python_builds"
    __table_args__ = (UniqueConstraint("environment_id", "number"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    environment_id: Mapped[str] = mapped_column(ForeignKey("python_environments.id", ondelete="CASCADE"))
    number: Mapped[int] = mapped_column(Integer)
    packages: Mapped[dict] = mapped_column(JSONType, default=dict)  # {name: version} as chosen
    lock: Mapped[list | None] = mapped_column(JSONType)  # [{name, version}] everything installed
    status: Mapped[str] = mapped_column(String(10), default="queued")  # queued | running | done | failed
    error: Mapped[str | None] = mapped_column(String(2000))
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MlModel(Base):
    """One "Predict a column" training run on a dataset (app/ml/predict.py), its results and where its files are."""

    __tablename__ = "ml_models"
    __table_args__ = (
        Index("uq_ml_models_in_use", "dataset_id", "target", unique=True, postgresql_where=text("in_use"), sqlite_where=text("in_use")),
    )

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    dataset_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # the version it learned from
    target: Mapped[str] = mapped_column(String(200))
    task: Mapped[str] = mapped_column(String(16))  # classification | regression
    inputs: Mapped[list] = mapped_column(JSONType, default=list)
    excluded: Mapped[list] = mapped_column(JSONType, default=list)  # [{column, reason, message}]
    split_by: Mapped[str | None] = mapped_column(String(200))  # a date column: train on older rows, test on newer
    status: Mapped[str] = mapped_column(String(16), default="queued")  # queued | running | done | failed
    error: Mapped[str | None] = mapped_column(String(500))
    result: Mapped[dict | None] = mapped_column(JSONType)  # TrainResult.to_dict(): metrics, baseline, importances...
    artifact_path: Mapped[str | None] = mapped_column(String(500))  # the joblib model, written by Vyuham only
    predictions_path: Mapped[str | None] = mapped_column(String(500))  # every row with its prediction, Parquet
    predictions_dataset_id: Mapped[str | None] = mapped_column(ForeignKey("datasets.id", ondelete="SET NULL"))
    # In use: its predictions dataset is refreshed when the source changes. One model per dataset and target.
    in_use: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    last_scored_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    health: Mapped[dict | None] = mapped_column(JSONType)  # the last refresh: status, warnings, live, error, checked_at
    remote: Mapped[dict | None] = mapped_column(JSONType)  # trained in the customer's Kubeflow: {kind, run_id, url}
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Notebook(Base):
    """A Python notebook (ML Studio). `content` is Jupyter's own format, nbformat 4, so a file moves in and out unchanged.

    The API never runs the code: it runs in the person's browser, in an isolated frame (docs/plans/ml-studio.md).
    """

    __tablename__ = "notebooks"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    kernel: Mapped[str] = mapped_column(String(16), default="pyodide")
    content: Mapped[dict] = mapped_column(JSONType)
    size: Mapped[int] = mapped_column(Integer, default=0)  # bytes of `content` as JSON, for the workspace's total
    revision: Mapped[int] = mapped_column(Integer, default=1)  # goes up on every save; a save from an older one is refused
    outputs_role: Mapped[str] = mapped_column(String(20))  # whose access the saved outputs were made with
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    updated_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class NotebookVersion(Base):
    """An earlier state of a notebook: its code and text, never its outputs (they can hold data, and they're large)."""

    __tablename__ = "notebook_versions"
    __table_args__ = (UniqueConstraint("notebook_id", "version", name="uq_notebook_versions_version"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    notebook_id: Mapped[str] = mapped_column(ForeignKey("notebooks.id", ondelete="CASCADE"))
    version: Mapped[int] = mapped_column(Integer)
    content: Mapped[dict] = mapped_column(JSONType)
    created_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("user.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# ---------- keep denormalised tenant columns filled ----------

from sqlalchemy import event as _event  # noqa: E402


@_event.listens_for(Chart, "before_insert")
def _chart_workspace(mapper, connection, target: Chart) -> None:
    """Charts carry their dashboard's workspace_id (for row-level security); callers needn't set it."""
    if target.workspace_id is None:
        if target.dashboard is not None and target.dashboard.workspace_id:
            target.workspace_id = target.dashboard.workspace_id
        elif target.dashboard_id:
            target.workspace_id = connection.execute(
                text("SELECT workspace_id FROM dashboards WHERE id = :id"), {"id": target.dashboard_id}
            ).scalar()
