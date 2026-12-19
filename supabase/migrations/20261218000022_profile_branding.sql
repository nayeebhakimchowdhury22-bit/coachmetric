-- CM19 profile, branding and preferences (alignment spec, phase 3).
--   * the coach saves their display name, an optional business name and the workspace time zone explicitly
--   * branding (brand colour, optional dark-mode accent, use on the coach dashboard, invite email theme and the
--     reply-to opt-in) autosaves; a revision number stops two tabs silently overwriting each other
--   * people in a workspace can read the names of its coaches, so replies name the coach who wrote them
-- The reply-to address is never stored: it is the coach's own verified sign-in address, read at send time.
-- A time-zone change affects dates from now on. Check-ins, logs and planned sessions keep the dates they have.

alter table public.workspaces
  add column business_name text check (business_name is null or char_length(business_name) between 1 and 80),
  add column brand_color text not null default '#047857' check (brand_color ~ '^#[0-9a-f]{6}$'),
  add column dark_accent text check (dark_accent is null or dark_accent ~ '^#[0-9a-f]{6}$'),
  add column brand_on_dashboard boolean not null default false,
  add column invite_theme text not null default 'brand' check (invite_theme in ('brand', 'plain')),
  add column invite_reply_to boolean not null default false,
  add column brand_revision integer not null default 1;

-- Settings change only through the functions below, which check the values.
revoke update on public.workspaces from authenticated;

create function app.valid_time_zone(tz text) returns boolean language sql stable set search_path = '' as $$
  select tz is not null and char_length(tz) between 1 and 64 and exists (select 1 from pg_catalog.pg_timezone_names where name = tz)
$$;

-- Explicit save: display name, business name (blank clears it) and time zone.
create function public.save_profile(ws uuid, p_display_name text, p_business_name text, p_time_zone text)
returns void language plpgsql security definer set search_path = '' as $$
declare mid uuid := app.membership_id(ws, array['owner']::public.member_role[]);
        dn text := btrim(coalesce(p_display_name, ''));
        bn text := nullif(btrim(coalesce(p_business_name, '')), '');
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('profile:' || ws, 60, 3600);
  if char_length(dn) not between 1 and 80 then raise exception 'display_name_invalid' using errcode = 'P0001'; end if;
  if bn is not null and char_length(bn) > 80 then raise exception 'business_name_invalid' using errcode = 'P0001'; end if;
  if not app.valid_time_zone(p_time_zone) then raise exception 'time_zone_invalid' using errcode = 'P0001'; end if;
  insert into public.profiles (user_id, display_name) values (auth.uid(), dn)
    on conflict (user_id) do update set display_name = excluded.display_name;
  update public.workspaces set business_name = bn, time_zone = p_time_zone, updated_at = now() where id = ws;
  insert into public.audit_log (workspace_id, actor_user_id, action, entity, entity_id) values (ws, auth.uid(), 'profile_saved', 'workspace', ws::text);
end $$;
revoke all on function public.save_profile(uuid, text, text, text) from public;
grant execute on function public.save_profile(uuid, text, text, text) to authenticated;

-- Autosave: a partial change with the revision the editor last saw. Returns the new revision.
-- Keys: brand_color, dark_accent (null = work it out from the brand colour), brand_on_dashboard,
-- invite_theme, invite_reply_to. Unknown keys are refused rather than ignored.
create function public.save_branding(ws uuid, patch jsonb, expected_revision integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare mid uuid := app.membership_id(ws, array['owner']::public.member_role[]);
        w public.workspaces; k text; hex text := '^#[0-9a-f]{6}$';
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('branding:' || ws, 600, 3600);
  if jsonb_typeof(patch) is distinct from 'object' or patch = '{}'::jsonb then raise exception 'branding_invalid' using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(patch) loop
    if k not in ('brand_color', 'dark_accent', 'brand_on_dashboard', 'invite_theme', 'invite_reply_to') then
      raise exception 'branding_invalid' using errcode = 'P0001';
    end if;
  end loop;
  if (patch ? 'brand_color' and coalesce(patch ->> 'brand_color', '') !~ hex)
     or (patch ? 'dark_accent' and jsonb_typeof(patch -> 'dark_accent') <> 'null' and coalesce(patch ->> 'dark_accent', '') !~ hex)
     or (patch ? 'brand_on_dashboard' and jsonb_typeof(patch -> 'brand_on_dashboard') <> 'boolean')
     or (patch ? 'invite_reply_to' and jsonb_typeof(patch -> 'invite_reply_to') <> 'boolean')
     or (patch ? 'invite_theme' and coalesce(patch ->> 'invite_theme', '') not in ('brand', 'plain')) then
    raise exception 'branding_invalid' using errcode = 'P0001';
  end if;
  select * into w from public.workspaces where id = ws for update;
  if w.brand_revision <> expected_revision then raise exception 'branding_conflict' using errcode = 'P0001'; end if;
  update public.workspaces set
    brand_color = case when patch ? 'brand_color' then patch ->> 'brand_color' else brand_color end,
    dark_accent = case when patch ? 'dark_accent' then patch ->> 'dark_accent' else dark_accent end,
    brand_on_dashboard = case when patch ? 'brand_on_dashboard' then (patch ->> 'brand_on_dashboard')::boolean else brand_on_dashboard end,
    invite_theme = case when patch ? 'invite_theme' then patch ->> 'invite_theme' else invite_theme end,
    invite_reply_to = case when patch ? 'invite_reply_to' then (patch ->> 'invite_reply_to')::boolean else invite_reply_to end,
    brand_revision = brand_revision + 1, updated_at = now()
  where id = ws;
  return expected_revision + 1;
end $$;
revoke all on function public.save_branding(uuid, jsonb, integer) from public;
grant execute on function public.save_branding(uuid, jsonb, integer) to authenticated;

-- Workspace default units: new clients' displays and new programme loads start from these.
create function public.save_preferences(ws uuid, p_units public.unit_system)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('profile:' || ws, 60, 3600);
  if p_units is null then raise exception 'preferences_invalid' using errcode = 'P0001'; end if;
  update public.workspaces set units = p_units, updated_at = now() where id = ws;
end $$;
revoke all on function public.save_preferences(uuid, public.unit_system) from public;
grant execute on function public.save_preferences(uuid, public.unit_system) to authenticated;

-- Names of the workspace's coaches (not clients), including former ones, so a reply keeps its author's name.
-- Anyone with an active place in the workspace may read them.
create function public.coach_names(ws uuid)
returns table (membership_id uuid, display_name text, role public.member_role, current boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, coalesce(p.display_name, 'Your coach'), m.role, m.status = 'active'
    from public.memberships m left join public.profiles p on p.user_id = m.user_id
   where m.workspace_id = ws and m.role <> 'client'
     and app.membership_id(ws, array['owner', 'assistant', 'client']::public.member_role[]) is not null
$$;
revoke all on function public.coach_names(uuid) from public;
grant execute on function public.coach_names(uuid) to authenticated;
