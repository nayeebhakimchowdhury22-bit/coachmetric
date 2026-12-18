#!/usr/bin/env bash
# P11: prove a backup can be restored. Runs only against the local disposable test database,
# which holds invented records from the test suites. Never point this at Supabase.
# Usage: npm run db:test (to fill cm_test), then bash supabase/tests/backup-restore.sh
set -euo pipefail
SRC=${1:-cm_test}
DST=${SRC}_restored
H=${PGHOST:-/tmp/pg}; PORT=${PGPORT:-54329}; U=${PGUSER:-postgres}
P="psql -h $H -p $PORT -U $U -v ON_ERROR_STOP=1 -qtA"
DUMP=$(mktemp -d)/backup.dump

fingerprint() {
  # Row count and an order-independent checksum of every table in public and auth.
  $P -d "$1" <<'SQL'
do $$ declare t record; n bigint; h text; begin
  create temp table fp (tbl text, n bigint, h text);
  for t in select schemaname, tablename from pg_tables where schemaname in ('public', 'auth') order by 1, 2 loop
    execute format('select count(*), coalesce(md5(string_agg(md5(x::text), '''' order by md5(x::text))), '''') from %I.%I x',
                   t.schemaname, t.tablename) into n, h;
    insert into fp values (t.schemaname || '.' || t.tablename, n, h);
  end loop; end $$;
select tbl || ' ' || n || ' ' || h from fp order by tbl;
SQL
}

start=$(date +%s.%N)
pg_dump -h "$H" -p "$PORT" -U "$U" -Fc -d "$SRC" -f "$DUMP"
dumped=$(date +%s.%N)
$P -d postgres -c "drop database if exists $DST" -c "create database $DST"
pg_restore -h "$H" -p "$PORT" -U "$U" -d "$DST" --exit-on-error "$DUMP"
done_at=$(date +%s.%N)

a=$(fingerprint "$SRC"); b=$(fingerprint "$DST")
rows=$(echo "$a" | awk '{s+=$2} END {print s}')
tables=$(echo "$a" | wc -l)
if [ "$a" != "$b" ]; then
  echo "FAIL: restored data differs"; diff <(echo "$a") <(echo "$b") | head -20; exit 1
fi
# Row-level security must survive the restore too.
rls=$($P -d "$DST" -c "select count(*) from pg_tables where schemaname = 'public' and not rowsecurity")
[ "$rls" = "0" ] || { echo "FAIL: $rls public tables lost row-level security"; exit 1; }
policies_a=$($P -d "$SRC" -c "select count(*) from pg_policies"); policies_b=$($P -d "$DST" -c "select count(*) from pg_policies")
[ "$policies_a" = "$policies_b" ] || { echo "FAIL: policies $policies_a -> $policies_b"; exit 1; }

printf 'PASS: %s tables, %s rows, %s policies identical after restore. dump %.1fs, restore %.1fs, size %s\n' \
  "$tables" "$rows" "$policies_b" "$(echo "$dumped - $start" | bc)" "$(echo "$done_at - $dumped" | bc)" "$(du -h "$DUMP" | cut -f1)"
rm -f "$DUMP"
$P -d postgres -c "drop database $DST"
