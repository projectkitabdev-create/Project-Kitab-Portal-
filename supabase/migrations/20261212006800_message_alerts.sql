-- =============================================================================
-- Migration 6800: message pop-ups. Spec: docs/MESSAGING.md, "Message alerts".
--
--  - Pushes for messages already exist (migrations 6000 and 6100): a mention, a thread reply
--    and every message in an "Every message" channel (Announcements and drive days by default)
--    each raise a notification, and the push trigger (migration 4001) sends it. Busy channels
--    raise one unread notification at a time, so a burst is one push. Nothing changes there.
--  - New here: api.message_alert(message). When a message arrives over Realtime, the open
--    portal asks whether it should pop up for this member, and gets the sender, the first line
--    and where to open it. The rules are the same as the notifications': never your own message,
--    never a hidden one, nothing from a channel set to Nothing; mentions and replies to your
--    threads always; anything else only in "Every message" channels.
--  - It is a read: it answers only about messages the member can already see, and changes nothing.
-- =============================================================================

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
  if v_notify = 'none' then
    return null;
  end if;

  if v_me = any (v_msg.mentions) then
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
  v_line := regexp_replace(btrim(v_msg.body), '\s+', ' ', 'g');   -- bodies are one line (app.clean_text)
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

revoke all on function api.message_alert(text) from public, anon;
grant execute on function api.message_alert(text) to authenticated;
