-- =============================================================================
-- Messaging update, phase 1. Spec: docs/MESSAGING-2.md (owner, 16 Dec 2026).
--  - Quote reply: a message may quote another in the same conversation; its author is notified
--    like a mention.
--  - Forward: a copy into a conversation the member can post in, marked forwarded.
--  - Delete for everyone: the author, at any time. As with hiding, the text MOVES to
--    message_hidden, so moderators and HR can still read it and members cannot.
--  - Reactions: any emoji, still no free text.
--  - Pinned conversations are personal; a description and an icon are set by moderators.
-- =============================================================================

alter table public.messages
  add column quote_message_id text references public.messages (message_id) on delete set null,
  add column forwarded boolean not null default false,
  add column deleted_at timestamptz;
create index messages_quote_idx on public.messages (quote_message_id) where quote_message_id is not null;

alter table public.channel_settings add column pinned_at timestamptz;
alter table public.channels
  add column description text check (char_length(description) <= 300),
  add column icon text;

-- One emoji, possibly built from several code points (skin tone, flags, joined people). No letters.
create or replace function app.is_emoji(p text)
returns boolean language sql immutable security definer set search_path = '' as $$
  select coalesce(char_length(p) between 1 and 12
     and p ~ '^[\u00a9\u00ae\u203c-\u2bff\u3030\u303d\u3297\u3299\u200d\ufe0f\U0001F000-\U0001FAFF\U000E0020-\U000E007F]+$', false)
$$;

alter table public.message_reactions drop constraint message_reactions_emoji_check;
alter table public.message_reactions add constraint message_reactions_emoji_check check (app.is_emoji(emoji));

create or replace function api.toggle_reaction(p_message text, p_emoji text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_on boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.rate_limit('message_react', 120, interval '10 minutes');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.hidden_at is null, 'MESSAGE_NOT_FOUND');
  perform app.require(app.channel_state(v_msg.channel_id) = 'open', 'CHANNEL_READ_ONLY');
  perform app.require(app.is_emoji(p_emoji), 'REACTION_INVALID');
  delete from public.message_reactions where message_id = p_message and member_id = v_me and emoji = p_emoji;
  v_on := not found;
  if v_on then
    -- At most 20 different emoji on one message.
    perform app.require(
      exists (select 1 from public.message_reactions r where r.message_id = p_message and r.emoji = p_emoji)
      or (select count(distinct r.emoji) from public.message_reactions r where r.message_id = p_message) < 20,
      'REACTION_LIMIT_REACHED');
    insert into public.message_reactions (message_id, member_id, emoji) values (p_message, v_me, p_emoji);
  end if;
  update public.messages set touched_at = now() where message_id = p_message;
  return jsonb_build_object('ok', true, 'on', v_on);
end $$;

-- send_message does every check and notification; the quote is added to its result.
create or replace function api.send_quote(p_channel text, p_body text, p_quote text,
                                          p_mentions text[] default '{}', p_parent text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_q public.messages; v_out jsonb; v_mentions text[];
begin
  v_q := app.visible_message(v_me, p_quote);
  perform app.require(v_q.message_id is not null and v_q.channel_id = p_channel and v_q.hidden_at is null, 'QUOTE_NOT_FOUND');
  v_mentions := coalesce(p_mentions, '{}');
  if v_q.author_member_id <> v_me and not ('all' = any (v_mentions)) then
    v_mentions := v_mentions || v_q.author_member_id;
  end if;
  v_out := api.send_message(p_channel, p_body, v_mentions, p_parent);
  update public.messages set quote_message_id = p_quote where message_id = v_out ->> 'messageId';
  return v_out;
end $$;

-- A picture is copied by the browser into the member's own folder first (p_path).
create or replace function api.forward_message(p_message text, p_channel text, p_path text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_file public.message_files; v_out jsonb; v_text text;
begin
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.hidden_at is null and v_msg.removed_at is null, 'MESSAGE_NOT_FOUND');
  select * into v_file from public.message_files f where f.message_id = p_message;
  perform app.require((v_file.message_id is null) = (p_path is null), 'IMAGE_NOT_UPLOADED');
  v_text := left(coalesce(v_msg.announcement_title || E'\n', '') || v_msg.body, 4000);
  if p_path is null then
    v_out := api.send_message(p_channel, v_text);
  else
    v_out := api.send_image(p_channel, p_path, v_file.width, v_file.height, v_text);
  end if;
  update public.messages set forwarded = true where message_id = v_out ->> 'messageId';
  return v_out;
end $$;

create or replace function api.delete_message(p_message text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.removed_at is null, 'MESSAGE_NOT_FOUND');
  perform app.require(v_msg.author_member_id = v_me, 'MESSAGE_DELETE_NOT_ALLOWED');
  if v_msg.hidden_at is not null then return jsonb_build_object('ok', true); end if;

  insert into public.message_hidden (message_id, channel_id, author_member_id, body, announcement_title, reason, hidden_by_member_id, sent_at)
  values (p_message, v_msg.channel_id, v_me, v_msg.body, v_msg.announcement_title, 'Deleted by the author', v_me, v_msg.created_at);
  update public.messages
     set body = 'Message deleted', mentions = '{}', announcement_title = case when announcement_title is not null then 'Deleted announcement' end,
         hidden_at = now(), deleted_at = now(), touched_at = now()
   where message_id = p_message;
  delete from public.message_pins where message_id = p_message;
  update public.message_flags set resolved_by = v_me, resolved_at = now(), outcome = 'hidden'
   where message_id = p_message and resolved_at is null;
  if v_msg.announcement_title is not null then
    update public.notifications set title = 'An announcement was deleted', is_read = true, read_at = coalesce(read_at, now())
     where module = 'messages' and event_type = 'message.announcement' and related_record_id = v_msg.channel_id
       and title = left('Announcement: ' || v_msg.announcement_title, 120);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.set_channel_pinned(p_channel text, p_pinned boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  insert into public.channel_settings (member_id, channel_id, pinned_at)
  values (v_me, p_channel, case when p_pinned then now() end)
  on conflict (member_id, channel_id) do update set pinned_at = excluded.pinned_at;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.set_channel_info(p_channel text, p_description text, p_icon text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_desc text := nullif(btrim(coalesce(p_description, '')), ''); v_icon text := nullif(p_icon, '');
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  perform app.require(app.can_moderate(v_me, p_channel), 'CHANNEL_EDIT_NOT_ALLOWED');
  perform app.require(v_desc is null or char_length(v_desc) <= 300, 'CHANNEL_DESCRIPTION_TOO_LONG');
  perform app.require(v_icon is null or app.is_emoji(v_icon), 'REACTION_INVALID');
  update public.channels set description = v_desc, icon = v_icon where channel_id = p_channel;
  perform app.audit('messaging', 'channel.info_changed', null, p_channel,
                    (select c.department_id from public.channels c where c.channel_id = p_channel), null, null);
  return jsonb_build_object('ok', true);
end $$;

-- message_json (as in migration 8600) plus the quote, forwarded and deleted marks.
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
    'canEdit', m.author_member_id = p_me and m.hidden_at is null and m.removed_at is null and m.created_at > now() - interval '24 hours'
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
               where f.message_id = m.message_id and (m.hidden_at is null or app.can_moderate(p_me, m.channel_id))),
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n, 'mine', x.mine) order by x.first_at)
        from (select r.emoji, count(*) as n, bool_or(r.member_id = p_me) as mine, min(r.created_at) as first_at
                from public.message_reactions r where r.message_id = m.message_id group by r.emoji) x), '[]'))
  from public.members a where a.member_id = m.author_member_id
$$;

revoke all on function app.is_emoji(text) from public, anon, authenticated;
revoke all on function app.message_json(text, public.messages) from public, anon, authenticated;
revoke all on function api.toggle_reaction(text, text), api.send_quote(text, text, text, text[], text),
  api.forward_message(text, text, text), api.delete_message(text), api.set_channel_pinned(text, boolean),
  api.set_channel_info(text, text, text) from public, anon;
grant execute on function api.toggle_reaction(text, text), api.send_quote(text, text, text, text[], text),
  api.forward_message(text, text, text), api.delete_message(text), api.set_channel_pinned(text, boolean),
  api.set_channel_info(text, text, text) to authenticated;
