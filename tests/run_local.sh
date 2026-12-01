#!/usr/bin/env bash
# Verify the build on throwaway local PostgreSQL 15+ databases (no Supabase account needed).
# Each tests/NN_*.sql file runs in its OWN fresh database: shim → all migrations → seed → test.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres tests/run_local.sh
set -euo pipefail
cd "$(dirname "$0")/.."

# Roles are cluster-wide, so create them only if missing; the shim skips its own CREATE ROLE lines.
psql -q -X -d postgres -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end \$\$;"

total=0
for test in tests/[1-9]*.sql; do
  DB="pk_test_$$_$(basename "$test" .sql)"
  createdb "$DB"
  run() { psql -q -X -v ON_ERROR_STOP=1 -d "$DB" -f "$1"; }
  grep -v '^create role ' tests/00_supabase_shim.sql | psql -q -X -v ON_ERROR_STOP=1 -d "$DB"
  for f in supabase/migrations/*.sql; do run "$f"; done
  run supabase/seed.sql
  echo "== $test"
  if ! out=$(run "$test" 2>&1); then
    echo "$out" | sed -n 's/^.*NOTICE:  //p; /ERROR/p'
    dropdb "$DB"; echo "FAILED: $test"; exit 1
  fi
  echo "$out" | sed -n 's/^.*NOTICE:  //p'
  total=$((total + $(echo "$out" | grep -c 'NOTICE:  PASS')))
  dropdb "$DB"
done
echo "ALL TESTS PASSED ($total checks)"
