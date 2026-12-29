"""The code behind each plugin. This table is the only way a plugin's code is found: a manifest's `entrypoint` is
never imported, so a submitted manifest can't choose what runs.

Keep an old version's class here for as long as people may roll back to it.
"""

from __future__ import annotations

from functools import partial

from app.hub import builtin
from app.hub.adapters.airflow import Airflow
from app.hub.adapters.bigquery import BigQuery
from app.hub.adapters.kafka import Kafka
from app.hub.adapters.s3 import S3
from app.hub.sdk import Context, Plugin


SHIPPED: dict[str, dict[str, type[Plugin]]] = {
    "airflow": {"1.0.0": Airflow},
    "kafka": {"1.0.0": Kafka},
    "aws-s3": {"1.0.0": S3},
    "bigquery": {"1.0.0": BigQuery},
}


def versions(slug: str) -> set[str]:
    """The versions of this plugin whose code this server has."""
    if builtin.database_kind(slug):
        return {builtin.manifests()[slug].version}
    return set(SHIPPED.get(slug, {}))


def load(slug: str, version: str, ctx: Context) -> Plugin:
    from app.hub.sdk import PluginError

    if kind := builtin.database_kind(slug):
        from app.hub.adapters.database import Database

        make = partial(Database, kind)
    else:
        shipped = SHIPPED.get(slug)
        if not shipped:
            raise PluginError("This server doesn't have that plugin's code.")
        # An installation older than anything still shipped runs the newest code.
        make = shipped.get(version) or shipped[builtin.manifests()[slug].version]
    return make(ctx)


def code(slug: str) -> type[Plugin]:
    """The newest class, for what doesn't need settings: its actions and address fields."""
    if builtin.database_kind(slug):
        from app.hub.adapters.database import Database

        return Database
    return SHIPPED[slug][builtin.manifests()[slug].version]
