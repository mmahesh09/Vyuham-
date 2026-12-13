-- Production: the role the API, worker and beat connect as (DATABASE_URL). Row-level security
-- (backend/app/rls.py) is skipped for a superuser or a BYPASSRLS role, and the API refuses to start in production
-- as one (backend/app/db.py check_rls_role).
--
-- Run with psql AS THE ROLE THAT RUNS MIGRATIONS (MIGRATIONS_DATABASE_URL), so ALTER DEFAULT PRIVILEGES covers
-- the tables later migrations create. Idempotent; rerunning it also re-grants every existing table.
--
--   psql "$MIGRATIONS_DATABASE_URL" -v api_password='<a long random password>' -f database/prod/roles.sql
--
-- Then check: python database/tools/check.py --api-url "$DATABASE_URL"
--
-- Neon: run it from psql or the SQL editor as the database owner, not by creating the role in the console. Roles
-- made in Neon's console join neon_superuser and get BYPASSRLS.

\set ON_ERROR_STOP on
\if :{?api_password}
\else
  \echo 'Pass the password: -v api_password=...'
  \quit
\endif

SELECT format('CREATE ROLE vyuham_api LOGIN PASSWORD %L', :'api_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyuham_api') \gexec
-- Rerunning sets the password given here, so this file also rotates it.
SELECT format('ALTER ROLE vyuham_api PASSWORD %L', :'api_password') \gexec
ALTER ROLE vyuham_api NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;

SELECT format('GRANT CONNECT ON DATABASE %I TO vyuham_api', current_database()) \gexec
GRANT USAGE ON SCHEMA public TO vyuham_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO vyuham_api;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO vyuham_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vyuham_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO vyuham_api;

\echo 'vyuham_api ready. Now run: python database/tools/check.py --api-url <the API''s DATABASE_URL>'
