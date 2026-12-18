#!/usr/bin/env bash
# Rebuilds a disposable test database from empty: shim, then every migration in order.
set -euo pipefail
DB=${1:-cm_test}
P="psql -h ${PGHOST:-/tmp/pg} -p ${PGPORT:-54329} -U ${PGUSER:-postgres} -v ON_ERROR_STOP=1 -q"
cd "$(dirname "$0")/.."
$P -d postgres -c "drop database if exists $DB" -c "create database $DB"
$P -d "$DB" -f tests/supabase_shim.sql
for f in migrations/*.sql; do $P -d "$DB" -f "$f"; done
echo "applied $(ls migrations/*.sql | wc -l) migrations to $DB"
