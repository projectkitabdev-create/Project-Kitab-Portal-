-- =============================================================================
-- Migration 4500: Feature G, the places register. SYNTHETIC identities and places only.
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
select ('b2b2b2b2-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'g' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 12) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('b2b2b2b2-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'g' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-PR1', 'regular_member', 'pr_outreach'), (2, 'PK-PRH', 'appointed_role', 'pr_outreach'),
             (3, 'PK-EXP', 'regular_member', 'mumbai_team'), (4, 'PK-VMH', 'appointed_role', 'volunteer_management'),
             (5, 'PK-VM1', 'regular_member', 'volunteer_management'), (6, 'PK-HR', 'appointed_role', 'hr'),
             (7, 'PK-EC1', 'appointed_role', null), (8, 'PK-EC2', 'appointed_role', null),
             (9, 'PK-IO', 'appointed_role', null), (10, 'PK-OUT', 'regular_member', 'hr'),
             (11, 'PK-EXH', 'appointed_role', 'mumbai_team'), (12, 'PK-IOD', 'appointed_role', null)) v(n, m, t, d);
insert into public.member_departments (member_id, department_id) values
  ('PK-PR1', 'pr_outreach'), ('PK-PRH', 'pr_outreach'), ('PK-EXP', 'mumbai_team'), ('PK-VMH', 'volunteer_management'),
  ('PK-VM1', 'volunteer_management'), ('PK-HR', 'hr'), ('PK-OUT', 'hr'), ('PK-EXH', 'mumbai_team');
insert into public.role_assignments (member_id, role_code)
select 'PK-' || m, 'regular_member' from unnest(array['PR1', 'PRH', 'EXP', 'VMH', 'VM1', 'HR', 'EC1', 'EC2', 'IO', 'OUT', 'EXH', 'IOD']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-PRH', 'department_manager', 'pr_outreach'), ('PK-VMH', 'department_manager', 'volunteer_management'),
  ('PK-EXH', 'department_manager', 'mumbai_team'),
  ('PK-HR', 'hr_admin', null), ('PK-EC1', 'executive_council', null), ('PK-EC2', 'executive_council', null),
  ('PK-IO', 'integrated_operations', null), ('PK-IOD', 'integrated_operations_director', null);
insert into public.governance_policies (version, appointment_approvals_required, council_appointment_approvals_required,
       decision_quorum_percent, decision_approval_percent, founder_signoff_major_decisions, proposal_id, approved_by_member_id)
values (1, 1, 2, 50, 51, true, 'EGP-SEED', 'PK-EC1');

\set pr1 '{"sub":"b2b2b2b2-0000-0000-0000-000000000001"}'
\set exp '{"sub":"b2b2b2b2-0000-0000-0000-000000000003"}'
\set vmh '{"sub":"b2b2b2b2-0000-0000-0000-000000000004"}'
\set vm1 '{"sub":"b2b2b2b2-0000-0000-0000-000000000005"}'
\set hr  '{"sub":"b2b2b2b2-0000-0000-0000-000000000006"}'
\set io  '{"sub":"b2b2b2b2-0000-0000-0000-000000000009"}'
\set out '{"sub":"b2b2b2b2-0000-0000-0000-000000000010"}'
\set exh '{"sub":"b2b2b2b2-0000-0000-0000-000000000011"}'
\set iod '{"sub":"b2b2b2b2-0000-0000-0000-000000000012"}'

-- ================================================================ ADDING ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error($q$select api.add_place('state', null, 'Synthetic State')$q$, 'PLACE_ADD_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'vm1', false);
set role authenticated;
select test.expect_error($q$select api.add_place('state', null, 'Synthetic State')$q$, 'PLACE_ADD_NOT_AUTHORISED');
reset role;

-- Expansions runs its board but no longer adds places (owner, 23 Dec 2026); Integrated Operations does.
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.expect_error($q$select api.add_place('state', null, 'Synthetic State')$q$, 'PLACE_ADD_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'exh', false);
set role authenticated;
select test.expect_error($q$select api.add_place('state', null, 'Synthetic State')$q$, 'PLACE_ADD_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'io', false);
set role authenticated;
select api.add_place('state', null, 'Synthetic State') ->> 'placeId' as st \gset
select test.expect_error($q$select api.add_place('state', null, 'synthetic  STATE')$q$, 'PLACE_DUPLICATE');
select test.expect_error($q$select api.add_place('city', null, 'Nowhere')$q$, 'PLACE_PARENT_INVALID');
select test.expect_error(format($q$select api.add_place('city', %L, 'Synthetic Pilot Town', 2)$q$, :'st'), 'PLACE_STAGE_INVALID');
select api.add_place('city', :'st', 'Synthetic Old Town', 4) ->> 'placeId' as old \gset
select api.add_place('city', :'st', 'Synthetic New Town') ->> 'placeId' as new \gset
select test.ok((select stage from public.places where place_id = :'new') = 0, 'a new city starts at Signal');
select test.ok((select sustained_on from public.places where place_id = :'old') = app.ist_today(), 'an existing city can start at Sustain (decision 7)');
select api.add_place('site', :'new', 'Synthetic Site A', null, 'Near the synthetic market') ->> 'placeId' as sa \gset
select api.add_place('site', :'new', 'Synthetic Site B') ->> 'placeId' as sb \gset
select test.expect_error(format($q$update public.places set stage = 3 where place_id = %L$q$, :'new'), 'permission denied');
reset role;

select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select api.add_place('sector', :'old', 'Synthetic Sector North') ->> 'placeId' as sec \gset
select api.add_place('site', :'sec', 'Synthetic Old Site') ->> 'placeId' as so \gset
select test.expect_error(format($q$select api.add_place('site', %L, 'Synthetic Site X')$q$, :'st'), 'PLACE_PARENT_INVALID');
select test.expect_error(format($q$select api.update_site(%L, 'Park gate', 'PK-OUT', array['sat'], '10:00', '12:00', null, 'Hindi')$q$, :'so'),
                         'PLACE_POC_INVALID');
select test.expect_error(format($q$select api.update_site(%L, 'Park gate', 'PK-VM1', array['caturday'], '10:00', '12:00', null, 'Hindi')$q$, :'so'),
                         'PLACE_DRIVE_DAYS_INVALID');
select test.expect_error(format($q$select api.update_site(%L, 'Park gate', 'PK-VM1', array['sat'], '12:00', '10:00', null, 'Hindi')$q$, :'so'),
                         'PLACE_DRIVE_TIME_INVALID');
select api.update_site(:'so', 'Park gate', 'PK-VM1', array['sat', 'sun', 'sat'], '10:00', '12:00', 'Bus stop 5 minutes away', 'Hindi');
select test.ok((select drive_days from public.places where place_id = :'so') = array['sat', 'sun'], 'drive days are kept once each');
-- An Expansions team member can be a POC too.
select api.update_site(:'sa', 'Near the synthetic market', 'PK-EXP', array['sat'], null, null, null, null);
select api.update_site(:'sb', null, 'PK-VM1', array['sun'], null, null, null, null);
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-VM1' and event_type = 'place.poc'
                         and action_view = 'places'), 'a new POC is told');

-- ============================================================ WHO SEES IT ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select count(*) from public.places where kind = 'state') = 1, 'everyone sees states');
select test.ok(exists (select 1 from public.places where place_id = :'so'), 'everyone sees an active site in a running city (decision 2)');
select test.ok(not exists (select 1 from public.places where place_id = :'new'), 'a city on the expansion board is hidden from everyone else');
select test.ok(not exists (select 1 from public.places where place_id = :'sa'), 'and so are its sites');
select test.ok((select count(*) from api.places_overview()) = 4, 'the overview shows the public map only');
select test.ok((select poc_name from api.places_overview() where place_id = :'so') = 'Synthetic PK-VM1', 'with the POC');
select test.expect_error(format($q$select api.place_detail(%L)$q$, :'new'), 'PLACE_NOT_FOUND');
select test.ok(not exists (select 1 from public.place_events), 'the history is for the board only');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((select count(*) from public.places) = 7, 'HR reads every place');
reset role;
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.ok((select count(*) from public.places) = 7, 'PR and Outreach sees the expansion board');
reset role;
select set_config('request.jwt.claims', :'io', false);
set role authenticated;
select test.ok((select count(*) from api.places_overview()) = 7, 'an Integrated Operations role sees everything');
reset role;

-- ========================================================= PARTNER LINKS ==
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select api.add_partner('Synthetic Anchor School', 'school', 'Synthetic New Town') ->> 'partnerId' as p1 \gset
select api.save_partner_contact(:'p1', null, 'Synthetic Coordinator', 'Teacher', '+91 90000 00000', 'coord@example.org', true)
       ->> 'contactId' as c1 \gset
select api.add_partner('Synthetic Other School', 'school', 'Synthetic New Town') ->> 'partnerId' as p2 \gset
select api.save_partner_contact(:'p2', null, 'Synthetic Other Contact', null, null, null, true) ->> 'contactId' as c2 \gset
select test.expect_error(format($q$select api.set_site_partner(%L, %L, %L)$q$, :'sa', :'p1', :'c2'), 'PLACE_COORDINATOR_INVALID');
select api.set_site_partner(:'sa', :'p1', :'c1');
reset role;
select test.ok((select city_place_id from public.partners where partner_id = :'p1') = :'new', 'the partner takes the site''s city');
select set_config('request.jwt.claims', :'vm1', false);
set role authenticated;
select test.expect_error(format($q$select api.set_site_partner(%L, %L, %L)$q$, :'sb', :'p2', :'c2'), 'PLACE_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select api.set_site_partner(:'sb', :'p2', :'c2');
select test.ok((select coordinator ->> 'phone' from (select api.place_detail(:'sa') -> 'place' as place) x,
                 lateral (select place -> 'coordinator' as coordinator) y) = '+91 90000 00000', 'the partner''s owner sees the coordinator''s phone');
reset role;
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.ok((select api.place_detail(:'sa') #>> '{place,coordinator,name}') = 'Synthetic Coordinator', 'the register sees the coordinator''s name');
select test.ok((select api.place_detail(:'sa') #>> '{place,coordinator,phone}') is null, 'but not the phone, as in the partner register');
reset role;

-- ================================================================ STAGES ==
select set_config('request.jwt.claims', :'vm1', false);
set role authenticated;
select test.expect_error(format($q$select api.move_city_stage(%L, 1)$q$, :'new'), 'PLACE_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.expect_error(format($q$select api.move_city_stage(%L, 2)$q$, :'new'), 'PLACE_STAGE_INVALID');
select api.move_city_stage(:'new', 1);
select test.expect_error(format($q$select api.move_city_stage(%L, 2)$q$, :'new'), 'PLACE_GATE_REQUIRED');
select test.expect_error(format($q$select api.move_city_stage(%L, 0)$q$, :'new'), 'PLACE_BACK_NOTE_REQUIRED');
-- Only the City Lead, an Expansions head or the heads tick the checklist.
select test.expect_error(format($q$select api.tick_city_check(%L, 'language', 'done', 'Marathi and Hindi')$q$, :'new'), 'PLACE_NOT_AUTHORISED');
select test.expect_error(format($q$select api.send_city_gate(%L, 'Ready for the Council to decide on this city.')$q$, :'new'),
                         'PLACE_CHECKLIST_INCOMPLETE');
reset role;
select set_config('request.jwt.claims', :'exh', false);
set role authenticated;
select test.expect_error(format($q$select api.tick_city_check(%L, 'sites', 'done')$q$, :'new'), 'PLACE_CHECK_INVALID');
select test.expect_error(format($q$select api.tick_city_check(%L, 'language', 'maybe')$q$, :'new'), 'PLACE_CHECK_INVALID');
select api.tick_city_check(:'new', 'language', 'done', 'Marathi and Hindi');
select test.expect_error(format($q$select api.set_place_lead(%L, 'PK-EXP')$q$, :'new'), 'PLACE_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'iod', false);
set role authenticated;
select api.set_place_lead(:'new', 'PK-EXP');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-EXP' and event_type = 'place.lead'),
               'the City Lead is told');
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select api.tick_city_check(:'new', 'lead_candidate', 'done');
select api.tick_city_check(:'new', 'volunteer_interest', 'done', '40 names for a drive of 20');
select api.tick_city_check(:'new', 'travel_safety', 'done');
select api.tick_city_check(:'new', 'costs', 'done', 'Local travel only');
reset role;
select test.ok((select (l ->> 'done')::boolean from jsonb_array_elements(app.city_checklist(:'new') -> 'scout') l where l ->> 'key' = 'sites'),
               'two sites with coordinators count by themselves');
select test.ok(not (select (l ->> 'done')::boolean from jsonb_array_elements(app.city_checklist(:'new') -> 'scout') l where l ->> 'key' = 'anchor_partner'),
               'an anchor partner needs a partner past first contact');
update public.partners set stage = 3, owner_member_id = 'PK-PR1' where partner_id = :'p1';

-- The two-city limit (decision 3): two other cities in Set up or Pilot leave no room.
insert into public.places (kind, parent_id, name, name_key, stage, created_by_member_id)
values ('city', :'st', 'Synthetic Busy One', 'syntheticbusyone', 2, 'PK-EXP'), ('city', :'st', 'Synthetic Busy Two', 'syntheticbusytwo', 3, 'PK-EXP');
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.expect_error(format($q$select api.send_city_gate(%L, 'Ready for the Council to decide on this city.')$q$, :'new'),
                         'PLACE_TWO_CITY_LIMIT');
select api.pause_city((select place_id from public.places where name = 'Synthetic Busy Two'), 'Volunteers are stretched this term');
select test.expect_error(format($q$select api.send_city_gate(%L, 'Too short')$q$, :'new'), 'PLACE_GATE_SUMMARY_INVALID');
select api.send_city_gate(:'new', 'Ready for the Council to decide on this city.') ->> 'decisionId' as ga \gset
select test.expect_error(format($q$select api.send_city_gate(%L, 'Ready for the Council to decide on this city.')$q$, :'new'), 'PLACE_GATE_OPEN');
select test.expect_error(format($q$select api.move_city_stage(%L, 0, 'Going back to the start')$q$, :'new'), 'PLACE_GATE_OPEN');
reset role;
select test.ok((select category from public.council_decisions where decision_id = :'ga') = 'strategic', 'a gate is a Council strategic decision (decision 4)');
select test.ok((select summary from public.council_decisions where decision_id = :'ga') like '%anchor_partner: yes%', 'the checklist goes with it');
select test.ok(app.cities_in_launch() = 2, 'an open Gate A takes up room under the limit');
update public.council_decisions set status = 'approved', resolved_at = now() where decision_id = :'ga';
select test.ok((select stage from public.places where place_id = :'new') = 2, 'an approved Gate A moves the city to Set up');
select test.ok((select gate from public.places where place_id = :'new') is null, 'and closes the gate');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-EXP' and event_type = 'place.gate'),
               'the City Lead hears the result');

-- Set up -> Pilot needs the Set up checklist.
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.expect_error(format($q$select api.move_city_stage(%L, 3)$q$, :'new'), 'PLACE_CHECKLIST_INCOMPLETE');
select api.tick_city_check(:'new', 'briefing_pack', 'done');
select api.tick_city_check(:'new', 'curriculum', 'done');
select test.expect_error(format($q$select api.tick_city_check(%L, 'curriculum', 'not_announcing')$q$, :'new'), 'PLACE_CHECK_INVALID');
select api.tick_city_check(:'new', 'social', 'not_announcing');
select test.expect_error(format($q$select api.move_city_stage(%L, 3)$q$, :'new'), 'PLACE_CHECKLIST_INCOMPLETE');
reset role;
update public.partners set stage = 7 where partner_id = :'p1';
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select api.move_city_stage(:'new', 3, 'Partner agreement signed');
reset role;

-- ============================================================ PILOT DRIVES ==
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select api.add_place('site', :'sec', 'Synthetic Unready Site') ->> 'placeId' as su \gset
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'drive', 'Synthetic pilot drive', '', now() + interval '2 days',
                                   now() + interval '2 days 2 hours', '', null, null, %L)$q$, :'su'), 'PLACE_SITE_NOT_READY');
select api.create_drive('volunteer_management', 'drive', 'Synthetic pilot drive', '', now() + interval '2 days',
                        now() + interval '2 days 2 hours', '', null, null, :'sa') ->> 'driveId' as dv \gset
reset role;
select test.ok((select location from public.drives where drive_id = :'dv') = 'Synthetic Site A, Near the synthetic market',
               'picking a site fills in the location');
select test.ok((select site_id from public.drives where drive_id = :'dv') = :'sa', 'the drive names its site');

-- Four completed pilot drives at the city's sites, with confirmed RSVPs and attendance.
-- The city entered Pilot ten days ago, so drives since then count.
update public.place_events set created_at = now() - interval '10 days' where place_id = :'new' and kind = 'stage' and to_stage = 3;
insert into public.drives (drive_id, department_id, title, location, starts_at, ends_at, poc_member_id, created_by_member_id,
                           status, closed_at, site_id)
select 'DRV-PILOT' || n, 'volunteer_management', 'Synthetic pilot ' || n, 'Synthetic Site A', now() - (5 - n) * interval '1 day' - interval '3 hours',
       now() - (5 - n) * interval '1 day' - interval '1 hour', 'PK-VM1', 'PK-VMH', 'completed', now(), :'sa'
from generate_series(1, 4) n;
insert into public.drive_rsvps (drive_id, member_id, confirmed_at)
select 'DRV-PILOT' || n, m, now() from generate_series(1, 4) n, unnest(array['PK-PR1', 'PK-HR', 'PK-OUT']) m;
insert into public.drive_attendance (drive_id, member_id, arrived_at, recorded_by_member_id)
select 'DRV-PILOT' || n, m, now() - (5 - n) * interval '1 day' - interval '3 hours', 'PK-VM1'
from generate_series(1, 4) n, unnest(array['PK-PR1', 'PK-HR']) m;
insert into public.drive_attendance (drive_id, member_id, arrived_at, recorded_by_member_id)
values ('DRV-PILOT1', 'PK-OUT', now() - interval '4 days 3 hours', 'PK-VM1');
select test.ok((select (l ->> 'value')::int from jsonb_array_elements(app.city_checklist(:'new') -> 'gate_b') l where l ->> 'key' = 'pilot_drives') = 4,
               'pilot drives are counted from the city''s sites');
select test.ok((select (l ->> 'value')::int from jsonb_array_elements(app.city_checklist(:'new') -> 'gate_b') l where l ->> 'key' = 'turnout') = 75,
               'turnout is attendance over confirmed RSVPs');
select test.ok((select (l ->> 'value')::int from jsonb_array_elements(app.city_checklist(:'new') -> 'gate_b') l where l ->> 'key' = 'returned') = 67,
               'the return rate counts first-timers who came back');

-- Gate B goes even with a line unmet: the thresholds are evidence (decision 5).
insert into public.issues (title, details, category, department_id, raised_by_member_id, level, site_id)
select 'Synthetic unsafe crossing', 'A busy road outside the site.', 'reputation_safety', 'volunteer_management', 'PK-VM1', 'department', :'sa';
select test.ok(not (select (l ->> 'done')::boolean from jsonb_array_elements(app.city_checklist(:'new') -> 'gate_b') l where l ->> 'key' = 'no_safety_issue'),
               'an open safety issue at a site shows on Gate B');
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select api.send_city_gate(:'new', 'Four pilot drives held; please decide whether to sustain.') ->> 'decisionId' as gb \gset
reset role;
update public.council_decisions set status = 'not_approved', resolved_at = now() where decision_id = :'gb';
select test.ok((select paused_at is not null and stage = 3 from public.places where place_id = :'new'), 'a rejected Gate B pauses the city');
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.expect_error(format($q$select api.move_city_stage(%L, 4)$q$, :'new'), 'PLACE_PAUSED');
select test.expect_error(format($q$select api.restart_city(%L, 3, 'Try again next term')$q$, :'new'), 'PLACE_STAGE_INVALID');
select api.restart_city(:'new', 1, 'A new partner wants to host drives');
reset role;
select test.ok((select stage = 1 and paused_at is null from public.places where place_id = :'new'), 'a paused city restarts at Scout');

-- A rejected Gate A sends the city back to Signal.
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select api.send_city_gate(:'new', 'Second try with the same partners and sites.') ->> 'decisionId' as ga2 \gset
reset role;
update public.council_decisions set status = 'not_approved', resolved_at = now() where decision_id = :'ga2';
select test.ok((select stage from public.places where place_id = :'new') = 0, 'a no-go at Gate A returns the city to Signal');

-- ============================================================== CHECK-INS ==
update public.places set sustained_on = app.ist_today() - 100 where place_id = :'old';
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.ok((select checkin_due from api.places_overview() where place_id = :'old') < app.ist_today(), 'the 3-month check-in is due');
select test.expect_error(format($q$select api.log_city_checkin(%L, 'ok')$q$, :'old'), 'PLACE_NOTE_INVALID');
select api.log_city_checkin(:'old', 'Drives running every weekend, coordinator happy');
select test.expect_error(format($q$select api.log_city_checkin(%L, 'Another visit already')$q$, :'old'), 'PLACE_CHECKIN_NOT_DUE');
reset role;
select test.ok((select checkins_done from public.places where place_id = :'old') = 1, 'the check-in is counted');

-- ================================================================= LINKS ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.link_place('partner', %L, %L)$q$, :'p2', :'old'), 'PLACE_LINK_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'pr1', false);
set role authenticated;
select test.expect_error(format($q$select api.link_place('partner', %L, %L)$q$, :'p2', :'sa'), 'PLACE_NOT_FOUND');
select api.link_place('partner', :'p2', :'old');
reset role;
select test.ok((select city_place_id from public.partners where partner_id = :'p2') = :'old', 'a partner links to a city');

-- Site status.
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.expect_error(format($q$select api.set_site_status(%L, 'paused')$q$, :'so'), 'PLACE_REASON_REQUIRED');
select api.set_site_status(:'so', 'paused', 'The park is being repaired');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok(not exists (select 1 from public.places where place_id = :'so'), 'a paused site leaves the public map');
reset role;

-- =================================================================== KPIs ==
select test.ok(app.kpi_metric('cities_in_pipeline', null, date_trunc('month', app.ist_today())::date) = 2,
               'cities in the pipeline are counted');
select test.ok(app.kpi_metric('partners_new', null, date_trunc('month', app.ist_today())::date) = 2, 'the partner numbers still answer');
select test.ok(app.kpi_metric('drives_held', null, date_trunc('month', app.ist_today())::date) is not null, 'and so do the older numbers');
select test.ok('cities_running_3m_pct' = any (app.kpi_metric_codes()), 'the headline number is offered to KPIs');


-- ===================================================== PINS (migration 8800) ==
-- Synthetic coordinates throughout.
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select api.set_site_status(:'so', 'active');
select test.expect_error(format($q$select api.set_site_location(%L, 51.5, -0.12)$q$, :'so'), 'PLACE_PIN_OUTSIDE_INDIA');
select test.expect_error(format($q$select api.set_site_location(%L, 72.877700, 19.076000)$q$, :'so'), 'PLACE_PIN_OUTSIDE_INDIA');
select test.expect_error(format($q$select api.set_site_location(%L, 'NaN', 72.8)$q$, :'so'), 'PLACE_PIN_OUTSIDE_INDIA');
select test.expect_error(format($q$select api.set_site_location(%L, 19.076, null)$q$, :'so'), 'PLACE_PIN_INVALID');
select test.expect_error(format($q$select api.set_site_location(%L, 19.076, 72.8777)$q$, :'old'), 'PLACE_NOT_FOUND');
select api.set_site_location(:'so', 19.0760123456, 72.8777);
select test.ok((select lat = 19.076012 and lng = 72.8777 from public.places where place_id = :'so'),
               'a site keeper pins a site, kept to six decimals');
select test.expect_error(format($q$update public.places set lat = 20 where place_id = %L$q$, :'so'), 'permission denied');
reset role;
select test.expect_error(format($q$update public.places set lat = 20, lng = 75 where place_id = %L$q$, :'old'), 'places_pin_site');
select test.expect_error(format($q$update public.places set lng = null where place_id = %L$q$, :'so'), 'places_pin_pair');
-- The site's own POC pins it, keeper or not; a POC of another site does not.
select set_config('request.jwt.claims', :'vm1', false);
set role authenticated;
select api.set_site_location(:'sb', 28.6139, 77.209);
select test.ok((select lat = 28.6139 from public.places where place_id = :'sb'), 'the POC pins their own site');
select test.expect_error(format($q$select api.set_site_location(%L, 28.6, 77.2)$q$, :'sa'), 'PLACE_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.set_site_location(%L, 28.6, 77.2)$q$, :'so'), 'PLACE_NOT_AUTHORISED');
select test.ok((select lat from public.places where place_id = :'so') = 19.076012, 'every member sees the pin of a running city''s site');
select test.ok(not exists (select 1 from public.places where place_id = :'sb'), 'but not the pin of a city still being opened');
reset role;
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select api.set_site_location(:'so', null, null);
select test.ok((select lat is null and lng is null from public.places where place_id = :'so'), 'a pin can be removed');
reset role;
select test.ok((select count(*) from public.place_events where place_id = :'so' and note in ('pin set', 'pin removed')) = 2,
               'pins are in the history');

-- ======================================================= BOARD ROLL-UPS ==
update public.partners set stage = 8 where partner_id = :'p1';
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select count(*) from api.place_partner_counts()) = 0, 'partner numbers are not for every member');
select test.expect_error($q$select * from api.expansion_standup()$q$, 'PLACE_NOT_AUTHORISED');
select test.expect_error($q$select * from api.city_pipeline_summary(app.ist_today())$q$, 'PLACE_NOT_AUTHORISED');
reset role;

insert into public.places (kind, parent_id, name, name_key, stage, stage_entered_on, created_by_member_id)
values ('city', :'st', 'Synthetic Standup Town', 'syntheticstanduptown', 1, app.ist_today() - 5, 'PK-EXP');
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.ok((select active_partners from api.place_partner_counts() where place_id = :'new') = 1, 'active partners are counted per city');
select test.ok(not exists (select 1 from api.expansion_standup() where name = 'Synthetic Busy Two'), 'a paused city is not on the standup');
select test.ok((select blockers @> array['sites', 'anchor_partner'] and not blockers @> array['city_lead']
                  from api.expansion_standup() where name = 'Synthetic Standup Town'), 'the standup names what is still missing at Scout');
select test.ok((select next_kind = 'deadline' and next_date = app.ist_today() + 25 and days_in_stage = 5 and state_name = 'Synthetic State'
                  from api.expansion_standup() where name = 'Synthetic Standup Town'), 'and the 30-day date');
select test.ok((select 'sites_not_ready' = any (blockers) from api.expansion_standup() where place_id = :'old'),
               'a running city with a site lacking a coordinator is blocked');
reset role;

-- A month of history: added at Scout two months ago, moved to Set up last month.
insert into public.places (kind, parent_id, name, name_key, stage, created_by_member_id, created_at)
values ('city', :'st', 'Synthetic History Town', 'synthetichistorytown', 2, 'PK-EXP',
        (date_trunc('month', app.ist_today()) - interval '2 months' + interval '3 days') at time zone 'Asia/Kolkata')
returning place_id as hist \gset
insert into public.place_events (place_id, kind, from_stage, to_stage, actor_member_id, created_at)
values (:'hist', 'added', null, 1, 'PK-EXP', (date_trunc('month', app.ist_today()) - interval '2 months' + interval '3 days') at time zone 'Asia/Kolkata'),
       (:'hist', 'stage', 1, 2, 'PK-EXP', (date_trunc('month', app.ist_today()) - interval '1 month' + interval '3 days') at time zone 'Asia/Kolkata');
select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.ok((select stage_start = 1 and stage_end = 2 and moves = 1 and not paused
                  from api.city_pipeline_summary((date_trunc('month', app.ist_today()) - interval '1 month')::date) where place_id = :'hist'),
               'the monthly summary shows the month''s move');
select test.ok((select count(*) from api.city_pipeline_summary((date_trunc('month', app.ist_today()) - interval '1 month')::date)) = 1,
               'and only the cities that existed then');
select test.ok((select sites_added = 2 and (stage_start is null or extract(day from app.ist_today()) <= 11) from api.city_pipeline_summary(app.ist_today()) where place_id = :'new'),
               'this month counts the sites added');   -- its stage was set 10 days ago above, so early in a month the month starts with one
select test.ok((select paused from api.city_pipeline_summary(app.ist_today()) where name = 'Synthetic Busy Two'), 'a paused city is marked');
reset role;
