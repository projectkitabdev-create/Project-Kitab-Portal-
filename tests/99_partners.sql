-- =============================================================================
-- Migration 4400: Feature D, the partner register. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh). Dates are relative to today in India.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values
  ('pr_outreach', 'PR and Outreach'), ('expansions', 'Expansions'), ('programs_education', 'Programmes'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('pr_outreach', 'pr_outreach', 'PR and Outreach', 'active'), ('expansions', 'mumbai_team', 'Mumbai Team', 'active'),
  ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'), ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('a1a1a1a1-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'p' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 10) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('a1a1a1a1-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'p' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-PR1', 'regular_member', 'pr_outreach'), (2, 'PK-PRH', 'appointed_role', 'pr_outreach'),
             (3, 'PK-EXP', 'regular_member', 'mumbai_team'), (4, 'PK-VMH', 'appointed_role', 'volunteer_management'),
             (5, 'PK-VM1', 'regular_member', 'volunteer_management'), (6, 'PK-HR', 'appointed_role', 'hr'),
             (7, 'PK-EC1', 'appointed_role', null), (8, 'PK-EC2', 'appointed_role', null),
             (9, 'PK-IO', 'appointed_role', null), (10, 'PK-OUT', 'regular_member', 'hr')) v(n, m, t, d);
insert into public.member_departments (member_id, department_id) values
  ('PK-PR1', 'pr_outreach'), ('PK-PRH', 'pr_outreach'), ('PK-EXP', 'mumbai_team'), ('PK-VMH', 'volunteer_management'),
  ('PK-VM1', 'volunteer_management'), ('PK-HR', 'hr'), ('PK-OUT', 'hr');
insert into public.role_assignments (member_id, role_code)
select 'PK-' || m, 'regular_member' from unnest(array['PR1', 'PRH', 'EXP', 'VMH', 'VM1', 'HR', 'EC1', 'EC2', 'IO', 'OUT']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-PRH', 'department_manager', 'pr_outreach'), ('PK-VMH', 'department_manager', 'volunteer_management'),
  ('PK-HR', 'hr_admin', null), ('PK-EC1', 'executive_council', null), ('PK-EC2', 'executive_council', null),
  ('PK-IO', 'integrated_operations', null);

\set pr1 '{"sub":"a1a1a1a1-0000-0000-0000-000000000001"}'
\set prh '{"sub":"a1a1a1a1-0000-0000-0000-000000000002"}'
\set exp '{"sub":"a1a1a1a1-0000-0000-0000-000000000003"}'
\set vmh '{"sub":"a1a1a1a1-0000-0000-0000-000000000004"}'
\set vm1 '{"sub":"a1a1a1a1-0000-0000-0000-000000000005"}'
\set hr  '{"sub":"a1a1a1a1-0000-0000-0000-000000000006"}'
\set io  '{"sub":"a1a1a1a1-0000-0000-0000-000000000009"}'
\set out '{"sub":"a1a1a1a1-0000-0000-0000-000000000010"}'

-- ================================================================= ADDING ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error($q$select api.add_partner('Green Valley School', 'school', 'Pune')$q$, 'PARTNER_NOT_AUTHORISED');
select test.expect_error($q$select api.partner_board()$q$, 'PARTNER_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'vm1', false);
set role authenticated;
select test.expect_error($q$select api.add_partner('Green Valley School', 'school', 'Pune')$q$, 'PARTNER_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error($q$select api.add_partner('Green Valley School', 'castle', 'Pune')$q$, 'PARTNER_KIND_INVALID');
select test.expect_error($q$select api.add_partner('G', 'school', 'Pune')$q$, 'PARTNER_NAME_INVALID');
select api.add_partner('Green Valley School', 'school', 'Pune', 'Large primary school near our Pune volunteers') ->> 'partnerId' as p1 \gset
select test.ok((select owner_member_id from public.partners where partner_id = :'p1') = 'PK-PR1', 'the adder owns the partner');
select test.ok((select count(*) from api.partner_duplicates('green valley school', 'PUNE')) = 1, 'the duplicate check ignores case and spaces');
select test.ok((select count(*) from api.partner_duplicates('Green Valley', 'Pune')) = 1, 'a very similar name is shown too');
select test.ok((select count(*) from api.partner_duplicates('Green Valley School', 'Mumbai')) = 0, 'another city is not a duplicate');
select test.expect_error($q$select api.add_partner('Green-Valley school', 'school', 'pune')$q$, 'PARTNER_POSSIBLE_DUPLICATE');
select api.add_partner('Green-Valley school', 'school', 'pune', null, null, true) ->> 'partnerId' as p_dup \gset
select test.ok(:'p_dup' is not null, 'the adder can confirm a partner is new');
select test.expect_error($q$select api.add_partner('Sunrise NGO', 'ngo', 'Mumbai', null, 'PK-EXP')$q$, 'PARTNER_OWNER_INVALID');
-- Members cannot write the tables directly.
select test.expect_error(format($q$update public.partners set stage = 9 where partner_id = %L$q$, :'p1'), 'permission denied');
reset role;

select set_config('request.jwt.claims', :'prh', false);
set role authenticated;
select test.expect_error($q$select api.add_partner('Sunrise NGO', 'ngo', 'Mumbai', null, 'PK-VM1')$q$, 'PARTNER_OWNER_INVALID');
select api.add_partner('Sunrise NGO', 'ngo', 'Mumbai', null, 'PK-EXP') ->> 'partnerId' as p2 \gset
reset role;
select test.ok((select owner_member_id from public.partners where partner_id = :'p2') = 'PK-EXP', 'a head can name another register member as owner');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-EXP' and event_type = 'partner.owner'
                         and action_view = 'partners'), 'the named owner is told');

-- ============================================================ WHO SEES IT ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select count(*) from public.partners) = 0, 'a member outside the register sees no partners');
reset role;
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.ok((select count(*) from public.partners) = 0, 'Volunteer Management heads do not see early-stage partners');
reset role;
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.ok((select count(*) from public.partners) = 3, 'an Expansions member sees the whole register');
reset role;
select set_config('request.jwt.claims', :'io', false);
set role authenticated;
select test.ok((select count(*) from public.partners) = 3, 'an Integrated Operations role sees the whole register');
select test.ok((select count(*) from api.partner_board()) = 3, 'the board lists every partner for the register');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((select count(*) from public.partners) = 3, 'HR reads every partner');
reset role;

-- ================================================================= STAGES ==
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.move_partner_stage(%L, 3)$q$, :'p1'), 'PARTNER_STAGE_INVALID');
select api.move_partner_stage(:'p1', 2);
select api.move_partner_stage(:'p1', 3);
select test.expect_error(format($q$select api.move_partner_stage(%L, 4)$q$, :'p1'), 'PARTNER_CONTACT_REQUIRED');

-- The interaction log.
select test.expect_error(format($q$select api.log_partner_interaction(%L, 'call', app.ist_today() + 1, 'Spoke to the head teacher')$q$, :'p1'),
                         'PARTNER_INTERACTION_DATE_INVALID');
select test.expect_error(format($q$select api.log_partner_interaction(%L, 'fax', app.ist_today(), 'Spoke to the head teacher')$q$, :'p1'),
                         'PARTNER_INTERACTION_KIND_INVALID');
select test.expect_error(format($q$select api.log_partner_interaction(%L, 'call', app.ist_today(), 'Spoke to the head teacher')$q$, :'p1'),
                         'PARTNER_NEXT_STEP_REQUIRED');
select test.expect_error(format($q$select api.log_partner_interaction(%L, 'meeting', app.ist_today(), 'Met the head teacher')$q$, :'p1'),
                         'PARTNER_MEETING_FOLLOW_UP_REQUIRED');
select test.expect_error(format($q$select api.log_partner_interaction(%L, 'meeting', app.ist_today(), 'Met the head teacher',
                                  'Send the proposal deck', app.ist_today() + 30)$q$, :'p1'), 'PARTNER_MEETING_FOLLOW_UP_LATE');
select api.log_partner_interaction(:'p1', 'call', app.ist_today() - 1, 'Spoke to the head teacher', 'Book a meeting', app.ist_today() + 5)
       ->> 'loggedLate' as late1 \gset
select test.ok(:'late1' = 'false', 'a contact logged the next day is on time');
select api.log_partner_interaction(:'p1', 'meeting', app.ist_today(), 'Met the head teacher and two teachers',
                                   'Send the proposal deck', app.ist_today() + 2);
select api.log_partner_interaction(:'p1', 'email', app.ist_today() - 5, 'Sent our introduction letter') ->> 'loggedLate' as late2 \gset
select test.ok(:'late2' = 'true', 'a contact logged days later is flagged late');
select test.ok((select next_step from public.partners where partner_id = :'p1') = 'Send the proposal deck',
               'the latest next step stays on the partner');
select api.move_partner_stage(:'p1', 4);
select api.move_partner_stage(:'p1', 5);
select test.expect_error(format($q$select api.move_partner_stage(%L, 4)$q$, :'p1'), 'PARTNER_BACK_NOTE_REQUIRED');
select api.move_partner_stage(:'p1', 4, 'The proposal needs a new timetable');
select api.move_partner_stage(:'p1', 5);
reset role;
select test.ok((select count(*) from public.partner_events where partner_id = :'p1' and kind = 'stage') = 6, 'every stage move is kept');

-- A register member who is not the owner or a head cannot change it.
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.expect_error(format($q$select api.move_partner_stage(%L, 6)$q$, :'p1'), 'PARTNER_NOT_FOUND');
select test.expect_error(format($q$select api.set_partner_next_step(%L, 'Call again', app.ist_today() + 3)$q$, :'p1'), 'PARTNER_NOT_FOUND');
reset role;
-- A head can.
select set_config('request.jwt.claims', :'prh', false);
set role authenticated;
select test.expect_error(format($q$select api.set_partner_next_step(%L, 'Call again', app.ist_today() - 1)$q$, :'p1'),
                         'PARTNER_NEXT_STEP_DATE_INVALID');
select api.set_partner_next_step(:'p1', 'Send the revised proposal', app.ist_today() + 3);
reset role;

-- =============================================================== CONTACTS ==
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.save_partner_contact(%L, null, 'Head Teacher', 'Principal', null, 'not-an-email', true)$q$, :'p1'),
                         'PARTNER_EMAIL_INVALID');
select test.expect_error(format($q$select api.save_partner_contact(%L, null, 'Head Teacher', 'Principal', 'call me', null, true)$q$, :'p1'),
                         'PARTNER_PHONE_INVALID');
select api.save_partner_contact(:'p1', null, 'Synthetic Head Teacher', 'Principal', '+91 90000 00000', 'Head@Example.org', true)
       ->> 'contactId' as c1 \gset
select test.ok((select count(*) from public.partner_contacts) = 1, 'the owner sees the contact');
reset role;
select test.ok((select email from public.partner_contacts where contact_id = :'c1') = 'head@example.org', 'emails are kept in lower case');
select test.ok(not exists (select 1 from public.audit_log where event_type = 'partner.contact_saved' and details::text like '%example.org%'),
               'the audit log keeps no contact details');
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.ok((select count(*) from public.partners) = 1, 'Volunteer Management heads see partners from stage 5');
select test.ok((select count(*) from public.partner_contacts) = 0, 'but not their contacts before stage 7');
reset role;
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.ok((select count(*) from public.partner_contacts) = 0, 'a register member who is not the owner or a head sees no contacts');
select test.ok(api.partner_detail(:'p1') -> 'contacts' = 'null'::jsonb, 'the record leaves contacts out for them');
reset role;
select set_config('request.jwt.claims', :'io', false);
set role authenticated;
select test.ok((select count(*) from public.partner_contacts) = 0, 'an IO member who is not a head sees no contacts');
reset role;
select set_config('request.jwt.claims', :'prh', false);
set role authenticated;
select test.ok((select count(*) from public.partner_contacts) = 1, 'a department head sees contacts');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((select count(*) from public.partner_contacts) = 1, 'HR sees contacts');
reset role;

-- ======================================================== CAPACITY (5->6) ==
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.update_partner(%L, 'Green Valley School', 'school', 'Pune', null, '8-12', 120, -1, 'Saturdays')$q$, :'p1'),
                         'PARTNER_NUMBER_INVALID');
select api.update_partner(:'p1', 'Green Valley School', 'school', 'Pune', null, '8 to 12', 120, 10, 'Saturdays');
select test.ok(api.partner_detail(:'p1') -> 'partner' ->> 'next_block' = 'PARTNER_CAPACITY_REQUIRED', 'the record says what the next stage needs');
select test.expect_error(format($q$select api.move_partner_stage(%L, 6)$q$, :'p1'), 'PARTNER_CAPACITY_REQUIRED');
reset role;

insert into public.department_requests (request_id, from_department_id, to_department_id, kind, title, brief, needed_by,
       requested_by_member_id, reply_due_at)
values ('REQ-T1', 'pr_outreach', 'volunteer_management', 'volunteers', 'Volunteers for Green Valley',
        'Fifteen volunteers on Saturdays for reading sessions.', app.ist_today() + 20, 'PK-PR1', now() + interval '1 day'),
       ('REQ-T2', 'pr_outreach', 'hr', 'other', 'Something unrelated', 'A request to HR that is not about volunteers.',
        app.ist_today() + 20, 'PK-PR1', now() + interval '1 day');

select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.link_partner('request', 'REQ-T1', %L)$q$, :'p1'), 'PARTNER_LINK_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.link_partner('email', 'REQ-T1', %L)$q$, :'p1'), 'PARTNER_LINK_KIND_INVALID');
select api.link_partner('request', 'REQ-T1', :'p1');
select api.link_partner('request', 'REQ-T2', :'p1');
reset role;
select test.ok((select partner_id from public.department_requests where request_id = 'REQ-T1') = :'p1', 'a request names its partner');

select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.expect_error(format($q$select api.confirm_partner_capacity(%L, 'REQ-T1', 15)$q$, :'p1'), 'PARTNER_CAPACITY_REQUEST_NOT_ACCEPTED');
select test.expect_error(format($q$select api.confirm_partner_capacity(%L, 'REQ-T2', 15)$q$, :'p1'), 'PARTNER_CAPACITY_REQUEST_INVALID');
reset role;
update public.department_requests set status = 'accepted', owner_member_id = 'PK-VM1', replied_at = now() where request_id = 'REQ-T1';
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.confirm_partner_capacity(%L, 'REQ-T1', 15)$q$, :'p1'), 'PARTNER_CAPACITY_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'vm1', false);
set role authenticated;
select test.expect_error(format($q$select api.confirm_partner_capacity(%L, 'REQ-T1', 14)$q$, :'p1'), 'PARTNER_CAPACITY_TOO_LOW');
reset role;
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select api.confirm_partner_capacity(:'p1', 'REQ-T1', 15);
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-PR1' and event_type = 'partner.capacity'),
               'the owner hears capacity is confirmed');

-- ======================================================= AGREEMENT (6->7) ==
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select api.move_partner_stage(:'p1', 6);
select test.expect_error(format($q$select api.move_partner_stage(%L, 7)$q$, :'p1'), 'PARTNER_AGREEMENT_REQUIRED');
select test.expect_error(format($q$select api.record_partner_agreement(%L, 'http://example.org/letter')$q$, :'p1'), 'PARTNER_LINK_INVALID');
select test.expect_error(format($q$select api.send_partner_mou(%L, 'https://example.org/draft', 'An MoU for weekly reading sessions at the school.')$q$, :'p1'),
                         'EXEC_POLICY_NOT_CONFIGURED');
reset role;
insert into public.governance_policies (version, appointment_approvals_required, council_appointment_approvals_required,
       decision_quorum_percent, decision_approval_percent, founder_signoff_major_decisions, proposal_id, approved_by_member_id)
values (1, 1, 2, 50, 51, true, 'EGP-SEED', 'PK-EC1');
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.send_partner_mou(%L, 'https://example.org/draft', 'Too short')$q$, :'p1'),
                         'PARTNER_MOU_SUMMARY_INVALID');
select api.send_partner_mou(:'p1', 'https://example.org/draft', 'An MoU for weekly reading sessions at the school.') ->> 'decisionId' as d1 \gset
select test.expect_error(format($q$select api.send_partner_mou(%L, 'https://example.org/draft', 'An MoU for weekly reading sessions at the school.')$q$, :'p1'),
                         'PARTNER_MOU_IN_PROGRESS');
select test.expect_error(format($q$select api.record_partner_agreement(%L, 'https://example.org/letter')$q$, :'p1'), 'PARTNER_MOU_IN_PROGRESS');
select test.expect_error(format($q$select api.record_partner_mou_signed(%L, 'https://example.org/signed', app.ist_today() + 20)$q$, :'p1'),
                         'PARTNER_MOU_NOT_APPROVED');
reset role;
select test.ok((select category from public.council_decisions where decision_id = :'d1') = 'partnership', 'the MoU is a Council partnership decision');
select test.ok((select count(*) from public.notifications where event_type = 'executive.resolution_opened') = 2, 'every Council member hears of it');
update public.council_decisions set status = 'approved', resolved_at = now() where decision_id = :'d1';
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.record_partner_mou_signed(%L, 'https://example.org/signed', app.ist_today() - 1)$q$, :'p1'),
                         'PARTNER_MOU_END_INVALID');
select api.record_partner_mou_signed(:'p1', 'https://example.org/signed', app.ist_today() + 20);
select api.move_partner_stage(:'p1', 7);
reset role;
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.ok((select count(*) from public.partner_contacts) = 1, 'Volunteer Management heads see contacts from stage 7');
reset role;

-- ========================================================== LAUNCH (7->8) ==
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.move_partner_stage(%L, 8)$q$, :'p1'), 'PARTNER_LAUNCH_INCOMPLETE');
select test.expect_error(format($q$select api.set_partner_launch(%L, 'volunteers', 'not_needed')$q$, :'p1'), 'PARTNER_LAUNCH_ITEM_REQUIRED');
select test.expect_error(format($q$select api.set_partner_launch(%L, 'catering', 'done')$q$, :'p1'), 'PARTNER_LAUNCH_ITEM_INVALID');
select api.set_partner_launch(:'p1', 'volunteers', 'done');
select api.set_partner_launch(:'p1', 'curriculum', 'done');
select api.set_partner_launch(:'p1', 'expansions', 'not_needed');
select api.set_partner_launch(:'p1', 'social', 'done');
select api.set_partner_launch(:'p1', 'social', null);
select test.expect_error(format($q$select api.move_partner_stage(%L, 8)$q$, :'p1'), 'PARTNER_LAUNCH_INCOMPLETE');
select api.set_partner_launch(:'p1', 'social', 'not_needed');
select api.move_partner_stage(:'p1', 8);
select test.ok((select mou_ending and not checkin_due from api.partner_board() where partner_id = :'p1'),
               'an MoU ending within 30 days is flagged; a new active partner needs no check-in yet');
reset role;
update public.partners set last_checkin_on = app.ist_today() - 40 where partner_id = :'p1';
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.ok((select checkin_due from api.partner_board() where partner_id = :'p1'), 'an active partner without a check-in for 31 days is flagged');
select api.log_partner_interaction(:'p1', 'visit', app.ist_today(), 'Monthly visit during the reading session');
select test.ok((select not checkin_due from api.partner_board() where partner_id = :'p1'), 'a logged contact with an active partner is a check-in');
-- Needing more volunteers than were confirmed for undoes the capacity check.
select api.update_partner(:'p1', 'Green Valley School', 'school', 'Pune', null, '8 to 12', 150, 20, 'Saturdays');
reset role;
select test.ok((select capacity_confirmed_at is null from public.partners where partner_id = :'p1'), 'capacity is cleared when the need outgrows it');

-- ================================================== HANDOVER, CLOSE, OPEN ==
select set_config('request.jwt.claims', :'prh', false);
set role authenticated;
select test.expect_error(format($q$select api.hand_over_partner(%L, 'PK-VM1', 'Moving to Volunteer Management')$q$, :'p1'), 'PARTNER_OWNER_INVALID');
select test.expect_error(format($q$select api.hand_over_partner(%L, 'PK-EXP', '')$q$, :'p1'), 'PARTNER_HANDOVER_NOTE_REQUIRED');
select api.hand_over_partner(:'p1', 'PK-EXP', 'Expansions is opening Pune and will run it');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-EXP' and event_type = 'partner.owner'
                         and related_record_id = :'p1'), 'the new owner is told');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-PR1' and event_type = 'partner.handover'), 'the old owner is told');
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.set_partner_next_step(%L, 'Call again', app.ist_today() + 3)$q$, :'p1'), 'PARTNER_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.ok((select count(*) from public.partner_contacts) = 1, 'the new owner sees the contacts');
select test.expect_error(format($q$select api.close_partner(%L, 'bored')$q$, :'p1'), 'PARTNER_CLOSE_REASON_INVALID');
select api.close_partner(:'p1', 'ended_by_them', 'The school changed its timetable');
select test.expect_error(format($q$select api.log_partner_interaction(%L, 'call', app.ist_today(), 'Called the school')$q$, :'p1'), 'PARTNER_CLOSED');
select test.expect_error(format($q$select api.reopen_partner(%L, '')$q$, :'p1'), 'PARTNER_REOPEN_NOTE_REQUIRED');
select test.expect_error(format($q$select api.reopen_partner(%L, 'Wrong partner')$q$, :'p2'), 'PARTNER_NOT_CLOSED');
select api.reopen_partner(:'p1', 'The school asked to restart in January');
select test.ok((select stage from public.partners where partner_id = :'p1') = 8, 'a reopened partner keeps its stage');
reset role;
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.ok(api.partner_detail(:'p1') -> 'contacts' <> 'null'::jsonb, 'Volunteer Management heads see an active partner''s contacts');
select test.ok(jsonb_array_length(api.partner_detail(:'p1') -> 'requests') = 2, 'the record lists its linked requests');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.partner_detail(%L)$q$, :'p1'), 'PARTNER_NOT_FOUND');
select test.expect_error(format($q$select api.remove_partner_contact(%L)$q$, :'c1'), 'PARTNER_CONTACT_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select api.remove_partner_contact(:'c1');
select test.ok((select count(*) from public.partner_contacts) = 0, 'the owner can remove a contact');
reset role;

-- ==================================================================== KPI ==
select test.ok('partners_new' = any (app.kpi_metric_codes()) and 'partner_contacts_same_day_pct' = any (app.kpi_metric_codes()),
               'the partner numbers are KPI codes');
select test.ok(app.kpi_metric('partners_new', null, app.kpi_current_period()) = 3, 'new partners this month are counted');
select test.ok(app.kpi_metric('partners_active', null, app.kpi_current_period()) = 1, 'active partners are counted');
select test.ok(app.kpi_metric('partners_new', 'mumbai_team', app.kpi_current_period()) = 2, 'a department counts partners its members own');
select test.ok(app.kpi_metric('partner_contacts_same_day_pct', null, app.kpi_current_period()) = 75.0,
               'three of four contacts were logged the same day');
select test.ok(app.kpi_metric('members_active', null, app.kpi_current_period()) is not null, 'the older KPI numbers still work');
select test.expect_error($q$select app.kpi_metric('made_up', null, app.kpi_current_period())$q$, 'KPI_METRIC_UNKNOWN');
