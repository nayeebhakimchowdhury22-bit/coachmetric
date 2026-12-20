-- Exercise animation library (Motion-420) and the 1,500-movement catalogue it belongs to.
--   * catalogue movements become built-in exercises keyed by their stable catalogue id (cm_ + 16 hex).
--     Animations match that id exactly; nothing is ever matched by name. The 34 original built-ins and
--     every coach exercise keep their ids, so programmes, workout history and coach copies are untouched.
--   * an animation is a small record (profile, gear, muscle, cue) drawn by a versioned renderer. Both are
--     data, so later animations (and new renderer versions) arrive through the admin import page, not a deploy.
--   * every new animation version starts pending_review. Only a platform admin can approve or reject it,
--     and the decision is kept against that exact exercise and version. Clients and coaches only ever get
--     the newest approved version; unrendered, pending and rejected ones stay as written cues.
--   * a coach can hide an animation from their own clients. A coach's copy of a catalogue exercise uses the
--     catalogue animation (through based_on) unless hidden.
--   * the renderer is played inside a sandboxed iframe served by a guarded route; nothing here is
--     readable by a client except through motion_index and motion_frame, which check access themselves.

-- 1. Catalogue fields on built-in exercises.
alter table public.exercises
  add column catalogue_id text check (catalogue_id ~ '^cm_[0-9a-f]{16}$'),
  add column category text check (char_length(category) between 1 and 40),
  add column level text check (level in ('Beginner', 'Intermediate', 'Advanced', 'Unrated')),
  add column target text check (char_length(target) between 1 and 160),
  add column equipment_detail text check (char_length(equipment_detail) between 1 and 60),
  add column catalogue_flag text check (char_length(catalogue_flag) between 1 and 40),
  add constraint exercises_catalogue_key unique (catalogue_id),
  add constraint exercises_catalogue_builtin check (catalogue_id is null or workspace_id is null);
-- Catalogue names may repeat an original built-in's name (they are different movements with their own id).
drop index public.exercises_builtin_name;
create unique index exercises_builtin_name on public.exercises (lower(name)) where workspace_id is null and catalogue_id is null;

create function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
     and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;
revoke all on function app.is_platform_admin() from public, anon;
grant execute on function app.is_platform_admin() to authenticated;

create function public.is_motion_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select app.is_platform_admin() $$;
revoke all on function public.is_motion_admin() from public, anon;
grant execute on function public.is_motion_admin() to authenticated;

-- 2. Renderers, animation versions, reviews, imports, per-workspace hiding.
create table public.motion_renderers (
  version int generated always as identity primary key,
  vector_js text not null check (char_length(vector_js) between 100 and 400000),
  press_js text not null check (char_length(press_js) between 100 and 200000),
  sha256 text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

create table public.motion_assets (
  id uuid primary key default gen_random_uuid(),
  catalogue_id text not null references public.exercises (catalogue_id),
  version int not null check (version between 1 and 1000),
  renderer_version int not null references public.motion_renderers (version),
  profile text not null check (profile ~ '^[A-Za-z0-9]{1,40}$'),
  gear text not null check (gear ~ '^[A-Za-z0-9]{1,40}$'),
  muscle text not null check (char_length(muscle) between 1 and 60),
  cue text not null check (char_length(cue) between 1 and 300),
  status text not null default 'pending_review' check (status in ('pending_review', 'approved', 'rejected')),
  review_note text check (char_length(review_note) <= 500),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (catalogue_id, version)
);
create index motion_assets_status on public.motion_assets (status, catalogue_id);

create table public.motion_reviews (
  id bigint generated always as identity primary key,
  asset_id uuid not null references public.motion_assets (id),
  decision text not null check (decision in ('approved', 'rejected')),
  note text check (char_length(note) <= 500),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz not null default now()
);
create index motion_reviews_asset on public.motion_reviews (asset_id);

create table public.motion_imports (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('catalogue', 'renderer', 'manifest')),
  summary jsonb not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.workspace_motion_hidden (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  catalogue_id text not null references public.exercises (catalogue_id),
  changed_by uuid references auth.users (id) on delete set null,
  changed_at timestamptz not null default now(),
  primary key (workspace_id, catalogue_id)
);

alter table public.motion_renderers enable row level security;
alter table public.motion_assets enable row level security;
alter table public.motion_reviews enable row level security;
alter table public.motion_imports enable row level security;
alter table public.workspace_motion_hidden enable row level security;
revoke all on public.motion_renderers, public.motion_assets, public.motion_reviews, public.motion_imports,
  public.workspace_motion_hidden from public, anon, authenticated;
-- Admins read the review queue directly; owners read their own hidden list. Writes go through the functions below.
grant select on public.motion_assets, public.motion_reviews, public.motion_imports, public.workspace_motion_hidden to authenticated;
create policy admin_read on public.motion_assets for select to authenticated using (app.is_platform_admin());
create policy admin_read on public.motion_reviews for select to authenticated using (app.is_platform_admin());
create policy admin_read on public.motion_imports for select to authenticated using (app.is_platform_admin());
create policy owner_read on public.workspace_motion_hidden for select to authenticated
  using (workspace_id in (select app.owned_workspaces()));

-- 3. Imports (platform admin only).
-- rows: [{"exercise_id","name","category","level","target","equipment","muscle_group","equipment_detail","flag"}]
-- muscle_group and equipment are the app's coarse lists (mapped by the import page); the rest is kept as given.
-- An existing catalogue id is updated in place (a label fix keeps the id); nothing is ever deleted here.
create function public.import_exercise_catalogue(rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; added int := 0; updated int := 0; unchanged int := 0; bad text[] := '{}'; cur public.exercises; cid text;
begin
  if not app.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) not between 1 and 3000 then
    raise exception 'motion_import_invalid' using errcode = 'P0001';
  end if;
  for r in select * from jsonb_array_elements(rows) loop
    cid := r ->> 'exercise_id';
    begin
      if cid is null or cid !~ '^cm_[0-9a-f]{16}$' then raise exception 'bad'; end if;
      select * into cur from public.exercises e where e.catalogue_id = cid;
      if cur.id is null then
        insert into public.exercises (name, muscle_group, equipment, catalogue_id, category, level, target, equipment_detail, catalogue_flag)
          values (btrim(r ->> 'name'), r ->> 'muscle_group', r ->> 'equipment', cid, nullif(btrim(r ->> 'category'), ''),
                  nullif(r ->> 'level', ''), nullif(btrim(r ->> 'target'), ''), nullif(btrim(r ->> 'equipment_detail'), ''), nullif(btrim(r ->> 'flag'), ''));
        added := added + 1;
      elsif (cur.name, cur.muscle_group, cur.equipment, cur.category, cur.level, cur.target, cur.equipment_detail, cur.catalogue_flag)
            is distinct from (btrim(r ->> 'name'), r ->> 'muscle_group', r ->> 'equipment', nullif(btrim(r ->> 'category'), ''),
                  nullif(r ->> 'level', ''), nullif(btrim(r ->> 'target'), ''), nullif(btrim(r ->> 'equipment_detail'), ''), nullif(btrim(r ->> 'flag'), '')) then
        update public.exercises e set name = btrim(r ->> 'name'), muscle_group = r ->> 'muscle_group', equipment = r ->> 'equipment',
          category = nullif(btrim(r ->> 'category'), ''), level = nullif(r ->> 'level', ''), target = nullif(btrim(r ->> 'target'), ''),
          equipment_detail = nullif(btrim(r ->> 'equipment_detail'), ''), catalogue_flag = nullif(btrim(r ->> 'flag'), '')
         where e.id = cur.id;
        updated := updated + 1;
      else
        unchanged := unchanged + 1;
      end if;
    exception when others then
      bad := bad || coalesce(left(cid, 24), '(no id)');
    end;
  end loop;
  insert into public.motion_imports (kind, summary, created_by)
    values ('catalogue', jsonb_build_object('added', added, 'updated', updated, 'unchanged', unchanged, 'invalid', to_jsonb(bad)), auth.uid());
  return jsonb_build_object('added', added, 'updated', updated, 'unchanged', unchanged, 'invalid', to_jsonb(bad));
end $$;
revoke all on function public.import_exercise_catalogue(jsonb) from public, anon;
grant execute on function public.import_exercise_catalogue(jsonb) to authenticated;

-- The packaged renderer files (source/vector.js and source/press.js). The same pair twice is one version.
create function public.upload_motion_renderer(vector_js text, press_js text)
returns int language plpgsql security definer set search_path = '' as $$
declare h text; v int;
begin
  if not app.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if vector_js is null or press_js is null or vector_js !~ 'function body\s*\(' or press_js !~ 'function draw\s*\(' then
    raise exception 'motion_renderer_invalid' using errcode = 'P0001';
  end if;
  h := encode(sha256(convert_to(vector_js || E'\n/*--*/\n' || press_js, 'UTF8')), 'hex');
  select r.version into v from public.motion_renderers r where r.sha256 = h;
  if v is not null then return v; end if;
  begin
    insert into public.motion_renderers (vector_js, press_js, sha256, created_by)
      values (upload_motion_renderer.vector_js, upload_motion_renderer.press_js, h, auth.uid()) returning version into v;
  exception when check_violation then
    raise exception 'motion_renderer_invalid' using errcode = 'P0001';
  end;
  insert into public.motion_imports (kind, summary, created_by) values ('renderer', jsonb_build_object('version', v), auth.uid());
  return v;
end $$;
revoke all on function public.upload_motion_renderer(text, text) from public, anon;
grant execute on function public.upload_motion_renderer(text, text) to authenticated;

-- manifest.json rows. Entries without an asset (status unrendered) are counted and left alone. An id with no
-- catalogue exercise is returned as unmatched and nothing is created for it. A row whose animation differs from
-- the newest stored version becomes a new version, pending review, drawn with the newest renderer. The
-- manifest's own status is ignored: nothing arrives approved.
create function public.import_motion_manifest(rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; cid text; rv int; cur public.motion_assets; added text[] := '{}'; unchanged int := 0; unrendered int := 0;
  unmatched text[] := '{}'; bad text[] := '{}'; summary jsonb;
begin
  if not app.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) not between 1 and 5000 then
    raise exception 'motion_import_invalid' using errcode = 'P0001';
  end if;
  select max(version) into rv from public.motion_renderers;
  if rv is null then raise exception 'motion_renderer_missing' using errcode = 'P0001'; end if;
  for r in select * from jsonb_array_elements(rows) loop
    cid := r ->> 'exercise_id';
    if cid is null or cid !~ '^cm_[0-9a-f]{16}$' then bad := bad || coalesce(left(cid, 24), '(no id)'); continue; end if;
    if coalesce(r ->> 'asset', '') = '' or coalesce(r ->> 'profile', '') = '' or r ->> 'status' = 'unrendered' then
      unrendered := unrendered + 1; continue;
    end if;
    if not exists (select 1 from public.exercises e where e.catalogue_id = cid) then unmatched := unmatched || cid; continue; end if;
    select * into cur from public.motion_assets a where a.catalogue_id = cid order by a.version desc limit 1;
    if cur.id is not null and (cur.profile, cur.gear, cur.muscle, cur.cue)
         = (r ->> 'profile', coalesce(nullif(r ->> 'gear', ''), 'none'), btrim(r ->> 'muscle'), btrim(r ->> 'cue')) then
      unchanged := unchanged + 1; continue;
    end if;
    begin
      insert into public.motion_assets (catalogue_id, version, renderer_version, profile, gear, muscle, cue)
        values (cid, coalesce(cur.version, 0) + 1, rv, r ->> 'profile', coalesce(nullif(r ->> 'gear', ''), 'none'),
                btrim(r ->> 'muscle'), btrim(r ->> 'cue'));
      added := added || cid;
    exception when check_violation or not_null_violation then
      bad := bad || cid;
    end;
  end loop;
  summary := jsonb_build_object('added', cardinality(added), 'unchanged', unchanged, 'unrendered', unrendered,
    'unmatched', to_jsonb(unmatched), 'invalid', to_jsonb(bad), 'renderer', rv);
  insert into public.motion_imports (kind, summary, created_by) values ('manifest', summary, auth.uid());
  return summary;
end $$;
revoke all on function public.import_motion_manifest(jsonb) from public, anon;
grant execute on function public.import_motion_manifest(jsonb) to authenticated;

-- 4. Review. The decision is stored on the version and in the review log.
create function public.review_motion(asset uuid, decision text, note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if decision not in ('approved', 'rejected') or char_length(note) > 500 then raise exception 'motion_review_invalid' using errcode = 'P0001'; end if;
  if decision = 'rejected' and coalesce(btrim(note), '') = '' then raise exception 'motion_reason_needed' using errcode = 'P0001'; end if;
  update public.motion_assets a set status = decision, review_note = nullif(btrim(note), ''), reviewed_by = auth.uid(), reviewed_at = now()
   where a.id = asset;
  if not found then raise exception 'motion_not_found' using errcode = 'P0001'; end if;
  insert into public.motion_reviews (asset_id, decision, note, reviewed_by) values (asset, decision, nullif(btrim(note), ''), auth.uid());
end $$;
revoke all on function public.review_motion(uuid, text, text) from public, anon;
grant execute on function public.review_motion(uuid, text, text) to authenticated;

-- 5. A coach hides (or shows again) a catalogue animation for their own clients.
create function public.set_motion_hidden(ws uuid, catalogue_id text, hidden boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.exercises e where e.catalogue_id = set_motion_hidden.catalogue_id) then
    raise exception 'motion_not_found' using errcode = 'P0001';
  end if;
  if hidden then
    insert into public.workspace_motion_hidden (workspace_id, catalogue_id, changed_by) values (ws, set_motion_hidden.catalogue_id, auth.uid())
      on conflict do nothing;
  else
    delete from public.workspace_motion_hidden h where h.workspace_id = ws and h.catalogue_id = set_motion_hidden.catalogue_id;
  end if;
end $$;
revoke all on function public.set_motion_hidden(uuid, text, boolean) from public, anon;
grant execute on function public.set_motion_hidden(uuid, text, boolean) to authenticated;

-- 6. Playback.
-- The newest approved version of each catalogue animation.
create view app.motion_live with (security_barrier) as
  select distinct on (a.catalogue_id) a.catalogue_id, a.id as asset_id, a.version
    from public.motion_assets a where a.status = 'approved'
   order by a.catalogue_id, a.version desc;
revoke all on app.motion_live from public, anon, authenticated;

-- Every exercise this workspace can use that has a live animation: built-ins by catalogue id and the
-- workspace's own copies through based_on. Clients get only what the coach has not hidden; owners see
-- the hidden flag so they can switch it back.
create function public.motion_index(ws uuid)
returns table (exercise_id uuid, asset_id uuid, catalogue_id text, hidden boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare owner boolean := app.membership_id(ws, array['owner']::public.member_role[]) is not null;
begin
  if not owner and app.membership_id(ws, array['client', 'assistant']::public.member_role[]) is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    with ex as (
      select e.id, e.catalogue_id as cid from public.exercises e where e.workspace_id is null and e.catalogue_id is not null
      union all
      select c.id, b.catalogue_id from public.exercises c join public.exercises b on b.id = c.based_on
       where c.workspace_id = ws and b.catalogue_id is not null
    )
    select ex.id, l.asset_id, ex.cid, (h.catalogue_id is not null)
      from ex join app.motion_live l on l.catalogue_id = ex.cid
      left join public.workspace_motion_hidden h on h.workspace_id = ws and h.catalogue_id = ex.cid
     where owner or h.catalogue_id is null;
end $$;
revoke all on function public.motion_index(uuid) from public, anon;
grant execute on function public.motion_index(uuid) to authenticated;

-- What the player frame needs for one animation, or null when the caller may not play it. A platform admin can
-- play any version (to review it). Anyone else must belong to the workspace, and the version must be the live
-- one and not hidden there (owners may still preview a hidden one).
create function public.motion_frame(ws uuid, asset uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.motion_assets; owner boolean; member boolean; nm text; r public.motion_renderers;
begin
  select * into a from public.motion_assets x where x.id = asset;
  if a.id is null then return null; end if;
  if not app.is_platform_admin() then
    if ws is null then return null; end if;
    owner := app.membership_id(ws, array['owner']::public.member_role[]) is not null;
    member := owner or app.membership_id(ws, array['client', 'assistant']::public.member_role[]) is not null;
    if not member then return null; end if;
    if not exists (select 1 from app.motion_live l where l.asset_id = a.id) then return null; end if;
    if not owner and exists (select 1 from public.workspace_motion_hidden h where h.workspace_id = ws and h.catalogue_id = a.catalogue_id) then
      return null;
    end if;
  end if;
  select e.name into nm from public.exercises e where e.catalogue_id = a.catalogue_id;
  select * into r from public.motion_renderers x where x.version = a.renderer_version;
  return jsonb_build_object('exercise_id', a.catalogue_id, 'version', a.version, 'status', a.status, 'name', nm,
    'profile', a.profile, 'gear', a.gear, 'muscle', a.muscle, 'cue', a.cue,
    'renderer', r.version, 'vector_js', r.vector_js, 'press_js', r.press_js);
end $$;
revoke all on function public.motion_frame(uuid, uuid) from public, anon;
grant execute on function public.motion_frame(uuid, uuid) to authenticated;
