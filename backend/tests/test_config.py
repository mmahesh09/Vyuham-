"""Settings: managed-Postgres URLs work as given."""

import pytest

from app.config import Settings


@pytest.mark.parametrize(
    "given, used",
    [
        ("postgres://u:p@db.example.com:5432/app?sslmode=require", "postgresql+psycopg://u:p@db.example.com:5432/app?sslmode=require"),
        ("postgresql://u:p@db.example.com/app", "postgresql+psycopg://u:p@db.example.com/app"),
        ("postgresql+psycopg://u:p@db/app", "postgresql+psycopg://u:p@db/app"),
        ("sqlite:///./dev.db", "sqlite:///./dev.db"),
    ],
)
def test_database_url_uses_psycopg3(given, used):
    assert Settings(database_url=given, _env_file=None).database_url == used


def _production(**overrides):
    from cryptography.fernet import Fernet

    safe = {
        "environment": "production", "database_url": "postgresql+psycopg://x@db/app", "data_dir": "/data",
        "signing_secret": "s" * 32, "connections_key": Fernet.generate_key().decode(), "app_url": "https://app.example.com",
        "resend_api_key": "re_x", "sentry_dsn": "https://k@errors.example.com/1", "redis_url": "redis://redis:6379/0",
    }
    return Settings(**{**safe, **overrides})


@pytest.mark.parametrize("url", ["http://localhost:3000", "http://app.example.com", "https://localhost", "https://127.0.0.1:3000"])
def test_production_needs_public_https_app_url(url):
    from pydantic import ValidationError

    with pytest.raises(ValidationError, match="APP_URL"):
        _production(app_url=url)


def test_production_errors_never_echo_secret_values():
    from pydantic import ValidationError

    with pytest.raises(ValidationError) as err:
        _production(connections_key="super-secret-not-a-fernet-key")
    assert "super-secret-not-a-fernet-key" not in str(err.value)


def test_production_warnings_name_what_is_missing():
    assert _production().production_warnings() == []
    warnings = _production(resend_api_key="", sentry_dsn="", redis_url="").production_warnings()
    assert any("RESEND_API_KEY" in w for w in warnings)
    assert any("SENTRY_DSN" in w for w in warnings)
    assert any("REDIS_URL" in w for w in warnings)
    assert Settings().production_warnings() == []  # development: nothing to warn about


@pytest.mark.parametrize(
    "given, used",
    [("160", "160MB"), (" 160 ", "160MB"), ("160MB", "160MB"), ("160 mb", "160 mb"), ("160M", "160M"), ("1.5GiB", "1.5GiB")],
)
def test_memory_limit_reads_a_bare_number_as_megabytes(given, used, monkeypatch):
    import duckdb

    monkeypatch.setenv("DUCKDB_MEMORY_LIMIT", given)
    limit = Settings(_env_file=None).duckdb_memory_limit
    assert limit == used
    duckdb.connect(config={"memory_limit": limit}).close()  # and DuckDB takes it


@pytest.mark.parametrize("given", ["", "  ", '"160MB"', "'160MB'", "0", "0MB", "0.0GB", "-1", "80%", "160XB", "DUCKDB_MEMORY_LIMIT=160MB", "secret"])
def test_memory_limit_that_makes_no_sense_stops_the_start(given, monkeypatch):
    from pydantic import ValidationError

    monkeypatch.setenv("DUCKDB_MEMORY_LIMIT", given)
    with pytest.raises(ValidationError, match="DUCKDB_MEMORY_LIMIT must be a size such as 512MB") as err:
        Settings(_env_file=None)
    assert "secret" not in str(err.value)  # the value is never repeated
