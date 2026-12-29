"""The database plugins: the existing connectors (app/connectors) behind the plugin interface.

Once installed, a database lives in `connections` like any other, so syncs, the SQL Workbench and the Connections page
work with it unchanged. Browsing and importing happen there too.
"""

from __future__ import annotations

from app.connectors.base import ConnectorError, ConnSpec
from app.connectors.introspect import list_tables
from app.hub.sdk import Context, Health, Plugin, PluginError


def spec(kind: str, ctx: Context) -> ConnSpec:
    c, s = ctx.config, ctx.secrets
    try:
        return ConnSpec(
            kind, c["host"], c["port"], c["database"], c["username"], s["password"], c.get("ssl_mode") or "require",
            ssl_ca=s.get("ssl_ca") or None, ssl_cert=s.get("ssl_cert") or None, ssl_key=s.get("ssl_key") or None,
        )
    except ConnectorError as e:
        raise PluginError(str(e)) from None


class Database(Plugin):
    address_fields = ("host", "port", "ssl_mode")

    def __init__(self, kind: str, ctx: Context):
        self.kind = kind
        super().__init__(ctx)

    def validate_configuration(self) -> None:
        spec(self.kind, self.ctx)

    def test_connection(self) -> Health:
        try:
            tables = list_tables(spec(self.kind, self.ctx))
        except ConnectorError as e:
            raise PluginError(str(e)) from None
        n = len(tables)
        return Health(ok=True, detail=f"Connected. {n} table{'' if n == 1 else 's'} and views found.", facts={"Tables and views": str(n)})
