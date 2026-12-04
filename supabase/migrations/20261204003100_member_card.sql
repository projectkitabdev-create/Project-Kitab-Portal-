-- =============================================================================
-- Migration 3100: the member card on the Profile page.
--
--  - Each member picks one of two card designs (Sun halo, the default, or Torn sheet). The
--    choice is kept on their account so every device shows the same card.
--  - Members may add a photo. Files live in the private Storage bucket "member-photos",
--    in a folder named after the member ID, at most 2 MB, JPEG/PNG/WebP only (owner decision,
--    4 Dec 2026). The site shrinks photos before upload.
--  - After adding a photo, the member chooses who can see it: "members" (every signed-in
--    member) or "only_me". Until they choose it is "only_me". Every member is asked, so the
--    portal never needs to store anyone's age (owner decision, 4 Dec 2026, in place of a
--    guardian-consent step for members under 18).
--  - The verification code on the back of the card opens /verify/<member ID>, which calls
--    api.verify_member(). It shows only what the scanner could already see: their own card,
--    or a member they can already read through HR or admin access, or through leading one of
--    that member's departments.
--
-- Storage is the one write path outside api.*: the browser uploads and deletes files with
-- the Storage API, limited by the policies below to the member's own folder. The database
-- only records a file once api.set_card_photo() accepts it.
-- =============================================================================

create table public.member_cards (
  member_id        text primary key references public.members(member_id) on delete cascade,
  card_style       text not null default 'sun_halo' check (card_style in ('sun_halo', 'torn_sheet')),
  photo_path       text unique,
  photo_visibility text not null default 'only_me' check (photo_visibility in ('members', 'only_me')),
  photo_updated_at timestamptz,
  updated_at       timestamptz not null default now(),
  constraint member_cards_photo_in_own_folder check (photo_path is null or photo_path like member_id || '/%')
);

alter table public.member_cards enable row level security;
create policy own_card on public.member_cards for select to authenticated
  using (member_id = app.current_member_id());
grant select on public.member_cards to authenticated;

-- ----------------------------------------------------------------- storage --
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('member-photos', 'member-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

-- True when this file is somebody's current card photo and they chose to show it to members.
-- Security definer because the reader cannot see other members' member_cards rows.
create or replace function app.card_photo_is_shared(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_cards c where c.photo_path = p_name and c.photo_visibility = 'members')
$$;

create policy member_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'member-photos' and app.current_member_id() is not null
  and ((storage.foldername(name))[1] = app.current_member_id() or app.card_photo_is_shared(name)));
create policy member_photos_add on storage.objects for insert to authenticated with check (
  bucket_id = 'member-photos' and (storage.foldername(name))[1] = app.current_member_id());
create policy member_photos_remove on storage.objects for delete to authenticated using (
  bucket_id = 'member-photos' and (storage.foldername(name))[1] = app.current_member_id());

-- --------------------------------------------------------------------- api --
create or replace function api.my_card()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_c public.member_cards; v_since timestamptz;
begin
  select * into v_c from public.member_cards where member_id = v_me;
  select coalesce(linked_at, created_at) into v_since from public.members where member_id = v_me;
  return jsonb_build_object('style', coalesce(v_c.card_style, 'sun_halo'), 'photoPath', v_c.photo_path,
                            'photoVisibility', coalesce(v_c.photo_visibility, 'only_me'), 'memberSince', v_since);
end $$;

create or replace function api.set_card_style(p_style text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(p_style in ('sun_halo', 'torn_sheet'), 'CARD_STYLE_INVALID');
  insert into public.member_cards (member_id, card_style) values (v_me, p_style)
  on conflict (member_id) do update set card_style = excluded.card_style, updated_at = now();
  return jsonb_build_object('ok', true, 'style', p_style);
end $$;

-- Records a file the member has just uploaded as their card photo. Returns the previous
-- file so the browser can delete it.
create or replace function api.set_card_photo(p_path text, p_visibility text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_old text;
begin
  perform app.require(p_visibility in ('members', 'only_me'), 'PHOTO_VISIBILITY_INVALID');
  perform app.require(p_path is not null
                      and left(p_path, length(v_me) + 1) = v_me || '/'
                      and substr(p_path, length(v_me) + 2) ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$', 'PHOTO_PATH_INVALID');
  perform app.require(exists (select 1 from storage.objects o where o.bucket_id = 'member-photos' and o.name = p_path),
                      'PHOTO_NOT_UPLOADED');
  select photo_path into v_old from public.member_cards where member_id = v_me for update;
  insert into public.member_cards (member_id, photo_path, photo_visibility, photo_updated_at)
  values (v_me, p_path, p_visibility, now())
  on conflict (member_id) do update set photo_path = excluded.photo_path, photo_visibility = excluded.photo_visibility,
                                        photo_updated_at = now(), updated_at = now();
  perform app.audit('profile', 'profile.photo_set', v_me, v_me, null, null, jsonb_build_object('visibility', p_visibility));
  return jsonb_build_object('ok', true, 'previousPath', nullif(v_old, p_path));
end $$;

create or replace function api.set_card_photo_visibility(p_visibility text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(p_visibility in ('members', 'only_me'), 'PHOTO_VISIBILITY_INVALID');
  update public.member_cards set photo_visibility = p_visibility, updated_at = now()
   where member_id = v_me and photo_path is not null;
  perform app.require(found, 'PHOTO_NOT_SET');
  perform app.audit('profile', 'profile.photo_visibility', v_me, v_me, null, null, jsonb_build_object('visibility', p_visibility));
  return jsonb_build_object('ok', true, 'visibility', p_visibility);
end $$;

create or replace function api.clear_card_photo()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_old text;
begin
  select photo_path into v_old from public.member_cards where member_id = v_me for update;
  update public.member_cards set photo_path = null, photo_visibility = 'only_me', photo_updated_at = now(), updated_at = now()
   where member_id = v_me;
  if v_old is not null then perform app.audit('profile', 'profile.photo_removed', v_me, v_me, null, null); end if;
  return jsonb_build_object('ok', true, 'previousPath', v_old);
end $$;

-- What a scanned card shows. Only to someone who can already see this member.
create or replace function api.verify_member(p_member_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_m public.members; v_c public.member_cards;
begin
  select * into v_m from public.members where member_id = p_member_id;
  perform app.require(found and v_m.status <> 'invited', 'MEMBER_NOT_FOUND');
  perform app.require(
    v_m.member_id = v_me
    or app.has_capability('hr.members.read') or app.has_capability('admin.members.read')
    or app.has_capability('work.read.all')
    or exists (select 1 from public.member_departments md
                where md.member_id = v_m.member_id and app.has_department_capability('work.read.department', md.department_id)),
    'MEMBER_OUT_OF_SCOPE');
  select * into v_c from public.member_cards where member_id = v_m.member_id;
  return jsonb_build_object(
    'memberId', v_m.member_id, 'displayName', v_m.display_name, 'status', v_m.status, 'current', v_m.status = 'active',
    'memberType', v_m.member_type, 'tier', v_m.tier, 'memberSince', coalesce(v_m.linked_at, v_m.created_at),
    'departments', coalesce((select jsonb_agg(md.department_id order by md.department_id)
                             from public.member_departments md where md.member_id = v_m.member_id), '[]'::jsonb),
    'photoPath', case when v_m.member_id = v_me or v_c.photo_visibility = 'members' then v_c.photo_path end);
end $$;

-- ------------------------------------------------------------------ grants --
do $$
declare f text;
begin
  foreach f in array array[
    'api.my_card()', 'api.set_card_style(text)', 'api.set_card_photo(text, text)',
    'api.set_card_photo_visibility(text)', 'api.clear_card_photo()', 'api.verify_member(text)',
    'app.card_photo_is_shared(text)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
