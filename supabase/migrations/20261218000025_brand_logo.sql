-- Logo upload and app icons (completes CM19).
--   * the coach uploads a PNG, JPEG or WebP; the server checks it, decodes it and re-draws it as fresh PNGs
--     (the logo plus 192, 512 and 180 pixel app icons), so no original file, metadata or hidden content is kept
--   * this database accepts only PNGs of the expected size from the owner, and keeps one set per workspace
--   * clients see the logo in the app; their phone's "Add to Home Screen" uses the icons
-- Logos are business branding, not client data. They are served at addresses that carry the logo's own
-- fingerprint, so an address only works for the logo that is live now, and invite emails can show it.

create table public.brand_assets (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  version text not null check (version ~ '^[0-9a-f]{16}$'),
  logo bytea not null check (octet_length(logo) between 67 and 400000),
  icon_192 bytea not null check (octet_length(icon_192) between 67 and 120000),
  icon_512 bytea not null check (octet_length(icon_512) between 67 and 400000),
  icon_180 bytea not null check (octet_length(icon_180) between 67 and 120000),
  logo_width integer not null check (logo_width between 1 and 512),
  logo_height integer not null check (logo_height between 1 and 512),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
-- Nobody reads or writes the table directly; the functions below do.
alter table public.brand_assets enable row level security;
revoke all on public.brand_assets from public, anon, authenticated;

-- What the app needs to show a logo without loading it: the fingerprint and the shape.
alter table public.workspaces
  add column logo_version text check (logo_version is null or logo_version ~ '^[0-9a-f]{16}$'),
  add column logo_ratio numeric(6, 3) check (logo_ratio is null or logo_ratio between 0.002 and 512);

create function app.is_png(b bytea) returns boolean language sql immutable set search_path = '' as $$
  select b is not null and octet_length(b) >= 67 and substring(b from 1 for 8) = '\x89504e470d0a1a0a'::bytea
$$;

-- Width and height straight from a PNG's header (IHDR), so the database checks sizes itself.
create function app.png_size(b bytea) returns int[] language sql immutable set search_path = '' as $$
  select array[
    (get_byte(b, 16) << 24) | (get_byte(b, 17) << 16) | (get_byte(b, 18) << 8) | get_byte(b, 19),
    (get_byte(b, 20) << 24) | (get_byte(b, 21) << 16) | (get_byte(b, 22) << 8) | get_byte(b, 23)]
  where substring(b from 13 for 4) = '\x49484452'::bytea
$$;

-- Owner only (with a second factor, through app.membership_id). Returns the new fingerprint.
create function public.save_logo(ws uuid, p_logo bytea, p_icon_192 bytea, p_icon_512 bytea, p_icon_180 bytea)
returns text language plpgsql security definer set search_path = '' as $$
declare mid uuid := app.membership_id(ws, array['owner']::public.member_role[]);
        v text; s int[];
begin
  if mid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('logo:' || ws, 20, 3600);
  if not (app.is_png(p_logo) and app.is_png(p_icon_192) and app.is_png(p_icon_512) and app.is_png(p_icon_180)) then
    raise exception 'logo_invalid' using errcode = 'P0001';
  end if;
  s := app.png_size(p_logo);
  if s is null or s[1] not between 1 and 512 or s[2] not between 1 and 512 or greatest(s[1], s[2]) < 64
     or app.png_size(p_icon_192) is distinct from array[192, 192]
     or app.png_size(p_icon_512) is distinct from array[512, 512]
     or app.png_size(p_icon_180) is distinct from array[180, 180]
     or octet_length(p_logo) > 400000 or octet_length(p_icon_512) > 400000
     or octet_length(p_icon_192) > 120000 or octet_length(p_icon_180) > 120000 then
    raise exception 'logo_invalid' using errcode = 'P0001';
  end if;
  v := left(encode(pg_catalog.sha256(p_logo || p_icon_192 || p_icon_512 || p_icon_180), 'hex'), 16);
  insert into public.brand_assets (workspace_id, version, logo, icon_192, icon_512, icon_180, logo_width, logo_height, updated_by)
    values (ws, v, p_logo, p_icon_192, p_icon_512, p_icon_180, s[1], s[2], auth.uid())
  on conflict (workspace_id) do update set version = excluded.version, logo = excluded.logo, icon_192 = excluded.icon_192,
    icon_512 = excluded.icon_512, icon_180 = excluded.icon_180, logo_width = excluded.logo_width,
    logo_height = excluded.logo_height, updated_at = now(), updated_by = excluded.updated_by;
  update public.workspaces set logo_version = v, logo_ratio = round(s[1]::numeric / s[2], 3), updated_at = now() where id = ws;
  insert into public.audit_log (workspace_id, actor_user_id, action, entity, entity_id) values (ws, auth.uid(), 'logo_saved', 'workspace', ws::text);
  return v;
end $$;
revoke all on function public.save_logo(uuid, bytea, bytea, bytea, bytea) from public, anon;
grant execute on function public.save_logo(uuid, bytea, bytea, bytea, bytea) to authenticated;

create function public.remove_logo(ws uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.membership_id(ws, array['owner']::public.member_role[]) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('logo:' || ws, 20, 3600);
  delete from public.brand_assets where workspace_id = ws;
  update public.workspaces set logo_version = null, logo_ratio = null, updated_at = now() where id = ws;
  insert into public.audit_log (workspace_id, actor_user_id, action, entity, entity_id) values (ws, auth.uid(), 'logo_removed', 'workspace', ws::text);
end $$;
revoke all on function public.remove_logo(uuid) from public, anon;
grant execute on function public.remove_logo(uuid) to authenticated;

-- One image, as base64, when the fingerprint matches the live logo of an active workspace. Anyone may ask:
-- the address is only known to people shown the logo, and a replaced or removed logo stops loading.
create function public.brand_asset(ws uuid, p_version text, p_kind text)
returns text language sql stable security definer set search_path = '' as $$
  select encode(case p_kind when 'logo' then a.logo when '192' then a.icon_192 when '512' then a.icon_512 when '180' then a.icon_180 end, 'base64')
    from public.brand_assets a join public.workspaces w on w.id = a.workspace_id
   where a.workspace_id = ws and a.version = p_version and w.status = 'active'
$$;
revoke all on function public.brand_asset(uuid, text, text) from public;
grant execute on function public.brand_asset(uuid, text, text) to anon, authenticated;

-- What a phone needs to add a workspace's client app to its Home Screen: the name clients see, the brand
-- colour and the icon fingerprint. The same details every invite email already shows. Nothing about clients.
create function public.brand_card(ws uuid)
returns table (name text, brand_color text, logo_version text)
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(w.business_name), ''), w.name), w.brand_color, w.logo_version
    from public.workspaces w where w.id = ws and w.status = 'active'
$$;
revoke all on function public.brand_card(uuid) from public;
grant execute on function public.brand_card(uuid) to anon, authenticated;
