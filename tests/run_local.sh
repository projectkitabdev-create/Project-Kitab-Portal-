#!/usr/bin/env bash
# Verify the draft on throwaway local PostgreSQL 15+ databases (no Supabase account needed).
# Usage: PGHOST=... PGPORT=... PGUSER=postgres tests/run_local.sh      (Windows: npm test)
set -euo pipefail
cd "$(dirname "$0")/.."
DB="pk_draft_test_$$"        # permissions and workflows (10_rls_and_workflows.sql)
DB_BOOT="pk_draft_boot_$$"   # first-admin bootstrap on an empty project (20_bootstrap.sql)
TMP="tests/.tmp"             # repo-relative so native Windows psql can read it too
mkdir -p "$TMP"
cleanup() {
  dropdb --if-exists "$DB" >/dev/null 2>&1 || true
  dropdb --if-exists "$DB_BOOT" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

# Builds one database: Supabase shim, every migration, then the seed.
setup_db() {
  local db="$1"
  createdb "$db"
  # Roles are cluster-wide, so create them only if missing; the shim skips its own CREATE ROLE lines.
  psql -q -X -d "$db" -c "do \$\$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  end \$\$;"
  grep -v '^create role ' tests/00_supabase_shim.sql | psql -q -X -v ON_ERROR_STOP=1 -d "$db"
  for f in supabase/migrations/*.sql; do echo "migrate ($db): $f"; psql -q -X -v ON_ERROR_STOP=1 -d "$db" -f "$f"; done
  echo "seed ($db): supabase/seed.sql"; psql -q -X -v ON_ERROR_STOP=1 -d "$db" -f supabase/seed.sql
}

# Runs a SQL file that MUST fail with the given message.
expect_fail() {
  local db="$1" file="$2" expected="$3" label="$4" out
  if out="$(psql -q -X -v ON_ERROR_STOP=1 -d "$db" -f "$file" 2>&1)"; then
    echo "FAIL: $label (the script succeeded)"; exit 1
  elif ! grep -q "$expected" <<<"$out"; then
    echo "FAIL: $label (expected $expected, got: $out)"; exit 1
  fi
  echo "PASS (blocked: $expected) $label"
}

# ---------------------------------------------------------------- 10: RLS and workflows
setup_db "$DB"
psql -q -X -v ON_ERROR_STOP=1 -d "$DB" -f tests/10_rls_and_workflows.sql 2>&1 \
  | sed -n 's/^.*NOTICE:  //p; /ERROR/p; /ALL TESTS/p'

# ---------------------------------------------------------------- 20: first-admin bootstrap
setup_db "$DB_BOOT"
sed 's/__ADMIN_EMAIL__/bootstrap-admin@example.org/' supabase/bootstrap/first_admin.sql > "$TMP/boot.sql"
sed 's/__ADMIN_EMAIL__/someone-else@example.org/'   supabase/bootstrap/first_admin.sql > "$TMP/boot_other.sql"
expect_fail "$DB_BOOT" supabase/bootstrap/first_admin.sql BOOTSTRAP_EMAIL_NOT_SET "bootstrap refuses to run with the placeholder email"
psql -q -X -v ON_ERROR_STOP=1 -v boot="$TMP/boot.sql" -d "$DB_BOOT" -f tests/20_bootstrap.sql 2>&1 \
  | sed -n 's/^.*NOTICE:  PASS/PASS/p; /ERROR/p; /FAIL/p; /ALL BOOTSTRAP TESTS/p'
expect_fail "$DB_BOOT" "$TMP/boot_other.sql" BOOTSTRAP_ALREADY_DONE "bootstrap refuses a second admin once a Council member exists"
echo "ALL TESTS PASSED"
