-- The role the API and workers connect as. Row-level security (backend/app/rls.py) is skipped for a
-- superuser or a BYPASSRLS role, so the app must not connect as the owner. Migrations still run as the
-- owner (MIGRATIONS_DATABASE_URL, backend/migrations/env.py).
--
-- LOCAL DEVELOPMENT ONLY: the password is public. Production uses database/prod/roles.sql.
-- Idempotent: run as the schema owner (the role that runs migrations) on every `up`.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyuham_api') THEN
    CREATE ROLE vyuham_api LOGIN PASSWORD 'vyuham_api';
  END IF;
END
$$;
ALTER ROLE vyuham_api NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO vyuham_api', current_database());
END
$$;
GRANT USAGE ON SCHEMA public TO vyuham_api;

-- Tables that already exist...
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO vyuham_api;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO vyuham_api;
-- ...and tables later migrations create (they run as this same owner role).
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vyuham_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO vyuham_api;
