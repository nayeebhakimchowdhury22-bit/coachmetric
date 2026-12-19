-- Progress photos (CM06 photos part, client side first).
--   * a client adds front, side and back photos for a day (one of each pose per day; adding again replaces it)
--   * the server checks, decodes and re-draws every upload as a fresh WebP (full size up to 1200 px and a 320 px
--     thumbnail), so no original file, location or other metadata, or hidden content is ever stored
--   * only that client and the workspace owner can see them; nobody else, and no public address exists:
--     images are read through public.progress_photo(), which checks the caller every time
--   * the client can delete a photo at any time; erasing the client removes them all (on delete cascade);
--     the client's data download includes them
-- Images stay in this database, like coach logos, so the same backups and region apply.

create table public.progress_photos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null references public.client_profiles (id) on delete cascade,
  local_date date not null,
  pose text not null check (pose in ('front', 'side', 'back')),
  image bytea not null check (octet_length(image) between 30 and 700000),
  thumb bytea not null check (octet_length(thumb) between 30 and 90000),
  width integer not null check (width between 1 and 1200),
  height integer not null check (height between 1 and 1600),
  created_at timestamptz not null default now(),
  unique (client_id, local_date, pose)
);
create index progress_photos_client_date on public.progress_photos (client_id, local_date desc);
alter table public.progress_photos enable row level security;
revoke all on public.progress_photos from public, anon, authenticated;
-- The list (dates, poses, sizes) is readable by the owner and the client; the image bytes are not: only the function below returns them.
grant select (id, workspace_id, client_id, local_date, pose, width, height, created_at) on public.progress_photos to authenticated;
create policy owner_or_self_read on public.progress_photos for select to authenticated using (
  workspace_id in (select app.owned_workspaces())
  or (workspace_id, client_id) in (select r.workspace_id, r.client_id from app.my_client_rows() r));

create function app.is_webp(b bytea) returns boolean language sql immutable set search_path = '' as $$
  select b is not null and octet_length(b) >= 30
     and substring(b from 1 for 4) = '\x52494646'::bytea and substring(b from 9 for 4) = '\x57454250'::bytea
$$;

-- The client adds (or replaces) one pose for a date. Same window as daily entries: today and the 30 days before.
create function public.save_progress_photo(ws uuid, p_date date, p_pose text, p_image bytea, p_thumb bytea, p_width integer, p_height integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare client uuid := app.my_active_client(ws);
        today date := app.local_today(ws);
        pid uuid;
begin
  if client is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app.rate_limit('photo:' || client, 60, 3600);
  if p_date is null or p_date > today or p_date < today - 30 then raise exception 'photo_date' using errcode = 'P0001'; end if;
  if p_pose not in ('front', 'side', 'back') then raise exception 'photo_pose' using errcode = 'P0001'; end if;
  if not (app.is_webp(p_image) and app.is_webp(p_thumb)) or octet_length(p_image) > 700000 or octet_length(p_thumb) > 90000
     or p_width not between 1 and 1200 or p_height not between 1 and 1600 then
    raise exception 'photo_invalid' using errcode = 'P0001';
  end if;
  insert into public.progress_photos (workspace_id, client_id, local_date, pose, image, thumb, width, height)
    values (ws, client, p_date, p_pose, p_image, p_thumb, p_width, p_height)
  on conflict (client_id, local_date, pose) do update set id = gen_random_uuid(), image = excluded.image, thumb = excluded.thumb,
    width = excluded.width, height = excluded.height, created_at = now()
  returning id into pid;
  return pid;
end $$;
revoke all on function public.save_progress_photo(uuid, date, text, bytea, bytea, integer, integer) from public, anon;
grant execute on function public.save_progress_photo(uuid, date, text, bytea, bytea, integer, integer) to authenticated;

-- Only the client removes their own photos (an archived client too: it is their data).
create function public.delete_progress_photo(ws uuid, photo uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare client uuid := app.my_client(ws);
begin
  if client is null then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.progress_photos where id = photo and workspace_id = ws and client_id = client;
  return found;
end $$;
revoke all on function public.delete_progress_photo(uuid, uuid) from public, anon;
grant execute on function public.delete_progress_photo(uuid, uuid) to authenticated;

-- One image, as base64, for the client it belongs to or the workspace owner. Anyone else gets nothing.
create function public.progress_photo(ws uuid, photo uuid, p_size text)
returns text language sql stable security definer set search_path = '' as $$
  select encode(case when p_size = 'thumb' then p.thumb else p.image end, 'base64')
    from public.progress_photos p
   where p.id = photo and p.workspace_id = ws
     and (app.is_owner(ws) or p.client_id = app.my_client(ws))
$$;
revoke all on function public.progress_photo(uuid, uuid, text) from public, anon;
grant execute on function public.progress_photo(uuid, uuid, text) to authenticated;

-- ---------- export ----------
alter function app.client_export(uuid) rename to client_export_v10;
create function app.client_export(client uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.client_export_v10(client) || jsonb_build_object(
    'progress_photos', coalesce((select jsonb_agg(jsonb_build_object('date', p.local_date, 'pose', p.pose, 'added_at', p.created_at,
               'image_webp_base64', encode(p.image, 'base64')) order by p.local_date, p.pose)
               from public.progress_photos p where p.client_id = client), '[]'))
$$;
revoke all on function app.client_export(uuid) from public, anon, authenticated;
