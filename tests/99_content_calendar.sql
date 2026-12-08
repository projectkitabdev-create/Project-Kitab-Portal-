-- =============================================================================
-- Migration 4600: Feature H, the content calendar. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh). Dates are relative to today in India.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('multimedia_visual_communications', 'Multimedia'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('multimedia_visual_communications', 'social_media_marketing', 'Social Media Marketing', 'active'),
  ('multimedia_visual_communications', 'content_writing', 'Content Writing', 'active'),
  ('multimedia_visual_communications', 'graphic_design', 'Graphic Design', 'active'),
  ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('c4c4c4c4-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'c' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 9) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('c4c4c4c4-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'c' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-SM1', 'regular_member', 'social_media_marketing'), (2, 'PK-SM2', 'regular_member', 'social_media_marketing'),
             (3, 'PK-SMH', 'appointed_role', 'social_media_marketing'), (4, 'PK-CW1', 'regular_member', 'content_writing'),
             (5, 'PK-CWH', 'appointed_role', 'content_writing'), (6, 'PK-GDH', 'appointed_role', 'graphic_design'),
             (7, 'PK-GD1', 'regular_member', 'graphic_design'), (8, 'PK-EC1', 'appointed_role', null),
             (9, 'PK-OUT', 'regular_member', 'hr')) v(n, m, t, d);
insert into public.member_departments (member_id, department_id) values
  ('PK-SM1', 'social_media_marketing'), ('PK-SM2', 'social_media_marketing'), ('PK-SMH', 'social_media_marketing'),
  ('PK-CW1', 'content_writing'), ('PK-CWH', 'content_writing'), ('PK-GDH', 'graphic_design'), ('PK-GD1', 'graphic_design'),
  ('PK-OUT', 'hr');
insert into public.role_assignments (member_id, role_code)
select 'PK-' || m, 'regular_member' from unnest(array['SM1', 'SM2', 'SMH', 'CW1', 'CWH', 'GDH', 'GD1', 'EC1', 'OUT']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-SMH', 'department_manager', 'social_media_marketing'), ('PK-CWH', 'department_manager', 'content_writing'),
  ('PK-GDH', 'department_manager', 'graphic_design'), ('PK-EC1', 'executive_council', null);

\set sm1 '{"sub":"c4c4c4c4-0000-0000-0000-000000000001"}'
\set sm2 '{"sub":"c4c4c4c4-0000-0000-0000-000000000002"}'
\set smh '{"sub":"c4c4c4c4-0000-0000-0000-000000000003"}'
\set cw1 '{"sub":"c4c4c4c4-0000-0000-0000-000000000004"}'
\set cwh '{"sub":"c4c4c4c4-0000-0000-0000-000000000005"}'
\set gdh '{"sub":"c4c4c4c4-0000-0000-0000-000000000006"}'
\set gd1 '{"sub":"c4c4c4c4-0000-0000-0000-000000000007"}'
\set ec1 '{"sub":"c4c4c4c4-0000-0000-0000-000000000008"}'
\set out '{"sub":"c4c4c4c4-0000-0000-0000-000000000009"}'

-- =============================================================== PLANNING ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 20, 'instagram', 'impact', 'recruit', 'Drive recap', 'none')$q$,
                         'CONTENT_NOT_AUTHORISED');
select test.expect_error($q$select api.content_calendar()$q$, 'CONTENT_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'cw1', false);
set role authenticated;
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 20, 'instagram', 'impact', 'recruit', 'Drive recap', 'none')$q$,
                         'CONTENT_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 20, 'tiktok', 'impact', 'recruit', 'Drive recap', 'none')$q$,
                         'CONTENT_PLATFORM_INVALID');
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 20, 'instagram', 'impact', 'recruit', 'Drive recap', null)$q$,
                         'CONTENT_SHOWS_PEOPLE_REQUIRED');
select test.expect_error($q$select api.plan_content_post(app.ist_today() - 1, 'instagram', 'impact', 'recruit', 'Drive recap', 'none')$q$,
                         'CONTENT_DATE_INVALID');
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 60, 'instagram', 'impact', 'recruit', 'Drive recap', 'none')$q$,
                         'CONTENT_DATE_INVALID');
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 20, 'instagram', 'impact', 'recruit', 'Drive recap', 'none',
                                                           null, 'PK-SM2')$q$, 'CONTENT_OWNER_INVALID');
select api.plan_content_post(app.ist_today() + 20, 'instagram', 'impact', 'recruit', 'Saturday drive recap', 'children',
                             'Photos from the drive folder') ->> 'postId' as p1 \gset
select api.plan_content_post(app.ist_today() + 21, 'linkedin', 'learn', 'inform', 'Education map part one', 'none') ->> 'postId' as p2 \gset
select test.ok((select owner_member_id from public.content_posts where post_id = :'p1') = 'PK-SM1', 'the planner owns the post');
-- Members cannot write the tables directly.
select test.expect_error(format($q$update public.content_posts set status = 'published' where post_id = %L$q$, :'p1'), 'permission denied');
select test.expect_error($q$insert into public.content_calendar_locks (week_start, locked_by) values (current_date, 'PK-SM1')$q$,
                         'permission denied');
reset role;

select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 22, 'instagram', 'join', 'recruit', 'Bring a friend', 'none',
                                                           null, 'PK-CW1')$q$, 'CONTENT_OWNER_INVALID');
select api.plan_content_post(app.ist_today() + 22, 'instagram', 'join', 'recruit', 'Bring a friend', 'adults', null, 'PK-SM2')
       ->> 'postId' as p3 \gset
reset role;
select test.ok((select owner_member_id from public.content_posts where post_id = :'p3') = 'PK-SM2', 'the Lead can name another SMM member');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-SM2' and event_type = 'content.owner'
                         and action_view = 'calendar'), 'the named owner is told');

-- ============================================================ WHO SEES IT ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select count(*) from public.content_posts) = 0, 'a member outside the three departments sees no posts');
reset role;
select set_config('request.jwt.claims', :'gd1', false);
set role authenticated;
select test.ok((select count(*) from public.content_posts) = 3, 'a Graphic Design member sees the calendar');
select test.ok((select count(*) from api.content_calendar()) = 3, 'the calendar lists every post');
select test.ok(not (select bool_or(can_edit) from api.content_calendar()), 'Graphic Design cannot edit posts');
select test.ok(not (api.content_calendar_context() ->> 'canPlan')::boolean, 'Graphic Design does not plan');
select test.expect_error(format($q$select api.update_content_post(%L, app.ist_today() + 20, 'instagram', 'impact', 'recruit',
                                   'Changed', 'none')$q$, :'p1'), 'CONTENT_POST_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'ec1', false);
set role authenticated;
select test.ok((select count(*) from public.content_posts) = 3, 'the board sees the calendar');
reset role;
select set_config('request.jwt.claims', :'sm2', false);
set role authenticated;
select test.ok((select count(*) from api.content_calendar() where can_edit) = 1, 'an SMM member edits only the posts they own');
select test.expect_error(format($q$select api.drop_content_post(%L, 'Not mine')$q$, :'p1'), 'CONTENT_POST_NOT_FOUND');
reset role;

-- ======================================================== COPY AND DESIGN ==
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.expect_error(format($q$select api.brief_content_post(%L, 'video', 'A brief long enough to pass the check.', app.ist_today() + 5)$q$,
                                :'p1'), 'CONTENT_REQUEST_KIND_INVALID');
select test.expect_error(format($q$select api.brief_content_post(%L, 'copy', 'A brief long enough to pass the check.', app.ist_today() + 30)$q$,
                                :'p1'), 'CONTENT_NEEDED_BY_AFTER_POST');
select api.brief_content_post(:'p1', 'copy', 'Caption for the Saturday drive recap, with a volunteer call to action.',
                              app.ist_today() + 10) ->> 'requestId' as r_copy \gset
select api.brief_content_post(:'p1', 'design', 'Carousel of four drive photos, no faces of children, alt text from CW.',
                              app.ist_today() + 12, 'https://example.org/folder') ->> 'requestId' as r_design \gset
reset role;
select test.ok((select to_department_id from public.department_requests where request_id = :'r_copy') = 'content_writing'
               and (select from_department_id from public.department_requests where request_id = :'r_copy') = 'social_media_marketing',
               'the copy brief is a request from SMM to Content Writing');
select test.ok((select copy_request_id from public.content_posts where post_id = :'p1') = :'r_copy'
               and (select design_request_id from public.content_posts where post_id = :'p1') = :'r_design', 'both requests are linked');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CWH' and event_type = 'request.sent'),
               'the Content Writing head gets the request');

-- A request from another department, or of the wrong kind, cannot be linked.
select set_config('request.jwt.claims', :'cw1', false);
set role authenticated;
select api.send_department_request('content_writing', 'graphic_design', 'design', 'Blog header image',
                                   'A header image for this week''s blog post, landscape.', app.ist_today() + 9) ->> 'requestId' as r_other \gset
reset role;
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.expect_error(format($q$select api.link_content_request(%L, 'design', %L)$q$, :'p2', :'r_other'), 'CONTENT_REQUEST_INVALID');
select test.expect_error(format($q$select api.link_content_request(%L, 'design', %L)$q$, :'p2', :'r_copy'), 'CONTENT_REQUEST_INVALID');
select test.expect_error(format($q$select api.link_content_request(%L, 'copy', %L, true)$q$, :'p2', :'r_copy'), 'CONTENT_REQUEST_INVALID');
select api.link_content_request(:'p2', 'design', null, true);
select test.ok(jsonb_array_length(api.content_calendar_context() -> 'linkable') = 0, 'requests already on a post are not offered again');
reset role;

-- ================================================================ APPROVAL ==
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.expect_error(format($q$select api.approve_content_post(%L)$q$, :'p1'), 'CONTENT_LEAD_ONLY');
reset role;
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select test.expect_error(format($q$select api.approve_content_post(%L)$q$, :'p1'), 'CONTENT_COPY_NOT_DELIVERED');
select test.expect_error(format($q$select api.approve_content_post(%L)$q$, :'p2'), 'CONTENT_COPY_NOT_DELIVERED');
reset role;
-- Content Writing and Graphic Design deliver.
select set_config('request.jwt.claims', :'cwh', false);
set role authenticated;
select api.accept_department_request(:'r_copy', 'PK-CW1');
reset role;
select set_config('request.jwt.claims', :'cw1', false);
set role authenticated;
select api.deliver_department_request(:'r_copy', 'Caption and alt text are in the folder.');
reset role;
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select test.expect_error(format($q$select api.approve_content_post(%L)$q$, :'p1'), 'CONTENT_DESIGN_NOT_DELIVERED');
reset role;
select set_config('request.jwt.claims', :'gdh', false);
set role authenticated;
select api.accept_department_request(:'r_design', 'PK-GD1');
reset role;
select set_config('request.jwt.claims', :'gd1', false);
set role authenticated;
select api.deliver_department_request(:'r_design', 'Four slides exported.', 'https://example.org/final');
reset role;
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select api.approve_content_post(:'p1', 'Tone and facts checked');
select test.expect_error(format($q$select api.approve_content_post(%L)$q$, :'p1'), 'CONTENT_NOT_PLANNED');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-SM1' and event_type = 'content.approved'
                         and body like '%Confirm consent%'), 'the owner is told consent is still needed');

-- Approved posts are not edited; only the Lead sends them back.
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.expect_error(format($q$select api.update_content_post(%L, app.ist_today() + 20, 'instagram', 'impact', 'recruit',
                                   'Saturday drive recap', 'children')$q$, :'p1'), 'CONTENT_NOT_PLANNED');
select test.expect_error(format($q$select api.send_back_content_post(%L, 'Please change it')$q$, :'p1'), 'CONTENT_LEAD_ONLY');

-- ================================================================= CONSENT ==
select test.expect_error(format($q$select api.schedule_content_post(%L)$q$, :'p1'), 'CONTENT_CONSENT_REQUIRED');
select test.expect_error(format($q$select api.confirm_content_consent(%L, 'Forms in the drive folder', null, true)$q$, :'p1'),
                         'CONTENT_CHILD_CONSENT_LEAD_ONLY');
reset role;
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select test.expect_error(format($q$select api.confirm_content_consent(%L, 'Forms in the drive folder')$q$, :'p1'),
                         'CONTENT_CHILD_DETAILS_UNCONFIRMED');
select test.expect_error(format($q$select api.confirm_content_consent(%L, 'Forms', 'http://example.org', true)$q$, :'p1'),
                         'CONTENT_LINK_INVALID');
select test.expect_error(format($q$select api.confirm_content_consent(%L, 'Forms in the drive folder')$q$, :'p2'),
                         'CONTENT_CONSENT_NOT_NEEDED');
select api.confirm_content_consent(:'p1', 'Guardian forms in the drive folder', 'https://example.org/consent', true);
reset role;
-- Adults: the owner confirms.
select set_config('request.jwt.claims', :'sm2', false);
set role authenticated;
select api.confirm_content_consent(:'p3', 'Volunteers signed the photo form');
-- Changing who the post shows clears the check.
select (api.update_content_post(:'p3', app.ist_today() + 22, 'instagram', 'join', 'recruit', 'Bring a friend', 'children')
        ->> 'consentCleared') as cleared \gset
select test.ok(:'cleared' = 'true', 'changing who the post shows clears consent');
reset role;
select test.ok((select consent_confirmed_at from public.content_posts where post_id = :'p3') is null, 'the consent record is gone');

-- ======================================================== SCHEDULE TO RESULTS ==
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.expect_error(format($q$select api.publish_content_post(%L, 'https://example.org/p/1')$q$, :'p1'), 'CONTENT_NOT_SCHEDULED');
select api.schedule_content_post(:'p1');
select test.expect_error(format($q$select api.record_content_results(%L, 100)$q$, :'p1'), 'CONTENT_NOT_PUBLISHED');
select test.expect_error(format($q$select api.publish_content_post(%L, 'not a link')$q$, :'p1'), 'CONTENT_LINK_INVALID');
select api.publish_content_post(:'p1', 'https://example.org/p/1');
select test.expect_error(format($q$select api.record_content_results(%L, -5)$q$, :'p1'), 'CONTENT_RESULTS_INVALID');
select test.expect_error(format($q$select api.record_content_results(%L, null)$q$, :'p1'), 'CONTENT_RESULTS_INVALID');
select api.record_content_results(:'p1', 1200, 40, 12, 30, 9, 'Good for volunteer clicks');
select test.expect_error(format($q$select api.drop_content_post(%L, 'Too late now')$q$, :'p1'), 'CONTENT_ALREADY_CLOSED');
reset role;
select test.ok((select form_clicks from public.content_posts where post_id = :'p1') = 9, 'results are on the post');
select test.ok((select count(*) from public.content_post_events where post_id = :'p1') = 8, 'every step is kept');

-- Send back from scheduled.
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select api.link_content_request(:'p2', 'copy', null, true);
select api.approve_content_post(:'p2');
select api.send_back_content_post(:'p2', 'Swap the order with next week');
select test.ok((select status from api.content_calendar() where post_id = :'p2') = 'planned', 'a sent-back post is Planned again');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-SM1' and event_type = 'content.sent_back'),
               'the owner is told it was sent back');

-- ================================================================== LOCKING ==
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.expect_error($q$select api.lock_content_weeks(app.content_week_start(app.ist_today()))$q$, 'CONTENT_LEAD_ONLY');
reset role;
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select test.expect_error($q$select api.lock_content_weeks(app.content_week_start(app.ist_today()) + 1)$q$, 'CONTENT_WEEK_INVALID');
select test.expect_error($q$select api.lock_content_weeks(app.content_week_start(app.ist_today()) - 7)$q$, 'CONTENT_WEEK_INVALID');
select api.lock_content_weeks(app.content_week_start(app.ist_today()));
reset role;
select test.ok((select count(*) from public.content_calendar_locks) = 2, 'a lock covers the week and the week after');
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.expect_error($q$select api.plan_content_post(app.ist_today() + 1, 'instagram', 'impact', 'thank', 'Thank you post', 'none')$q$,
                         'CONTENT_WEEK_LOCKED');
select test.expect_error(format($q$select api.update_content_post(%L, app.ist_today() + 1, 'linkedin', 'learn', 'inform',
                                   'Education map part one', 'none')$q$, :'p2'), 'CONTENT_WEEK_LOCKED');
reset role;
select set_config('request.jwt.claims', :'smh', false);
set role authenticated;
select api.plan_content_post(app.ist_today() + 1, 'instagram', 'impact', 'thank', 'Thank you post', 'none') ->> 'postId' as p4 \gset
select test.ok(:'p4' is not null, 'the Lead can plan in a locked week');
select test.ok((select week_locked from api.content_calendar() where post_id = :'p4'), 'posts in locked weeks are flagged');
select api.drop_content_post(:'p4', 'Merged into the recap');
reset role;
select test.ok((select status from public.content_posts where post_id = :'p4') = 'dropped', 'a dropped post keeps its reason');
