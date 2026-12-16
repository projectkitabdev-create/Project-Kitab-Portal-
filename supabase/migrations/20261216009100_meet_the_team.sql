-- =============================================================================
-- Migration 9100: Meet the team (spec: docs/departments/meet-the-team.md; owner's decisions,
-- 16 Dec 2026).
--
-- The team is a list of seats ("Social Media lead"), each held by one active member, in three
-- groups: the Executive Council, Integrated Operations and Department leads. The seat list is kept
-- apart from portal roles on purpose: a change to someone's permissions never shows up on the page.
--
--  * Every signed-in member reads the team through api.meet_team(): seats, holders' names, team
--    photos, the two lines each holder writes about themselves, the Past team, and the changes the
--    reader has not yet seen.
--  * The Executive Council, the Managing Trustee and HR (role group team_manager) add, replace,
--    remove, reorder and retitle seats, upload team photos, and remove Past team entries.
--  * Every announced add or replace raises the team version by one. Each member records the last
--    version they saw (team_seen), so their next visit shows only the changes since then; a member
--    with no record sees the whole tour.
--  * Team photos live in their own private bucket, team-photos. A member's card photo (bucket
--    member-photos, with its "only me" setting) is never used.
-- =============================================================================

-- ------------------------------------------------------------------ managers --
insert into public.role_groups (group_code, role_code) values
  ('team_manager', 'executive_council'), ('team_manager', 'managing_trustee'), ('team_manager', 'hr_admin')
on conflict do nothing;

create or replace function app.is_team_manager(p_member text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra
                   join public.members m on m.member_id = ra.member_id and m.status = 'active'
                   join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'team_manager'
                  where ra.member_id = coalesce(p_member, app.current_member_id()) and ra.revoked_at is null)
$$;
revoke all on function app.is_team_manager(text) from public, anon;
grant execute on function app.is_team_manager(text) to authenticated;

-- -------------------------------------------------------------------- tables --
create table public.team_seats (
  seat_id          text primary key default app.new_id('TS-', 12),
  group_code       text not null check (group_code in ('council', 'operations', 'leads')),
  title            text not null check (length(title) between 2 and 60),
  holder_member_id text references public.members(member_id) on delete set null,
  position         int  not null default 0,
  since            timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  created_by       text
);
create index team_seats_group on public.team_seats (group_code, position);

-- People who held a seat and were replaced. Managers may remove an entry.
create table public.team_past (
  past_id    text primary key default app.new_id('TP-', 12),
  member_id  text not null references public.members(member_id) on delete cascade,
  group_code text not null,
  title      text not null,
  since      timestamptz not null,
  until      timestamptz not null default now()
);

-- Announced changes. version is 1, 2, 3 … with no gaps; the team version is the highest.
create table public.team_changes (
  version            int primary key,
  kind               text not null check (kind in ('add', 'replace')),
  seat_id            text not null,
  group_code         text not null,
  title              text not null,
  member_id          text not null,
  previous_member_id text,
  at                 timestamptz not null default now(),
  by_member_id       text
);

create table public.team_seen (
  member_id  text primary key references public.members(member_id) on delete cascade,
  version    int not null default 0,
  toured_at  timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A team photo per member, uploaded by a manager.
create table public.team_photos (
  member_id  text primary key references public.members(member_id) on delete cascade,
  photo_path text not null unique,
  updated_at timestamptz not null default now(),
  constraint team_photos_in_member_folder check (photo_path like member_id || '/%')
);

-- The two lines a member writes about themselves for their card.
alter table public.member_cards
  add column team_ask   text check (team_ask is null or length(team_ask) between 1 and 80),
  add column team_about text check (team_about is null or length(team_about) between 1 and 120);

-- Reads: every active member sees the seat list, Past team and changes; their own seen record only.
-- Names, photos and the two lines come through api.meet_team().
alter table public.team_seats   enable row level security;
alter table public.team_past    enable row level security;
alter table public.team_changes enable row level security;
alter table public.team_seen    enable row level security;
alter table public.team_photos  enable row level security;
create policy team_seats_read   on public.team_seats   for select to authenticated using (app.current_member_id() is not null);
create policy team_past_read    on public.team_past    for select to authenticated using (app.current_member_id() is not null);
create policy team_changes_read on public.team_changes for select to authenticated using (app.current_member_id() is not null);
create policy team_photos_read  on public.team_photos  for select to authenticated using (app.current_member_id() is not null);
create policy team_seen_own     on public.team_seen    for select to authenticated using (member_id = app.current_member_id());
revoke all on public.team_seats, public.team_past, public.team_changes, public.team_seen, public.team_photos from anon, authenticated;
grant select on public.team_seats, public.team_past, public.team_changes, public.team_seen, public.team_photos to authenticated;

-- ------------------------------------------------------------------- storage --
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-photos', 'team-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

create policy team_photos_file_read on storage.objects for select to authenticated using (
  bucket_id = 'team-photos' and app.current_member_id() is not null);
create policy team_photos_file_add on storage.objects for insert to authenticated with check (
  bucket_id = 'team-photos' and app.is_team_manager() and (storage.foldername(name))[1] is not null);
create policy team_photos_file_remove on storage.objects for delete to authenticated using (
  bucket_id = 'team-photos' and app.is_team_manager());

-- ------------------------------------------------------------------- helpers --
-- Writes to the team run one at a time, so versions and positions never collide.
create or replace function app.team_lock()
returns void language sql volatile security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtext('public.team_seats'))
$$;

create or replace function app.team_require_holder(p_member text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require(exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active'),
                      'TEAM_MEMBER_NOT_ACTIVE');
end $$;

create or replace function app.team_announce(p_kind text, p_seat public.team_seats, p_previous text)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare v int;
begin
  select coalesce(max(version), 0) + 1 into v from public.team_changes;
  insert into public.team_changes (version, kind, seat_id, group_code, title, member_id, previous_member_id, by_member_id)
  values (v, p_kind, p_seat.seat_id, p_seat.group_code, p_seat.title, p_seat.holder_member_id, p_previous, app.current_member_id());
  return v;
end $$;

revoke all on function app.team_lock(), app.team_require_holder(text), app.team_announce(text, public.team_seats, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------- read --
-- Everything the tour and the page need, for any active member.
create or replace function api.meet_team()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_version int; v_seen public.team_seen;
begin
  select coalesce(max(version), 0) into v_version from public.team_changes;
  select * into v_seen from public.team_seen where member_id = v_me;
  return jsonb_build_object(
    'version', v_version,
    'seenVersion', v_seen.version,
    'toured', v_seen.member_id is not null,
    'canManage', app.is_team_manager(v_me),
    'mine', (select jsonb_build_object('ask', c.team_ask, 'about', c.team_about) from public.member_cards c where c.member_id = v_me),
    'seats', coalesce((
      select jsonb_agg(jsonb_build_object(
               'seatId', s.seat_id, 'group', s.group_code, 'title', s.title, 'position', s.position,
               'open', m.member_id is null,
               'memberId', m.member_id, 'name', m.display_name, 'photoPath', p.photo_path,
               'ask', c.team_ask, 'about', c.team_about, 'since', s.since)
             order by case s.group_code when 'council' then 1 when 'operations' then 2 else 3 end, s.position, s.created_at)
        from public.team_seats s
        left join public.members m on m.member_id = s.holder_member_id and m.status = 'active'
        left join public.team_photos p on p.member_id = m.member_id
        left join public.member_cards c on c.member_id = m.member_id), '[]'::jsonb),
    'past', coalesce((
      select jsonb_agg(jsonb_build_object(
               'pastId', t.past_id, 'memberId', t.member_id, 'name', m.display_name, 'group', t.group_code,
               'title', t.title, 'since', t.since, 'until', t.until, 'photoPath', p.photo_path)
             order by t.until desc)
        from public.team_past t
        join public.members m on m.member_id = t.member_id
        left join public.team_photos p on p.member_id = t.member_id), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'version', ch.version, 'kind', ch.kind, 'seatId', ch.seat_id, 'group', ch.group_code, 'title', ch.title,
               'memberId', ch.member_id, 'previousMemberId', ch.previous_member_id, 'previousName', pm.display_name, 'at', ch.at)
             order by ch.version)
        from public.team_changes ch
        left join public.members pm on pm.member_id = ch.previous_member_id
       where v_seen.member_id is not null and ch.version > v_seen.version), '[]'::jsonb));
end $$;

-- The tour (or the change deck) was seen or skipped up to this version.
create or replace function api.team_mark_seen(p_version int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_top int;
begin
  select coalesce(max(version), 0) into v_top from public.team_changes;
  perform app.require(p_version is not null and p_version between 0 and v_top, 'TEAM_VERSION_INVALID');
  insert into public.team_seen (member_id, version) values (v_me, p_version)
  on conflict (member_id) do update set version = greatest(public.team_seen.version, excluded.version), updated_at = now();
  return jsonb_build_object('ok', true, 'version', p_version);
end $$;

-- A member's own two lines. Empty text clears a line.
create or replace function api.set_team_lines(p_ask text, p_about text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_ask text; v_about text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_ask   := nullif(app.clean_text(p_ask, 0, 80, 'TEAM_ASK_TOO_LONG'), '');
  v_about := nullif(app.clean_text(p_about, 0, 120, 'TEAM_ABOUT_TOO_LONG'), '');
  insert into public.member_cards (member_id, team_ask, team_about) values (v_me, v_ask, v_about)
  on conflict (member_id) do update set team_ask = excluded.team_ask, team_about = excluded.team_about, updated_at = now();
  return jsonb_build_object('ok', true, 'ask', v_ask, 'about', v_about);
end $$;

-- ------------------------------------------------------------------ managers --
create or replace function api.team_add_seat(p_group text, p_title text, p_member text, p_announce boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_seat public.team_seats; v_title text; v_version int;
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_group in ('council', 'operations', 'leads'), 'TEAM_GROUP_INVALID');
  v_title := app.clean_text(p_title, 2, 60, 'TEAM_TITLE_INVALID');
  perform app.team_require_holder(p_member);
  perform app.team_lock();
  insert into public.team_seats (group_code, title, holder_member_id, position, created_by)
  values (p_group, v_title, p_member,
          (select coalesce(max(position), 0) + 1 from public.team_seats where group_code = p_group), v_me)
  returning * into v_seat;
  if coalesce(p_announce, true) then v_version := app.team_announce('add', v_seat, null); end if;
  perform app.audit('team', 'team.seat_added', p_member, v_seat.seat_id, null, null,
                    jsonb_build_object('group', p_group, 'title', v_title, 'announced', v_version is not null));
  return jsonb_build_object('ok', true, 'seatId', v_seat.seat_id, 'version', v_version);
end $$;

-- A new holder for a seat. The previous holder (if any) moves to the Past team.
create or replace function api.team_replace_holder(p_seat text, p_member text, p_announce boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_old public.team_seats; v_seat public.team_seats; v_version int;
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.team_require_holder(p_member);
  perform app.team_lock();
  select * into v_old from public.team_seats where seat_id = p_seat for update;
  perform app.require(found, 'TEAM_SEAT_NOT_FOUND');
  perform app.require(v_old.holder_member_id is distinct from p_member, 'TEAM_SAME_HOLDER');
  if v_old.holder_member_id is not null then
    insert into public.team_past (member_id, group_code, title, since)
    values (v_old.holder_member_id, v_old.group_code, v_old.title, v_old.since);
  end if;
  update public.team_seats set holder_member_id = p_member, since = now() where seat_id = p_seat returning * into v_seat;
  if coalesce(p_announce, true) then v_version := app.team_announce('replace', v_seat, v_old.holder_member_id); end if;
  perform app.audit('team', 'team.holder_replaced', p_member, p_seat, null, null,
                    jsonb_build_object('previous', v_old.holder_member_id, 'announced', v_version is not null));
  return jsonb_build_object('ok', true, 'seatId', p_seat, 'version', v_version);
end $$;

create or replace function api.team_remove_seat(p_seat text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_old public.team_seats;
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  perform app.team_lock();
  delete from public.team_seats where seat_id = p_seat returning * into v_old;
  perform app.require(found, 'TEAM_SEAT_NOT_FOUND');
  perform app.audit('team', 'team.seat_removed', v_old.holder_member_id, p_seat, null, null,
                    jsonb_build_object('group', v_old.group_code, 'title', v_old.title));
  return jsonb_build_object('ok', true);
end $$;

-- Seats of one group, in the order given. Every seat of the group must be listed once.
create or replace function api.team_reorder(p_group text, p_seat_ids text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  perform app.team_lock();
  perform app.require(p_seat_ids is not null
    and (select array_agg(s order by s) from unnest(p_seat_ids) s) is not distinct from
        (select array_agg(seat_id order by seat_id) from public.team_seats where group_code = p_group),
    'TEAM_ORDER_INVALID');
  update public.team_seats t set position = o.n
    from unnest(p_seat_ids) with ordinality as o(seat_id, n)
   where t.seat_id = o.seat_id;
  perform app.audit('team', 'team.reordered', null, null, null, null, jsonb_build_object('group', p_group));
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.team_set_title(p_seat text, p_title text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_title text;
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  v_title := app.clean_text(p_title, 2, 60, 'TEAM_TITLE_INVALID');
  update public.team_seats set title = v_title where seat_id = p_seat;
  perform app.require(found, 'TEAM_SEAT_NOT_FOUND');
  perform app.audit('team', 'team.title_set', null, p_seat, null, null, jsonb_build_object('title', v_title));
  return jsonb_build_object('ok', true, 'title', v_title);
end $$;

create or replace function api.team_remove_past(p_past text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_member text;
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  delete from public.team_past where past_id = p_past returning member_id into v_member;
  perform app.require(found, 'TEAM_PAST_NOT_FOUND');
  perform app.audit('team', 'team.past_removed', v_member, p_past, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- A manager clears a member's two lines (for example, something unsuitable).
create or replace function api.team_clear_lines(p_member text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  update public.member_cards set team_ask = null, team_about = null, updated_at = now() where member_id = p_member;
  perform app.audit('team', 'team.lines_cleared', p_member, p_member, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- Records a team photo a manager has just uploaded. Returns the previous file to delete.
create or replace function api.team_set_photo(p_member text, p_path text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_old text;
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  perform app.require(exists (select 1 from public.members m where m.member_id = p_member), 'MEMBER_NOT_FOUND');
  perform app.require(p_path is not null
                      and left(p_path, length(p_member) + 1) = p_member || '/'
                      and substr(p_path, length(p_member) + 2) ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$', 'PHOTO_PATH_INVALID');
  perform app.require(exists (select 1 from storage.objects o where o.bucket_id = 'team-photos' and o.name = p_path),
                      'PHOTO_NOT_UPLOADED');
  select photo_path into v_old from public.team_photos where member_id = p_member for update;
  insert into public.team_photos (member_id, photo_path) values (p_member, p_path)
  on conflict (member_id) do update set photo_path = excluded.photo_path, updated_at = now();
  perform app.audit('team', 'team.photo_set', p_member, p_member, null, null);
  return jsonb_build_object('ok', true, 'previousPath', nullif(v_old, p_path));
end $$;

create or replace function api.team_clear_photo(p_member text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_old text;
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  delete from public.team_photos where member_id = p_member returning photo_path into v_old;
  if v_old is not null then perform app.audit('team', 'team.photo_removed', p_member, p_member, null, null); end if;
  return jsonb_build_object('ok', true, 'previousPath', v_old);
end $$;

-- Active members a manager may seat, for the picker in the manager sheet.
create or replace function api.team_candidates()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  return coalesce((select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name) order by m.display_name)
                     from public.members m where m.status = 'active'), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'api.meet_team()', 'api.team_mark_seen(int)', 'api.set_team_lines(text, text)',
    'api.team_add_seat(text, text, text, boolean)', 'api.team_replace_holder(text, text, boolean)',
    'api.team_remove_seat(text)', 'api.team_reorder(text, text[])', 'api.team_set_title(text, text)',
    'api.team_remove_past(text)', 'api.team_clear_lines(text)', 'api.team_set_photo(text, text)',
    'api.team_clear_photo(text)', 'api.team_candidates()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
