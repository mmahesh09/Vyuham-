"""Source database connectors. Importing the package registers every built-in connector (registry.py),
in the order they're offered."""

from app.connectors import postgres  # noqa: F401, I001  (registers it)
from app.connectors import mysql  # noqa: F401
from app.connectors import sqlserver  # noqa: F401
from app.connectors import redshift  # noqa: F401
from app.connectors import trino  # noqa: F401
