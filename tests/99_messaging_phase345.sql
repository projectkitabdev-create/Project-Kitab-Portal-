-- =============================================================================
-- Migrations 8600 to 8640: announcements, hiding, HR audits, pictures, the mentors channel
-- and the yearly download and deletion. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('m3_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('m3_div', 'm3_a', 'Department A', 'active'), ('m3_div', 'm3_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('80008000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'p' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 7) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('80008000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'p' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-P3-T1', 'regular_member', 'tier_1', 'm3_a'), (2, 'PK-P3-T2', 'regular_member', 'tier_2', 'm3_a'),
             (3, 'PK-P3-T3', 'regular_member', 'tier_3', 'm3_b'), (4, 'PK-P3-MGR', 'appointed_role', null, 'm3_a'),
             (5, 'PK-P3-HR', 'appointed_role', null, 'm3_b'), (6, 'PK-P3-CNL', 'appointed_role', null, 'm3_b'),
             (7, 'PK-P3-OUT', 'regular_member', 'tier_2', 'm3_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-P3-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-P3-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-P3-MGR', 'department_manager', 'm3_a'), ('PK-P3-HR', 'hr_admin', null), ('PK-P3-CNL', 'executive_council', null);

\set t1  '{"sub":"80008000-0000-0000-0000-000000000001"}'
\set t2  '{"sub":"80008000-0000-0000-0000-000000000002"}'
\set t3  '{"sub":"80008000-0000-0000-0000-000000000003"}'
\set mgr '{"sub":"80008000-0000-0000-0000-000000000004"}'
\set hr  '{"sub":"80008000-0000-0000-0000-000000000005"}'
\set cnl '{"sub":"80008000-0000-0000-0000-000000000006"}'
\set out '{"sub":"80008000-0000-0000-0000-000000000007"}'

-- ---------------------------------------------------------------- Tier 3 mentors channel
select test.ok(app.is_channel_member('PK-P3-T3', 'grp:mentors') and app.is_channel_member('PK-P3-MGR', 'grp:mentors'),
               'mentors: Tier 3 members and managers are in it');
select test.ok(not app.is_channel_member('PK-P3-T2', 'grp:mentors') and not app.is_channel_member('PK-P3-CNL', 'grp:mentors'),
               'mentors: nobody else is');
select set_config('request.jwt.claims', :'t3', false);
set role authenticated;
select api.send_message('grp:mentors', 'Welcome, mentors.') ->> 'messageId' as mentor_msg \gset
reset role;
select set_config('request.jwt.claims', :'t2', false);
set role authenticated;
select test.expect_error($q$select api.send_message('grp:mentors', 'Hi')$q$, 'CHANNEL_NOT_FOUND');
reset role;

-- ---------------------------------------------------------------- announcements
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select api.set_channel_notify('dep:m3_a', 'none');
select test.expect_error($q$select api.post_announcement('dep:m3_a', 'Meeting', 'Saturday at ten.')$q$, 'ANNOUNCE_NOT_ALLOWED');
reset role;

select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error($q$select api.post_announcement('announce', 'Meeting', 'Saturday at ten.')$q$, 'ANNOUNCE_NOT_ALLOWED');
select test.expect_error($q$select api.post_announcement('dep:m3_b', 'Meeting', 'Saturday at ten.')$q$, 'CHANNEL_NOT_FOUND');
select test.expect_error($q$select api.post_announcement('grp:mentors', 'Meeting', 'Saturday at ten.')$q$, 'ANNOUNCE_NOT_ALLOWED');
select test.expect_error($q$select api.post_announcement('dep:m3_a', ' ', 'Saturday at ten.')$q$, 'ANNOUNCEMENT_TITLE_REQUIRED');
select api.post_announcement('dep:m3_a', 'Team meeting', 'Saturday at ten.') ->> 'messageId' as ann \gset
select test.ok((select (m -> 'receipts' ->> 'total')::int = 4 and (m -> 'receipts' ->> 'read')::int = 0 and m ->> 'title' = 'Team meeting'
                  from jsonb_array_elements(api.channel_messages('dep:m3_a') -> 'messages') m where m ->> 'messageId' = :'ann'),
               'the sender sees 0 of 4 read');
select test.expect_error(format($q$select api.got_it(%L)$q$, :'ann'), 'ANNOUNCEMENT_OWN');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-P3-T1' and event_type = 'message.announcement'
                         and title = 'Announcement: Team meeting' and body not like '%Saturday%'),
               'an announcement reaches the Inbox even with the conversation set to Nothing, without its text');

select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.ok(api.message_alert(:'ann') ->> 'kind' = 'announcement', 'an announcement pops up even with Nothing chosen');
select test.ok(jsonb_array_length(api.pending_announcements()) = 1, 'it waits for Got it');
select test.expect_error(format($q$select api.announcement_receipts(%L)$q$, :'ann'), 'RECEIPTS_NOT_ALLOWED');
select api.got_it(:'ann');
select api.got_it(:'ann');
select test.ok(jsonb_array_length(api.pending_announcements()) = 0, 'after Got it nothing waits');
select test.ok((select (m ->> 'gotIt')::boolean and m -> 'receipts' = 'null'::jsonb
                  from jsonb_array_elements(api.channel_messages('dep:m3_a') -> 'messages') m where m ->> 'messageId' = :'ann'),
               'the reader sees their own Got it, not the counts');
select test.ok((select count(*) from public.announcement_reads) = 1, 'RLS: a member reads their own receipt');
select test.expect_error($q$insert into public.announcement_reads (message_id, member_id) values ('x', 'PK-P3-T2')$q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', :'t2', false);
set role authenticated;
select test.ok((select count(*) from public.announcement_reads) = 0, 'RLS: another member does not see it');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.got_it(%L)$q$, :'ann'), 'MESSAGE_NOT_FOUND');
select test.expect_error(format($q$select api.announcement_receipts(%L)$q$, :'ann'), 'MESSAGE_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok((api.announcement_receipts(:'ann') ->> 'read')::int = 1
               and (select count(*) from jsonb_array_elements(api.announcement_receipts(:'ann') -> 'people') p
                     where p ->> 'readAt' is null) = 3, 'the sender sees who has not read it');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((api.post_announcement('announce', 'Handbook', 'The handbook is updated.') ->> 'ok')::boolean, 'HR announces to everyone');
reset role;
select set_config('request.jwt.claims', :'cnl', false);
set role authenticated;
select test.ok((api.post_announcement('announce', 'Annual day', 'Save the date.') ->> 'ok')::boolean, 'the Council announces to everyone');
reset role;

-- ---------------------------------------------------------------- pictures
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('message-files', 'PK-P3-T1/a.jpg')$q$, 'row-level security');
select test.expect_error($q$select api.send_image('dep:m3_a', 'PK-P3-T1/a.jpg', 10, 10)$q$, 'IMAGE_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'t2', false);
set role authenticated;
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('message-files', 'PK-P3-T3/a.jpg')$q$, 'row-level security');
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('message-files', 'PK-P3-T2/a.exe')$q$, 'row-level security');
insert into storage.objects (bucket_id, name, metadata) values ('message-files', 'PK-P3-T2/a.jpg', '{"size": 190000}');
insert into storage.objects (bucket_id, name, metadata) values ('message-files', 'PK-P3-T2/big.jpg', '{"size": 900000}');
insert into storage.objects (bucket_id, name, metadata) values ('message-files', 'PK-P3-T2/unused.jpg', '{"size": 1000}');
select test.expect_error($q$select api.send_image('dep:m3_a', 'PK-P3-T2/missing.jpg', 10, 10)$q$, 'IMAGE_NOT_UPLOADED');
select test.expect_error($q$select api.send_image('dep:m3_a', 'PK-P3-T2/big.jpg', 10, 10)$q$, 'IMAGE_TOO_LARGE');
select test.expect_error($q$select api.send_image('dep:m3_b', 'PK-P3-T2/a.jpg', 10, 10)$q$, 'CHANNEL_NOT_FOUND');
select api.send_image('dep:m3_a', 'PK-P3-T2/a.jpg', 800, 600) ->> 'messageId' as pic \gset
select test.expect_error($q$select api.send_image('dep:m3_a', 'PK-P3-T2/a.jpg', 800, 600)$q$, 'IMAGE_NOT_UPLOADED');
select test.ok((select m ->> 'text' = 'Photo' and m -> 'image' ->> 'path' = 'PK-P3-T2/a.jpg'
                  from jsonb_array_elements(api.channel_messages('dep:m3_a') -> 'messages') m where m ->> 'messageId' = :'pic'),
               'a picture without a caption shows as a photo');
delete from storage.objects where name = 'PK-P3-T2/a.jpg';
select test.ok(exists (select 1 from storage.objects where name = 'PK-P3-T2/a.jpg'), 'an attached picture cannot be removed by its sender');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select count(*) from storage.objects where bucket_id = 'message-files') = 0, 'RLS: pictures of other conversations are not readable');
select test.ok((select count(*) from public.message_files) = 0, 'RLS: nor are their records');
select test.expect_error($q$select api.storage_usage()$q$, 'STORAGE_USAGE_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.ok((select count(*) from storage.objects where name = 'PK-P3-T2/a.jpg') = 1, 'people in the conversation read the picture');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((select (b ->> 'bytes')::bigint = 1091000 and (b ->> 'files')::int = 3
                  from jsonb_array_elements(api.storage_usage() -> 'buckets') b where b ->> 'bucket' = 'message-files'),
               'the storage meter adds up what is stored');
reset role;

-- ---------------------------------------------------------------- hiding
select set_config('request.jwt.claims', :'t2', false);
set role authenticated;
select api.send_message('dep:m3_a', 'Something that should not be here @Synthetic', array['PK-P3-T1']) ->> 'messageId' as bad \gset
select test.expect_error(format($q$select api.hide_message(%L, 'Not appropriate')$q$, :'bad'), 'MODERATION_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'t2', false);
set role authenticated;
select api.edit_message(:'bad', 'Something worse that should not be here');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.hide_message(%L, 'Not appropriate')$q$, :'bad'), 'MESSAGE_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error(format($q$select api.hide_message(%L, 'no')$q$, :'bad'), 'HIDE_REASON_REQUIRED');
select api.hide_message(:'bad', 'Not appropriate');
select api.hide_message(:'pic', 'Shows a face without consent');
select test.ok((select m ->> 'text' like 'Something worse%' and m ->> 'hiddenReason' = 'Not appropriate'
                  from jsonb_array_elements(api.channel_messages('dep:m3_a') -> 'messages') m where m ->> 'messageId' = :'bad'),
               'a moderator still sees the text and the reason');
select test.ok((select count(*) from storage.objects where name = 'PK-P3-T2/a.jpg') = 1, 'a moderator still sees a hidden picture');
select api.send_message('grp:mentors', 'A reply', '{}', :'mentor_msg') \gset
select test.ok((api.thread_messages(:'mentor_msg') ->> 'canModerate')::boolean and (api.thread_messages(:'mentor_msg') ->> 'canShareImages')::boolean,
               'a thread says what a manager may do');
reset role;
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.ok((select m -> 'text' = 'null'::jsonb and m -> 'hiddenReason' = 'null'::jsonb and (m ->> 'hidden')::boolean
                  from jsonb_array_elements(api.channel_messages('dep:m3_a') -> 'messages') m where m ->> 'messageId' = :'bad'),
               'members see only that it was hidden');
select test.ok((select body = 'Message hidden' and mentions = '{}' and hidden_reason is null and hidden_by_member_id is null
                  from public.messages where message_id = :'bad'), 'the row members and Realtime see keeps no text or reason');
select test.ok((select count(*) from public.message_hidden) = 0, 'RLS: members cannot read hidden text');
select test.ok((select count(*) from storage.objects where name = 'PK-P3-T2/a.jpg') = 0, 'RLS: members cannot read a hidden picture');
select test.expect_error(format($q$select api.got_it(%L)$q$, :'bad'), 'MESSAGE_NOT_FOUND');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'message.hidden' and target_id = :'bad' and reason = 'Not appropriate'
                         and details::text not like '%worse%'), 'hiding is in the audit log, without the text');

-- ---------------------------------------------------------------- HR audit and reports
select set_config('request.jwt.claims', :'cnl', false);
set role authenticated;
select test.expect_error($q$select api.open_audit('dep:m3_a', 'A concern was raised')$q$, 'AUDIT_NOT_AUTHORISED');
select test.expect_error($q$select api.audit_channels()$q$, 'AUDIT_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok(exists (select 1 from jsonb_array_elements(api.audit_channels() -> 'channels') c where c ->> 'channelId' = 'dep:m3_a'),
               'HR can choose a conversation');
select test.expect_error(format($q$select api.hide_message(%L, 'Without an audit')$q$, :'mentor_msg'), 'MESSAGE_NOT_FOUND');
select test.expect_error($q$select api.open_audit('dep:m3_a', 'short')$q$, 'AUDIT_REASON_REQUIRED');
select test.expect_error($q$select api.open_audit('nope', 'A concern was raised')$q$, 'CHANNEL_NOT_FOUND');
select api.open_audit('dep:m3_a', 'A concern was raised about posts') ->> 'auditId' as aud \gset
select test.ok((select m ->> 'text' like 'Something worse%' and m ->> 'hiddenReason' = 'Not appropriate' and jsonb_array_length(m -> 'edits') = 1
                  from jsonb_array_elements(api.audit_messages(:'aud') -> 'messages') m where m ->> 'messageId' = :'bad'),
               'an audit shows hidden text and earlier versions');
select test.ok((select count(*) from storage.objects where name = 'PK-P3-T2/a.jpg') = 1, 'and pictures');
select test.ok((select count(*) from public.messages where channel_id = 'grp:mentors') = 0, 'RLS: HR reads nothing of a group it is not in');
select test.expect_error($q$select api.audit_reports()$q$, 'AUDIT_REPORTS_NOT_AUTHORISED');
select test.expect_error(format($q$select api.file_audit_report(%L, 'Too short')$q$, :'aud'), 'AUDIT_SUMMARY_REQUIRED');
select api.file_audit_report(:'aud', 'Reviewed the posts and spoke to the member.');
select test.expect_error(format($q$select api.file_audit_report(%L, 'A second report on the same audit')$q$, :'aud'), 'AUDIT_ALREADY_REPORTED');
select test.expect_error(format($q$select api.audit_messages(%L)$q$, :'aud'), 'AUDIT_NOT_OPEN');
select test.expect_error(format($q$select api.close_audit(%L)$q$, :'aud'), 'AUDIT_NOT_OPEN');
select test.ok((select count(*) from public.audit_reports) = 0, 'RLS: HR does not read reports');
select api.open_audit('dep:m3_a', 'A second look at the same place') ->> 'auditId' as aud2 \gset
reset role;
update public.audit_access set opened_at = now() - interval '25 hours' where audit_id = :'aud2';
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.expect_error(format($q$select api.audit_messages(%L)$q$, :'aud2'), 'AUDIT_NOT_OPEN');
select api.close_audit(:'aud2');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error(format($q$select api.audit_messages(%L)$q$, :'aud'), 'AUDIT_NOT_OPEN');
select test.ok((select count(*) from public.audit_access) = 0, 'RLS: other members do not see who was audited');
reset role;
select set_config('request.jwt.claims', :'cnl', false);
set role authenticated;
select test.ok(jsonb_array_length(api.audit_reports()) = 1 and (select count(*) from public.audit_reports) = 1, 'the Council reads the report');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-P3-CNL' and event_type = 'audit.report'),
               'the Council is told a report is ready');

-- ---------------------------------------------------------------- the yearly download and deletion
-- Old messages: a thread with a newer reply, a wholly old thread, a picture and a hidden one.
update public.messages set created_at = now() - interval '400 days' where message_id in (:'bad', :'pic', :'ann');
insert into public.messages (message_id, channel_id, author_member_id, body, created_at, parent_message_id) values
  ('MSG-OLD-LIVE', 'dep:m3_a', 'PK-P3-MGR', 'Old start of a live thread', now() - interval '500 days', null),
  ('MSG-OLD-GONE', 'dep:m3_a', 'PK-P3-MGR', 'Old start of an old thread', now() - interval '500 days', null);
insert into public.messages (message_id, channel_id, author_member_id, body, created_at, parent_message_id) values
  ('MSG-NEW-REPLY', 'dep:m3_a', 'PK-P3-T2', 'A recent reply', now() - interval '2 days', 'MSG-OLD-LIVE'),
  ('MSG-OLD-REPLY', 'dep:m3_a', 'PK-P3-T2', 'An old reply', now() - interval '499 days', 'MSG-OLD-GONE');
update storage.objects set created_at = now() - interval '3 days' where name = 'PK-P3-T2/unused.jpg';
-- An old picture in a group HR is not in.
insert into storage.objects (bucket_id, name, metadata) values ('message-files', 'PK-P3-T3/m.jpg', '{"size": 1000}');
insert into public.messages (message_id, channel_id, author_member_id, body, created_at)
values ('MSG-OLD-MENTOR', 'grp:mentors', 'PK-P3-T3', 'Photo', now() - interval '450 days');
insert into public.message_files (message_id, path, width, height) values ('MSG-OLD-MENTOR', 'PK-P3-T3/m.jpg', 10, 10);
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-P3-HR' and event_type = 'retention.due'),
               'HR is told when messages pass a year');
select test.ok((select count(*) from public.notifications where event_type = 'retention.due') = 1, 'once, not once per message');

select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error($q$select api.retention_status()$q$, 'RETENTION_NOT_AUTHORISED');
select test.expect_error($q$select api.begin_chat_export()$q$, 'RETENTION_NOT_AUTHORISED');
select test.expect_error($q$select api.purge_old_messages('EXP-NONE', 'DELETE')$q$, 'RETENTION_NOT_AUTHORISED');
select test.expect_error($q$select api.purge_files_done()$q$, 'RETENTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((api.retention_status() ->> 'due')::int = 7, 'the status counts what is over a year old');
select test.ok((select count(*) from storage.objects where name = 'PK-P3-T3/m.jpg') = 0, 'RLS: without an export HR reads no picture from a group it is not in');
select test.expect_error($q$select api.purge_old_messages('EXP-NONE', 'DELETE')$q$, 'EXPORT_NOT_FOUND');
select api.begin_chat_export() ->> 'exportId' as exp \gset
select test.expect_error(format($q$select api.purge_old_messages(%L, 'DELETE')$q$, :'exp'), 'EXPORT_NOT_COMPLETE');
select test.expect_error(format($q$select api.purge_old_messages(%L, 'yes')$q$, :'exp'), 'PURGE_NOT_CONFIRMED');
select api.chat_export_page(:'exp') as page \gset
select test.ok((:'page'::jsonb ->> 'next') is null and (:'page'::jsonb)::text like '%Something worse%'
               and (:'page'::jsonb)::text like '%Welcome, mentors.%' and (:'page'::jsonb)::text like '%Old start of a live thread%',
               'the export holds every conversation, hidden text included');
select test.ok((select count(*) from storage.objects where name = 'PK-P3-T3/m.jpg') = 1, 'HR making the log reads an old picture from any conversation');
select test.ok((api.purge_old_messages(:'exp', 'DELETE') ->> 'deleted')::int = 6, 'the purge deletes what is over a year old');
select test.expect_error(format($q$select api.purge_old_messages(%L, 'DELETE')$q$, :'exp'), 'EXPORT_NOT_COMPLETE');
reset role;
select test.ok(not exists (select 1 from public.messages where message_id in ('MSG-OLD-GONE', 'MSG-OLD-REPLY') or message_id in (:'bad', :'pic', :'ann')),
               'old messages are gone for good');
select test.ok((select body = 'Removed after one year' and removed_at is not null from public.messages where message_id = 'MSG-OLD-LIVE'),
               'an old thread start with a newer reply is emptied, not removed');
select test.ok(exists (select 1 from public.messages where message_id = 'MSG-NEW-REPLY')
               and exists (select 1 from public.messages where message_id = :'mentor_msg'), 'newer messages stay');
select test.ok(exists (select 1 from public.message_hidden where message_id = :'bad')
               and exists (select 1 from public.message_edits where message_id = :'bad' and channel_id = 'dep:m3_a')
               and exists (select 1 from public.audit_reports), 'the audit trail stays');
select test.ok((select count(*) from public.message_file_purge) = 3 and (select count(*) from public.message_files) = 0,
               'old pictures and the never-sent upload are queued for removal');

select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((api.purge_files_done() ->> 'left')::int = 3, 'files still in Storage stay queued');
delete from storage.objects where name in (select path from public.message_file_purge);
select test.ok((api.purge_files_done() ->> 'left')::int = 0, 'HR removes the queued files');
delete from storage.objects where name = 'PK-P3-T2/big.jpg';
reset role;
select test.ok(exists (select 1 from storage.objects where name = 'PK-P3-T2/big.jpg'), 'HR cannot remove a file that is not queued');
select test.ok(exists (select 1 from public.audit_log where event_type = 'messages.purged'), 'the deletion is in the audit log');

-- ---------------------------------------------------------------- nobody else writes
set role anon;
select test.expect_error($q$select api.purge_old_messages('x', 'DELETE')$q$, 'permission denied');
select test.expect_error($q$select api.pending_announcements()$q$, 'permission denied');
reset role;
