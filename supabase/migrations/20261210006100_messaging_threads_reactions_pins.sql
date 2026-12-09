-- =============================================================================
-- Messaging, phase 2: threads, reactions, pins, edits, mark unread and the unread count.
-- Spec: docs/MESSAGING.md (signed off 9 Dec 2026), section 7, phase 2.
--
--  - Threads are one level deep: a reply's parent is a top-level message in the same channel.
--    Replies notify the thread's author and earlier repliers (unless they chose Nothing).
--  - Reactions come from a fixed set of six, so nobody posts arbitrary text through them.
--  - Pins: Tier 3 and appointed members who can post in the channel; at most 10 per channel.
--  - Edits: the author, within 24 hours, on a visible message in an open channel. The earlier
--    text goes to message_edits, which only HR can read.
--  - messages.touched_at changes whenever a message's reactions, pins, replies or text change,
--    so Realtime sends an UPDATE through the messages table, where RLS already applies.
--    Reactions and pins are not published themselves: Realtime does not filter DELETE events
--    by RLS.
-- =============================================================================

alter table public.messages add column touched_at timestamptz;

create table public.message_edits (
  edit_id     bigint generated always as identity primary key,
  message_id  text not null references public.messages (message_id) on delete cascade,
  body        text not null,
  replaced_at timestamptz not null default now()
);
create index message_edits_message_idx on public.message_edits (message_id);

create table public.message_reactions (
  message_id text not null references public.messages (message_id) on delete cascade,
  member_id  text not null references public.members (member_id) on delete cascade,
  emoji      text not null check (emoji in ('👍', '❤️', '😂', '🎉', '🙏', '👀')),
  created_at timestamptz not null default now(),
  primary key (message_id, member_id, emoji)
);

create table public.message_pins (
  message_id         text primary key references public.messages (message_id) on delete cascade,
  channel_id         text not null references public.channels (channel_id) on delete cascade,
  pinned_by_member_id text not null references public.members (member_id),
  pinned_at          timestamptz not null default now()
);
create index message_pins_channel_idx on public.message_pins (channel_id, pinned_at desc);

alter table public.message_edits enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_pins enable row level security;
revoke all on public.message_edits, public.message_reactions, public.message_pins from anon, authenticated;
grant select on public.message_edits, public.message_reactions, public.message_pins to authenticated;

create policy message_edits_hr on public.message_edits for select to authenticated
  using (app.member_holds_role(app.current_member_id(), array['hr_admin']));
create policy message_reactions_read on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.message_id = message_reactions.message_id and app.can_read_channel(m.channel_id)));
create policy message_pins_read on public.message_pins for select to authenticated
  using (app.can_read_channel(channel_id));

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- Tier 3 and appointed members may pin in channels where they can post.
create or replace function app.can_pin_channel(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_post_channel(p_member, p_channel)
     and exists (select 1 from public.members m where m.member_id = p_member
                    and (m.tier = 'tier_3' or m.member_type = 'appointed_role'))
$$;

-- A message the member can see, or null.
create or replace function app.visible_message(p_member text, p_message text)
returns public.messages language sql stable security definer set search_path = '' as $$
  select m.* from public.messages m
   where m.message_id = p_message and app.is_channel_member(p_member, m.channel_id)
     and app.channel_state(m.channel_id) <> 'not_yet'
$$;

create or replace function app.message_json(p_me text, m public.messages)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'messageId', m.message_id, 'authorId', m.author_member_id, 'author', a.display_name,
    'badge', app.member_badge(m.author_member_id), 'mine', m.author_member_id = p_me,
    'text', case when m.hidden_at is null then m.body end, 'hidden', m.hidden_at is not null,
    'mentionsMe', p_me = any (m.mentions), 'mentions', to_jsonb(m.mentions),
    'edited', m.edited_at is not null, 'at', m.created_at,
    'canEdit', m.author_member_id = p_me and m.hidden_at is null and m.created_at > now() - interval '24 hours'
               and app.channel_state(m.channel_id) = 'open',
    'pinned', exists (select 1 from public.message_pins p where p.message_id = m.message_id),
    'replies', (select count(*) from public.messages r where r.parent_message_id = m.message_id),
    'lastReplyAt', (select max(r.created_at) from public.messages r where r.parent_message_id = m.message_id),
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n, 'mine', x.mine) order by x.first_at)
        from (select r.emoji, count(*) as n, bool_or(r.member_id = p_me) as mine, min(r.created_at) as first_at
                from public.message_reactions r where r.message_id = m.message_id group by r.emoji) x), '[]'))
  from public.members a where a.member_id = m.author_member_id
$$;

-- Notify mentioned members unless they chose Nothing for the channel. Text never goes in.
create or replace function app.notify_mentions(p_channel text, p_members text[], p_title text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_member text;
begin
  foreach v_member in array coalesce(p_members, '{}') loop
    if coalesce((select s.notify from public.channel_settings s where s.member_id = v_member and s.channel_id = p_channel),
                app.channel_default_notify(p_channel)) <> 'none' then
      perform app.notify(v_member, 'messages', 'message.mention', left(p_title, 120),
                         'Open the conversation to read it.', 'messages', p_channel, 'normal');
    end if;
  end loop;
end $$;

-- Mentions must be other people in this channel; anything else is dropped silently.
create or replace function app.clean_mentions(p_me text, p_channel text, p_mentions text[])
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}')
    from unnest(coalesce(p_mentions, '{}')) x
   where x <> p_me and coalesce(array_length(p_mentions, 1), 0) <= 20 and app.is_channel_member(x, p_channel)
$$;

-- -----------------------------------------------------------------------------
-- Reads
-- -----------------------------------------------------------------------------

-- One channel's top-level messages, oldest first, 50 at a time, now with thread, reaction and
-- pin details, the pinned list and what this member may do.
create or replace function api.channel_messages(p_channel text, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  return jsonb_build_object(
    'channelId', p_channel, 'label', app.channel_label(p_channel), 'state', app.channel_state(p_channel),
    'canPost', app.can_post_channel(v_me, p_channel), 'canPin', app.can_pin_channel(v_me, p_channel),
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

-- A thread: the top-level message and all its replies, oldest first.
create or replace function api.thread_messages(p_message text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_parent public.messages;
begin
  v_parent := app.visible_message(v_me, p_message);
  perform app.require(v_parent.message_id is not null and v_parent.parent_message_id is null, 'MESSAGE_NOT_FOUND');
  return jsonb_build_object(
    'channelId', v_parent.channel_id, 'label', app.channel_label(v_parent.channel_id),
    'canPost', app.can_post_channel(v_me, v_parent.channel_id) and v_parent.hidden_at is null,
    'parent', app.message_json(v_me, v_parent),
    'replies', coalesce((select jsonb_agg(app.message_json(v_me, r) order by r.created_at)
                           from public.messages r where r.parent_message_id = p_message), '[]'));
end $$;

-- Unread messages across the member's channels, for the Messages link. Channels set to Nothing
-- count only mentions.
create or replace function api.messages_unread()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_unread int; v_mentions int;
begin
  select coalesce(sum(case when coalesce(s.notify, app.channel_default_notify(c.channel_id)) = 'none' then 0
                           else (select count(*) from public.messages mm
                                  where mm.channel_id = c.channel_id and mm.author_member_id <> v_me and mm.parent_message_id is null
                                    and mm.created_at > coalesce(s.last_read_at, '-infinity')) end), 0),
         coalesce(sum((select count(*) from public.messages mm
                        where mm.channel_id = c.channel_id and v_me = any (mm.mentions)
                          and mm.created_at > coalesce(s.last_read_at, '-infinity'))), 0)
    into v_unread, v_mentions
    from public.channels c
    left join public.channel_settings s on s.member_id = v_me and s.channel_id = c.channel_id
   where app.is_channel_member(v_me, c.channel_id) and app.channel_state(c.channel_id) <> 'not_yet';
  return jsonb_build_object('unread', v_unread, 'mentions', v_mentions);
end $$;

-- -----------------------------------------------------------------------------
-- Writes
-- -----------------------------------------------------------------------------

-- send_message gains p_parent for thread replies. The old three-argument form is replaced; the
-- same named arguments still resolve, so the deployed site keeps working during the switch.
drop function api.send_message(text, text, text[]);
create or replace function api.send_message(p_channel text, p_body text, p_mentions text[] default '{}', p_parent text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me text := app.require_member(); v_body text; v_id text := app.new_id('MSG-', 16);
  v_mentions text[]; v_label text; v_member text; v_parent public.messages;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.rate_limit('message_send', 60, interval '10 minutes');
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  perform app.require(app.channel_state(p_channel) = 'open', 'CHANNEL_READ_ONLY');
  perform app.require(app.can_post_channel(v_me, p_channel), 'CHANNEL_POST_NOT_ALLOWED');
  if p_parent is not null then
    select * into v_parent from public.messages m where m.message_id = p_parent;
    perform app.require(v_parent.message_id is not null and v_parent.channel_id = p_channel
                        and v_parent.parent_message_id is null and v_parent.hidden_at is null, 'THREAD_PARENT_NOT_FOUND');
  end if;
  v_body := app.clean_text(p_body, 1, 4000, 'MESSAGE_REQUIRED');
  v_mentions := app.clean_mentions(v_me, p_channel, p_mentions);
  insert into public.messages (message_id, channel_id, author_member_id, body, mentions, parent_message_id)
  values (v_id, p_channel, v_me, v_body, v_mentions, p_parent);
  v_label := app.channel_label(p_channel);

  if p_parent is not null then
    update public.messages set touched_at = now() where message_id = p_parent;
    perform app.notify_mentions(p_channel, v_mentions, 'You were mentioned in a thread in ' || v_label);
    -- Replies reach the thread's author and earlier repliers, one unread notice per thread.
    for v_member in
      select distinct x from (
        select v_parent.author_member_id as x
        union select r.author_member_id from public.messages r where r.parent_message_id = p_parent) t
       where x <> v_me and not (x = any (v_mentions))
         and app.is_channel_member(x, p_channel)
         and coalesce((select s.notify from public.channel_settings s where s.member_id = x and s.channel_id = p_channel),
                      app.channel_default_notify(p_channel)) <> 'none'
         and not exists (select 1 from public.notifications n
                          where n.recipient_member_id = x and n.module = 'messages' and n.event_type = 'message.reply'
                            and n.related_record_id = p_channel and not n.is_read)
    loop
      perform app.notify(v_member, 'messages', 'message.reply', left('New reply in a thread in ' || v_label, 120),
                         'Open the conversation to read it.', 'messages', p_channel, 'normal');
    end loop;
    return jsonb_build_object('ok', true, 'messageId', v_id);
  end if;

  insert into public.channel_settings (member_id, channel_id, last_read_at) values (v_me, p_channel, now())
  on conflict (member_id, channel_id) do update set last_read_at = now();
  perform app.notify_mentions(p_channel, v_mentions, 'You were mentioned in ' || v_label);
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

-- Authors edit their own visible messages for 24 hours. The earlier text is kept for HR; people
-- newly mentioned by the edit are notified.
create or replace function api.edit_message(p_message text, p_body text, p_mentions text[] default '{}')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_body text; v_mentions text[];
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null, 'MESSAGE_NOT_FOUND');
  perform app.require(v_msg.author_member_id = v_me and v_msg.hidden_at is null, 'MESSAGE_EDIT_NOT_ALLOWED');
  perform app.require(v_msg.created_at > now() - interval '24 hours', 'MESSAGE_EDIT_WINDOW_PASSED');
  perform app.require(app.channel_state(v_msg.channel_id) = 'open', 'CHANNEL_READ_ONLY');
  v_body := app.clean_text(p_body, 1, 4000, 'MESSAGE_REQUIRED');
  if v_body = v_msg.body then return jsonb_build_object('ok', true, 'changed', false); end if;
  v_mentions := app.clean_mentions(v_me, v_msg.channel_id, p_mentions);
  insert into public.message_edits (message_id, body) values (v_msg.message_id, v_msg.body);
  update public.messages set body = v_body, mentions = v_mentions, edited_at = now(), touched_at = now()
   where message_id = v_msg.message_id;
  perform app.notify_mentions(v_msg.channel_id,
                              array(select x from unnest(v_mentions) x where not (x = any (v_msg.mentions))),
                              'You were mentioned in ' || app.channel_label(v_msg.channel_id));
  return jsonb_build_object('ok', true, 'changed', true);
end $$;

-- Add or remove one of the six reactions.
create or replace function api.toggle_reaction(p_message text, p_emoji text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_on boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.rate_limit('message_react', 120, interval '10 minutes');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.hidden_at is null, 'MESSAGE_NOT_FOUND');
  perform app.require(app.channel_state(v_msg.channel_id) = 'open', 'CHANNEL_READ_ONLY');
  perform app.require(p_emoji in ('👍', '❤️', '😂', '🎉', '🙏', '👀'), 'REACTION_INVALID');
  delete from public.message_reactions where message_id = p_message and member_id = v_me and emoji = p_emoji;
  v_on := not found;
  if v_on then
    insert into public.message_reactions (message_id, member_id, emoji) values (p_message, v_me, p_emoji);
  end if;
  update public.messages set touched_at = now() where message_id = p_message;
  return jsonb_build_object('ok', true, 'on', v_on);
end $$;

create or replace function api.pin_message(p_message text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.hidden_at is null and v_msg.parent_message_id is null, 'MESSAGE_NOT_FOUND');
  perform app.require(app.can_pin_channel(v_me, v_msg.channel_id), 'PIN_NOT_ALLOWED');
  if exists (select 1 from public.message_pins p where p.message_id = p_message) then
    return jsonb_build_object('ok', true);
  end if;
  perform app.require((select count(*) from public.message_pins p where p.channel_id = v_msg.channel_id) < 10, 'PIN_LIMIT_REACHED');
  insert into public.message_pins (message_id, channel_id, pinned_by_member_id) values (p_message, v_msg.channel_id, v_me);
  update public.messages set touched_at = now() where message_id = p_message;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.unpin_message(p_message text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null, 'MESSAGE_NOT_FOUND');
  perform app.require(app.can_pin_channel(v_me, v_msg.channel_id), 'PIN_NOT_ALLOWED');
  delete from public.message_pins where message_id = p_message;
  update public.messages set touched_at = now() where message_id = p_message;
  return jsonb_build_object('ok', true);
end $$;

-- "Mark unread": the channel counts as unread from this message on.
create or replace function api.mark_channel_unread(p_message text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.parent_message_id is null, 'MESSAGE_NOT_FOUND');
  insert into public.channel_settings (member_id, channel_id, last_read_at)
  values (v_me, v_msg.channel_id, v_msg.created_at - interval '1 microsecond')
  on conflict (member_id, channel_id) do update set last_read_at = excluded.last_read_at;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function app.can_pin_channel(text, text), app.visible_message(text, text), app.message_json(text, public.messages),
  app.notify_mentions(text, text[], text), app.clean_mentions(text, text, text[]) from public, anon, authenticated;
revoke all on function api.channel_messages(text, timestamptz), api.thread_messages(text), api.messages_unread(),
  api.send_message(text, text, text[], text), api.edit_message(text, text, text[]), api.toggle_reaction(text, text),
  api.pin_message(text), api.unpin_message(text), api.mark_channel_unread(text) from public, anon;
grant execute on function api.channel_messages(text, timestamptz), api.thread_messages(text), api.messages_unread(),
  api.send_message(text, text, text[], text), api.edit_message(text, text, text[]), api.toggle_reaction(text, text),
  api.pin_message(text), api.unpin_message(text), api.mark_channel_unread(text) to authenticated;
