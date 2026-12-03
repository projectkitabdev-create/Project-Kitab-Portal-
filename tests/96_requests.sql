-- =============================================================================
-- Migration 2500: cross-department requests (feature B).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('multimedia', 'Multimedia'), ('operations', 'Operations');
insert into public.departments (division_id, department_id, name, status) values
  ('multimedia', 'cw', 'Content Writing', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active'), ('operations', 'vm', 'Volunteer Management', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('96969696-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'r' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-CWM', '96969696-0000-0000-0000-000000000001', 'Synthetic Writer',      'r1@example.org', 'regular_member', 'active', 'tier_1', 'cw', now()),
  ('PK-CWH', '96969696-0000-0000-0000-000000000002', 'Synthetic CW Head',     'r2@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-GDH', '96969696-0000-0000-0000-000000000003', 'Synthetic Design Lead', 'r3@example.org', 'appointed_role', 'active', null,     'gd', now()),
  ('PK-GDM', '96969696-0000-0000-0000-000000000004', 'Synthetic Designer',    'r4@example.org', 'regular_member', 'active', 'tier_1', 'gd', now()),
  ('PK-OUT', '96969696-0000-0000-0000-000000000005', 'Synthetic Volunteer',   'r5@example.org', 'regular_member', 'active', 'tier_1', 'vm', now()),
  ('PK-IO',  '96969696-0000-0000-0000-000000000006', 'Synthetic IO',          'r6@example.org', 'appointed_role', 'active', null,     'vm', now());
insert into public.member_departments (member_id, department_id) values
  ('PK-CWM', 'cw'), ('PK-CWH', 'cw'), ('PK-GDH', 'gd'), ('PK-GDM', 'gd'), ('PK-OUT', 'vm'), ('PK-IO', 'vm');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-CWM', 'PK-CWH', 'PK-GDH', 'PK-GDM', 'PK-OUT', 'PK-IO']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-CWH', 'department_manager', 'cw'), ('PK-GDH', 'department_director', 'gd'), ('PK-IO', 'integrated_operations', null);

-- ============================================================ WORKING DAYS ==
select test.ok(app.next_working_day_end('2026-12-03 10:00+05:30') = '2026-12-05 00:00+05:30', 'sent Thursday: due by the end of Friday');
select test.ok(app.next_working_day_end('2026-12-04 23:30+05:30') = '2026-12-08 00:00+05:30', 'sent Friday: due by the end of Monday');
select test.ok(app.next_working_day_end('2026-12-05 12:00+05:30') = '2026-12-08 00:00+05:30', 'sent Saturday: due by the end of Monday');

-- ================================================================= SENDING ==
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error($q$select api.send_department_request('cw', 'gd', 'design', 'Carousel for Childrens Day', 'Five slides, copy attached in the folder.', current_date + 7)$q$,
                         'REQUEST_FROM_NOT_YOUR_DEPARTMENT');
reset role;

select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.send_department_request('cw', 'cw', 'copy', 'Same department', 'Requests go to another department only.', current_date + 7)$q$, 'REQUEST_DEPARTMENT_INVALID');
select test.expect_error($q$select api.send_department_request('cw', 'gd', 'logo', 'Unknown kind', 'This kind of request does not exist.', current_date + 7)$q$, 'REQUEST_KIND_INVALID');
select test.expect_error($q$select api.send_department_request('cw', 'gd', 'design', 'Short brief', 'Too short.', current_date + 7)$q$, 'REQUEST_BRIEF_REQUIRED');
select test.expect_error($q$select api.send_department_request('cw', 'gd', 'design', 'In the past', 'Needed yesterday, which is not possible.', current_date - 1)$q$, 'REQUEST_NEEDED_BY_INVALID');
select test.expect_error($q$select api.send_department_request('cw', 'gd', 'design', 'Bad link', 'The link must start with https.', current_date + 7, 'http://example.org')$q$, 'REQUEST_LINK_INVALID');
select (api.send_department_request('cw', 'gd', 'design', 'Carousel for Children''s Day', 'Five slides. Final copy and alt text are in the folder.',
                                   current_date + 7, 'https://example.org/folder') ->> 'requestId') as req \gset
select (api.send_department_request('cw', 'gd', 'design', 'Poster for the library drive', 'A4 poster with the date, place and a QR code to the form.',
                                   current_date + 10) ->> 'requestId') as req2 \gset
reset role;
select test.ok((select status = 'sent' and reply_due_at = app.next_working_day_end(sent_at) and link_url = 'https://example.org/folder'
                from public.department_requests where request_id = :'req'), 'sent, with a reply due by the end of the next working day');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'req' and recipient_member_id = 'PK-GDH'
                and event_type = 'request.sent'), 'the receiving department head is told');

-- ============================================================== VISIBILITY ==
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.department_requests), 'someone outside both departments sees nothing');
reset role;
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) = 2 from public.department_requests), 'members of the receiving department see its requests');
select test.expect_error(format('select api.accept_department_request(%L, %L)', :'req', 'PK-GDM'), 'REQUEST_RECEIVING_HEADS_ONLY');
select test.expect_error(format('update public.department_requests set status = %L where request_id = %L', 'delivered', :'req'), 'permission denied');
reset role;
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((select count(*) = 2 from public.department_requests), 'organisation-wide work readers see every request');
reset role;

-- ======================================================= RETURN AND RESEND ==
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format('select api.return_department_request(%L, %L)', :'req', 'The sending head cannot return it.'), 'REQUEST_RECEIVING_HEADS_ONLY');
reset role;
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format('select api.return_department_request(%L, %L)', :'req', 'No.'), 'REQUEST_RETURN_REASON_REQUIRED');
select test.ok((api.return_department_request(:'req', 'The alt text for slides 4 and 5 is missing.') ->> 'ok')::boolean, 'the Design Lead sends it back, saying what is missing');
select test.expect_error(format('select api.accept_department_request(%L, %L)', :'req', 'PK-GDM'), 'REQUEST_NOT_WAITING');
reset role;
select test.ok((select status = 'returned' and replied_at is not null from public.department_requests where request_id = :'req'), 'it is returned and the reply is timed');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'req' and recipient_member_id = 'PK-CWM'
                and event_type = 'request.returned' and body like '%alt text%'), 'the requester hears why');

select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format('select api.resend_department_request(%L, %L, %L::date)', :'req', 'Someone else editing the brief here.', current_date + 7), 'REQUEST_REQUESTER_ONLY');
reset role;
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.resend_department_request(:'req', 'Five slides. Final copy and alt text for all five slides are in the folder.', current_date + 8,
                                              'https://example.org/folder') ->> 'ok')::boolean, 'the requester fixes the brief and sends it again');
reset role;
select test.ok((select status = 'sent' and replied_at is null and return_reason is null and needed_by = current_date + 8
                from public.department_requests where request_id = :'req'), 'a new reply clock starts');

-- ======================================================= ACCEPT AND DELIVER ==
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select array_agg(member_id order by member_id) from api.request_owner_options(:'req')) = array['PK-GDH', 'PK-GDM'],
               'the owner is chosen from the receiving department');
select test.expect_error(format('select api.accept_department_request(%L, %L)', :'req', 'PK-OUT'), 'REQUEST_OWNER_INVALID');
select test.ok((api.accept_department_request(:'req', 'PK-GDM', 'Template work, so no concept round.') ->> 'ok')::boolean, 'the Design Lead accepts and names an owner');
reset role;
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'req' and recipient_member_id = 'PK-GDM'
                and event_type = 'request.owner'), 'the owner is told');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'req' and recipient_member_id = 'PK-CWM'
                and event_type = 'request.accepted'), 'the requester is told');

select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format('select api.request_owner_options(%L)', :'req'), 'REQUEST_RECEIVING_HEADS_ONLY');
select test.expect_error(format('select api.deliver_department_request(%L, %L)', :'req', 'Delivering my own request.'), 'REQUEST_OWNER_ONLY');
reset role;
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format('select api.deliver_department_request(%L, %L)', :'req', 'Ok'), 'REQUEST_DELIVERY_NOTE_REQUIRED');
select test.expect_error(format('select api.deliver_department_request(%L, %L, %L)', :'req', 'Five slides exported.', 'ftp://files'), 'REQUEST_LINK_INVALID');
select test.ok((api.deliver_department_request(:'req', 'Five slides exported at 1080 by 1350, alt text attached.', 'https://example.org/final') ->> 'ok')::boolean,
               'the owner delivers it with a link');
reset role;
select test.ok((select status = 'delivered' and delivery_url = 'https://example.org/final' from public.department_requests where request_id = :'req'),
               'it is delivered');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'req' and recipient_member_id = 'PK-CWM'
                and event_type = 'request.delivered'), 'the requester hears it is delivered');

-- ================================================================ WITHDRAW ==
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format('select api.withdraw_department_request(%L, %L)', :'req', 'Too late to withdraw.'), 'REQUEST_ALREADY_CLOSED');
reset role;
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format('select api.withdraw_department_request(%L, %L)', :'req2', 'Not mine to withdraw.'), 'REQUEST_REQUESTER_ONLY');
reset role;
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.withdraw_department_request(:'req2', 'The library drive moved to January.') ->> 'ok')::boolean,
               'a head of the sending department can withdraw a request');
reset role;
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'req2' and recipient_member_id = 'PK-GDH'
                and event_type = 'request.withdrawn'), 'the receiving head is told it was withdrawn');

-- ============================================================ HISTORY/AUDIT ==
select test.ok((select array_agg(kind order by created_at) from public.department_request_events where request_id = :'req')
                 = array['sent', 'returned', 'resent', 'accepted', 'delivered'], 'the history keeps every step in order');
select test.ok((select count(*) = 7 from public.audit_log where module = 'requests'), 'every step is audited');
set role authenticated;
select test.expect_error($q$select app.locked_request('x')$q$, 'permission denied');
select test.expect_error($q$select * from app.department_heads('gd')$q$, 'permission denied');
reset role;

-- ============================================================ LIST WITH NAMES ==
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select requester_name = 'Synthetic Writer' and owner_name = 'Synthetic Designer' from api.my_department_requests() where request_id = :'req'),
               'the list carries the requester''s and owner''s names');
select test.ok((select count(*) = 0 from public.members where member_id = 'PK-GDM'), 'member rows themselves stay private');
reset role;
select set_config('request.jwt.claims', '{"sub":"96969696-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((select count(*) = 0 from api.my_department_requests()), 'the list shows nothing to someone outside both departments');
reset role;
