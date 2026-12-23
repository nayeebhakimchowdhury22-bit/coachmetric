#!/usr/bin/env bash
# LOCAL ONLY. Fills the disposable browser-test database (cm_e2e) with the invented demo roster, for the
# marketing screenshots. Run after supabase/tests/e2e/reset.sh. See scripts/marketing/README.md.
# It only ever talks to the throwaway Postgres on the /tmp/pg socket; it can't reach a hosted database.
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -h /tmp/pg -p 54329 -U postgres -d cm_e2e -v ON_ERROR_STOP=1 -q"
WS=$(node -p "JSON.parse(require('fs').readFileSync('/tmp/e2e-sessions.json')).ws")
DEMO_WS=6509c4a7-db94-47a9-946b-b9602de4b95f
# Columns Supabase's auth.users has and the local stand-in doesn't; the demo script fills them in.
$P <<'SQL'
alter table auth.users add column if not exists instance_id uuid, add column if not exists aud text, add column if not exists role text,
  add column if not exists confirmation_token text, add column if not exists recovery_token text, add column if not exists email_change_token_new text,
  add column if not exists email_change text, add column if not exists email_change_token_current text, add column if not exists phone_change text,
  add column if not exists phone_change_token text, add column if not exists reauthentication_token text, add column if not exists raw_app_meta_data jsonb,
  add column if not exists raw_user_meta_data jsonb, add column if not exists created_at timestamptz default now(), add column if not exists updated_at timestamptz, add column if not exists is_sso_user boolean,
  add column if not exists is_anonymous boolean;
SQL
for f in demo-seed demo-refresh demo-board wearables-demo-seed; do
  echo "loading $f"; sed "s/$DEMO_WS/$WS/g" "supabase/demo/$f.sql" | $P >/dev/null
done
$P -v ws="$WS" -f scripts/marketing/story.sql
echo "ready: $WS"
