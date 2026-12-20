set -e
cd "$(dirname "$0")/../../.."
psql -h /tmp/pg -p 54329 -U postgres -d postgres -qc "select pg_terminate_backend(pid) from pg_stat_activity where datname='cm_e2e'" >/dev/null
bash supabase/tests/apply.sh cm_e2e >/dev/null 2>&1
E2E_JWT_SECRET=$(cat /tmp/e2e-secret) node supabase/tests/e2e/seed.mjs
# PostgREST reconnects on its own; give it a moment and reload its schema cache.
pkill -USR1 -x postgrest || true; sleep 2
