#!/usr/bin/env bash
# Windows wrapper for tests/run_local.sh: uses the PostgreSQL 17 installed by winget
# and the password saved in %APPDATA%\postgresql\pgpass.conf. Run: npm test
set -euo pipefail
export PATH="/c/Program Files/PostgreSQL/17/bin:$PATH"
export PGHOST="${PGHOST:-localhost}" PGPORT="${PGPORT:-5432}" PGUSER="${PGUSER:-postgres}"
export PGPASSFILE="${PGPASSFILE:-$APPDATA/postgresql/pgpass.conf}"
cd "$(dirname "$0")/.."
out="$(bash tests/run_local.sh 2>&1)" || { echo "$out"; exit 1; }
echo "$out" | grep -v '^PASS'
echo "passed checks: $(echo "$out" | grep -c '^PASS')"
echo "$out" | grep -q 'ALL TESTS PASSED'
