#!/usr/bin/env bash
# Prints one SQL file that loads the whole demo (roster, up to date to today, noticeboard and device readings)
# into a workspace in a single transaction: all of it goes in, or none of it.
#   bash supabase/demo/demo-build.sh WORKSPACE_ID demo2.client > load.sql
# The second value starts the demo clients' addresses (demo2.client.01@example.com, ...) and must be different for
# each workspace. The same two values, set the way the header below does, make demo-remove.sql work on it.
set -euo pipefail
[[ ${1:-} =~ ^[0-9a-f-]{36}$ && ${2:-} =~ ^[a-z0-9]+(\.[a-z0-9]+)*$ ]] || { echo "Usage: demo-build.sh WORKSPACE_ID MAIL_PREFIX" >&2; exit 1; }
cd "$(dirname "$0")"
cat <<SQL
begin;
select set_config('demo.ws', '$1', true), set_config('demo.mail', '$2', true);
-- The roster is loaded as of last Saturday afternoon, then brought up to today.
select set_config('demo.asof', ((d - (extract(isodow from d)::int + 1) % 7 - case when extract(isodow from d) = 6 then 7 else 0 end + time '15:00') at time zone w.time_zone)::text, true)
  from public.workspaces w cross join lateral (select app.local_today(w.id) as d) x where w.id = '$1';
SQL
for f in demo-seed demo-refresh demo-board wearables-demo-seed; do
  echo; echo "-- ===== $f.sql"
  # A new workspace has no old drafts to clear, so the refresh's one delete is left out.
  grep -vxE '(begin|commit);|  delete from public\.review_drafts .*' "$f.sql"
done
echo "commit;"
