#!/usr/bin/env bash
# Verify the draft on a throwaway local PostgreSQL 15+ database (no Supabase account needed).
# Usage: PGHOST=... PGPORT=... PGUSER=postgres tests/run_local.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB="pk_draft_test_$$"
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
run() { psql -q -X -v ON_ERROR_STOP=1 -d "$DB" -f "$1"; }

# Roles are cluster-wide, so create them only if missing; the shim skips its own CREATE ROLE lines.
psql -q -X -d "$DB" -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end \$\$;"
grep -v '^create role ' tests/00_supabase_shim.sql | psql -q -X -v ON_ERROR_STOP=1 -d "$DB"

for f in supabase/migrations/*.sql; do echo "migrate: $f"; run "$f"; done
echo "seed: supabase/seed.sql"; run supabase/seed.sql
run tests/10_rls_and_workflows.sql 2>&1 | sed -n 's/^.*NOTICE:  //p; /ERROR/p; /ALL TESTS/p'
