-- =============================================================================
-- Migration 20270130000100: social connectors. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh). Dates are relative to today in India.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
grant usage on schema test to service_role;

insert into public.divisions (division_id, name) values ('multimedia_visual_communications', 'Multimedia'), ('campaigns', 'Campaigns'), ('people', 'People')
on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('multimedia_visual_communications', 'social_media_marketing', 'Social Media Marketing', 'active'),
  ('multimedia_visual_communications', 'content_writing', 'Content Writing', 'active'),
  ('multimedia_visual_communications', 'graphic_design', 'Graphic Design', 'active'),
  ('campaigns', 'campaigns', 'Campaigns', 'active'), ('people', 'hr', 'Human Resources', 'active')
on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('d5d5d5d5-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'd' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 8) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('d5d5d5d5-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'd' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-SM1', 'regular_member', 'social_media_marketing'), (2, 'PK-SMH', 'appointed_role', 'social_media_marketing'),
             (3, 'PK-CA1', 'regular_member', 'campaigns'), (4, 'PK-CA2', 'regular_member', 'campaigns'), (5, 'PK-CAL', 'appointed_role', null),
             (6, 'PK-EC1', 'appointed_role', null), (7, 'PK-GD1', 'regular_member', 'graphic_design'), (8, 'PK-OUT', 'regular_member', 'hr')) v(n, m, t, d);
insert into public.member_departments (member_id, department_id) values
  ('PK-SM1', 'social_media_marketing'), ('PK-SMH', 'social_media_marketing'), ('PK-CA1', 'campaigns'), ('PK-CA2', 'campaigns'),
  ('PK-GD1', 'graphic_design'), ('PK-OUT', 'hr');
insert into public.role_assignments (member_id, role_code)
select 'PK-' || m, 'regular_member' from unnest(array['SM1', 'SMH', 'CA1', 'CA2', 'CAL', 'EC1', 'GD1', 'OUT']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-SMH', 'department_manager', 'social_media_marketing'), ('PK-CAL', 'campaigns_leadership', null), ('PK-EC1', 'executive_council', null);
insert into public.campaigns (campaign_id, title, target_date, status, created_by_member_id, updated_by_member_id) values
  ('cmp_open', 'Synthetic winter drive', current_date + 60, 'active', 'PK-CAL', 'PK-CAL'),
  ('cmp_done', 'Synthetic old drive', current_date + 1, 'completed', 'PK-CAL', 'PK-CAL');

\set sm1 '{"sub":"d5d5d5d5-0000-0000-0000-000000000001"}'
\set smh '{"sub":"d5d5d5d5-0000-0000-0000-000000000002"}'
\set ca1 '{"sub":"d5d5d5d5-0000-0000-0000-000000000003"}'
\set ca2 '{"sub":"d5d5d5d5-0000-0000-0000-000000000004"}'
\set cal '{"sub":"d5d5d5d5-0000-0000-0000-000000000005"}'
\set ec1 '{"sub":"d5d5d5d5-0000-0000-0000-000000000006"}'
\set gd1 '{"sub":"d5d5d5d5-0000-0000-0000-000000000007"}'
\set out '{"sub":"d5d5d5d5-0000-0000-0000-000000000008"}'

-- ======================================================= CAMPAIGNS JOINS ==
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 5, 'instagram', 'impact', 'recruit', 'Not a campaign', 'none')$q$,
                         'CONTENT_CAMPAIGN_PILLAR_ONLY');
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 5, 'instagram', 'campaigns', 'recruit', 'Old campaign', 'none', null, null, 'cmp_done')$q$,
                         'CONTENT_CAMPAIGN_INVALID');
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 5, 'instagram', 'campaigns', 'recruit', 'For another', 'none', null, 'PK-CA2')$q$,
                         'CONTENT_OWNER_INVALID');
select api.plan_content_post(app.ist_today() + 5, 'instagram', 'campaigns', 'recruit', 'Winter drive opens', 'none', null, null, 'cmp_open') ->> 'postId' as c1 \gset
select test.ok((select team = 'campaigns' and campaign_title = 'Synthetic winter drive' and can_edit and not can_approve
                  from api.content_calendar() where post_id = :'c1'), 'a Campaigns member plans a campaign post and cannot approve it');
select test.ok((api.content_calendar_context() ->> 'campaignsOnly')::boolean, 'the page knows they plan campaign posts only');
select test.ok(jsonb_array_length(api.content_calendar_context() -> 'campaigns') = 1, 'only open campaigns are offered');
select test.expect_error(format($q$select api.update_content_post(%L, app.ist_today() + 5, 'instagram', 'impact', 'recruit', 'Winter drive opens', 'none')$q$, :'c1'),
                         'CONTENT_CAMPAIGN_PILLAR_ONLY');
select test.expect_error(format($q$select api.approve_content_post(%L)$q$, :'c1'), 'CONTENT_LEAD_ONLY');
select api.brief_content_post(:'c1', 'copy', 'A caption for the opening of the winter drive.', app.ist_today() + 3) ->> 'requestId' as r1 \gset
reset role;
select test.ok((select from_department_id = 'campaigns' from public.department_requests where request_id = :'r1'), 'the brief goes out from Campaigns');
select set_config('request.jwt.claims', :'ca2', false);
set role authenticated;
select test.expect_error(format($q$select api.drop_content_post(%L, 'Not mine')$q$, :'c1'), 'CONTENT_POST_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select api.plan_content_post(app.ist_today() + 6, 'linkedin', 'learn', 'inform', 'Education map', 'none') ->> 'postId' as s1 \gset
reset role;
select set_config('request.jwt.claims', :'cal', false);
set role authenticated;
select test.ok((select count(*) from api.content_calendar()) = 2, 'Campaigns leadership sees every post');
select test.ok(not (select can_edit or can_approve from api.content_calendar() where post_id = :'s1'), 'but not to change other posts');
select test.expect_error(format($q$select api.approve_content_post(%L)$q$, :'s1'), 'CONTENT_POST_NOT_FOUND');
select api.link_content_request(:'c1', 'copy', null, true);
select api.link_content_request(:'c1', 'design', null, true);
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select count(*) from public.social_accounts) + (select count(*) from public.content_post_sends)
               + (select count(*) from public.content_post_pictures) = 0, 'others read none of it');
select test.expect_error($q$select api.content_calendar()$q$, 'CONTENT_NOT_AUTHORISED');
reset role;

-- =============================================================== ACCOUNTS ==
select set_config('request.jwt.claims', '', false);
set role service_role;
select api.social_save_accounts('[{"channelId":"ch-ig","orgId":"org-1","service":"instagram","name":"Synthetic Insta"},
                                  {"channelId":"ch-li","orgId":"org-1","service":"linkedin","name":"Synthetic Page"},
                                  {"channelId":"ch-x","orgId":"org-1","service":"twitter","name":"Synthetic X"}]');
reset role;
select account_id as ig from public.social_accounts where channel_id = 'ch-ig' \gset
select account_id as li from public.social_accounts where channel_id = 'ch-li' \gset
select test.ok((select count(*) = 2 and not bool_or(is_on) from public.social_accounts), 'Instagram and LinkedIn are listed, switched off');
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select test.expect_error($q$select api.check_social_accounts()$q$, 'SOCIAL_BOARD_ONLY');
select test.expect_error(format($q$select api.switch_social_account(%L, true)$q$, :'ig'), 'SOCIAL_BOARD_ONLY');
select test.expect_error($q$select api.social_claim()$q$, 'permission denied');
select test.expect_error($q$select api.social_result('x', 'sent')$q$, 'permission denied');
select test.expect_error($q$select api.social_save_accounts('[]')$q$, 'permission denied');
select test.expect_error($q$select * from public.social_connection$q$, 'permission denied');
select test.expect_error($q$update public.content_post_sends set status = 'sent'$q$, 'permission denied');
select test.ok(api.content_calendar_context() -> 'connection' = 'null'::jsonb, 'only the board sees the connection state');
reset role;
select set_config('request.jwt.claims', :'ec1', false);
set role authenticated;
select test.ok(not (api.check_social_accounts() ->> 'asked')::boolean, 'the board can ask for the list (nothing to wake here)');
select api.switch_social_account(:'ig', true);
reset role;

-- =========================================================== WHAT IS SENT ==
insert into storage.objects (bucket_id, name) values ('post-media', 'PK-CA1/one.jpg'), ('post-media', 'PK-CA1/two.jpg'), ('post-media', 'PK-SM1/theirs.jpg');
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
insert into storage.objects (bucket_id, name) values ('post-media', 'PK-CA1/three.jpg');
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('post-media', 'PK-SM1/x.jpg')$q$, 'row-level security');
select test.expect_error(format($q$select api.save_content_details(%L, 'Hello', '10:00', array[%L], '[]')$q$, :'c1', :'li'), 'CONTENT_ACCOUNT_OFF');
select test.expect_error(format($q$select api.save_content_details(%L, 'Hello', '10:00', array[%L], '[{"path":"PK-SM1/theirs.jpg","alt":"Books"}]')$q$, :'c1', :'ig'),
                         'CONTENT_PICTURE_NOT_UPLOADED');
select test.expect_error(format($q$select api.save_content_details(%L, 'Hello', '10:00', array[%L], '[{"path":"PK-CA1/one.jpg","alt":""}]')$q$, :'c1', :'ig'),
                         'CONTENT_ALT_REQUIRED');
select api.save_content_details(:'c1', E'Books for everyone\n\nJoin us', '10:00', array[:'ig'], '[]');
reset role;
select test.ok((select caption = E'Books for everyone\n\nJoin us' from public.content_posts where post_id = :'c1'), 'line breaks in a caption are kept');
select set_config('request.jwt.claims', :'cal', false);
set role authenticated;
select test.expect_error(format($q$select api.approve_content_post(%L)$q$, :'c1'), 'CONTENT_INSTAGRAM_PICTURE');
reset role;
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
select api.save_content_details(:'c1', 'Books for everyone', null, array[:'ig'],
                                '[{"path":"PK-CA1/two.jpg","alt":"A stack of books"},{"path":"PK-CA1/one.jpg","alt":"An open book"}]');
reset role;
select set_config('request.jwt.claims', :'cal', false);
set role authenticated;
select test.expect_error(format($q$select api.approve_content_post(%L)$q$, :'c1'), 'CONTENT_SEND_TIME_REQUIRED');
reset role;
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
select api.save_content_details(:'c1', 'Books for everyone', '10:00', array[:'ig'],
                                '[{"path":"PK-CA1/two.jpg","alt":"A stack of books"},{"path":"PK-CA1/one.jpg","alt":"An open book"}]');
reset role;
select set_config('request.jwt.claims', :'cal', false);
set role authenticated;
select test.ok((api.approve_content_post(:'c1') ->> 'queued')::boolean, 'Campaigns leadership approves, and the post is queued');
reset role;
select test.ok((select status = 'scheduled' from public.content_posts where post_id = :'c1')
               and (select status = 'queued' and due_at = ((app.ist_today() + 5) + time '10:00') at time zone 'Asia/Kolkata'
                      from public.content_post_sends where post_id = :'c1'), 'it is due at ten in India on its day');
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
select test.expect_error(format($q$select api.save_content_details(%L, 'Changed after approval', '10:00', array[%L], '[]')$q$, :'c1', :'ig'), 'CONTENT_NOT_PLANNED');
select test.expect_error(format($q$select api.publish_content_post(%L, 'https://example.org/p')$q$, :'c1'), 'CONTENT_STILL_SENDING');
reset role;

-- Consent: a post showing people waits for it, and new pictures clear it.
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
select api.plan_content_post(app.ist_today() + 5, 'instagram', 'campaigns', 'recruit', 'Children reading', 'children', null, null, 'cmp_open') ->> 'postId' as c2 \gset
select api.link_content_request(:'c2', 'copy', null, true);
select api.link_content_request(:'c2', 'design', null, true);
select api.save_content_details(:'c2', 'Reading hour', '11:00', array[:'ig'], '[{"path":"PK-CA1/three.jpg","alt":"A reading corner"}]');
reset role;
select set_config('request.jwt.claims', :'cal', false);
set role authenticated;
select test.ok(not (api.approve_content_post(:'c2') ->> 'queued')::boolean, 'without consent an approved post is not queued');
select test.expect_error(format($q$select api.confirm_content_consent(%L, 'Forms in the folder', null, true)$q$, :'c2'), 'CONTENT_CHILD_CONSENT_LEAD_ONLY');
select test.expect_error(format($q$select api.schedule_content_post(%L)$q$, :'c2'), 'CONTENT_CONSENT_REQUIRED');
reset role;
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select test.ok((api.confirm_content_consent(:'c2', 'Forms in the folder', null, true) ->> 'queued')::boolean, 'the Social Media lead confirms, and it is queued');
select api.send_back_content_post(:'c2', 'Use another picture');
reset role;
select test.ok((select status = 'chosen' and due_at is null from public.content_post_sends where post_id = :'c2'), 'sending back takes it off the queue');
insert into storage.objects (bucket_id, name) values ('post-media', 'PK-CA1/four.jpg');
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
select test.ok((api.save_content_details(:'c2', 'Reading hour', '11:00', array[:'ig'], '[{"path":"PK-CA1/four.jpg","alt":"A reading corner"}]')
                ->> 'consentCleared')::boolean, 'a new picture clears the consent check');
reset role;

-- ================================================================ SENDING ==
set role service_role;
select test.ok(api.social_claim() -> 'sends' = '[]'::jsonb, 'nothing is handed over before its time');
reset role;
update public.content_post_sends set due_at = now() - interval '1 minute' where post_id = :'c1';
select send_id as d1 from public.content_post_sends where post_id = :'c1' \gset
set role service_role;
select api.social_claim() as claimed \gset
select test.ok((:'claimed'::jsonb #>> '{sends,0,channelId}') = 'ch-ig' and (:'claimed'::jsonb #>> '{sends,0,pictures,0,path}') = 'PK-CA1/two.jpg'
               and jsonb_array_length(:'claimed'::jsonb #> '{sends,0,pictures}') = 2, 'a due post is handed over with its pictures in order');
select test.ok(api.social_claim() -> 'sends' = '[]'::jsonb, 'a second worker gets nothing: it is claimed once');
reset role;
select set_config('request.jwt.claims', :'cal', false);
set role authenticated;
select test.expect_error(format($q$select api.send_back_content_post(%L, 'Stop it please')$q$, :'c1'), 'CONTENT_ALREADY_SENDING');
select test.expect_error(format($q$select api.drop_content_post(%L, 'Stop it please')$q$, :'c1'), 'CONTENT_ALREADY_SENDING');
reset role;
-- Contact lost: unsure, never sent again by itself.
update public.content_post_sends set claimed_at = now() - interval '11 minutes' where send_id = :'d1';
set role service_role;
select test.ok(api.social_claim() -> 'sends' = '[]'::jsonb, 'a lost send is not handed over again');
reset role;
select test.ok((select status = 'unsure' from public.content_post_sends where send_id = :'d1')
               and exists (select 1 from public.notifications where recipient_member_id = 'PK-CA1' and event_type = 'content.not_sent'), 'it is unsure, and its owner is told');
select set_config('request.jwt.claims', :'ca2', false);
set role authenticated;
select test.expect_error(format($q$select api.retry_content_send(%L, true)$q$, :'d1'), 'CONTENT_POST_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
select test.expect_error(format($q$select api.retry_content_send(%L)$q$, :'d1'), 'CONTENT_SEND_CHECK_FIRST');
select api.retry_content_send(:'d1', true);
reset role;
-- Three failures to reach Buffer, then it stops.
set role service_role;
select api.social_claim();
select api.social_result(:'d1', 'retry', null, null, 'Buffer is busy.');
select api.social_claim();
select api.social_result(:'d1', 'retry', null, null, 'Buffer is busy.');
select api.social_claim();
select api.social_result(:'d1', 'retry', null, null, 'Buffer is busy.');
select test.ok(api.social_claim() -> 'sends' = '[]'::jsonb, 'after three tries it waits for a person');
reset role;
select test.ok((select status = 'failed' and problem = 'Buffer is busy.' from public.content_post_sends where send_id = :'d1'), 'the reason is kept');
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
select api.retry_content_send(:'d1');
reset role;
set role service_role;
select api.social_claim();
select api.social_result(:'d1', 'handed', 'buf-1');
select test.expect_error(format($q$select api.social_result(%L, 'retry')$q$, :'d1'), 'SOCIAL_SEND_NOT_CLAIMED');
reset role;
update public.content_post_sends set next_check_at = now() where send_id = :'d1';
set role service_role;
select test.ok((api.social_claim() #>> '{checks,0,bufferPostId}') = 'buf-1', 'Buffer is asked what happened');
select api.social_result(:'d1', 'sent');
reset role;
select test.ok((select status = 'scheduled' from public.content_posts where post_id = :'c1')
               and (select next_check_at is not null from public.content_post_sends where send_id = :'d1'), 'sent without a link: keep asking for it');
set role service_role;
select api.social_result(:'d1', 'sent', null, 'https://example.org/p/1');
reset role;
select test.ok((select status = 'published' and post_url = 'https://example.org/p/1' from public.content_posts where post_id = :'c1')
               and exists (select 1 from public.notifications where recipient_member_id = 'PK-CA1' and event_type = 'content.sent'), 'the post marks itself published');

-- Two accounts, one of them switched off before the time; and a post that is far too late.
select set_config('request.jwt.claims', :'ec1', false);
set role authenticated;
select api.switch_social_account(:'li', true);
reset role;
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select api.link_content_request(:'s1', 'copy', null, true);
select api.link_content_request(:'s1', 'design', null, true);
select api.save_content_details(:'s1', 'Where the schools are', '09:30', array[:'ig', :'li'], '[{"path":"PK-SM1/theirs.jpg","alt":"A map with pins"}]');
reset role;
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select api.approve_content_post(:'s1');
reset role;
select set_config('request.jwt.claims', :'ec1', false);
set role authenticated;
select api.switch_social_account(:'ig', false);
reset role;
update public.content_post_sends set due_at = now() - interval '1 minute' where post_id = :'s1';
set role service_role;
select test.ok(jsonb_array_length(api.social_claim() -> 'sends') = 1, 'only the account still on is used');
reset role;
select test.ok((select status = 'failed' from public.content_post_sends where post_id = :'s1' and account_id = :'ig'), 'the other says why');
select send_id as d2 from public.content_post_sends where post_id = :'s1' and account_id = :'li' \gset
set role service_role;
select api.social_result(:'d2', 'handed', 'buf-2');
select api.social_result(:'d2', 'sent', null, 'https://example.org/l/2');
reset role;
select test.ok((select status = 'scheduled' from public.content_posts where post_id = :'s1'), 'a half-sent post stays open');
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select api.publish_content_post(:'s1', 'https://example.org/l/2');
select api.plan_content_post(app.ist_today() + 6, 'linkedin', 'learn', 'inform', 'A late one', 'none') ->> 'postId' as s2 \gset
select api.link_content_request(:'s2', 'copy', null, true);
select api.link_content_request(:'s2', 'design', null, true);
select api.save_content_details(:'s2', 'Text only', '09:30', array[:'li'], '[]');
reset role;
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select api.approve_content_post(:'s2');
reset role;
update public.content_post_sends set due_at = now() - interval '7 hours' where post_id = :'s2';
set role service_role;
select test.ok(api.social_claim() -> 'sends' = '[]'::jsonb, 'a post hours late is held back, not sent by surprise');
-- An account that Buffer no longer lists is disconnected; an error changes nothing.
select api.social_save_accounts('[{"channelId":"ch-ig","orgId":"org-1","service":"instagram","name":"Synthetic Insta"}]');
select api.social_save_accounts(null, 'The Buffer key was refused.');
reset role;
select test.ok((select disconnected from public.social_accounts where account_id = :'li') and not (select disconnected from public.social_accounts where account_id = :'ig'),
               'accounts follow Buffer');
select test.ok((select problem = 'The Buffer key was refused.' from public.social_connection), 'a problem is shown to the board');
-- Pictures: open posts keep theirs, finished posts and stray uploads are cleared after a day.
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'post-media';
select test.ok(exists (select 1 from app.social_unused_pictures() n where n = 'PK-CA1/one.jpg')
               and exists (select 1 from app.social_unused_pictures() n where n = 'PK-CA1/three.jpg')
               and not exists (select 1 from app.social_unused_pictures() n where n = 'PK-CA1/four.jpg'), 'only pictures nobody needs are cleared');
select test.ok(not app.social_tick(), 'the timer does nothing without the network tools');
