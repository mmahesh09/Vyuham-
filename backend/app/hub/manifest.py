"""The plugin.json standard: what a plugin says about itself before anyone installs it.

A manifest is data. Nothing here imports or runs what it names, so a submitted one can be checked safely: unknown
fields are refused, links are https only (the web app renders them), and the form schemas are a small fixed subset of
JSON Schema with no patterns, so a manifest can't slow the server down with a regular expression.

What a permission means, and whether it is sensitive, is decided here and never by the manifest.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from packaging.version import InvalidVersion, Version
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

CATEGORIES = {
    "databases": "Databases",
    "cloud": "Cloud providers",
    "apache": "Apache ecosystem",
    "data-engineering": "Data engineering",
    "warehouses": "Data warehouses",
    "streaming": "Messaging and streaming",
    "orchestration": "Workflow orchestration",
    "bi": "BI and dashboards",
    "machine-learning": "Machine learning",
    "ai": "AI and LLM",
    "data-quality": "Data quality",
    "governance": "Data governance",
    "observability": "Data observability",
    "python": "Python packages",
    "storage": "Storage",
    "search": "Search engines",
    "apis": "APIs",
    "developer-tools": "Developer tools",
    "custom": "Custom plugins",
}


class Scope(BaseModel):
    label: str
    detail: str
    sensitive: bool  # an owner or admin has to approve it by name


SCOPES = {
    "network.connect": Scope(label="Connect to your server", detail="Opens connections only to the address you enter.", sensitive=False),
    "credentials.use": Scope(label="Use the credentials you save", detail="Stored encrypted. Never shown again or written to logs.", sensitive=False),
    "metadata.read": Scope(label="Read names and structure", detail="Lists what exists, such as schemas, tables, topics or workflows.", sensitive=False),
    "data.read": Scope(label="Read the data you choose", detail="Reads rows or files from the items you pick.", sensitive=True),
    "messages.read": Scope(label="Read message contents", detail="Shows recent messages from the topics you open.", sensitive=True),
    "actions.trigger": Scope(label="Start work in that system", detail="Starts a run when someone in your workspace asks for it.", sensitive=True),
}

# Every capability a plugin can declare, one by one, so a page can say what is missing as well as what works.
CAPABILITIES = {
    "test_connection": "Test the connection",
    "browse": "Browse what is there",
    "schemas": "Browse schemas",
    "preview": "Preview data",
    "import": "Import as a dataset",
    "scheduled_refresh": "Hourly or daily refresh",
    "incremental": "Read only new and changed rows",
    "delete_detection": "Detect deleted rows",
    "cdc": "Change data capture",
    "client_certificates": "Client certificates",
    "run_history": "Run history",
    "trigger": "Start a run",
    "lag": "Consumer lag",
}

Stability = Literal["production", "beta", "experimental", "planned"]


def _version(v: str) -> str:
    try:
        parsed = Version(v)
    except InvalidVersion:
        raise ValueError("must be a version such as 1.0.0") from None
    if len(parsed.release) != 3 or parsed.local or parsed.epoch:
        raise ValueError("must have three parts, such as 1.0.0")
    return v


def _https(v: str) -> str:
    from urllib.parse import urlsplit

    parts = urlsplit(v)
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
        raise ValueError("must be a link that starts with https://")
    return v


VersionStr = Annotated[str, Field(max_length=32), AfterValidator(_version)]
Link = Annotated[str, Field(max_length=500), AfterValidator(_https)]
Slug = Annotated[str, Field(min_length=2, max_length=40, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]
Line = Annotated[str, Field(min_length=1, max_length=300)]
FieldName = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FormField(_Strict):
    """One question on the configuration form."""

    type: Literal["string", "integer", "boolean"]
    title: str = Field(min_length=1, max_length=80)
    description: str | None = Field(None, max_length=300)
    default: str | int | bool | None = None
    enum: list[Annotated[str, Field(max_length=100)]] | None = Field(None, min_length=1, max_length=50)
    minimum: int | None = None
    maximum: int | None = None
    multiline: bool = False  # a certificate or a key file


class FormSchema(_Strict):
    type: Literal["object"] = "object"
    properties: dict[FieldName, FormField] = Field(default_factory=dict, max_length=30)
    required: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def _required_exist(self):
        missing = [r for r in self.required if r not in self.properties]
        if missing:
            raise ValueError(f"required names fields that aren't in properties: {', '.join(missing)}")
        return self


class PermissionRequest(_Strict):
    scope: str
    reason: Line  # why this plugin needs it, shown when someone approves it
    optional: bool = False  # the plugin works without it, so it is off until someone turns it on

    @model_validator(mode="after")
    def _known(self):
        if self.scope not in SCOPES:
            raise ValueError(f"unknown scope “{self.scope}”. Use one of: {', '.join(SCOPES)}")
        return self


class Dependency(_Strict):
    plugin: Slug
    minimum_version: VersionStr


class HealthCheck(_Strict):
    interval_minutes: int = Field(60, ge=15, le=1440)
    timeout_seconds: int = Field(15, ge=1, le=60)


class Change(_Strict):
    version: VersionStr
    date: date
    changes: list[Line] = Field(min_length=1, max_length=30)


class Manifest(_Strict):
    id: str = Field(max_length=120, pattern=r"^[a-z0-9-]+(\.[a-z0-9-]+)+$", description="A unique name you control, such as com.example.my-plugin")
    name: str = Field(min_length=2, max_length=60)
    slug: Slug
    description: str = Field(min_length=10, max_length=200)
    publisher: Slug
    version: VersionStr
    category: str
    more_categories: list[str] = Field(default_factory=list, max_length=4)
    keywords: list[Annotated[str, Field(max_length=40)]] = Field(default_factory=list, max_length=15)
    icon: Slug | None = None
    documentation_url: Link | None = None
    source_repository: Link | None = None
    license: str = Field(min_length=2, max_length=60, description="An SPDX name, such as Apache-2.0")
    runtime: Literal["builtin", "python"]
    entrypoint: str = Field(max_length=200, pattern=r"^[A-Za-z_][\w.]*:[A-Za-z_]\w*$", description="module:Class")
    minimum_vyuham_version: VersionStr
    maximum_vyuham_version: VersionStr | None = None
    dependencies: list[Dependency] = Field(default_factory=list, max_length=20)
    permissions: list[PermissionRequest] = Field(max_length=len(SCOPES))
    capabilities: dict[str, bool]
    configuration_schema: FormSchema
    secrets_schema: FormSchema = Field(default_factory=FormSchema)
    health_check: HealthCheck = Field(default_factory=HealthCheck)
    installation_instructions: list[Line] = Field(min_length=1, max_length=15)
    changelog: list[Change] = Field(min_length=1, max_length=100)
    status: Stability

    @model_validator(mode="after")
    def _consistent(self):
        unknown = [c for c in (self.category, *self.more_categories) if c not in CATEGORIES]
        if unknown:
            raise ValueError(f"unknown category “{unknown[0]}”. Use one of: {', '.join(CATEGORIES)}")
        unknown = [c for c in self.capabilities if c not in CAPABILITIES]
        if unknown:
            raise ValueError(f"unknown capability “{unknown[0]}”. Use one of: {', '.join(CAPABILITIES)}")
        scopes = [p.scope for p in self.permissions]
        if len(set(scopes)) != len(scopes):
            raise ValueError("each permission can be listed once")
        if any(f.type != "string" or f.default is not None or f.enum for f in self.secrets_schema.properties.values()):
            raise ValueError("secrets_schema fields must be plain strings with no default or enum")
        both = set(self.secrets_schema.properties) & set(self.configuration_schema.properties)
        if both:
            raise ValueError(f"a field can't be both a setting and a secret: {', '.join(sorted(both))}")
        if self.version not in {c.version for c in self.changelog}:
            raise ValueError(f"the changelog has no entry for version {self.version}")
        if self.maximum_vyuham_version and Version(self.maximum_vyuham_version) < Version(self.minimum_vyuham_version):
            raise ValueError("maximum_vyuham_version is below minimum_vyuham_version")
        return self

    def works_with(self, vyuham: str) -> bool:
        v = Version(vyuham)
        return Version(self.minimum_vyuham_version) <= v and (
            self.maximum_vyuham_version is None or v <= Version(self.maximum_vyuham_version))


class Planned(_Strict):
    """Something people can ask for. There is no manifest because there is nothing to install."""

    slug: Slug
    name: str = Field(min_length=2, max_length=60)
    description: str = Field(min_length=10, max_length=200)
    category: Literal[tuple(CATEGORIES)]  # type: ignore[valid-type]
    more_categories: list[Literal[tuple(CATEGORIES)]] = Field(default_factory=list)  # type: ignore[valid-type]
    documentation_url: Link
    today: Line | None = None  # what Vyuham already does with this tool, somewhere else in the app
