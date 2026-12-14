-- =============================================================================
-- Messaging, phase 3: announcements, "Got it" and the read list. Spec: docs/MESSAGING.md section 4.
--  - An announcement is a top-level message with a title, in Announcements (HR and the board)
--    or in a department, division or campaign conversation (that unit's leads).
--  - It reaches every recipient's Inbox and devices, whatever their notify setting.
--  - Only the sender sees who has and has not tapped "Got it".
-- =============================================================================

create or replace function api.post_announcement(p_channel text, p_title text, p_body text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me text := app.require_member(); v_title text; v_body text; v_id text := app.new_id('MSG-', 16); v_member text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  perform app.require(app.channel_state(p_channel) = 'open', 'CHANNEL_READ_ONLY');
  perform app.require(app.can_announce(v_me, p_channel), 'ANNOUNCE_NOT_ALLOWED');
  v_title := app.clean_text(p_title, 3, 120, 'ANNOUNCEMENT_TITLE_REQUIRED');
  v_body := app.clean_text(p_body, 1, 4000, 'MESSAGE_REQUIRED');
  perform app.rate_limit('announcement_post', 10, interval '1 day');
  insert into public.messages (message_id, channel_id, author_member_id, body, announcement_title)
  values (v_id, p_channel, v_me, v_body, v_title);
  insert into public.channel_settings (member_id, channel_id, last_read_at) values (v_me, p_channel, now())
  on conflict (member_id, channel_id) do update set last_read_at = now();
  for v_member in
    select m.member_id from public.members m
     where m.status = 'active' and m.member_id <> v_me and app.is_channel_member(m.member_id, p_channel)
  loop
    perform app.notify(v_member, 'messages', 'message.announcement', left('Announcement: ' || v_title, 120),
                       'Open it and tap "Got it" once you have read it.', 'messages', p_channel, 'normal');
  end loop;
  return jsonb_build_object('ok', true, 'messageId', v_id);
end $$;

create or replace function api.got_it(p_message text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.announcement_title is not null and v_msg.hidden_at is null, 'MESSAGE_NOT_FOUND');
  perform app.require(v_msg.author_member_id <> v_me, 'ANNOUNCEMENT_OWN');
  insert into public.announcement_reads (message_id, member_id) values (p_message, v_me) on conflict do nothing;
  -- The sender's count is on the message; touching it updates their open page.
  update public.messages set touched_at = now() where message_id = p_message;
  return jsonb_build_object('ok', true);
end $$;

-- For the sender only: who has tapped "Got it" and who has not.
create or replace function api.announcement_receipts(p_message text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages;
begin
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.announcement_title is not null, 'MESSAGE_NOT_FOUND');
  perform app.require(v_msg.author_member_id = v_me, 'RECEIPTS_NOT_ALLOWED');
  return app.announcement_counts(v_msg) || jsonb_build_object('people', coalesce((
    select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name, 'readAt', r.read_at)
                     order by (r.read_at is not null), m.display_name)
      from public.members m
      left join public.announcement_reads r on r.message_id = p_message and r.member_id = m.member_id
     where m.status = 'active' and m.member_id <> v_me and app.is_channel_member(m.member_id, v_msg.channel_id)), '[]'));
end $$;

-- Announcements from the last 30 days that still wait for this member's "Got it".
create or replace function api.pending_announcements()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  return coalesce((
    select jsonb_agg(j order by at desc) from (
      select mm.created_at as at,
             jsonb_build_object('messageId', mm.message_id, 'channelId', mm.channel_id, 'channel', app.channel_label(mm.channel_id),
                                'title', mm.announcement_title, 'text', left(mm.body, 200), 'author', a.display_name, 'at', mm.created_at) as j
        from public.messages mm join public.members a on a.member_id = mm.author_member_id
       where mm.announcement_title is not null and mm.hidden_at is null and mm.removed_at is null
         and mm.author_member_id <> v_me and mm.created_at > now() - interval '30 days'
         and app.is_channel_member(v_me, mm.channel_id) and app.channel_state(mm.channel_id) <> 'not_yet'
         and not exists (select 1 from public.announcement_reads r where r.message_id = mm.message_id and r.member_id = v_me)
       order by mm.created_at desc limit 5) t), '[]');
end $$;

-- The pop-up (migration 6800): an announcement pops up for everyone it is for.
create or replace function api.message_alert(p_message text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := app.require_member(); v_msg public.messages; v_notify text; v_kind text; v_label text; v_line text;
begin
  select * into v_msg from app.visible_message(v_me, p_message);
  if v_msg.message_id is null or v_msg.author_member_id = v_me or v_msg.hidden_at is not null
     or v_msg.created_at < now() - interval '10 minutes' then
    return null;
  end if;
  v_notify := coalesce((select s.notify from public.channel_settings s where s.member_id = v_me and s.channel_id = v_msg.channel_id),
                       app.channel_default_notify(v_msg.channel_id));
  if v_msg.announcement_title is not null then
    v_kind := 'announcement';
  elsif v_notify = 'none' then
    return null;
  elsif v_me = any (v_msg.mentions) then
    v_kind := 'mention';
  elsif v_msg.parent_message_id is not null then
    if exists (select 1 from public.messages p where p.message_id = v_msg.parent_message_id and p.author_member_id = v_me)
       or exists (select 1 from public.messages r where r.parent_message_id = v_msg.parent_message_id
                     and r.author_member_id = v_me and r.created_at < v_msg.created_at) then
      v_kind := 'reply';
    end if;
  elsif v_notify = 'all' then
    v_kind := case when v_msg.channel_id = 'announce' then 'announcement' else 'message' end;
  end if;
  if v_kind is null then
    return null;
  end if;

  v_label := app.channel_label(v_msg.channel_id);
  v_line := regexp_replace(btrim(coalesce(v_msg.announcement_title || ': ', '') || v_msg.body), '\s+', ' ', 'g');
  return jsonb_build_object(
    'messageId', v_msg.message_id,
    'channelId', v_msg.channel_id,
    'threadId', v_msg.parent_message_id,
    'kind', v_kind,
    'title', case v_kind when 'announcement' then 'New announcement'
                         when 'mention' then 'You were mentioned in ' || v_label
                         when 'reply' then 'New reply in ' || v_label
                         else 'New message in ' || v_label end,
    'sender', (select a.display_name from public.members a where a.member_id = v_msg.author_member_id),
    'firstLine', case when char_length(v_line) > 140 then left(v_line, 139) || '…' else v_line end);
end $$;

revoke all on function api.post_announcement(text, text, text), api.got_it(text), api.announcement_receipts(text),
  api.pending_announcements(), api.message_alert(text) from public, anon;
grant execute on function api.post_announcement(text, text, text), api.got_it(text), api.announcement_receipts(text),
  api.pending_announcements(), api.message_alert(text) to authenticated;
