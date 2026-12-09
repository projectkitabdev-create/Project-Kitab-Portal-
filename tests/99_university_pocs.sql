-- =============================================================================
-- Migration 5200: University POCs. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('pr_outreach', 'PR and Outreach'), ('programs_education', 'Programmes'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('pr_outreach', 'pr_outreach', 'PR and Outreach', 'active'), ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'),
  ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('52525252-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'u' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('52525252-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'u' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-UP-PR', 'regular_member', 'pr_outreach'), (2, 'PK-UP-VMH', 'appointed_role', 'volunteer_management'),
             (3, 'PK-UP-VM1', 'regular_member', 'volunteer_management'), (4, 'PK-UP-VM2', 'regular_member', 'volunteer_management'),
             (5, 'PK-UP-HR', 'appointed_role', 'hr'), (6, 'PK-UP-OUT', 'regular_member', 'hr')) v(n, m, t, d);
insert into public.member_departments (member_id, department_id) values
  ('PK-UP-PR', 'pr_outreach'), ('PK-UP-VMH', 'volunteer_management'), ('PK-UP-VM1', 'volunteer_management'),
  ('PK-UP-VM2', 'volunteer_management'), ('PK-UP-HR', 'hr'), ('PK-UP-OUT', 'hr');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-UP-PR', 'PK-UP-VMH', 'PK-UP-VM1', 'PK-UP-VM2', 'PK-UP-HR', 'PK-UP-OUT']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-UP-VMH', 'department_manager', 'volunteer_management'), ('PK-UP-HR', 'hr_admin', null);

-- Colleges: C5 at proposal (5), C8 active (8), C3 at first contact (3); and a school at 8.
insert into public.partners (partner_id, name, name_key, kind, city, city_key, owner_member_id, stage, created_by_member_id) values
  ('PTR-C5', 'Synthetic College Five',  'syntheticcollegefive',  'college', 'Pune',  'pune',  'PK-UP-PR', 5, 'PK-UP-PR'),
  ('PTR-C8', 'Synthetic College Eight', 'syntheticcollegeeight', 'college', 'Delhi', 'delhi', 'PK-UP-PR', 8, 'PK-UP-PR'),
  ('PTR-C3', 'Synthetic College Three', 'syntheticcollegethree', 'college', 'Delhi', 'delhi', 'PK-UP-PR', 3, 'PK-UP-PR'),
  ('PTR-S8', 'Synthetic School',        'syntheticschool',       'school',  'Delhi', 'delhi', 'PK-UP-PR', 8, 'PK-UP-PR');
insert into public.partner_contacts (partner_id, name, role, phone, email, added_by_member_id) values
  ('PTR-C8', 'Synthetic Coordinator', 'Coordinator', '+91 00000 00000', 'coord@example.org', 'PK-UP-PR'),
  ('PTR-C5', 'Synthetic Dean', 'Dean', '+91 00000 00001', 'dean@example.org', 'PK-UP-PR');

\set pr   '{"sub":"52525252-0000-0000-0000-000000000001"}'
\set vmh  '{"sub":"52525252-0000-0000-0000-000000000002"}'
\set vm1  '{"sub":"52525252-0000-0000-0000-000000000003"}'
\set vm2  '{"sub":"52525252-0000-0000-0000-000000000004"}'
\set hr   '{"sub":"52525252-0000-0000-0000-000000000005"}'
\set out  '{"sub":"52525252-0000-0000-0000-000000000006"}'

-- ================================================================ BLOCKED ==
select set_config('request.jwt.claims', :'vm1', false);
set role authenticated;
select test.expect_error('select api.university_partners()', 'UNIVERSITY_POC_NOT_AUTHORISED');
select test.expect_error($q$select api.set_university_poc('PTR-C8', 'PK-UP-VM1')$q$, 'UNIVERSITY_POC_NOT_AUTHORISED');
select test.expect_error('select api.university_poc_candidates()', 'UNIVERSITY_POC_NOT_AUTHORISED');
select test.ok((select count(*) = 0 from public.partners), 'a VM member who looks after no college sees no partner');
reset role;

select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.expect_error($q$select api.set_university_poc('PTR-S8', 'PK-UP-VM1')$q$, 'UNIVERSITY_POC_NOT_COLLEGE');
select test.expect_error($q$select api.set_university_poc('PTR-C3', 'PK-UP-VM1')$q$, 'PARTNER_NOT_FOUND');
select test.expect_error($q$select api.set_university_poc('PTR-C8', 'PK-UP-OUT')$q$, 'UNIVERSITY_POC_INVALID');
select test.expect_error($q$select api.set_university_poc('PTR-C8', 'PK-NOBODY')$q$, 'UNIVERSITY_POC_INVALID');
select test.expect_error($q$update public.partners set university_poc_member_id = 'PK-UP-VM1' where partner_id = 'PTR-C8'$q$, 'permission denied');

-- ================================================================ ALLOWED ==
select test.ok(jsonb_array_length(api.university_poc_candidates()) = 3, 'the candidates are the three VM members');
select test.ok((api.set_university_poc('PTR-C8', ' pk-up-vm1 ') ->> 'pocName') = 'Synthetic PK-UP-VM1', 'a VM head names a POC by Member ID');
select test.ok((api.set_university_poc('PTR-C8', 'PK-UP-VM1') ->> 'unchanged')::boolean, 'naming the same POC again changes nothing');
select test.ok((api.set_university_poc('PTR-C5', 'PK-UP-VM1') ->> 'ok')::boolean, 'one POC looks after several colleges');
select test.ok((select jsonb_array_length(api.university_partners()) = 2), 'the VM head sees the two colleges from stage 5, not the school or stage 3');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-UP-VM1' and event_type = 'partner.university_poc'),
               'the POC is told');
select test.ok(exists (select 1 from public.partner_events where partner_id = 'PTR-C8' and kind = 'university_poc'), 'the change is in the partner history');

select set_config('request.jwt.claims', :'vm1', false);
set role authenticated;
create temp table u as select e from jsonb_array_elements(api.university_partners()) e;
select test.ok((select count(*) = 2 from u), 'the POC sees the two colleges they look after');
select test.ok((select bool_and((e->>'isMine')::boolean) from u), 'both are marked theirs');
select test.ok((select e->'contacts' is not null and jsonb_array_length(e->'contacts') = 1 from u where e->>'partnerId' = 'PTR-C8'),
               'the POC sees an active college''s contacts');
select test.ok((select e->'contacts' = 'null'::jsonb or e->'contacts' is null from u where e->>'partnerId' = 'PTR-C5'),
               'but not the contacts of a college still at proposal');
drop table u;
select test.ok((select count(*) = 2 from public.partners), 'the POC reads their colleges and no other partner');
select test.ok((select count(*) = 1 from public.partner_contacts), 'and only the active college''s contacts');
select test.expect_error('select * from api.partner_board()', 'PARTNER_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', :'vm2', false);
set role authenticated;
select test.expect_error('select api.university_partners()', 'UNIVERSITY_POC_NOT_AUTHORISED');
reset role;

-- A partner head (the board) and HR read; HR cannot assign.
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok(jsonb_array_length(api.university_partners()) = 2, 'HR reads the college list');
select test.expect_error($q$select api.set_university_poc('PTR-C8', 'PK-UP-VM2')$q$, 'UNIVERSITY_POC_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'pr', false);
set role authenticated;
select test.ok(jsonb_array_length(api.university_partners()) = 2, 'the register reads the college list');
reset role;

-- Handing a college to another POC tells the old one; clearing works.
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.ok((api.set_university_poc('PTR-C8', 'PK-UP-VM2') ->> 'ok')::boolean, 'the college moves to another POC');
select test.ok((api.set_university_poc('PTR-C5') ->> 'ok')::boolean, 'a POC can be cleared');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-UP-VM1' and event_type = 'partner.university_poc_ended'),
               'the old POC is told');
select set_config('request.jwt.claims', :'vm1', false);
set role authenticated;
select test.expect_error('select api.university_partners()', 'UNIVERSITY_POC_NOT_AUTHORISED');
select test.ok((select count(*) = 0 from public.partners), 'after handing over, the old POC sees no partner');
reset role;

-- A college that becomes another type loses its POC.
update public.partners set kind = 'school' where partner_id = 'PTR-C8';
select test.ok((select university_poc_member_id is null from public.partners where partner_id = 'PTR-C8'), 'changing the type clears the POC');
