-- =============================================================================
-- Messaging update, phase 4: who may post, pin and share per conversation; slow mode; role
-- mentions; scheduled send; polls; events. Spec: docs/MESSAGING-2.md.
-- =============================================================================

alter table public.channels
  add column post_rule  text not null default 'default' check (post_rule  in ('default', 'tier_2', 'moderators')),
  add column pin_rule   text not null default 'default' check (pin_rule   in ('default', 'tier_2', 'moderators')),
  add column share_rule text not null default 'default' check (share_rule in ('default', 'moderators')),
  add column slow_seconds int not null default 0 check (slow_seconds = 0 or slow_seconds between 10 and 600);

-- ---------------------------------------------------------------- permissions
create or replace function app.rule_allows(p_member text, p_channel text, p_rule text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_rule, 'default') = 'default' or app.can_moderate(p_member, p_channel)
      or (p_rule = 'tier_2' and app.member_can_share(p_member))
$$;

create or replace function app.can_post_channel(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_channel_member(p_member, p_channel) and app.channel_state(p_channel) = 'open'
     and (p_channel <> 'announce' or app.member_holds_role(p_member, array['hr_admin']) or app.member_in_group(p_member, 'board'))
     and app.rule_allows(p_member, p_channel, (select c.post_rule from public.channels c where c.channel_id = p_channel))
$$;

create or replace function app.can_pin_channel(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_post_channel(p_member, p_channel) and case c.pin_rule
      when 'moderators' then app.can_moderate(p_member, p_channel)
      when 'tier_2' then app.can_moderate(p_member, p_channel) or (app.is_own_channel_member(p_member, p_channel) and app.member_can_share(p_member))
      else app.is_own_channel_member(p_member, p_channel)
           and exists (select 1 from public.members m where m.member_id = p_member and (m.tier = 'tier_3' or m.member_type = 'appointed_role'))
    end
    from public.channels c where c.channel_id = p_channel
$$;

create or replace function app.can_share_channel(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.member_can_share(p_member)
     and app.rule_allows(p_member, p_channel, (select c.share_rule from public.channels c where c.channel_id = p_channel))
$$;

create or replace function api.set_channel_rules(p_channel text, p_post text, p_pin text, p_share text, p_slow int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_channel_member(v_me, p_channel) and app.can_moderate(v_me, p_channel), 'CHANNEL_EDIT_NOT_ALLOWED');
  perform app.require(p_post in ('default', 'tier_2', 'moderators') and p_pin in ('default', 'tier_2', 'moderators')
                      and p_share in ('default', 'moderators') and (p_slow = 0 or p_slow between 10 and 600), 'CHANNEL_RULE_INVALID');
  perform app.require(p_channel <> 'announce' or p_post = 'default', 'CHANNEL_RULE_INVALID');
  update public.channels set post_rule = p_post, pin_rule = p_pin, share_rule = p_share, slow_seconds = p_slow where channel_id = p_channel;
  perform app.audit('messaging', 'channel.rules', null, p_channel, null, null,
                    jsonb_build_object('post', p_post, 'pin', p_pin, 'share', p_share, 'slow', p_slow));
  return jsonb_build_object('ok', true);
end $$;

-- Slow mode holds on every way of sending. Moderators are exempt.
create or replace function app.enforce_slow_mode()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_slow int;
begin
  select c.slow_seconds into v_slow from public.channels c where c.channel_id = new.channel_id;
  if v_slow > 0 and not app.can_moderate(new.author_member_id, new.channel_id)
     and exists (select 1 from public.messages m where m.channel_id = new.channel_id and m.author_member_id = new.author_member_id
                    and m.created_at > now() - make_interval(secs => v_slow)) then
    raise exception using errcode = 'P0001', message = 'SLOW_MODE';
  end if;
  return new;
end $$;
create trigger messages_slow_mode before insert on public.messages for each row execute function app.enforce_slow_mode();

-- ---------------------------------------------------------------- role and department mentions
-- Besides member IDs and 'all', a mention may be 'role:lead|co_lead|volunteer|intern' (that role in
-- this department, or in any department elsewhere) or 'dept:<department id>'.
create or replace function app.clean_mentions(p_me text, p_channel text, p_mentions text[])
returns text[] language plpgsql volatile security definer set search_path = '' as $$
declare v_dept text;
begin
  if coalesce(array_length(p_mentions, 1), 0) > 20 then return '{}'; end if;
  if 'all' = any (p_mentions) then
    perform app.rate_limit('message_all', 6, interval '1 hour');
    return coalesce((select array_agg(m.member_id order by m.member_id) from public.members m
                      where m.status = 'active' and m.member_id <> p_me and app.is_channel_member(m.member_id, p_channel)), '{}');
  end if;
  if exists (select 1 from unnest(p_mentions) x where x like 'role:%' or x like 'dept:%') then
    perform app.rate_limit('message_all', 6, interval '1 hour');
  end if;
  select c.department_id into v_dept from public.channels c where c.channel_id = p_channel;
  -- Mentions must be other people in this channel; anything else is dropped silently.
  return coalesce((
    select array_agg(distinct m.member_id) from public.members m
     where m.status = 'active' and m.member_id <> p_me and app.is_channel_member(m.member_id, p_channel)
       and (m.member_id = any (p_mentions)
            or exists (select 1 from public.member_departments md
                        where md.member_id = m.member_id
                          and (('role:' || md.department_role = any (p_mentions) and md.department_role <> 'oversight'
                                and (v_dept is null or md.department_id = v_dept))
                               or 'dept:' || md.department_id = any (p_mentions))))), '{}');
end $$;

-- ---------------------------------------------------------------- pictures: the channel's share rule
create or replace function api.send_images(p_channel text, p_images jsonb, p_caption text default '',
                                           p_mentions text[] default '{}', p_parent text default null, p_quote text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me text := app.require_member(); v_out jsonb; v_img record; v_size bigint; v_caption text;
begin
  perform app.require(app.member_can_share(v_me), 'IMAGE_NOT_ALLOWED');
  perform app.require(jsonb_typeof(p_images) = 'array', 'IMAGE_NOT_UPLOADED');
  perform app.require(jsonb_array_length(p_images) between 1 and 5, 'IMAGE_COUNT_INVALID');
  perform app.require((select count(distinct e ->> 'path') from jsonb_array_elements(p_images) e) = jsonb_array_length(p_images), 'IMAGE_NOT_UPLOADED');
  v_caption := coalesce(nullif(btrim(coalesce(p_caption, '')), ''), 'Photo');
  if p_quote is null then
    v_out := api.send_message(p_channel, v_caption, p_mentions, p_parent);
  else
    v_out := api.send_quote(p_channel, v_caption, p_quote, p_mentions, p_parent);
  end if;
  perform app.require(app.can_share_channel(v_me, p_channel), 'IMAGE_NOT_ALLOWED');
  for v_img in select e.value as v, e.ordinality as n from jsonb_array_elements(p_images) with ordinality e loop
    select coalesce((o.metadata ->> 'size')::bigint, 0) into v_size
      from storage.objects o where o.bucket_id = 'message-files' and o.name = v_img.v ->> 'path';
    perform app.require(found and split_part(v_img.v ->> 'path', '/', 1) = v_me
                        and not app.message_file_attached(v_img.v ->> 'path'), 'IMAGE_NOT_UPLOADED');
    perform app.require(v_size <= 409600, 'IMAGE_TOO_LARGE');
    perform app.require((v_img.v ->> 'width')::int between 1 and 4000 and (v_img.v ->> 'height')::int between 1 and 4000, 'IMAGE_NOT_UPLOADED');
    insert into public.message_files (message_id, position, path, size_bytes, width, height)
    values (v_out ->> 'messageId', v_img.n, v_img.v ->> 'path', v_size, (v_img.v ->> 'width')::int, (v_img.v ->> 'height')::int);
  end loop;
  return v_out;
end $$;

create or replace function api.send_image(p_channel text, p_path text, p_width int, p_height int,
                                          p_caption text default '', p_mentions text[] default '{}', p_parent text default null)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select api.send_images(p_channel, jsonb_build_array(jsonb_build_object('path', p_path, 'width', p_width, 'height', p_height)),
                         p_caption, p_mentions, p_parent)
$$;

-- ---------------------------------------------------------------- scheduled send
create table public.scheduled_messages (
  scheduled_id text primary key,
  member_id    text not null references public.members (member_id) on delete cascade,
  channel_id   text not null references public.channels (channel_id) on delete cascade,
  body         text not null check (char_length(body) between 1 and 4000),
  mentions     text[] not null default '{}',
  send_at      timestamptz not null,
  failed_reason text,
  created_at   timestamptz not null default now()
);
create index scheduled_messages_due on public.scheduled_messages (send_at) where failed_reason is null;
alter table public.scheduled_messages enable row level security;
revoke all on public.scheduled_messages from anon, authenticated;
grant select on public.scheduled_messages to authenticated;
create policy scheduled_messages_own on public.scheduled_messages for select to authenticated
  using (member_id = app.current_member_id());

create or replace function api.schedule_message(p_channel text, p_body text, p_at timestamptz, p_mentions text[] default '{}',
                                                p_scheduled text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_body text; v_id text := coalesce(p_scheduled, app.new_id('SCH-', 16));
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  perform app.require(app.can_post_channel(v_me, p_channel), 'CHANNEL_POST_NOT_ALLOWED');
  v_body := app.clean_text(p_body, 1, 4000, 'MESSAGE_REQUIRED');
  perform app.require(p_at is not null and p_at > now() and p_at <= now() + interval '30 days'
                      and coalesce(array_length(p_mentions, 1), 0) <= 20, 'SCHEDULE_TIME_INVALID');
  if p_scheduled is null then
    perform app.require((select count(*) from public.scheduled_messages s where s.member_id = v_me) < 20, 'SCHEDULE_LIMIT_REACHED');
    insert into public.scheduled_messages (scheduled_id, member_id, channel_id, body, mentions, send_at)
    values (v_id, v_me, p_channel, v_body, coalesce(p_mentions, '{}'), p_at);
  else
    update public.scheduled_messages set body = v_body, send_at = p_at, failed_reason = null
     where scheduled_id = p_scheduled and member_id = v_me and channel_id = p_channel;
    perform app.require(found, 'SCHEDULE_NOT_FOUND');
  end if;
  return jsonb_build_object('ok', true, 'scheduledId', v_id);
end $$;

create or replace function api.cancel_scheduled(p_scheduled text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  delete from public.scheduled_messages where scheduled_id = p_scheduled and member_id = v_me;
  perform app.require(found, 'SCHEDULE_NOT_FOUND');
  return jsonb_build_object('ok', true);
end $$;

-- Run by the scheduler. Each message is sent AS its author, through send_message, so membership
-- and every rule are checked again at send time.
create or replace function app.send_due_scheduled()
returns int language plpgsql volatile security definer set search_path = '' as $$
declare r record; v_uid uuid; n int := 0; v_reason text;
begin
  for r in select * from public.scheduled_messages s where s.send_at <= now() and s.failed_reason is null
            order by s.send_at limit 50 for update skip locked loop
    select m.auth_user_id into v_uid from public.members m where m.member_id = r.member_id and m.status = 'active';
    begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
      perform api.send_message(r.channel_id, r.body, r.mentions);
      delete from public.scheduled_messages where scheduled_id = r.scheduled_id;
      n := n + 1;
    exception when others then
      v_reason := sqlerrm;
      update public.scheduled_messages set failed_reason = left(v_reason, 200) where scheduled_id = r.scheduled_id;
      perform app.notify(r.member_id, 'messages', 'message.schedule_failed', 'A scheduled message was not sent',
                         'Open the conversation to send it again or remove it.', 'messages', r.channel_id, 'normal');
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  return n;
end $$;

-- pg_cron is free on Supabase and absent from a plain Postgres (the test database).
do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('kitab-send-scheduled', '* * * * *', 'select app.send_due_scheduled()');
  end if;
end $do$;

-- ---------------------------------------------------------------- polls and events
create table public.message_polls (
  message_id text primary key references public.messages (message_id) on delete cascade,
  options    text[] not null check (cardinality(options) between 2 and 10),
  multiple   boolean not null default false,
  closes_at  timestamptz
);
create table public.message_poll_votes (
  message_id text not null references public.message_polls (message_id) on delete cascade,
  member_id  text not null references public.members (member_id) on delete cascade,
  choice     int not null check (choice between 1 and 10),
  primary key (message_id, member_id, choice)
);
create table public.message_events (
  message_id text primary key references public.messages (message_id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 120),
  starts_at  timestamptz not null,
  ends_at    timestamptz not null check (ends_at > starts_at),
  place      text not null default '' check (char_length(place) <= 200)
);
create table public.message_event_rsvps (
  message_id text not null references public.message_events (message_id) on delete cascade,
  member_id  text not null references public.members (member_id) on delete cascade,
  status     text not null check (status in ('going', 'maybe', 'cant')),
  primary key (message_id, member_id)
);
-- Read only through message_json; no direct access.
alter table public.message_polls enable row level security;
alter table public.message_poll_votes enable row level security;
alter table public.message_events enable row level security;
alter table public.message_event_rsvps enable row level security;
revoke all on public.message_polls, public.message_poll_votes, public.message_events, public.message_event_rsvps from anon, authenticated;

create or replace function api.create_poll(p_channel text, p_question text, p_options text[], p_multiple boolean default false,
                                           p_closes_at timestamptz default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_options text[]; v_out jsonb;
begin
  perform app.require_member();
  select coalesce(array_agg(btrim(o) order by n), '{}') into v_options
    from unnest(p_options) with ordinality u(o, n) where btrim(coalesce(o, '')) <> '';
  perform app.require(cardinality(v_options) between 2 and 10
                      and not exists (select 1 from unnest(v_options) o where char_length(o) > 100)
                      and (select count(distinct lower(o)) from unnest(v_options) o) = cardinality(v_options), 'POLL_OPTIONS_INVALID');
  perform app.require(p_closes_at is null or p_closes_at > now(), 'POLL_OPTIONS_INVALID');
  v_out := api.send_message(p_channel, p_question);
  insert into public.message_polls (message_id, options, multiple, closes_at)
  values (v_out ->> 'messageId', v_options, coalesce(p_multiple, false), p_closes_at);
  return v_out;
end $$;

-- Replaces my choices; an empty list takes my vote back.
create or replace function api.vote_poll(p_message text, p_choices int[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_poll public.message_polls;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  select * into v_poll from public.message_polls p where p.message_id = p_message;
  perform app.require(v_msg.message_id is not null and v_msg.hidden_at is null and v_msg.removed_at is null
                      and v_poll.message_id is not null, 'MESSAGE_NOT_FOUND');
  perform app.require(app.channel_state(v_msg.channel_id) = 'open' and (v_poll.closes_at is null or v_poll.closes_at > now()), 'POLL_CLOSED');
  perform app.require(not exists (select 1 from unnest(p_choices) c where c is null or c < 1 or c > cardinality(v_poll.options))
                      and (v_poll.multiple or coalesce(cardinality(p_choices), 0) <= 1), 'POLL_OPTIONS_INVALID');
  delete from public.message_poll_votes where message_id = p_message and member_id = v_me;
  insert into public.message_poll_votes (message_id, member_id, choice)
  select distinct p_message, v_me, c from unnest(p_choices) c;
  update public.messages set touched_at = now() where message_id = p_message;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.create_chat_event(p_channel text, p_title text, p_starts_at timestamptz,
                                                 p_ends_at timestamptz default null, p_place text default '')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_title text; v_ends timestamptz; v_out jsonb;
begin
  perform app.require_member();
  v_title := app.clean_text(p_title, 1, 120, 'EVENT_DETAILS_INVALID');
  v_ends := coalesce(p_ends_at, p_starts_at + interval '1 hour');
  perform app.require(p_starts_at is not null and p_starts_at > now() - interval '1 hour' and p_starts_at < now() + interval '2 years'
                      and v_ends > p_starts_at and v_ends < p_starts_at + interval '14 days'
                      and char_length(coalesce(p_place, '')) <= 200, 'EVENT_DETAILS_INVALID');
  v_out := api.send_message(p_channel, v_title);
  insert into public.message_events (message_id, title, starts_at, ends_at, place)
  values (v_out ->> 'messageId', v_title, p_starts_at, v_ends, btrim(coalesce(p_place, '')));
  return v_out;
end $$;

create or replace function api.rsvp_chat_event(p_message text, p_status text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.hidden_at is null and v_msg.removed_at is null
                      and exists (select 1 from public.message_events e where e.message_id = p_message), 'MESSAGE_NOT_FOUND');
  perform app.require(p_status in ('going', 'maybe', 'cant'), 'EVENT_DETAILS_INVALID');
  insert into public.message_event_rsvps (message_id, member_id, status) values (p_message, v_me, p_status)
  on conflict (message_id, member_id) do update set status = excluded.status;
  update public.messages set touched_at = now() where message_id = p_message;
  return jsonb_build_object('ok', true);
end $$;

-- A question or event title cannot be edited once people may have answered it.
create or replace function app.lock_answered_message()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.body is distinct from old.body and new.hidden_at is null and new.removed_at is null
     and (exists (select 1 from public.message_polls p where p.message_id = new.message_id)
          or exists (select 1 from public.message_events e where e.message_id = new.message_id)) then
    raise exception using errcode = 'P0001', message = 'MESSAGE_EDIT_NOT_ALLOWED';
  end if;
  return new;
end $$;
create trigger messages_lock_answered before update of body on public.messages
  for each row execute function app.lock_answered_message();

-- The same three reads as before, now with polls, events and the share rule.
create or replace function app.message_json(p_me text, m public.messages)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'messageId', m.message_id, 'authorId', m.author_member_id, 'author', a.display_name,
    'badge', app.member_badge(m.author_member_id), 'mine', m.author_member_id = p_me,
    'text', case when m.hidden_at is null then m.body
                 when app.can_moderate(p_me, m.channel_id) then (select h.body from public.message_hidden h where h.message_id = m.message_id) end,
    'hidden', m.hidden_at is not null,
    'hiddenReason', case when m.hidden_at is not null and app.can_moderate(p_me, m.channel_id)
                         then (select h.reason from public.message_hidden h where h.message_id = m.message_id) end,
    'removed', m.removed_at is not null,
    'deleted', m.deleted_at is not null,
    'canDelete', m.author_member_id = p_me and m.hidden_at is null and m.removed_at is null,
    'forwarded', m.forwarded,
    'quote', (select jsonb_build_object('messageId', q.message_id, 'author', qa.display_name,
                                        'text', case when q.hidden_at is null then left(q.body, 140) end)
                from public.messages q join public.members qa on qa.member_id = q.author_member_id
               where q.message_id = m.quote_message_id),
    'mentionsMe', p_me = any (m.mentions), 'mentions', to_jsonb(m.mentions),
    'edited', m.edited_at is not null, 'at', m.created_at,
    'canEdit', m.author_member_id = p_me and m.sticker is null
               and not exists (select 1 from public.message_polls p where p.message_id = m.message_id)
               and not exists (select 1 from public.message_events e where e.message_id = m.message_id) and m.hidden_at is null and m.removed_at is null and m.created_at > now() - interval '24 hours'
               and app.channel_state(m.channel_id) = 'open',
    'pinned', exists (select 1 from public.message_pins p where p.message_id = m.message_id),
    'replies', (select count(*) from public.messages r where r.parent_message_id = m.message_id),
    'lastReplyAt', (select max(r.created_at) from public.messages r where r.parent_message_id = m.message_id),
    'title', m.announcement_title,
    'gotIt', case when m.announcement_title is not null
                  then exists (select 1 from public.announcement_reads r where r.message_id = m.message_id and r.member_id = p_me) end,
    'receipts', case when m.announcement_title is not null and m.author_member_id = p_me then app.announcement_counts(m) end,
    'image', (select jsonb_build_object('path', f.path, 'width', f.width, 'height', f.height)
                from public.message_files f
               where f.message_id = m.message_id and f.position = 1 and (m.hidden_at is null or app.can_moderate(p_me, m.channel_id))),
    'images', coalesce((select jsonb_agg(jsonb_build_object('path', f.path, 'width', f.width, 'height', f.height) order by f.position)
                          from public.message_files f
                         where f.message_id = m.message_id and (m.hidden_at is null or app.can_moderate(p_me, m.channel_id))), '[]'),
    'sticker', case when m.hidden_at is null then m.sticker end,
    'poll', (select jsonb_build_object(
               'multiple', p.multiple, 'closesAt', p.closes_at, 'closed', p.closes_at is not null and p.closes_at <= now(),
               'options', (select jsonb_agg(jsonb_build_object(
                             'choice', o.n, 'label', o.label,
                             'mine', exists (select 1 from public.message_poll_votes v where v.message_id = p.message_id and v.choice = o.n and v.member_id = p_me),
                             'voters', coalesce((select jsonb_agg(vm.display_name order by vm.display_name)
                                                   from public.message_poll_votes v join public.members vm on vm.member_id = v.member_id
                                                  where v.message_id = p.message_id and v.choice = o.n), '[]')) order by o.n)
                             from unnest(p.options) with ordinality o(label, n)))
               from public.message_polls p where p.message_id = m.message_id and m.hidden_at is null and m.removed_at is null),
    'event', (select jsonb_build_object(
                'title', e.title, 'startsAt', e.starts_at, 'endsAt', e.ends_at, 'place', e.place,
                'mine', (select r.status from public.message_event_rsvps r where r.message_id = e.message_id and r.member_id = p_me),
                'going', coalesce((select jsonb_agg(rm.display_name order by rm.display_name) from public.message_event_rsvps r
                                     join public.members rm on rm.member_id = r.member_id where r.message_id = e.message_id and r.status = 'going'), '[]'),
                'maybe', (select count(*) from public.message_event_rsvps r where r.message_id = e.message_id and r.status = 'maybe'),
                'cant', (select count(*) from public.message_event_rsvps r where r.message_id = e.message_id and r.status = 'cant'))
                from public.message_events e where e.message_id = m.message_id and m.hidden_at is null and m.removed_at is null),
    'preview', (select jsonb_build_object('url', p.url, 'title', p.title, 'description', p.description, 'hasImage', p.image is not null)
                  from public.link_previews p where p.message_id = m.message_id and m.hidden_at is null),
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n, 'mine', x.mine) order by x.first_at)
        from (select r.emoji, count(*) as n, bool_or(r.member_id = p_me) as mine, min(r.created_at) as first_at
                from public.message_reactions r where r.message_id = m.message_id group by r.emoji) x), '[]'))
  from public.members a where a.member_id = m.author_member_id
$$;

create or replace function api.channel_messages(p_channel text, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  return jsonb_build_object(
    'channelId', p_channel, 'label', app.channel_label(p_channel), 'state', app.channel_state(p_channel),
    'canPost', app.can_post_channel(v_me, p_channel), 'canPin', app.can_pin_channel(v_me, p_channel),
    'canAnnounce', app.can_announce(v_me, p_channel), 'canModerate', app.can_moderate(v_me, p_channel),
    'canShareImages', app.can_post_channel(v_me, p_channel) and app.can_share_channel(v_me, p_channel),
    'reason', app.channel_reason(p_channel),
    'notify', coalesce((select s.notify from public.channel_settings s where s.member_id = v_me and s.channel_id = p_channel),
                       app.channel_default_notify(p_channel)),
    'lastReadAt', (select s.last_read_at from public.channel_settings s where s.member_id = v_me and s.channel_id = p_channel),
    'pins', coalesce((
      select jsonb_agg(jsonb_build_object('messageId', mm.message_id, 'author', a.display_name, 'at', mm.created_at,
                                          'text', case when mm.hidden_at is null then left(mm.body, 140) end,
                                          'pinnedBy', b.display_name, 'pinnedAt', p.pinned_at) order by p.pinned_at desc)
        from public.message_pins p
        join public.messages mm on mm.message_id = p.message_id
        join public.members a on a.member_id = mm.author_member_id
        join public.members b on b.member_id = p.pinned_by_member_id
       where p.channel_id = p_channel), '[]'),
    'messages', coalesce((
      select jsonb_agg(j order by at) from (
        select mm.created_at as at, app.message_json(v_me, mm) as j
          from public.messages mm
         where mm.channel_id = p_channel and mm.parent_message_id is null
           and (p_before is null or mm.created_at < p_before)
         order by mm.created_at desc limit 50) t), '[]'));
end $$;

create or replace function api.calendar_feed(p_token text, p_portal text default null)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_member text; v_out text; v_stamp text := app.ics_utc(now()); v_today date := (now() at time zone 'Asia/Kolkata')::date;
        -- The portal's address, for the "Open in the portal" line (the Edge Function passes it).
        v_portal text := case when p_portal ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?$' then p_portal end;
begin
  if coalesce(p_token, '') !~ '^pkcal_[0-9a-f]{64}$' then
    raise exception using errcode = 'P0001', message = 'CALENDAR_FEED_NOT_FOUND';
  end if;
  update app.calendar_feeds f set last_used_at = now()
    from public.members m
   where f.token = p_token and m.member_id = f.member_id and m.status = 'active'
  returning f.member_id into v_member;
  if v_member is null then raise exception using errcode = 'P0001', message = 'CALENDAR_FEED_NOT_FOUND'; end if;

  with items as (
    -- Work due dates (all day), while the work is still the member's to do.
    select 'work-' || w.assignment_id as uid, 'Due: ' || w.title as summary, w.due_date as day, null::timestamptz as starts_at,
           null::timestamptz as ends_at, null::text as location, w.description as details, '/work' as path
      from public.work_assignments w
     where w.member_id = v_member and w.status in ('assigned', 'in_progress', 'changes_requested')
       and w.due_date is not null and w.due_date >= v_today - 30
    union all
    -- Requests the member owns (or sent and nobody has accepted yet): the day they are needed by.
    select 'request-' || r.request_id, 'Needed by: ' || r.title, r.needed_by, null, null, null, r.brief, '/requests'
      from public.department_requests r
     where (r.owner_member_id = v_member or (r.requested_by_member_id = v_member and r.owner_member_id is null))
       and r.status in ('sent', 'accepted', 'returned') and r.needed_by >= v_today - 30
    union all
    -- Content posts the member owns, on their planned day, until published or dropped.
    select 'post-' || p.post_id, 'Post: ' || p.title, p.planned_on, null, null, null, p.notes, '/calendar'
      from public.content_posts p
     where p.owner_member_id = v_member and p.status in ('planned', 'approved', 'scheduled') and p.planned_on >= v_today - 30
    union all
    -- Events the member is going to or runs, with their times and place.
    select 'event-' || d.drive_id, d.title, null, d.starts_at, d.ends_at, d.location, d.details, '/drives'
      from public.drives d
     where d.kind = 'event' and d.status = 'open' and d.ends_at >= now() - interval '30 days'
       and (d.poc_member_id = v_member
            or exists (select 1 from public.drive_rsvps x where x.drive_id = d.drive_id and x.member_id = v_member and x.status = 'going'))
    union all
    -- Events from conversations the member answered "Going" to.
    select 'chat-' || e.message_id, e.title, null, e.starts_at, e.ends_at, nullif(e.place, ''), null, '/messages?c=' || msg.channel_id || '&m=' || e.message_id
      from public.message_events e
      join public.messages msg on msg.message_id = e.message_id and msg.hidden_at is null and msg.removed_at is null
      join public.message_event_rsvps x on x.message_id = e.message_id and x.member_id = v_member and x.status = 'going'
     where app.is_channel_member(v_member, msg.channel_id) and e.ends_at >= now() - interval '30 days'
  )
  select string_agg(
           app.ics_line('BEGIN:VEVENT')
        || app.ics_line('UID:' || i.uid || '@portal.projectkitab')
        || app.ics_line('DTSTAMP:' || v_stamp)
        || case when i.day is not null
                then app.ics_line('DTSTART;VALUE=DATE:' || to_char(i.day, 'YYYYMMDD'))
                  || app.ics_line('DTEND;VALUE=DATE:' || to_char(i.day + 1, 'YYYYMMDD'))
                  || app.ics_line('TRANSP:TRANSPARENT')
                else app.ics_line('DTSTART:' || app.ics_utc(i.starts_at)) || app.ics_line('DTEND:' || app.ics_utc(i.ends_at)) end
        || app.ics_line('SUMMARY:' || app.ics_text(i.summary))
        || case when i.location is not null then app.ics_line('LOCATION:' || app.ics_text(i.location)) else '' end
        || app.ics_line('DESCRIPTION:' || app.ics_text(
             concat_ws(E'\n\n', nullif(left(btrim(coalesce(i.details, '')), 500), ''),
                       'Open in the portal: ' || v_portal || i.path)))
        || app.ics_line('END:VEVENT'), '' order by coalesce(i.starts_at, i.day::timestamptz), i.uid)
    into v_out
    from items i;

  return app.ics_line('BEGIN:VCALENDAR')
      || app.ics_line('VERSION:2.0')
      || app.ics_line('PRODID:-//Project Kitab//Portal calendar//EN')
      || app.ics_line('CALSCALE:GREGORIAN')
      || app.ics_line('METHOD:PUBLISH')
      || app.ics_line('X-WR-CALNAME:Project Kitab portal')
      || app.ics_line('X-WR-TIMEZONE:Asia/Kolkata')
      || app.ics_line('REFRESH-INTERVAL;VALUE=DURATION:PT6H')
      || app.ics_line('X-PUBLISHED-TTL:PT6H')
      || coalesce(v_out, '')
      || app.ics_line('END:VCALENDAR');
end $$;

revoke all on function app.rule_allows(text, text, text), app.can_share_channel(text, text), app.enforce_slow_mode(),
  app.send_due_scheduled(), app.lock_answered_message(), app.message_json(text, public.messages), app.clean_mentions(text, text, text[])
  from public, anon, authenticated;
revoke all on function api.set_channel_rules(text, text, text, text, int), api.schedule_message(text, text, timestamptz, text[], text), api.cancel_scheduled(text),
  api.create_poll(text, text, text[], boolean, timestamptz), api.vote_poll(text, int[]),
  api.create_chat_event(text, text, timestamptz, timestamptz, text), api.rsvp_chat_event(text, text) from public, anon;
grant execute on function api.set_channel_rules(text, text, text, text, int), api.schedule_message(text, text, timestamptz, text[], text), api.cancel_scheduled(text),
  api.create_poll(text, text, text[], boolean, timestamptz), api.vote_poll(text, int[]),
  api.create_chat_event(text, text, timestamptz, timestamptz, text), api.rsvp_chat_event(text, text) to authenticated;
