from datetime import date, datetime, timezone
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

# SQLite hands back naive datetimes; they are stored in UTC, so say so in the JSON ("...Z").
UtcDatetime = Annotated[datetime, AfterValidator(lambda d: d if d.tzinfo else d.replace(tzinfo=timezone.utc))]


class WorkspaceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    organization_id: str | None = None
    logo_url: str | None = None


class OrganizationRef(BaseModel):
    id: str
    name: str
    plan: str = "free"


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    # Effective role in the current workspace (owner | admin | data_engineer | viewer); null before onboarding.
    role: str | None
    org_role: str | None = None
    # What the role allows (app/permissions.py). The web app uses it to hide controls; the API enforces it.
    permissions: list[str] = []
    job_role: str | None = None
    email_verified: bool = False
    # Vyuham support staff: sees the support inbox, help-article editor and incident tools.
    is_staff: bool = False
    workspace: WorkspaceOut | None
    organization: OrganizationRef | None = None
    workspaces: list[dict] = []
    needs_onboarding: bool = False
    # The organization requires two-factor sign-in for owners/admins and this person hasn't turned it on:
    # every workspace request answers 403 mfa_required until they do.
    mfa_setup_required: bool = False


class ColumnOut(BaseModel):
    name: str
    type: str
    empty_ratio: float
    examples: list[str]
    calculated: bool = False  # a formula column (app/analytics)
    # What was cleaned when the data was read ("2 cells with “n/a” read as empty."), shown after upload.
    notes: list[str] = Field(default_factory=list)
    # After a retype to number or date: values that still can't be read as that type (they count as empty).
    unreadable: int = 0
    unreadable_examples: list[str] = Field(default_factory=list)


class DatasetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    source_filename: str
    source_kind: str
    sheet: str | None
    row_count: int
    columns: list[ColumnOut]
    file_size: int = 0
    created_at: UtcDatetime
    updated_at: UtcDatetime | None = None
    # Database-backed datasets (source_kind postgres | mysql); empty for uploads.
    connection_id: str | None = None
    source_table: str | None = None
    source_query: str | None = None
    refresh: str | None = None
    last_synced_at: UtcDatetime | None = None
    sync_started_at: UtcDatetime | None = None
    sync_finished_at: UtcDatetime | None = None
    sync_error: str | None = None
    # How syncs read the source (app/incremental.py); None = full refresh. The watermark is the checkpoint:
    # the newest cursor value synced so far, which is also how fresh the source data is.
    sync_strategy: str | None = None
    sync_config: dict | None = None
    sync_watermark: dict | None = None
    # Data platform: medallion layer, a description, and how a derived/linked dataset is rebuilt.
    layer: str | None = None
    description: str | None = None
    origin: dict | None = None


def _known_kind(kind: str) -> str:
    """Any database with a registered connector (app/connectors/registry.py)."""
    from app.connectors import registry

    if registry.find(kind) is None:
        registry.get(kind)  # raises ConnectorError (a ValueError) naming the supported databases
    return kind


ConnectionKind = Annotated[str, StringConstraints(min_length=1, max_length=16), AfterValidator(_known_kind)]
SslMode = Literal["require", "verify-ca", "verify-full", "disable"]
MAX_PEM = 32_768
Refresh = Literal["manual", "hourly", "daily"]


class ConnectionFields(BaseModel):
    kind: ConnectionKind
    host: str = Field(min_length=1, max_length=253)
    port: int = Field(ge=1, le=65535)
    database: str = Field(min_length=1, max_length=255)
    username: str = Field(min_length=1, max_length=255)
    ssl_mode: SslMode = "require"
    # PEM text, write-only (never returned): the server's CA, and a client certificate with its key.
    # On a test of a saved connection, empty means "use the stored one".
    ssl_ca: str | None = Field(default=None, max_length=MAX_PEM, repr=False)
    ssl_cert: str | None = Field(default=None, max_length=MAX_PEM, repr=False)
    ssl_key: str | None = Field(default=None, max_length=MAX_PEM, repr=False)

    @field_validator("host", "database", "username")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()


class ConnectionTestIn(ConnectionFields):
    # Testing a saved connection can leave this empty to reuse its stored password.
    password: str = Field(default="", max_length=1000, repr=False)
    connection_id: str | None = None


class ConnectionIn(ConnectionFields):
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=1000, repr=False)


class ConnectionPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    host: str | None = Field(default=None, min_length=1, max_length=253)
    port: int | None = Field(default=None, ge=1, le=65535)
    database: str | None = Field(default=None, min_length=1, max_length=255)
    username: str | None = Field(default=None, min_length=1, max_length=255)
    # Omitted = keep the stored one, unless the host, port, type or SSL protection changes (routers/connections.py).
    password: str | None = Field(default=None, min_length=1, max_length=1000, repr=False)
    ssl_mode: SslMode | None = None
    # Omitted = keep the stored one; "" = remove it.
    ssl_ca: str | None = Field(default=None, max_length=MAX_PEM, repr=False)
    ssl_cert: str | None = Field(default=None, max_length=MAX_PEM, repr=False)
    ssl_key: str | None = Field(default=None, max_length=MAX_PEM, repr=False)

    @field_validator("host", "database", "username")
    @classmethod
    def _strip(cls, v: str | None) -> str | None:
        return v.strip() if v is not None else v


class ConnectionOut(BaseModel):
    """A saved connection. The password is never included."""

    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    kind: str
    host: str
    port: int
    database: str
    username: str
    ssl_mode: str
    status: str
    last_error: str | None = None
    last_checked_at: UtcDatetime | None = None
    disabled_at: UtcDatetime | None = None
    created_at: UtcDatetime
    dataset_count: int = 0
    # From the last check; null when the database couldn't tell us. The SQL is there when the user can change data.
    can_write: bool | None = None
    on_replica: bool | None = None
    read_only_sql: str | None = None
    # Whether certificates are stored; the certificates themselves are never returned.
    has_ssl_ca: bool = False
    has_client_cert: bool = False


class ColumnInfoOut(BaseModel):
    name: str
    type: str  # the source database's own name for it
    nullable: bool
    primary_key: bool


class ConnectionTestOut(BaseModel):
    ok: bool
    message: str
    table_count: int | None = None
    view_count: int | None = None
    schema_count: int | None = None
    latency_ms: int | None = None
    server_version: str | None = None
    can_write: bool | None = None
    on_replica: bool | None = None
    read_only_sql: str | None = None  # what to run for a read-only user, when this one can change data


class CatalogSchemaOut(BaseModel):
    name: str  # "" for a database without schemas
    table_count: int
    view_count: int


class CatalogTableOut(BaseModel):
    key: str
    schema_name: str = ""
    name: str
    kind: str
    rows: int | None = None
    columns: list[ColumnInfoOut] | None = None  # None until someone has opened the table
    columns_at: UtcDatetime | None = None


class CatalogOut(BaseModel):
    """What discovery found in a connection's database, as of `discovered_at` (None: never discovered)."""

    connection_id: str
    discovered_at: UtcDatetime | None = None
    schemas: list[CatalogSchemaOut]
    tables: list[CatalogTableOut]


class TableOut(BaseModel):
    key: str
    schema_name: str | None = Field(default=None, alias="schema")
    name: str
    kind: str
    rows: int | None = None

    model_config = ConfigDict(populate_by_name=True)


class TablePreviewOut(BaseModel):
    """First rows of a table in a connected database (not the chart preview below)."""

    columns: list[str]
    rows: list[list]


class SyncDatasetsIn(BaseModel):
    """Create datasets from a connection: several tables, or one query with a name."""

    # Each table's first sync runs during the request, so keep a batch small.
    tables: list[Annotated[str, StringConstraints(min_length=1, max_length=255)]] = Field(default_factory=list, max_length=10)
    query: str | None = Field(default=None, max_length=20_000)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    refresh: Refresh = "daily"

    @model_validator(mode="after")
    def _one_source(self):
        if bool(self.tables) == bool(self.query):
            raise ValueError("Pick one or more tables, or write one query")
        if self.query and not self.name:
            raise ValueError("Give the query's dataset a name")
        return self


class SyncCreatedOut(BaseModel):
    datasets: list[DatasetOut]
    errors: dict[str, str] = Field(default_factory=dict)  # table -> why it couldn't be synced


SourceColumn = Annotated[str, StringConstraints(min_length=1, max_length=255)]


class SyncSettingsIn(BaseModel):
    """How a connected dataset syncs. Column names are the source's, as listed by /source-columns."""

    strategy: Literal["full", "append", "upsert"] = "full"
    cursor: SourceColumn | None = None
    primary_key: list[SourceColumn] = Field(default_factory=list, max_length=8)
    detect_deletes: bool = False
    lookback_minutes: int = Field(default=0, ge=0, le=7 * 24 * 60)
    columns: list[SourceColumn] = Field(default_factory=list, max_length=500)  # empty = every column


class SyncRunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    strategy: str
    trigger: str
    status: str
    cancel_requested: bool = False
    started_at: UtcDatetime
    finished_at: UtcDatetime | None = None
    duration_ms: int | None = None
    rows_read: int = 0
    rows_inserted: int = 0
    rows_updated: int = 0
    rows_deleted: int = 0
    duplicates_skipped: int = 0
    rows_with_errors: int = 0
    error_samples: list[dict] | None = None
    watermark_before: str | None = None
    watermark_after: str | None = None
    source_rows: int | None = None
    target_rows: int | None = None
    reconciliation: str | None = None
    schema_change: dict | None = None
    notes: list[str] | None = None
    attempts: int = 1
    error: str | None = None


HHMM =r"^([01]\d|2[0-3]):[0-5]\d$"


class ProfileIn(BaseModel):
    job_role: str = Field(min_length=2, max_length=280)
    phone: str | None = Field(default=None, max_length=32, pattern=r"^\+?[0-9 ()-]{6,32}$")
    timezone: str | None = Field(default=None, max_length=64)
    work_start: str | None = Field(default=None, pattern=HHMM)
    work_end: str | None = Field(default=None, pattern=HHMM)
    signature: str | None = Field(default=None, max_length=400_000, pattern=r"^data:image/(png|svg\+xml);base64,")
    dashboard_visibility: Literal["team", "anyone"] = "team"
    notify_email: bool = True
    notify_weekly: bool = True

    @field_validator("job_role")
    @classmethod
    def _strip_role(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 2:
            raise ValueError("Describe your role in a few words")
        return v

    @field_validator("phone", "timezone", "signature", mode="before")
    @classmethod
    def _blank_is_none(cls, v):
        return None if isinstance(v, str) and not v.strip() else v


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    job_role: str = ""  # empty until the first save
    phone: str | None = None
    timezone: str | None = None
    work_start: str | None = None
    work_end: str | None = None
    signature: str | None = None
    dashboard_visibility: str = "team"
    notify_email: bool = True
    notify_weekly: bool = True
    updated_at: UtcDatetime | None = None


class MemberOut(BaseModel):
    id: str
    name: str
    email: str
    role: str
    job_role: str | None
    joined_at: UtcDatetime
    status: str = "available"
    status_message: str | None = None
    leave_type: str | None = None
    leave_until: date | None = None
    backup_name: str | None = None


class FeedbackIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=2000)


class ActivityOut(BaseModel):
    id: str
    kind: Literal["dataset", "member", "profile", "leave", "task"]
    title: str
    detail: str
    actor: str
    at: UtcDatetime


PresenceStatus = Literal["available", "away", "busy", "dnd", "appear_offline", "out_of_office", "on_leave"]
LeaveType = Literal["sick", "casual", "paid"]


class LeaveIn(BaseModel):
    leave_type: LeaveType
    start_date: date
    end_date: date
    backup_user_id: str | None = None
    backup_name: str | None = Field(default=None, max_length=200)
    note: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _check(self):
        if self.end_date < self.start_date:
            raise ValueError("The leave can't end before it starts")
        if self.backup_name is not None:
            self.backup_name = self.backup_name.strip() or None
        if not self.backup_user_id and not self.backup_name:
            raise ValueError("Pick who covers for you while you're away")
        return self


class PresenceIn(BaseModel):
    status: PresenceStatus
    message: str | None = Field(default=None, max_length=280)
    leave: LeaveIn | None = None

    @model_validator(mode="after")
    def _check(self):
        # on_leave without `leave` keeps the current leave (checked in the router).
        if self.status != "on_leave":
            self.leave = None
        return self


class LeaveOut(BaseModel):
    id: str
    leave_type: str
    start_date: date
    end_date: date
    backup_user_id: str | None
    backup_name: str | None  # resolved display name of the backup
    note: str | None
    status: str
    created_at: UtcDatetime


class PresenceOut(BaseModel):
    status: str = "available"
    message: str | None = None
    leave: LeaveOut | None = None
    updated_at: UtcDatetime | None = None


ColumnType = Literal["number", "date", "category", "text"]


class DatasetPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    # column name -> new type; only the columns being changed
    column_types: dict[str, ColumnType] | None = None
    # Database-backed and query-built datasets only.
    refresh: Literal["manual", "hourly", "daily"] | None = None
    # "" clears the layer.
    layer: Literal["bronze", "silver", "gold", ""] | None = None
    description: str | None = Field(default=None, max_length=500)


class RowFilter(BaseModel):
    field: str
    op: str
    value: object | None = None


class RowsOut(BaseModel):
    rows: list[dict]
    total: int
    page: int
    size: int


# ---------- charts & dashboards ----------

Agg = Literal["sum", "count", "avg", "min", "max", "count_distinct", "metric"]  # "metric": `field` is an approved metric's id
ChartType = Literal[
    "line", "bar", "pie", "donut", "kpi", "table", "area", "hbar", "combo", "scatter", "bubble", "funnel", "treemap", "gauge",
    "heatmap", "waterfall", "pivot", "map",
]
# Chart types that can show one series per value of a second dimension (the Colour shelf).
SPLITTABLE = ("line", "area", "bar", "hbar", "table", "heatmap", "pivot")
# Need a second dimension to mean anything.
NEEDS_SERIES = ("heatmap",)
# Need a dimension on Columns.
NEEDS_GROUP = ("heatmap", "waterfall", "pivot", "map", "bubble")
Palette = Literal["brand", "cool", "warm", "mono", "vivid"]
HEX = r"^#[0-9a-fA-F]{6}$"


class SpecMetric(BaseModel):
    field: str = Field(min_length=1, max_length=255)
    agg: Agg
    label: str | None = Field(default=None, max_length=200)  # set by the server for approved metrics


class SqlParam(BaseModel):
    """A value for one {{name}} placeholder in SQL Lab SQL (app/sql_params.py)."""

    name: str = Field(pattern=r"^[A-Za-z_][A-Za-z0-9_]{0,39}$")
    type: Literal["text", "number", "date"] = "text"
    value: str = Field(default="", max_length=1_000)


class SpecFilter(BaseModel):
    field: str = Field(min_length=1, max_length=255)
    op: Literal["eq", "neq", "gt", "gte", "lt", "lte", "between", "in", "contains", "empty", "not_empty"]
    value: object | None = None


class NumberFormat(BaseModel):
    model_config = ConfigDict(extra="forbid")
    style: Literal["auto", "number", "compact", "percent", "currency"] = "auto"
    decimals: int | None = Field(default=None, ge=0, le=4)
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")


class ChartSpecIn(BaseModel):
    """Mirrors frontend/src/features/charts/chart-spec.ts."""

    model_config = ConfigDict(extra="forbid")
    dataset: str = Field(min_length=1, max_length=32)
    metrics: list[SpecMetric] = Field(min_length=1, max_length=5)
    groupBy: str | None = Field(default=None, max_length=255)
    # The Colour shelf: a second dimension that splits the chart into one series per value.
    seriesBy: str | None = Field(default=None, max_length=255)
    dateBucket: Literal["day", "week", "month", "quarter", "year"] | None = None
    filters: list[SpecFilter] = Field(default_factory=list, max_length=20)
    chartType: ChartType
    title: str = Field(min_length=1, max_length=200)
    sort: Literal["label", "value_desc", "value_asc"] | None = None
    limit: int | None = Field(default=None, ge=1, le=1000)
    color: str | None = Field(default=None, pattern=HEX)
    insight: str | None = Field(default=None, max_length=300)
    # Gauge charts: the goal the value is measured against.
    target: float | None = None
    # Charts saved from SQL Lab: the query is the definition; metrics/groupBy name its result columns.
    sql: str | None = Field(default=None, max_length=10_000)
    # Values for the query's {{name}} placeholders, fixed when the chart was saved.
    params: list[SqlParam] | None = Field(default=None, max_length=20)
    # Bar and area charts split by colour: stack the series instead of drawing them side by side.
    stack: bool | None = None
    # Drill-down: the dimensions a click on a category opens next (date columns drill year to day by themselves).
    drill: list[Annotated[str, StringConstraints(min_length=1, max_length=255)]] | None = Field(default=None, max_length=3)
    format: NumberFormat | None = None
    palette: Palette | None = None

    @model_validator(mode="after")
    def _series_fits(self):
        if self.seriesBy is not None:
            if self.sql is not None:
                raise ValueError("Charts from SQL Lab can't be split by colour.")
            if self.chartType not in SPLITTABLE:
                raise ValueError("Only line, area, bar, table, heatmap and pivot charts can be split by colour.")
        if self.chartType in NEEDS_SERIES and not self.seriesBy:
            raise ValueError("A heatmap needs a second field on Colour (its rows).")
        if self.chartType in NEEDS_GROUP and not self.groupBy:
            raise ValueError("This chart type needs a field on Columns.")
        if self.sql is not None and self.chartType in ("pivot", "heatmap"):
            raise ValueError("Pivot tables and heatmaps are built from a dataset, not from SQL Lab.")
        if self.sql is not None and self.drill:
            raise ValueError("Charts from SQL Lab can't drill down.")
        if self.chartType == "bubble" and len(self.metrics) < 2:
            raise ValueError("A bubble chart needs at least two measures (x and y; a third sets the size).")
        return self


PageId = Annotated[str, StringConstraints(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")]


class ChartIn(BaseModel):
    spec: ChartSpecIn
    kind: Literal["card", "kpi"] = "card"
    note: str | None = Field(default=None, max_length=500)
    page_id: PageId | None = None


class ChartPatch(BaseModel):
    spec: ChartSpecIn | None = None
    kind: Literal["card", "kpi"] | None = None
    note: str | None = Field(default=None, max_length=500)
    page_id: PageId | None = None


class PageItem(BaseModel):
    id: PageId
    name: str = Field(min_length=1, max_length=60)


class ChartOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    dataset_id: str | None
    spec: dict
    kind: str
    note: str | None
    position: int
    page_id: str | None = None


class KpiLayoutItem(BaseModel):
    i: str
    x: int = Field(ge=0, le=100)
    y: int = Field(ge=0, le=1000)
    w: int = Field(ge=1, le=12)
    h: int = Field(ge=1, le=12)


class DashboardIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=500)
    # workspace: everyone in the workspace finds it; private: only you (and owners/admins).
    visibility: Literal["workspace", "private"] = "workspace"


class DashboardVariable(BaseModel):
    """A value people pick on the dashboard that fills the {{name}} placeholder of its SQL charts."""

    name: str = Field(pattern=r"^[A-Za-z_][A-Za-z0-9_]{0,39}$")
    label: str = Field(min_length=1, max_length=60)
    type: Literal["text", "number", "date"] = "text"
    default: str = Field(default="", max_length=1_000)
    options: list[Annotated[str, StringConstraints(max_length=200)]] = Field(default_factory=list, max_length=50)


class DashboardPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=500)
    date_fields: dict[str, str] | None = None
    filter_columns: list[str] | None = Field(default=None, max_length=6)
    kpi_layout: list[KpiLayoutItem] | None = Field(default=None, max_length=24)
    canvas_layout: list[KpiLayoutItem] | None = Field(default=None, max_length=60)
    pages: list[PageItem] | None = Field(default=None, min_length=1, max_length=20)
    visibility: Literal["workspace", "private"] | None = None
    variables: list[DashboardVariable] | None = Field(default=None, max_length=10)
    refresh_seconds: Literal[0, 60, 300, 900, 3600] | None = None
    theme: Literal["auto", "light", "dark"] | None = None


class DatasetRef(BaseModel):
    id: str
    name: str
    columns: list[ColumnOut]


class DashboardOut(BaseModel):
    id: str
    name: str
    description: str | None
    date_fields: dict
    filter_columns: list
    kpi_layout: list
    canvas_layout: list = Field(default_factory=list)
    pages: list[PageItem] = Field(default_factory=list)
    share_token: str | None
    created_at: UtcDatetime
    updated_at: UtcDatetime
    visibility: str = "workspace"
    created_by: str | None = None
    updated_by: str | None = None
    charts: list[ChartOut]
    datasets: list[DatasetRef]
    can_edit: bool
    variables: list[DashboardVariable] = Field(default_factory=list)
    refresh_seconds: int = 0
    theme: str = "auto"


class DashboardSummary(BaseModel):
    id: str
    name: str
    description: str | None
    chart_count: int
    kpi_count: int
    dataset_names: list[str]
    shared: bool
    updated_at: UtcDatetime
    visibility: str = "workspace"
    created_by: str | None = None
    updated_by: str | None = None


class InsightOut(BaseModel):
    headline: str
    trend: Literal["up", "down", "flat"]
    note: str
    value: float | None = None
    previous: float | None = None
    change: float | None = None


class ChartViewOut(BaseModel):
    id: str
    rows: list[dict] = Field(default_factory=list)
    insight: InsightOut | None = None
    error: str | None = None
    # How long this chart's queries took in this view, and when its rows were computed if they came
    # from the result cache (None: computed now).
    ms: float | None = None
    cached_at: UtcDatetime | None = None


class PeriodOut(BaseModel):
    date_from: date
    date_to: date
    prev_from: date
    prev_to: date


class DashboardViewOut(BaseModel):
    charts: list[ChartViewOut]
    period: PeriodOut | None
    # The oldest result on the page: every number shown is at least this fresh.
    as_of: UtcDatetime | None = None
    ms: float | None = None


class DrillIn(BaseModel):
    # The values clicked so far, one per level ("2025", then "2025-Q2"; or "North", then "Product 3").
    path: list[Annotated[str, StringConstraints(max_length=255)]] = Field(default_factory=list, max_length=4)
    date_from: date | None = None
    date_to: date | None = None
    filters: dict[str, str] = Field(default_factory=dict)
    variables: dict[str, str] = Field(default_factory=dict)


class DrillOut(BaseModel):
    spec: dict
    rows: list[dict]
    insight: InsightOut
    level: str
    can_drill: bool
    # The filters the path adds, for drill-through to the rows.
    filters: list[dict]


class ForecastIn(BaseModel):
    """The dashboard's current filters (as for drill) and how many periods ahead to forecast."""

    horizon: int = Field(default=6, ge=1, le=24)
    date_from: date | None = None
    date_to: date | None = None
    filters: dict[str, str] = Field(default_factory=dict)


class ForecastPoint(BaseModel):
    label: str
    value: float
    low: float
    high: float


class ForecastOut(BaseModel):
    metric: str  # the row key of the forecast measure (the chart's first one)
    points: list[ForecastPoint]
    anomalies: list[str]  # labels of past points that were far off what the model expected
    method: str
    mape: float | None  # average one-step error on the history, %; None when the series touches 0


class ExplainIn(BaseModel):
    """The dashboard's current filters (as for drill) and the two buckets to compare; both empty = the last two complete ones."""

    from_label: str | None = Field(default=None, max_length=16)
    to_label: str | None = Field(default=None, max_length=16)
    date_from: date | None = None
    date_to: date | None = None
    filters: dict[str, str] = Field(default_factory=dict)


class DriverSegment(BaseModel):
    value: str
    from_value: float
    to_value: float
    change: float
    share: float | None  # change / total change; None when the total didn't move


class DriverDimension(BaseModel):
    column: str
    concentration: float  # |biggest change| / sum of |changes|, 0..1
    segments: list[DriverSegment]


class ExplainOut(BaseModel):
    metric: str
    from_label: str
    to_label: str
    from_value: float
    to_value: float
    change: float
    pct_change: float | None
    sentence: str
    best: str | None  # the column that explains the change best
    dimensions: list[DriverDimension]


class AnnotationIn(BaseModel):
    x: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1, max_length=300)


class AnnotationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    chart_id: str
    x: str
    text: str
    created_by: str | None
    created_at: UtcDatetime


class PreviewIn(BaseModel):
    spec: ChartSpecIn
    date_from: date | None = None
    date_to: date | None = None
    date_field: str | None = None


class PreviewOut(BaseModel):
    rows: list[dict]
    insight: InsightOut


class OrderIn(BaseModel):
    chart_ids: list[str] = Field(max_length=200)


class ShareOut(BaseModel):
    share_token: str | None


class RefreshHookIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    dataset_ids: list[str] = Field(min_length=1, max_length=50)


class RefreshHookOut(BaseModel):
    """A refresh hook. The token is never included after creation."""

    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    dataset_ids: list[str]
    token_hint: str
    created_at: UtcDatetime
    last_called_at: UtcDatetime | None = None
    revoked_at: UtcDatetime | None = None


class RefreshHookCreatedOut(RefreshHookOut):
    """Returned once, at creation: the only time the full URL path is shown."""

    path: str
