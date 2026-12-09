-- =============================================================================
-- Migration 6000: messaging, phase 1 (read and post). Spec: docs/MESSAGING.md, signed off 9 Dec 2026.
--
--  - One channel per department, division, campaign and drive day, plus Announcements and a few
--    group channels (HR, Executive Council, Campaigns leadership, Integrated Operations, Tier 3
--    mentors). Channel rows are made by triggers when the source record is created; names are
--    read live from the source, so a rename follows automatically.
--  - Membership is never stored. app.is_channel_member() derives it from roles, department
--    membership, campaign departments and drive sign-ups, so it cannot drift from them.
--  - Drive channels open 2 days before the drive and turn read-only 3 days after it ends.
--    Campaign channels turn read-only when the campaign is completed or cancelled.
--  - Messages are never deleted (no delete grant, no delete function). Columns for edits and
--    hiding exist now; the functions that use them come in later phases.
--  - Pushes never carry message text: a mention notification says only where it happened.
--    "Every message" channels raise at most one unread notification per channel at a time.
-- =============================================================================

-- A channel goes with its record: the practice-area reset and the empty-structure deletes
-- remove drives, departments and divisions, and their conversations go with them.
create table public.channels (
  channel_id    text primary key,
  kind          text not null check (kind in ('announce', 'department', 'division', 'campaign', 'drive', 'group')),
  department_id text references public.departments (department_id) on delete cascade,
  division_id   text references public.divisions (division_id) on delete cascade,
  campaign_id   text references public.campaigns (campaign_id) on delete cascade,
  drive_id      text references public.drives (drive_id) on delete cascade,
  group_key     text check (group_key in ('hr', 'board', 'campaigns', 'operations', 'mentors')),
  created_at    timestamptz not null default now(),
  check ((kind = 'department') = (department_id is not null)),
  check ((kind = 'division') = (division_id is not null)),
  check ((kind = 'campaign') = (campaign_id is not null)),
  check ((kind = 'drive') = (drive_id is not null)),
  check ((kind = 'group') = (group_key is not null))
);
create unique index channels_department_uq on public.channels (department_id) where department_id is not null;
create unique index channels_division_uq on public.channels (division_id) where division_id is not null;
create unique index channels_campaign_uq on public.channels (campaign_id) where campaign_id is not null;
create unique index channels_drive_uq on public.channels (drive_id) where drive_id is not null;

create table public.messages (
  message_id          text primary key,
  channel_id          text not null references public.channels (channel_id) on delete cascade,
  author_member_id    text not null references public.members (member_id) on delete cascade,
  parent_message_id   text references public.messages (message_id) on delete cascade,
  body                text not null check (char_length(body) between 1 and 4000),
  mentions            text[] not null default '{}',
  created_at          timestamptz not null default now(),
  edited_at           timestamptz,
  hidden_at           timestamptz,
  hidden_by_member_id text references public.members (member_id),
  hidden_reason       text
);
create index messages_channel_idx on public.messages (channel_id, created_at desc);
create index messages_parent_idx on public.messages (parent_message_id) where parent_message_id is not null;

create table public.channel_settings (
  member_id    text not null references public.members (member_id),
  channel_id   text not null references public.channels (channel_id) on delete cascade,
  notify       text check (notify in ('all', 'mentions', 'none')),
  last_read_at timestamptz,
  primary key (member_id, channel_id)
);

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages'));

-- -----------------------------------------------------------------------------
-- Channels follow their source records
-- -----------------------------------------------------------------------------
insert into public.channels (channel_id, kind) values ('announce', 'announce');
insert into public.channels (channel_id, kind, group_key) values
  ('grp:hr', 'group', 'hr'), ('grp:board', 'group', 'board'), ('grp:campaigns', 'group', 'campaigns'),
  ('grp:operations', 'group', 'operations'), ('grp:mentors', 'group', 'mentors');
insert into public.channels (channel_id, kind, department_id) select 'dep:' || department_id, 'department', department_id from public.departments;
insert into public.channels (channel_id, kind, division_id) select 'div:' || division_id, 'division', division_id from public.divisions;
insert into public.channels (channel_id, kind, campaign_id) select 'cmp:' || campaign_id, 'campaign', campaign_id from public.campaigns;
insert into public.channels (channel_id, kind, drive_id) select 'drv:' || drive_id, 'drive', drive_id from public.drives;

create or replace function app.channel_for_new_record()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  case tg_table_name
    when 'departments' then insert into public.channels (channel_id, kind, department_id) values ('dep:' || new.department_id, 'department', new.department_id) on conflict do nothing;
    when 'divisions'   then insert into public.channels (channel_id, kind, division_id)   values ('div:' || new.division_id, 'division', new.division_id) on conflict do nothing;
    when 'campaigns'   then insert into public.channels (channel_id, kind, campaign_id)   values ('cmp:' || new.campaign_id, 'campaign', new.campaign_id) on conflict do nothing;
    when 'drives'      then insert into public.channels (channel_id, kind, drive_id)      values ('drv:' || new.drive_id, 'drive', new.drive_id) on conflict do nothing;
  end case;
  return new;
end $$;
create trigger departments_channel after insert on public.departments for each row execute function app.channel_for_new_record();
create trigger divisions_channel   after insert on public.divisions   for each row execute function app.channel_for_new_record();
create trigger campaigns_channel   after insert on public.campaigns   for each row execute function app.channel_for_new_record();
create trigger drives_channel      after insert on public.drives      for each row execute function app.channel_for_new_record();

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function app.member_holds_role(p_member text, p_roles text[], p_department text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra
                  where ra.member_id = p_member and ra.revoked_at is null and ra.role_code = any (p_roles)
                    and (p_department is null or ra.department_id = p_department))
$$;

-- Is this member in this channel? Derived, never stored.
create or replace function app.is_channel_member(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case c.kind
      when 'announce' then true
      when 'department' then
        exists (select 1 from public.member_departments md where md.member_id = p_member and md.department_id = c.department_id)
        or exists (select 1 from public.role_assignments ra where ra.member_id = p_member and ra.revoked_at is null and ra.department_id = c.department_id)
      when 'division' then
        exists (select 1 from public.role_assignments ra
                  join public.departments d on d.department_id = ra.department_id
                  join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'department_head'
                 where ra.member_id = p_member and ra.revoked_at is null and d.division_id = c.division_id)
      when 'campaign' then
        app.member_holds_role(p_member, array['campaigns_leadership'])
        or exists (select 1 from public.campaign_departments cd
                    where cd.campaign_id = c.campaign_id
                      and (exists (select 1 from public.member_departments md where md.member_id = p_member and md.department_id = cd.department_id)
                           or exists (select 1 from public.role_assignments ra where ra.member_id = p_member and ra.revoked_at is null and ra.department_id = cd.department_id)))
      when 'drive' then
        exists (select 1 from public.drives d
                 where d.drive_id = c.drive_id
                   and (d.poc_member_id = p_member
                        or app.member_in_group(p_member, 'department_head', d.department_id)
                        or exists (select 1 from public.drive_rsvps r where r.drive_id = d.drive_id and r.member_id = p_member and r.status = 'going')))
        or app.member_holds_role(p_member, array['integrated_operations', 'integrated_operations_director'])
      when 'group' then case c.group_key
        when 'hr'         then app.member_holds_role(p_member, array['hr_admin'])
        when 'board'      then app.member_in_group(p_member, 'board')
        when 'campaigns'  then app.member_holds_role(p_member, array['campaigns_leadership']) or app.member_in_group(p_member, 'board')
        when 'operations' then app.member_holds_role(p_member, array['integrated_operations', 'integrated_operations_director'])
        when 'mentors'    then m.tier = 'tier_3' or app.member_holds_role(p_member, array['department_manager', 'acting_manager'])
        else false end
      else false end
      from public.channels c
      join public.members m on m.member_id = p_member and m.status = 'active'
     where c.channel_id = p_channel), false)
$$;

-- open, read_only, or not_yet (a drive channel before it opens).
create or replace function app.channel_state(p_channel text)
returns text language sql stable security definer set search_path = '' as $$
  select case c.kind
    when 'drive' then (select case when d.status = 'cancelled' then 'read_only'
                                    when now() < d.starts_at - interval '2 days' then 'not_yet'
                                    when now() > d.ends_at + interval '3 days' then 'read_only'
                                    else 'open' end from public.drives d where d.drive_id = c.drive_id)
    when 'campaign' then (select case when k.status in ('completed', 'cancelled') then 'read_only' else 'open' end
                            from public.campaigns k where k.campaign_id = c.campaign_id)
    when 'department' then (select case when d.status = 'active' then 'open' else 'read_only' end from public.departments d where d.department_id = c.department_id)
    when 'division' then (select case when v.status = 'active' then 'open' else 'read_only' end from public.divisions v where v.division_id = c.division_id)
    else 'open' end
  from public.channels c where c.channel_id = p_channel
$$;

create or replace function app.can_read_channel(p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_channel_member(app.current_member_id(), p_channel) and app.channel_state(p_channel) <> 'not_yet'
$$;

-- Only HR and the board post in Announcements; everyone else posts in their open channels.
create or replace function app.can_post_channel(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_channel_member(p_member, p_channel) and app.channel_state(p_channel) = 'open'
     and (p_channel <> 'announce' or app.member_holds_role(p_member, array['hr_admin']) or app.member_in_group(p_member, 'board'))
$$;

create or replace function app.channel_label(p_channel text)
returns text language sql stable security definer set search_path = '' as $$
  select case c.kind
    when 'announce' then 'Announcements'
    when 'department' then (select d.name from public.departments d where d.department_id = c.department_id)
    when 'division' then (select v.name from public.divisions v where v.division_id = c.division_id)
    when 'campaign' then (select k.title from public.campaigns k where k.campaign_id = c.campaign_id)
    when 'drive' then (select d.title || ' · ' || to_char(d.starts_at at time zone 'Asia/Kolkata', 'Dy DD Mon') from public.drives d where d.drive_id = c.drive_id)
    else case c.group_key when 'hr' then 'Human Resources' when 'board' then 'Executive Council'
                          when 'campaigns' then 'Campaigns leadership' when 'operations' then 'Integrated Operations'
                          else 'Tier 3 mentors' end end
  from public.channels c where c.channel_id = p_channel
$$;

-- Why the member is here, in plain words, for the details sheet.
create or replace function app.channel_reason(p_channel text)
returns text language sql stable security definer set search_path = '' as $$
  select case c.kind
    when 'announce' then 'Everyone in Project Kitab is here. Only leadership posts.'
    when 'department' then 'You are here because you belong to this department. People join and leave automatically.'
    when 'division' then 'You are here because you lead a department in this division.'
    when 'campaign' then 'You are here because your department works on this campaign. It turns read-only when the campaign ends.'
    when 'drive' then 'You are here because you are going, run it, or plan drives. It opens 2 days before and turns read-only 3 days after.'
    else 'You are here because of your role. People join and leave automatically.' end
  from public.channels c where c.channel_id = p_channel
$$;

create or replace function app.member_badge(p_member text)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select 'Tier ' || right(m.tier, 1) from public.members m where m.member_id = p_member and m.tier is not null),
    (select rd.name from public.role_assignments ra join public.role_definitions rd on rd.role_code = ra.role_code
      where ra.member_id = p_member and ra.revoked_at is null and ra.role_code <> 'regular_member'
      order by rd.is_council_role desc, rd.name limit 1),
    'Member')
$$;

create or replace function app.channel_default_notify(p_channel text)
returns text language sql stable security definer set search_path = '' as $$
  select case when c.kind in ('announce', 'drive') then 'all' else 'mentions' end from public.channels c where c.channel_id = p_channel
$$;

-- -----------------------------------------------------------------------------
-- Row-level security. Reads normally go through the api.* functions below; these policies
-- also guard Realtime, which checks them before sending a change to a browser.
-- -----------------------------------------------------------------------------
alter table public.channels enable row level security;
alter table public.messages enable row level security;
alter table public.channel_settings enable row level security;
create policy channels_read on public.channels for select to authenticated using (app.can_read_channel(channel_id));
create policy messages_read on public.messages for select to authenticated using (app.can_read_channel(channel_id));
create policy channel_settings_read on public.channel_settings for select to authenticated using (member_id = app.current_member_id());
revoke all on public.channels, public.messages, public.channel_settings from anon, authenticated;
grant select on public.channels, public.messages, public.channel_settings to authenticated;

revoke all on function app.channel_for_new_record(), app.member_holds_role(text, text[], text), app.is_channel_member(text, text),
  app.channel_state(text), app.can_read_channel(text), app.can_post_channel(text, text), app.channel_label(text),
  app.channel_reason(text), app.member_badge(text), app.channel_default_notify(text) from public, anon;
grant execute on function app.can_read_channel(text), app.is_channel_member(text, text), app.channel_state(text),
  app.member_holds_role(text, text[], text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- api
-- -----------------------------------------------------------------------------

-- The member's channels, newest activity first, with unread counts and a short preview.
create or replace function api.my_channels()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  return coalesce((
    select jsonb_agg(x.j order by x.sort_at desc nulls last, x.j ->> 'label')
      from (
        select jsonb_build_object(
                 'channelId', c.channel_id, 'kind', c.kind, 'label', app.channel_label(c.channel_id),
                 'state', app.channel_state(c.channel_id), 'reason', app.channel_reason(c.channel_id),
                 'canPost', app.can_post_channel(v_me, c.channel_id),
                 'notify', coalesce(s.notify, app.channel_default_notify(c.channel_id)),
                 'unread', (select count(*) from public.messages mm
                             where mm.channel_id = c.channel_id and mm.author_member_id <> v_me and mm.parent_message_id is null
                               and mm.created_at > coalesce(s.last_read_at, '-infinity')),
                 'mentions', (select count(*) from public.messages mm
                               where mm.channel_id = c.channel_id and v_me = any (mm.mentions)
                                 and mm.created_at > coalesce(s.last_read_at, '-infinity')),
                 'last', (select jsonb_build_object('author', a.display_name, 'mine', mm.author_member_id = v_me,
                                                    'text', case when mm.hidden_at is null then left(mm.body, 90) end, 'at', mm.created_at)
                            from public.messages mm join public.members a on a.member_id = mm.author_member_id
                           where mm.channel_id = c.channel_id and mm.parent_message_id is null
                           order by mm.created_at desc limit 1)) as j,
               (select max(mm.created_at) from public.messages mm where mm.channel_id = c.channel_id) as sort_at
          from public.channels c
          left join public.channel_settings s on s.member_id = v_me and s.channel_id = c.channel_id
         where app.is_channel_member(v_me, c.channel_id)
           and app.channel_state(c.channel_id) <> 'not_yet'
           -- Finished drives and campaigns leave the list after two weeks quiet; they are kept.
           and not (c.kind in ('drive', 'campaign') and app.channel_state(c.channel_id) = 'read_only'
                    and coalesce((select max(mm.created_at) from public.messages mm where mm.channel_id = c.channel_id), c.created_at)
                        < now() - interval '14 days'
                    and coalesce((select d.ends_at from public.drives d where d.drive_id = c.drive_id), '-infinity') < now() - interval '14 days')
      ) x), '[]');
end $$;

-- One channel's messages, oldest first, 50 at a time (p_before pages back).
create or replace function api.channel_messages(p_channel text, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  return jsonb_build_object(
    'channelId', p_channel, 'label', app.channel_label(p_channel), 'state', app.channel_state(p_channel),
    'canPost', app.can_post_channel(v_me, p_channel), 'reason', app.channel_reason(p_channel),
    'notify', coalesce((select s.notify from public.channel_settings s where s.member_id = v_me and s.channel_id = p_channel),
                       app.channel_default_notify(p_channel)),
    'lastReadAt', (select s.last_read_at from public.channel_settings s where s.member_id = v_me and s.channel_id = p_channel),
    'messages', coalesce((
      select jsonb_agg(j order by at) from (
        select mm.created_at as at,
               jsonb_build_object('messageId', mm.message_id, 'authorId', mm.author_member_id, 'author', a.display_name,
                                  'badge', app.member_badge(mm.author_member_id), 'mine', mm.author_member_id = v_me,
                                  'text', case when mm.hidden_at is null then mm.body end, 'hidden', mm.hidden_at is not null,
                                  'mentionsMe', v_me = any (mm.mentions), 'mentions', to_jsonb(mm.mentions),
                                  'edited', mm.edited_at is not null, 'at', mm.created_at) as j
          from public.messages mm join public.members a on a.member_id = mm.author_member_id
         where mm.channel_id = p_channel and mm.parent_message_id is null
           and (p_before is null or mm.created_at < p_before)
         order by mm.created_at desc limit 50) t), '[]'));
end $$;

-- People in a channel (names and badges only), for @mentions and the details sheet.
create or replace function api.channel_people(p_channel text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  return coalesce((
    select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name, 'badge', app.member_badge(m.member_id))
                     order by m.display_name)
      from public.members m
     where m.status = 'active' and (p_channel = 'announce' or app.is_channel_member(m.member_id, p_channel))), '[]');
end $$;

create or replace function api.send_message(p_channel text, p_body text, p_mentions text[] default '{}')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me text := app.require_member(); v_body text; v_id text := app.new_id('MSG-', 16);
  v_mentions text[]; v_label text; v_member text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.rate_limit('message_send', 60, interval '10 minutes');
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  perform app.require(app.channel_state(p_channel) = 'open', 'CHANNEL_READ_ONLY');
  perform app.require(app.can_post_channel(v_me, p_channel), 'CHANNEL_POST_NOT_ALLOWED');
  v_body := app.clean_text(p_body, 1, 4000, 'MESSAGE_REQUIRED');
  -- Mentions must be other people in this channel; anything else is dropped silently.
  select coalesce(array_agg(distinct x), '{}') into v_mentions
    from unnest(coalesce(p_mentions, '{}')) x
   where x <> v_me and array_length(p_mentions, 1) <= 20 and app.is_channel_member(x, p_channel);
  insert into public.messages (message_id, channel_id, author_member_id, body, mentions)
  values (v_id, p_channel, v_me, v_body, v_mentions);
  insert into public.channel_settings (member_id, channel_id, last_read_at) values (v_me, p_channel, now())
  on conflict (member_id, channel_id) do update set last_read_at = now();

  v_label := app.channel_label(p_channel);
  -- Mentions notify unless the member chose Nothing. The text never goes into the notification.
  foreach v_member in array v_mentions loop
    if coalesce((select s.notify from public.channel_settings s where s.member_id = v_member and s.channel_id = p_channel),
                app.channel_default_notify(p_channel)) <> 'none' then
      perform app.notify(v_member, 'messages', 'message.mention', left('You were mentioned in ' || v_label, 120),
                         'Open the conversation to read it.', 'messages', p_channel, 'normal');
    end if;
  end loop;
  -- "Every message" channels: one unread notification per channel at a time, not one per message.
  for v_member in
    select m.member_id from public.members m
     where m.status = 'active' and m.member_id <> v_me and not (m.member_id = any (v_mentions))
       and (p_channel = 'announce' or app.is_channel_member(m.member_id, p_channel))
       and coalesce((select s.notify from public.channel_settings s where s.member_id = m.member_id and s.channel_id = p_channel),
                    app.channel_default_notify(p_channel)) = 'all'
       and not exists (select 1 from public.notifications n
                        where n.recipient_member_id = m.member_id and n.module = 'messages'
                          and n.related_record_id = p_channel and not n.is_read)
  loop
    perform app.notify(v_member, 'messages', 'message.new', left('New message in ' || v_label, 120),
                       'Open the conversation to read it.', 'messages', p_channel, 'low');
  end loop;
  return jsonb_build_object('ok', true, 'messageId', v_id);
end $$;

-- Opening a channel marks it read, and clears its message notifications from the Inbox.
create or replace function api.mark_channel_read(p_channel text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  insert into public.channel_settings (member_id, channel_id, last_read_at) values (v_me, p_channel, now())
  on conflict (member_id, channel_id) do update set last_read_at = now();
  update public.notifications set is_read = true, read_at = now()
   where recipient_member_id = v_me and module = 'messages' and related_record_id = p_channel and not is_read;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.set_channel_notify(p_channel text, p_level text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  perform app.require(p_level in ('all', 'mentions', 'none'), 'NOTIFY_LEVEL_INVALID');
  insert into public.channel_settings (member_id, channel_id, notify) values (v_me, p_channel, p_level)
  on conflict (member_id, channel_id) do update set notify = p_level;
  return jsonb_build_object('ok', true, 'notify', p_level);
end $$;

revoke all on function api.my_channels(), api.channel_messages(text, timestamptz), api.channel_people(text),
  api.send_message(text, text, text[]), api.mark_channel_read(text), api.set_channel_notify(text, text) from public, anon;
grant execute on function api.my_channels(), api.channel_messages(text, timestamptz), api.channel_people(text),
  api.send_message(text, text, text[]), api.mark_channel_read(text), api.set_channel_notify(text, text) to authenticated;
