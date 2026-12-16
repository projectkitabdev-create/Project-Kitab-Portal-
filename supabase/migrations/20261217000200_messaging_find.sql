-- =============================================================================
-- Messaging update, phase 2: search, saved messages, mentions and replies, the gallery,
-- and opening a conversation at a message or a date. Spec: docs/MESSAGING-2.md.
-- Everything here reads only conversations the member is in; hidden, deleted and removed
-- messages never appear.
-- =============================================================================

create table public.message_saved (
  member_id  text not null references public.members (member_id) on delete cascade,
  message_id text not null references public.messages (message_id) on delete cascade,
  saved_at   timestamptz not null default now(),
  primary key (member_id, message_id)
);
alter table public.message_saved enable row level security;
revoke all on public.message_saved from anon, authenticated;
grant select on public.message_saved to authenticated;
create policy message_saved_own on public.message_saved for select to authenticated
  using (member_id = app.current_member_id());

create or replace function app.my_open_channels(p_member text)
returns setof text language sql stable security definer set search_path = '' as $$
  select c.channel_id from public.channels c
   where app.is_channel_member(p_member, c.channel_id) and app.channel_state(c.channel_id) <> 'not_yet'
$$;

-- One result row in the lists below.
create or replace function app.message_hit(m public.messages)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'messageId', m.message_id, 'parentId', m.parent_message_id, 'channelId', m.channel_id,
    'channel', app.channel_label(m.channel_id), 'author', a.display_name, 'at', m.created_at,
    'text', left(coalesce(m.announcement_title || E'\n', '') || m.body, 240))
  from public.members a where a.member_id = m.author_member_id
$$;

create or replace function api.search_messages(p_query text, p_channel text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_like text;
begin
  perform app.require(char_length(btrim(coalesce(p_query, ''))) between 2 and 100, 'SEARCH_TOO_SHORT');
  v_like := '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return coalesce((
    select jsonb_agg(app.message_hit(m) order by m.created_at desc)
      from (select mm.* from public.messages mm
             where mm.channel_id in (select app.my_open_channels(v_me))
               and (p_channel is null or mm.channel_id = p_channel)
               and mm.hidden_at is null and mm.removed_at is null
               and (mm.body ilike v_like or mm.announcement_title ilike v_like)
             order by mm.created_at desc limit 50) m), '[]');
end $$;

create or replace function api.toggle_saved(p_message text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_on boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null, 'MESSAGE_NOT_FOUND');
  delete from public.message_saved where member_id = v_me and message_id = p_message;
  v_on := not found;
  if v_on then
    insert into public.message_saved (member_id, message_id) values (v_me, p_message);
  end if;
  return jsonb_build_object('ok', true, 'saved', v_on);
end $$;

create or replace function api.saved_messages()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  return coalesce((
    select jsonb_agg(app.message_hit(m) order by s.saved_at desc)
      from public.message_saved s join public.messages m on m.message_id = s.message_id
     where s.member_id = v_me and m.hidden_at is null and m.removed_at is null
       and m.channel_id in (select app.my_open_channels(v_me))), '[]');
end $$;

-- Messages that mention me, reply in a thread I started, or quote me.
create or replace function api.my_mentions()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  return coalesce((
    select jsonb_agg(app.message_hit(m) order by m.created_at desc)
      from (select mm.* from public.messages mm
             where mm.channel_id in (select app.my_open_channels(v_me))
               and mm.author_member_id <> v_me and mm.hidden_at is null and mm.removed_at is null
               and (v_me = any (mm.mentions)
                    or exists (select 1 from public.messages p
                                where p.message_id in (mm.parent_message_id, mm.quote_message_id) and p.author_member_id = v_me))
             order by mm.created_at desc limit 50) m), '[]');
end $$;

-- Pictures and links shared in one conversation, newest first.
create or replace function api.channel_media(p_channel text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  return jsonb_build_object(
    'pictures', coalesce((
      select jsonb_agg(x.j order by x.at desc) from (
        select m.created_at as at, app.message_hit(m) || jsonb_build_object('path', f.path, 'width', f.width, 'height', f.height) as j
          from public.messages m join public.message_files f on f.message_id = m.message_id
         where m.channel_id = p_channel and m.hidden_at is null and m.removed_at is null
         order by m.created_at desc limit 60) x), '[]'),
    'links', coalesce((
      select jsonb_agg(x.j order by x.at desc) from (
        select m.created_at as at,
               app.message_hit(m) || jsonb_build_object('url', substring(m.body from 'https?://[^\s<>"]+')) as j
          from public.messages m
         where m.channel_id = p_channel and m.hidden_at is null and m.removed_at is null and m.body ~ 'https?://[^\s<>"]+'
         order by m.created_at desc limit 60) x), '[]'));
end $$;

-- Where to open a conversation so that a message (or the first one of a day, India time) is on
-- screen: the value to pass to channel_messages as p_before. Null when it is in the latest page.
create or replace function api.message_anchor(p_channel text, p_message text default null, p_date date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_before timestamptz;
begin
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  if p_message is not null then
    select * into v_msg from public.messages m where m.message_id = p_message and m.channel_id = p_channel;
    if v_msg.parent_message_id is not null then
      select * into v_msg from public.messages m where m.message_id = v_msg.parent_message_id;
    end if;
  elsif p_date is not null then
    select * into v_msg from public.messages m
     where m.channel_id = p_channel and m.parent_message_id is null
       and m.created_at >= p_date::timestamp at time zone 'Asia/Kolkata'
     order by m.created_at limit 1;
  end if;
  perform app.require(v_msg.message_id is not null, 'MESSAGE_NOT_FOUND');
  -- The 30th top-level message after it ends the page, so it sits with context on both sides.
  select m.created_at into v_before from public.messages m
   where m.channel_id = p_channel and m.parent_message_id is null and m.created_at > v_msg.created_at
   order by m.created_at offset 29 limit 1;
  return jsonb_build_object('messageId', v_msg.message_id, 'before', v_before);
end $$;

revoke all on function app.my_open_channels(text), app.message_hit(public.messages) from public, anon, authenticated;
revoke all on function api.search_messages(text, text), api.toggle_saved(text), api.saved_messages(), api.my_mentions(),
  api.channel_media(text), api.message_anchor(text, text, date) from public, anon;
grant execute on function api.search_messages(text, text), api.toggle_saved(text), api.saved_messages(), api.my_mentions(),
  api.channel_media(text), api.message_anchor(text, text, date) to authenticated;
