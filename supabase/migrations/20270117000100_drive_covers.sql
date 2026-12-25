-- A photo as each drive's thumbnail (owner, 25 Dec 2026). Spec: docs/VOLUNTEER-PORTAL.md, "Drive photos".
--  - Any member of Programs and Education (Volunteer Management is one of its departments), Campaigns,
--    Integrated Operations or the Executive Council adds, changes or removes it.
--  - The browser crops and compresses it to WebP before the upload; the bucket takes nothing else.
--  - Seen by signed-in members, and by volunteers who can see that drive. Never on the public drive link,
--    because a photo can show a school's name.
alter table public.drives add column cover_path text unique,
  add constraint drives_cover_in_own_folder check (cover_path is null or cover_path like drive_id || '/%');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('drive-covers', 'drive-covers', false, 409600, array['image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function app.can_set_drive_cover()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_member() and (
       app.has_role_group('board')
    or app.has_role('campaigns_leadership') or app.has_role('integrated_operations') or app.has_role('integrated_operations_director')
    or exists (select 1 from unnest(array['programs_education', 'campaigns', 'integrated_operations', 'executive_council']) v(division)
                where app.places_in_division(app.current_member_id(), v.division)
                   or app.places_head_in_division(app.current_member_id(), v.division)))
$$;

-- A volunteer sees the photo of a drive that api.volunteer_drives shows them.
create or replace function app.volunteer_sees_cover(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.volunteers v join public.drives d on d.cover_path = p_path
     where v.volunteer_id = app.current_volunteer_id()
       and (exists (select 1 from public.volunteer_signups s where s.drive_id = d.drive_id and s.volunteer_id = v.volunteer_id)
            or (d.volunteers_welcome and d.status = 'open' and d.ends_at > now() and v.status in ('waiting', 'approved'))))
$$;

create or replace function app.drive_cover_unused(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.drives where cover_path = p_path)
$$;
revoke all on function app.can_set_drive_cover(), app.volunteer_sees_cover(text), app.drive_cover_unused(text) from public, anon;
grant execute on function app.can_set_drive_cover(), app.volunteer_sees_cover(text), app.drive_cover_unused(text) to authenticated;

create policy drive_covers_read on storage.objects for select to authenticated using (
  bucket_id = 'drive-covers' and (app.is_active_member() or app.volunteer_sees_cover(name)));
create policy drive_covers_add on storage.objects for insert to authenticated with check (
  bucket_id = 'drive-covers' and app.can_set_drive_cover()
  and exists (select 1 from public.drives d where d.drive_id = (storage.foldername(name))[1]));
-- Only a photo that has been replaced or never used can be deleted.
create policy drive_covers_remove on storage.objects for delete to authenticated using (
  bucket_id = 'drive-covers' and app.can_set_drive_cover() and app.drive_cover_unused(name));

create or replace function api.can_set_drive_cover()
returns boolean language sql stable security definer set search_path = '' as $$ select app.can_set_drive_cover() $$;

-- Records a photo that has just been uploaded, or removes it when p_path is null. Returns the old file to delete.
create or replace function api.set_drive_cover(p_drive_id text, p_path text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_d public.drives;
begin
  perform app.require(app.can_set_drive_cover(), 'DRIVE_COVER_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_d from public.drives where drive_id = p_drive_id for update;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  if p_path is not null then
    perform app.require(left(p_path, length(p_drive_id) + 1) = p_drive_id || '/'
                        and substr(p_path, length(p_drive_id) + 2) ~ '^[0-9a-f-]{36}\.webp$', 'PHOTO_PATH_INVALID');
    perform app.require(exists (select 1 from storage.objects o where o.bucket_id = 'drive-covers' and o.name = p_path), 'PHOTO_NOT_UPLOADED');
  end if;
  if v_d.cover_path is distinct from p_path then
    update public.drives set cover_path = p_path where drive_id = p_drive_id;
    perform app.audit('drives', case when p_path is null then 'drives.cover_removed' else 'drives.cover_set' end, null, p_drive_id, null, null, '{}'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'previousPath', case when v_d.cover_path is distinct from p_path then v_d.cover_path end);
end $$;
revoke all on function api.can_set_drive_cover(), api.set_drive_cover(text, text) from public, anon;
grant execute on function api.can_set_drive_cover(), api.set_drive_cover(text, text) to authenticated;

do $$
declare v_src text := replace(pg_get_functiondef('api.volunteer_drives()'::regprocedure), E'\r\n', E'\n'); v_old text := $a$'cancelReason', d.cancel_reason,$a$;
begin
  if position(v_old in v_src) = 0 then raise exception 'anchor not found in api.volunteer_drives'; end if;
  execute replace(v_src, v_old, $b$'cancelReason', d.cancel_reason, 'cover', d.cover_path,$b$);
end $$;
