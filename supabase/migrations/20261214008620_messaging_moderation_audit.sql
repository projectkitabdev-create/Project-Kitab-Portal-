-- =============================================================================
-- Messaging, phase 4: hiding, HR audits and audit reports. Spec: docs/MESSAGING.md sections 2 and 6.
--  - Hide: a reason is required. The text moves to message_hidden; members see only that a
--    message was hidden. Recorded in the audit log without the text.
--  - Audit: HR opens one conversation with a written reason, reads it (hidden text and earlier
--    versions included) through api.audit_messages only, closes it, and files a report. The
--    board (Executive Council and Managing Trustee) reads the reports; HR does not.
--  - No row-level policy widens HR's access: an audited conversation never appears in HR's own
--    list or Realtime.
--  - "Flag to a manager" is not built: the owner has not answered.
-- =============================================================================

create or replace function api.hide_message(p_message text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_reason text; v_audit boolean; v_visible boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_msg from public.messages m where m.message_id = p_message;
  v_audit := v_msg.message_id is not null and app.has_open_audit(v_me, v_msg.channel_id);
  v_visible := v_msg.message_id is not null and (app.visible_message(v_me, p_message)).message_id is not null;
  perform app.require(v_audit or v_visible, 'MESSAGE_NOT_FOUND');
  perform app.require(v_audit or app.can_moderate(v_me, v_msg.channel_id), 'MODERATION_NOT_ALLOWED');
  perform app.require(v_msg.removed_at is null, 'MESSAGE_NOT_FOUND');
  v_reason := app.clean_text(p_reason, 5, 300, 'HIDE_REASON_REQUIRED');
  if v_msg.hidden_at is not null then return jsonb_build_object('ok', true); end if;

  insert into public.message_hidden (message_id, channel_id, author_member_id, body, announcement_title, reason, hidden_by_member_id, sent_at)
  values (p_message, v_msg.channel_id, v_msg.author_member_id, v_msg.body, v_msg.announcement_title, v_reason, v_me, v_msg.created_at);
  update public.messages
     set body = 'Message hidden', mentions = '{}', announcement_title = case when announcement_title is not null then 'Hidden announcement' end,
         hidden_at = now(), touched_at = now()
   where message_id = p_message;
  delete from public.message_pins where message_id = p_message;
  if v_msg.announcement_title is not null then
    update public.notifications set title = 'An announcement was hidden', is_read = true, read_at = coalesce(read_at, now())
     where module = 'messages' and event_type = 'message.announcement' and related_record_id = v_msg.channel_id
       and title = left('Announcement: ' || v_msg.announcement_title, 120);
  end if;
  perform app.audit('messaging', 'message.hidden', v_msg.author_member_id, p_message,
                    (select c.department_id from public.channels c where c.channel_id = v_msg.channel_id),
                    v_reason, jsonb_build_object('channelId', v_msg.channel_id, 'duringAudit', v_audit));
  return jsonb_build_object('ok', true);
end $$;

-- Every conversation, for HR to choose one to audit. Names and dates only, no messages.
create or replace function api.audit_channels()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_hr(v_me), 'AUDIT_NOT_AUTHORISED');
  return jsonb_build_object(
    'channels', coalesce((
      select jsonb_agg(jsonb_build_object('channelId', c.channel_id, 'kind', c.kind, 'label', app.channel_label(c.channel_id),
                                          'messages', x.n, 'lastAt', x.last_at) order by x.last_at desc)
        from public.channels c
        join (select channel_id, count(*) as n, max(created_at) as last_at from public.messages group by channel_id) x
          on x.channel_id = c.channel_id), '[]'),
    'mine', coalesce((
      select jsonb_agg(jsonb_build_object('auditId', a.audit_id, 'channelId', a.channel_id, 'label', a.channel_label,
                                          'reason', a.reason, 'openedAt', a.opened_at, 'closedAt', a.closed_at,
                                          'open', a.closed_at is null and a.opened_at > now() - interval '24 hours',
                                          'reported', exists (select 1 from public.audit_reports r where r.audit_id = a.audit_id))
                       order by a.opened_at desc)
        from (select * from public.audit_access where hr_member_id = v_me order by opened_at desc limit 20) a), '[]'));
end $$;

create or replace function api.open_audit(p_channel text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_reason text; v_id text := app.new_id('AUD-', 12); v_label text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_hr(v_me), 'AUDIT_NOT_AUTHORISED');
  v_label := app.channel_label(p_channel);
  perform app.require(v_label is not null, 'CHANNEL_NOT_FOUND');
  v_reason := app.clean_text(p_reason, 10, 500, 'AUDIT_REASON_REQUIRED');
  perform app.rate_limit('audit_open', 5, interval '1 day');
  insert into public.audit_access (audit_id, hr_member_id, channel_id, channel_label, reason)
  values (v_id, v_me, p_channel, v_label, v_reason);
  perform app.audit('messaging', 'audit.opened', null, v_id, null, v_reason, jsonb_build_object('channelId', p_channel));
  return jsonb_build_object('ok', true, 'auditId', v_id);
end $$;

-- The audited conversation: 100 messages at a time, newest page first, replies included.
create or replace function api.audit_messages(p_audit text, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_a public.audit_access;
begin
  select * into v_a from public.audit_access a where a.audit_id = p_audit and a.hr_member_id = v_me;
  perform app.require(v_a.audit_id is not null and app.has_open_audit(v_me, v_a.channel_id) and v_a.closed_at is null
                      and v_a.opened_at > now() - interval '24 hours', 'AUDIT_NOT_OPEN');
  return jsonb_build_object(
    'auditId', v_a.audit_id, 'label', v_a.channel_label, 'reason', v_a.reason,
    'messages', coalesce((
      select jsonb_agg(j order by at) from (
        select mm.created_at as at,
               jsonb_build_object('messageId', mm.message_id, 'parentId', mm.parent_message_id, 'author', a.display_name, 'at', mm.created_at,
                                  'title', coalesce(h.announcement_title, mm.announcement_title), 'text', coalesce(h.body, mm.body),
                                  'hidden', mm.hidden_at is not null, 'hiddenReason', h.reason,
                                  'image', (select jsonb_build_object('path', f.path, 'width', f.width, 'height', f.height)
                                              from public.message_files f where f.message_id = mm.message_id),
                                  'edits', coalesce((select jsonb_agg(jsonb_build_object('text', e.body, 'replacedAt', e.replaced_at) order by e.edit_id)
                                                       from public.message_edits e where e.message_id = mm.message_id), '[]')) as j
          from public.messages mm
          join public.members a on a.member_id = mm.author_member_id
          left join public.message_hidden h on h.message_id = mm.message_id
         where mm.channel_id = v_a.channel_id and (p_before is null or mm.created_at < p_before)
         order by mm.created_at desc limit 100) t), '[]'));
end $$;

create or replace function api.close_audit(p_audit text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_hr(v_me), 'AUDIT_NOT_AUTHORISED');
  update public.audit_access set closed_at = now() where audit_id = p_audit and hr_member_id = v_me and closed_at is null;
  perform app.require(found, 'AUDIT_NOT_OPEN');
  perform app.audit('messaging', 'audit.closed', null, p_audit, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- One report per audit. Filing it closes the audit and tells the board.
create or replace function api.file_audit_report(p_audit text, p_summary text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_a public.audit_access; v_summary text; v_id text := app.new_id('ARP-', 12); v_member text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_hr(v_me), 'AUDIT_NOT_AUTHORISED');
  select * into v_a from public.audit_access a where a.audit_id = p_audit and a.hr_member_id = v_me for update;
  perform app.require(v_a.audit_id is not null, 'AUDIT_NOT_OPEN');
  perform app.require(not exists (select 1 from public.audit_reports r where r.audit_id = p_audit), 'AUDIT_ALREADY_REPORTED');
  v_summary := app.clean_text(p_summary, 20, 4000, 'AUDIT_SUMMARY_REQUIRED');
  insert into public.audit_reports (report_id, audit_id, summary) values (v_id, p_audit, v_summary);
  update public.audit_access set closed_at = coalesce(closed_at, now()) where audit_id = p_audit;
  perform app.audit('messaging', 'audit.reported', null, v_id, null, null, jsonb_build_object('auditId', p_audit));
  for v_member in
    select m.member_id from public.members m where m.status = 'active' and m.member_id <> v_me and app.member_in_group(m.member_id, 'board')
  loop
    perform app.notify(v_member, 'messages', 'audit.report', 'A message audit report is ready',
                       'Open Messages, then Audit reports.', 'messages', null, 'normal');
  end loop;
  return jsonb_build_object('ok', true, 'reportId', v_id);
end $$;

create or replace function api.audit_reports()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.member_in_group(v_me, 'board'), 'AUDIT_REPORTS_NOT_AUTHORISED');
  return coalesce((
    select jsonb_agg(jsonb_build_object('reportId', r.report_id, 'summary', r.summary, 'filedAt', r.created_at,
                                        'channel', a.channel_label, 'reason', a.reason, 'openedAt', a.opened_at, 'closedAt', a.closed_at,
                                        'hr', m.display_name) order by r.created_at desc)
      from public.audit_reports r
      join public.audit_access a on a.audit_id = r.audit_id
      join public.members m on m.member_id = a.hr_member_id), '[]');
end $$;

revoke all on function api.hide_message(text, text), api.audit_channels(), api.open_audit(text, text),
  api.audit_messages(text, timestamptz), api.close_audit(text), api.file_audit_report(text, text), api.audit_reports() from public, anon;
grant execute on function api.hide_message(text, text), api.audit_channels(), api.open_audit(text, text),
  api.audit_messages(text, timestamptz), api.close_audit(text), api.file_audit_report(text, text), api.audit_reports() to authenticated;
