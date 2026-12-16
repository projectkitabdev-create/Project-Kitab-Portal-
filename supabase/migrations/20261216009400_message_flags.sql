-- "Flag to a manager" (docs/MESSAGING.md, signed off 9 Dec 2026; owner, 16 Dec 2026: the
-- moderators are told who flagged). A member who cannot hide a message sends it, with a reason,
-- to the conversation's moderators and HR. The conversation itself is not told. A moderator then
-- hides the message (api.hide_message) or keeps it; either closes every open flag on it.

create table public.message_flags (
  flag_id        text primary key,
  message_id     text not null references public.messages (message_id) on delete cascade,
  channel_id     text not null references public.channels (channel_id) on delete cascade,
  flagged_by     text not null references public.members (member_id),
  reason         text not null check (char_length(reason) between 5 and 300),
  created_at     timestamptz not null default now(),
  resolved_by    text references public.members (member_id),
  resolved_at    timestamptz,
  outcome        text check (outcome in ('kept', 'hidden')),
  constraint message_flags_resolution check ((resolved_at is null) = (outcome is null) and (resolved_at is null) = (resolved_by is null))
);
-- One open flag per member per message.
create unique index message_flags_one_open on public.message_flags (message_id, flagged_by) where resolved_at is null;
create index message_flags_open_by_channel on public.message_flags (channel_id) where resolved_at is null;

alter table public.message_flags enable row level security;
-- The member who flagged, and whoever moderates that conversation (HR included), can read it.
create policy message_flags_read on public.message_flags for select to authenticated
  using (flagged_by = app.current_member_id() or app.can_moderate(app.current_member_id(), channel_id));
grant select on public.message_flags to authenticated;

-- Moderates at least one conversation, or is HR.
create or replace function app.reviews_message_flags(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_hr(p_member) or exists (select 1 from public.channels c where app.can_moderate(p_member, c.channel_id))
$$;
revoke all on function app.reviews_message_flags(text) from public, anon;

create or replace function api.flag_message(p_message text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_reason text; v_id text := app.new_id('MFL-', 12);
        v_label text; v_name text; v_member text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_msg from public.messages m where m.message_id = p_message;
  perform app.require(v_msg.message_id is not null and (app.visible_message(v_me, p_message)).message_id is not null, 'MESSAGE_NOT_FOUND');
  perform app.require(v_msg.removed_at is null and v_msg.hidden_at is null, 'MESSAGE_NOT_FOUND');
  perform app.require(v_msg.author_member_id <> v_me, 'FLAG_OWN_MESSAGE');
  -- Moderators hide instead of flagging.
  perform app.require(not app.can_moderate(v_me, v_msg.channel_id), 'FLAG_USE_HIDE');
  perform app.require(not exists (select 1 from public.message_flags f
                                   where f.message_id = p_message and f.flagged_by = v_me and f.resolved_at is null), 'FLAG_ALREADY_SENT');
  v_reason := app.clean_text(p_reason, 5, 300, 'FLAG_REASON_REQUIRED');
  perform app.rate_limit('message_flag', 10, interval '1 day');

  insert into public.message_flags (flag_id, message_id, channel_id, flagged_by, reason)
  values (v_id, p_message, v_msg.channel_id, v_me, v_reason);

  v_label := app.channel_label(v_msg.channel_id);
  select m.display_name into v_name from public.members m where m.member_id = v_me;
  for v_member in
    select m.member_id from public.members m
     where m.status = 'active' and m.member_id not in (v_me, v_msg.author_member_id)
       and app.can_moderate(m.member_id, v_msg.channel_id)
  loop
    perform app.notify(v_member, 'messages', 'message.flagged', left('A message was flagged in ' || coalesce(v_label, 'a conversation'), 120),
                       left(v_name || ' flagged it: ' || v_reason, 500), 'messages', v_msg.channel_id, 'normal');
  end loop;
  perform app.audit('messaging', 'message.flagged', v_msg.author_member_id, p_message,
                    (select c.department_id from public.channels c where c.channel_id = v_msg.channel_id),
                    v_reason, jsonb_build_object('channelId', v_msg.channel_id, 'flagId', v_id));
  return jsonb_build_object('ok', true, 'flagId', v_id);
end $$;

-- Open flags for the conversations this member moderates, one entry per message.
create or replace function api.message_flag_queue()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_review boolean := app.reviews_message_flags(v_me);
begin
  if not v_review then return jsonb_build_object('canReview', false, 'messages', '[]'::jsonb); end if;
  return jsonb_build_object('canReview', true, 'messages', coalesce((
    select jsonb_agg(j order by last_at desc) from (
      select max(f.created_at) as last_at,
             jsonb_build_object(
               'messageId', mm.message_id, 'channelId', mm.channel_id, 'channel', app.channel_label(mm.channel_id),
               'author', a.display_name, 'authorId', mm.author_member_id, 'sentAt', mm.created_at,
               'title', mm.announcement_title, 'text', mm.body, 'hidden', mm.hidden_at is not null,
               'flags', jsonb_agg(jsonb_build_object('flagId', f.flag_id, 'by', fb.display_name, 'byId', f.flagged_by,
                                                     'reason', f.reason, 'at', f.created_at) order by f.created_at)) as j
        from public.message_flags f
        join public.messages mm on mm.message_id = f.message_id
        join public.members a on a.member_id = mm.author_member_id
        join public.members fb on fb.member_id = f.flagged_by
       where f.resolved_at is null and app.can_moderate(v_me, f.channel_id)
       group by mm.message_id, mm.channel_id, a.display_name, mm.author_member_id, mm.created_at, mm.announcement_title, mm.body, mm.hidden_at) t), '[]'));
end $$;

-- Close every open flag on a message: 'kept' leaves it, 'hidden' needs it hidden first.
create or replace function api.resolve_message_flags(p_message text, p_outcome text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_n int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_msg from public.messages m where m.message_id = p_message;
  perform app.require(v_msg.message_id is not null and app.can_moderate(v_me, v_msg.channel_id), 'FLAG_NOT_FOUND');
  perform app.require(p_outcome in ('kept', 'hidden'), 'FLAG_OUTCOME_INVALID');
  perform app.require(p_outcome = 'kept' or v_msg.hidden_at is not null, 'FLAG_NOT_HIDDEN');
  update public.message_flags set resolved_by = v_me, resolved_at = now(), outcome = p_outcome
   where message_id = p_message and resolved_at is null;
  get diagnostics v_n = row_count;
  perform app.require(v_n > 0, 'FLAG_NOT_FOUND');
  perform app.audit('messaging', 'message.flags_resolved', v_msg.author_member_id, p_message,
                    (select c.department_id from public.channels c where c.channel_id = v_msg.channel_id),
                    null, jsonb_build_object('outcome', p_outcome, 'flags', v_n));
  return jsonb_build_object('ok', true, 'closed', v_n);
end $$;

revoke all on function api.flag_message(text, text), api.message_flag_queue(), api.resolve_message_flags(text, text) from public, anon;
grant execute on function api.flag_message(text, text), api.message_flag_queue(), api.resolve_message_flags(text, text) to authenticated;
