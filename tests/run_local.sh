#!/usr/bin/env bash
# Verify the build on throwaway local PostgreSQL 15+ databases (no Supabase account needed).
# Each tests/NN_*.sql file runs in its OWN fresh database: shim → all migrations → seed → test.
# The first three are done once, in a template that every test file gets its own copy of, and four
# test files run at a time (TEST_JOBS changes that).
# Usage: PGHOST=... PGPORT=... PGUSER=postgres tests/run_local.sh
set -euo pipefail
cd "$(dirname "$0")/.."

# Roles are cluster-wide, so create them only if missing; the shim skips its own CREATE ROLE lines.
psql -q -X -d postgres -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end \$\$;"

export BASE="pk_test_$$_base"
OUT="$(mktemp -d)"; export OUT
trap 'dropdb --if-exists "$BASE"; rm -rf "$OUT"' EXIT
createdb "$BASE"
grep -v '^create role ' tests/00_supabase_shim.sql | psql -q -X -v ON_ERROR_STOP=1 -d "$BASE"
for f in supabase/migrations/*.sql supabase/seed.sql; do echo "\\i $f"; done > "$OUT/build.sql"
psql -q -X -v ON_ERROR_STOP=1 -d "$BASE" < "$OUT/build.sql"

# One test file. Leaves its output, and a ".ok" file only when it passed.
one() {
  local name db
  name="$(basename "$1" .sql)"; db="${BASE}_$name"
  createdb -T "$BASE" "$db" > "$OUT/$name.txt" 2>&1 || return 0
  if psql -q -X -v ON_ERROR_STOP=1 -d "$db" -f "$1" >> "$OUT/$name.txt" 2>&1; then touch "$OUT/$name.ok"; fi
  dropdb "$db"
}
export -f one
printf '%s\n' tests/[1-9]*.sql | xargs -P "${TEST_JOBS:-4}" -I{} bash -c 'one {}'

total=0; failed=0
for test in tests/[1-9]*.sql; do
  name="$(basename "$test" .sql)"
  echo "== $test"
  sed -n 's/^.*NOTICE:  //p' "$OUT/$name.txt"
  if [ -f "$OUT/$name.ok" ]; then
    total=$((total + $(grep -c 'NOTICE:  PASS' "$OUT/$name.txt" || true)))
  else
    grep -iE 'error|fatal' "$OUT/$name.txt" || true
    echo "FAILED: $test"; failed=$((failed + 1))
  fi
done
[ "$failed" = 0 ] || { echo "$failed TEST FILE(S) FAILED"; exit 1; }
echo "ALL TESTS PASSED ($total checks)"
