-- The Ops MCP's login role (docs/OPERATIONS.md §9b): it can read the three ops_* views and nothing
-- else. Those views name nobody, so whatever the MCP or a Claude session asks, the database cannot
-- hand it an id, email, handle or invite code, and the role cannot write.
--
-- The operator runs this by hand, once per database, as the database owner (the role migrations run
-- as), after the migration that creates the views. CI and deploys never run it. Then they set the
-- password with psql's \password, which asks for it at the prompt and sends only its hash, so the
-- password is never on a command line, in a file or in the server log:
--
--   psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/sql/ops-readonly-role.sql
--   psql "$OWNER_DATABASE_URL" -c '\password afterclass_ops'
--
-- Running it again is safe: it resets the role's settings and grants to what is written here and
-- leaves the password alone. Plain SQL, no psql commands: the integration test runs this same file.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'afterclass_ops') THEN
    CREATE ROLE afterclass_ops;
  END IF;
END $$;
ALTER ROLE afterclass_ops WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 10;

-- Every session of this role is read-only and short. Ten connections is the driver pool's default size.
ALTER ROLE afterclass_ops SET default_transaction_read_only = on;
ALTER ROLE afterclass_ops SET statement_timeout = '10s';
ALTER ROLE afterclass_ops SET idle_in_transaction_session_timeout = '30s';

-- Only the views. A view reads its tables with its owner's rights, so no table grant is needed and
-- none is given; any left from an earlier hand grant is taken back.
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO afterclass_ops', current_database());
END $$;
GRANT USAGE ON SCHEMA public TO afterclass_ops;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM afterclass_ops;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM afterclass_ops;
GRANT SELECT ON ops_signups, ops_daily_counters, ops_campuses TO afterclass_ops;
