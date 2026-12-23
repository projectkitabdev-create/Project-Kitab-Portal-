-- =============================================================================
-- Migration 20261231000100: the fundraising desk. SYNTHETIC identities and donors only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('pr_outreach', 'PR and Outreach'), ('fundraising', 'Fundraising'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('pr_outreach', 'pr_outreach', 'PR and Outreach', 'active'), ('fundraising', 'fundraising', 'Fundraising', 'inactive'),
  ('people', 'human_resources', 'Human Resources', 'active');
create temporary table who (n int, m text, t text, d text, r text, rd text);
insert into who values
  (1, 'PK-EC', 'appointed_role', null, 'executive_council', null), (2, 'PK-MT', 'appointed_role', null, 'managing_trustee', null),
  (3, 'PK-IO', 'appointed_role', null, 'integrated_operations', null), (4, 'PK-CL', 'appointed_role', null, 'campaigns_leadership', null),
  (5, 'PK-HR', 'appointed_role', 'human_resources', 'hr_admin', null), (6, 'PK-PRH', 'appointed_role', 'pr_outreach', 'department_director', 'pr_outreach'),
  (7, 'PK-FRH', 'appointed_role', 'fundraising', 'department_director', 'fundraising'), (8, 'PK-PR1', 'regular_member', 'pr_outreach', null, null),
  (9, 'PK-PR2', 'regular_member', 'pr_outreach', null, null), (10, 'PK-FR1', 'regular_member', 'fundraising', null, null),
  (11, 'PK-HR1', 'regular_member', 'human_resources', null, null), (12, 'PK-HRH', 'appointed_role', 'human_resources', 'department_manager', 'human_resources'),
  (13, 'PK-DHR', 'appointed_role', 'pr_outreach', 'department_hr', 'pr_outreach'), (14, 'PK-IOD', 'appointed_role', null, 'integrated_operations_director', null),
  (15, 'PK-OLD', 'regular_member', 'pr_outreach', null, null);
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('f1f1f1f1-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'f' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 20) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('f1f1f1f1-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org', t, 'active',
       case when t = 'regular_member' then 'tier_3' end, d from who;
insert into public.member_departments (member_id, department_id) select m, d from who where d is not null;
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from who;
insert into public.role_assignments (member_id, role_code, department_id) select m, r, rd from who where r is not null;

create function test.as_member(p text) returns void language sql as $$
  select set_config('request.jwt.claims', (select json_build_object('sub', auth_user_id)::text from public.members where member_id = p), false)
$$;

-- ============================================================ WHO GETS IN ==
select test.ok((select string_agg(m || '=' || coalesce(app.fundraising_level(m), '-'), ' ' order by n) from who)
  = 'PK-EC=lead PK-MT=lead PK-IO=desk PK-CL=desk PK-HR=desk PK-PRH=team PK-FRH=lead PK-PR1=- PK-PR2=- PK-FR1=- PK-HR1=- PK-HRH=- PK-DHR=- PK-IOD=desk PK-OLD=-',
  'levels: exactly the approved people, and department membership alone gives nothing');

-- Every function refuses an ordinary member, a signed-in account that is not a member (a volunteer), and a visitor.
create temporary table calls (q text);
insert into calls values
  ($$api.fundraising_people()$$), ($$api.fundraising_candidates('pr_outreach')$$), ($$api.add_fundraising_person('PK-PR1', 'pr_outreach')$$),
  ($$api.remove_fundraising_person('PK-PR1', 'pr_outreach')$$), ($$api.donor_owners()$$), ($$api.donor_board()$$), ($$api.donor_detail('DNR-X')$$),
  ($$api.donor_contact('DNR-X')$$), ($$api.donor_duplicates('Anyone')$$), ($$api.add_donor('Anyone', 'person', null, 'event')$$),
  ($$api.update_donor('DNR-X', 'Anyone', 'person', null, 'event', false)$$), ($$api.save_donor_contact('DNR-X', null, null, null)$$),
  ($$api.set_donor_next_step('DNR-X', null, null)$$), ($$api.hand_over_donor('DNR-X', 'PK-PR1', 'please')$$), ($$api.set_donor_updates('DNR-X', true, 'form')$$),
  ($$api.log_donor_interaction('DNR-X', 'call', current_date, 'Called them')$$), ($$api.merge_donors('DNR-X', 'DNR-Y')$$), ($$api.unmerge_donor('DNR-X')$$),
  ($$api.erase_donor('DNR-X', 'x')$$), ($$api.donor_enquiry_board()$$), ($$api.donor_enquiry_contact('ENQ-X')$$),
  ($$api.add_donor_enquiry('books', 'Anyone', 'Some message', 'a@example.org')$$), ($$api.assign_donor_enquiry('ENQ-X', 'PK-PR1')$$),
  ($$api.settle_donor_enquiry('ENQ-X', 'answered', 'Answered')$$), ($$api.load_sample_donors()$$);
grant select on calls to anon, authenticated;
select test.ok((select count(*) from calls) + 1 = (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'api' and (p.proname like '%fundraising%' or p.proname like '%donor%')), 'the refusal list covers every fundraising function');
select test.as_member('PK-PR1');
set role authenticated;
select test.expect_error('select * from ' || q, 'FUNDRAISING_NOT_AUTHORISED') from calls;
select test.ok(api.fundraising_me() ->> 'level' is null, 'an ordinary member is told the page is not theirs');
reset role;
select set_config('request.jwt.claims', '{"sub":"f1f1f1f1-0000-0000-0000-000000000020"}', false);
set role authenticated;
select test.expect_error('select * from ' || q, 'NOT_AN_ACTIVE_MEMBER') from calls;
select test.expect_error('select api.fundraising_me()', 'NOT_AN_ACTIVE_MEMBER');
reset role;
set role anon;
select test.expect_error('select * from ' || q, 'permission denied') from calls;
reset role;

-- No direct reading or writing, not even for the Council, and no internal function is callable.
select test.as_member('PK-EC');
set role authenticated;
select test.expect_error('select * from public.' || t, 'permission denied') from unnest(array['fundraising_config', 'fundraising_people', 'donors', 'donor_private',
  'donor_consents', 'donor_interactions', 'donor_events', 'donor_enquiries', 'donor_access_log']) t;
select test.expect_error($q$select app.fundraising_go_live()$q$, 'permission denied');
select test.expect_error($q$select app.fundraising_level('PK-EC')$q$, 'permission denied');
reset role;

-- ============================================================ NAMED PEOPLE ==
select test.as_member('PK-PRH');
set role authenticated;
select test.ok((select count(*) from api.fundraising_candidates('pr_outreach')) = 4, 'a PR head may add members of PR');
select test.expect_error($q$select api.fundraising_candidates('fundraising')$q$, 'FUNDRAISING_PEOPLE_NOT_AUTHORISED');
select test.expect_error($q$select api.add_fundraising_person('PK-FR1', 'fundraising')$q$, 'FUNDRAISING_PEOPLE_NOT_AUTHORISED');
select test.expect_error($q$select api.add_fundraising_person('PK-HR1', 'pr_outreach')$q$, 'FUNDRAISING_PERSON_INVALID');
select api.add_fundraising_person('PK-PR1', 'pr_outreach'), api.add_fundraising_person('PK-OLD', 'pr_outreach') \gset x_
reset role;
select test.ok(app.fundraising_level('PK-PR1') = 'team' and app.fundraising_level('PK-PR2') is null, 'adding one person opens it for that person only');
select test.as_member('PK-IO');
set role authenticated;
select test.expect_error($q$select api.add_fundraising_person('PK-PR2', 'pr_outreach')$q$, 'FUNDRAISING_PEOPLE_NOT_AUTHORISED');
reset role;
select test.as_member('PK-PR1');
set role authenticated;
select test.expect_error($q$select api.add_fundraising_person('PK-PR2', 'pr_outreach')$q$, 'FUNDRAISING_PEOPLE_NOT_AUTHORISED');
reset role;
delete from public.member_departments where member_id = 'PK-OLD';
select test.ok(app.fundraising_level('PK-OLD') is null, 'leaving the department ends the access');

-- ================================================================= DONORS ==
select test.as_member('PK-PR1');
set role authenticated;
select test.expect_error($q$select api.add_donor('Asha Verma', 'person', 'Pune', 'event', 'asha@gmail.com')$q$, 'FUNDRAISING_PRACTICE_ONLY');
select test.expect_error($q$select api.add_donor('Asha Verma', 'person', 'Pune', 'event', null, '+91 98765 43210')$q$, 'FUNDRAISING_PRACTICE_ONLY');
select test.expect_error($q$select api.add_donor('Asha Verma', 'castle', 'Pune', 'event')$q$, 'DONOR_KIND_INVALID');
select test.expect_error($q$select api.add_donor('A', 'person', 'Pune', 'event')$q$, 'DONOR_NAME_INVALID');
select test.expect_error($q$select api.add_donor('Asha Verma', 'person', 'Pune', 'event', null, null, null, false, 'PK-PRH')$q$, 'DONOR_OWNER_INVALID');
select api.add_donor('Synthetic Asha', 'person', 'Pune', 'event', 'asha@example.org', '+91 00000 00011', '1 Synthetic Road') ->> 'donorId' as d1 \gset
select test.expect_error($q$select api.add_donor('synthetic  asha', 'person', null, 'event')$q$, 'DONOR_POSSIBLE_DUPLICATE');
select test.expect_error($q$select api.add_donor('Somebody Else', 'person', null, 'event', 'ASHA@example.org')$q$, 'DONOR_POSSIBLE_DUPLICATE');
select test.ok((select matched from api.donor_duplicates('Somebody Else', null, '0000000011')) = 'phone', 'the same phone is found however it is written');
select api.add_donor('सिंथेटिक दाता', 'person', null, 'event') ->> 'donorId' as d_hi \gset
select test.ok((select count(*) from api.donor_duplicates('सिंथेटिक दाता')) = 1, 'names in Hindi are matched too');
select test.ok((select count(*) from api.donor_board() where is_mine) = 2, 'the adder owns the donor');
-- Names are compared word by word (migration 20261231000200).
select test.ok((select count(*) from api.donor_duplicates(n)) = 1, 'found as a possible duplicate: ' || n)
  from unnest(array['Synthetic K. Asha', 'Synthetic K Asha', 'Asha Synthetic', 'Dr. Synthetic Kumari Asha', 'सिंथेटिक क. दाता']) n;
select test.ok((select count(*) from api.donor_duplicates(n)) = 0, 'not a duplicate: ' || n)
  from unnest(array['Synthetic Verma', 'Ravi Asha', 'S. A.', 'K. Asha']) n;
select test.expect_error($q$select api.add_donor('Synthetic K. Asha', 'person', null, 'event')$q$, 'DONOR_POSSIBLE_DUPLICATE');
select test.ok(position('asha@example.org' in api.donor_detail(:'d1')::text) = 0 and position('00011' in api.donor_detail(:'d1')::text) = 0
               and api.donor_detail(:'d1') -> 'has' ->> 'email' = 'true', 'the record says there is an email but does not show it');
select test.ok(api.donor_contact(:'d1') ->> 'email' = 'asha@example.org', 'the owner can open the contact details');
select api.log_donor_interaction(:'d1', 'call', app.ist_today(), 'Asked about the library corner', 'Send the leaflet', app.ist_today() + 3) \gset x_
select test.expect_error(format($q$select api.log_donor_interaction(%L, 'call', app.ist_today() + 1, 'From the future')$q$, :'d1'), 'DONOR_INTERACTION_DATE_INVALID');
select test.expect_error(format($q$select api.log_donor_interaction(%L, 'call', null, 'No date at all')$q$, :'d1'), 'DONOR_INTERACTION_DATE_INVALID');
select test.expect_error(format($q$select api.set_donor_next_step(%L, 'No date given', null)$q$, :'d1'), 'DONOR_NEXT_STEP_DATE_INVALID');
select api.set_donor_updates(:'d1', true, 'in_person'), api.set_donor_updates(:'d1', false, 'phone') \gset x_
select test.ok((api.donor_detail(:'d1') #>> '{updates,agreed}') = 'false', 'the latest answer about updates counts');
select test.expect_error(format($q$select api.erase_donor(%L, 'Synthetic Asha')$q$, :'d1'), 'DONOR_LEAD_ONLY');
select test.expect_error(format($q$select api.merge_donors(%L, %L)$q$, :'d1', :'d_hi'), 'DONOR_LEAD_ONLY');
reset role;
select test.ok((select count(*) from public.donor_access_log where subject = :'d1' and member_id = 'PK-PR1') = 1, 'opening the details is logged');
select test.expect_error('delete from public.donor_access_log', 'APPEND_ONLY');
select test.ok((select count(*) from public.donor_consents where donor_id = :'d1') = 2, 'both answers are kept');

-- PR head: sees the donor, not the details of somebody else's donor, and cannot edit it.
select test.as_member('PK-PRH');
set role authenticated;
select test.ok((select count(*) from api.donor_board()) = 2, 'a PR head sees the donors');
select test.expect_error(format($q$select api.donor_contact(%L)$q$, :'d1'), 'DONOR_CONTACT_NOT_AUTHORISED');
select test.expect_error(format($q$select api.update_donor(%L, 'New Name', 'person', null, 'event', false)$q$, :'d1'), 'DONOR_NOT_FOUND');
select test.expect_error(format($q$select api.save_donor_contact(%L, null, null, null)$q$, :'d1'), 'DONOR_NOT_FOUND');
select test.expect_error(format($q$select api.log_donor_interaction(%L, 'note', app.ist_today(), 'A helpful note', 'Next thing', app.ist_today())$q$, :'d1'), 'DONOR_NEXT_STEP_NOT_AUTHORISED');
select api.log_donor_interaction(:'d1', 'meeting', app.ist_today(), 'Met at the synthetic fair') \gset x_
reset role;

-- Desk: opens details (logged) and logs contact, but does not add, own, edit or remove.
select test.as_member(m) from unnest(array['PK-HR']) m;
set role authenticated;
select test.ok(api.donor_contact(:'d1') ->> 'phone' = '+91 00000 00011', 'HR can open contact details');
select test.expect_error($q$select api.add_donor('Someone New', 'person', null, 'event')$q$, 'FUNDRAISING_NOT_AUTHORISED');
select test.expect_error(format($q$select api.set_donor_next_step(%L, 'Do a thing', app.ist_today())$q$, :'d1'), 'DONOR_NOT_FOUND');
select test.ok(api.donor_detail(:'d1') -> 'opened' = 'null'::jsonb, 'only leads see who opened the details');
reset role;
select test.as_member('PK-CL');
set role authenticated;
select test.ok(api.donor_contact(:'d1') ->> 'email' = 'asha@example.org', 'Campaigns leadership has the same access as Integrated Operations');
reset role;

-- Handing over.
select test.as_member('PK-PR1');
set role authenticated;
select test.expect_error(format($q$select api.hand_over_donor(%L, 'PK-IO', 'Please take this')$q$, :'d1'), 'DONOR_OWNER_INVALID');
select test.expect_error(format($q$select api.hand_over_donor(%L, 'PK-NOBODY', 'Please take this')$q$, :'d1'), 'DONOR_OWNER_INVALID');
select api.hand_over_donor(:'d1', 'PK-PRH', 'You met them at the fair') \gset x_
select test.expect_error(format($q$select api.donor_contact(%L)$q$, :'d1'), 'DONOR_CONTACT_NOT_AUTHORISED');
reset role;
select test.ok((select count(*) from public.notifications where module = 'fundraising' and (title || body) ~* 'asha') = 0
               and exists (select 1 from public.notifications where recipient_member_id = 'PK-PRH' and event_type = 'donor.owner'), 'the new owner is told, without the donor''s name');

-- Private donors.
select test.as_member('PK-PRH');
set role authenticated;
select api.update_donor(:'d1', 'Synthetic Asha', 'person', 'Pune', 'event', true) \gset x_
reset role;
select test.as_member('PK-HR');
set role authenticated;
select test.ok((select name = 'Private donor' and city is null and next_step is null and not can_open from api.donor_board() where donor_id = :'d1'), 'a private donor''s name is hidden');
select test.expect_error(format($q$select api.donor_detail(%L)$q$, :'d1'), 'DONOR_NOT_FOUND');
select test.expect_error(format($q$select api.donor_contact(%L)$q$, :'d1'), 'DONOR_CONTACT_NOT_AUTHORISED');
select test.expect_error(format($q$select api.log_donor_interaction(%L, 'call', app.ist_today(), 'Called them')$q$, :'d1'), 'DONOR_NOT_FOUND');
reset role;
select test.as_member('PK-PR1');
set role authenticated;
select test.ok((select count(*) from api.donor_duplicates('Synthetic Asha')) = 0, 'guessing a private donor''s name confirms nothing');
select test.ok((select count(*) from api.donor_duplicates('Synthetic K. Asha')) = 0, 'nor does guessing it with an initial');
select test.ok((select name from api.donor_duplicates('Somebody', 'asha@example.org')) = 'Private donor', 'a clash on email shows no name');
reset role;

-- ======================================================= MERGE AND REMOVE ==
select test.as_member('PK-FRH');
set role authenticated;
select api.add_donor('Synthetic A. Rao', 'person', 'Pune', 'event', 'rao@example.org', null, null, false, null, true) ->> 'donorId' as d2 \gset
select api.add_donor('Synthetic Third', 'person', 'Pune', 'event', 'third@example.org') ->> 'donorId' as d3 \gset
select api.log_donor_interaction(:'d3', 'visit', app.ist_today() - 3, 'Visited the synthetic library') \gset x_
select test.expect_error(format($q$select api.merge_donors(%L, %L)$q$, :'d2', :'d2'), 'DONOR_MERGE_INVALID');
select api.merge_donors(:'d2', :'d3') \gset x_
select test.ok(not exists (select 1 from api.donor_board() where donor_id = :'d3') and jsonb_array_length(api.donor_detail(:'d2') -> 'interactions') = 1, 'the kept record shows both histories');
select test.ok((api.donor_contact(:'d2') #>> '{others,0,email}') = 'third@example.org', 'the merged record''s details are kept');
select api.merge_donors(:'d1', :'d2') \gset x_
select test.ok(jsonb_array_length(api.donor_detail(:'d1') -> 'merged') = 2, 'a chain of merges ends at one record');
select test.ok(jsonb_array_length(api.donor_detail(:'d1') -> 'opened') = 3, 'leads see who opened the details');
select api.unmerge_donor(:'d3') \gset x_
select test.ok(exists (select 1 from api.donor_board() where donor_id = :'d3'), 'a merge can be undone');
select test.expect_error(format($q$select api.erase_donor(%L, 'Wrong Name')$q$, :'d1'), 'DONOR_ERASE_NAME_MISMATCH');
-- d3 was merged into d1 through d2, then separated: d1's history names it until it is removed.
select test.ok(api.donor_detail(:'d1')::text like '%Synthetic Third%', 'the history names a separated donor');
select api.erase_donor(:'d3', 'Synthetic Third') \gset x_
select test.ok(api.donor_detail(:'d1')::text not like '%Synthetic Third%', 'removing a donor also removes the name from another record''s history');
select api.erase_donor(:'d1', 'synthetic asha') \gset x_
select test.expect_error(format($q$select api.donor_detail(%L)$q$, :'d1'), 'DONOR_NOT_FOUND');
select test.expect_error(format($q$select api.unmerge_donor(%L)$q$, :'d2'), 'DONOR_NOT_FOUND');
reset role;
select test.ok(not exists (select 1 from public.donor_private where donor_id in (:'d1', :'d2')) and not exists (select 1 from public.donor_interactions where donor_id in (:'d1', :'d2'))
               and not exists (select 1 from public.donors where name ~ 'Asha|Rao'), 'removing a donor removes the merged record''s details too');
select test.ok(exists (select 1 from public.donor_access_log where subject = :'d1'), 'the access log outlives the donor');

-- ============================================================== ENQUIRIES ==
select test.as_member('PK-IO');
set role authenticated;
select test.expect_error($q$select api.add_donor_enquiry('books', 'Synthetic Caller', 'Has a box of books')$q$, 'ENQUIRY_CONTACT_REQUIRED');
select api.add_donor_enquiry('books', 'Synthetic Caller', 'Has a box of books', 'caller@example.org') ->> 'enquiryId' as e1 \gset
select test.ok((select owner_member_id is null and due_on > app.ist_today() from api.donor_enquiry_board()), 'an enquiry waits for an owner, with a due date');
select test.expect_error(format($q$select api.assign_donor_enquiry(%L, 'PK-IO')$q$, :'e1'), 'DONOR_OWNER_INVALID');
reset role;
select test.as_member('PK-PR1');
set role authenticated;
select test.expect_error(format($q$select api.donor_enquiry_contact(%L)$q$, :'e1'), 'DONOR_CONTACT_NOT_AUTHORISED');
select test.expect_error(format($q$select api.settle_donor_enquiry(%L, 'answered', 'Replied by email')$q$, :'e1'), 'ENQUIRY_NOT_AUTHORISED');
select test.expect_error(format($q$select api.assign_donor_enquiry(%L, 'PK-PRH')$q$, :'e1'), 'ENQUIRY_NOT_AUTHORISED');
select api.assign_donor_enquiry(:'e1', 'PK-PR1') \gset x_
select test.ok(api.donor_enquiry_contact(:'e1') ->> 'email' = 'caller@example.org', 'its owner can open the contact');
select test.expect_error(format($q$select api.settle_donor_enquiry(%L, 'answered', '')$q$, :'e1'), 'ENQUIRY_OUTCOME_REQUIRED');
select api.settle_donor_enquiry(:'e1', 'answered', 'Collecting the books on Saturday') \gset x_
select test.expect_error(format($q$select api.settle_donor_enquiry(%L, 'closed', 'Again please')$q$, :'e1'), 'ENQUIRY_NOT_FOUND');
select api.add_donor('Synthetic Caller', 'person', null, 'enquiry', 'caller@example.org', null, null, false, null, false, :'e1') ->> 'donorId' as d4 \gset
select test.ok(jsonb_array_length(api.donor_detail(:'d4') -> 'enquiries') = 1, 'an enquiry can become a donor');
reset role;
select test.ok((select count(*) from public.donor_access_log where subject = :'e1') = 1, 'opening an enquiry''s contact is logged');

-- =========================================================== REMOVING ACCESS ==
select test.as_member('PK-EC');
set role authenticated;
select test.expect_error($q$select api.load_sample_donors()$q$, 'FUNDRAISING_SAMPLES_NOT_AVAILABLE');
select api.remove_fundraising_person('PK-PR1', 'pr_outreach') \gset x_
select test.ok((select owner_member_id is null from api.donor_board() where donor_id = :'d4'), 'their donors go back to having no owner');
reset role;
select test.as_member('PK-PR1');
set role authenticated;
select test.expect_error('select * from api.donor_board()', 'FUNDRAISING_NOT_AUTHORISED');
reset role;

-- The audit log holds no donor's name, email or note.
select test.ok((select count(*) from public.audit_log where module = 'fundraising') > 10
               and not exists (select 1 from public.audit_log where module = 'fundraising' and (reason is not null or details <> '{}'::jsonb)), 'the audit log carries no donor details');
select test.as_member('PK-HR');
set role authenticated;
select test.ok(not exists (select 1 from public.audit_log where module = 'fundraising'), 'only the Council reads fundraising entries in the audit log');
reset role;

-- The daily limit on opening details.
insert into public.rate_hits (member_id, action) select 'PK-IO', 'donor_contact' from generate_series(1, 60);
select test.as_member('PK-IO');
set role authenticated;
select test.expect_error(format($q$select api.donor_contact(%L)$q$, :'d4'), 'RATE_LIMITED');
reset role;

-- ================================================================ GO LIVE ==
select set_config('request.jwt.claims', '', false);
select app.fundraising_go_live();
select test.ok(not exists (select 1 from public.donors) and not exists (select 1 from public.donor_enquiries), 'going live clears every practice record');
select test.expect_error('select app.fundraising_go_live()', 'FUNDRAISING_ALREADY_LIVE');
select test.as_member('PK-FRH');
set role authenticated;
select test.expect_error($q$select api.load_sample_donors()$q$, 'FUNDRAISING_SAMPLES_NOT_AVAILABLE');
select test.ok((api.add_donor('Synthetic Live', 'person', null, 'event', 'live@synthetic.invalid.test') ->> 'donorId') is not null, 'after going live, ordinary addresses are accepted');
reset role;

-- Samples, on an empty desk in practice mode.
delete from public.donors;
update public.fundraising_config set live = false;
select test.as_member('PK-FRH');
set role authenticated;
select api.load_sample_donors() \gset x_
select test.ok((select count(*) from api.donor_board()) = 3 and (select count(*) from api.donor_enquiry_board()) = 1, 'sample donors load once');
select test.expect_error($q$select api.load_sample_donors()$q$, 'FUNDRAISING_SAMPLES_NOT_AVAILABLE');
reset role;
