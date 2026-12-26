-- =============================================================================
-- Migration 20270120000100: the public donation page. SYNTHETIC identities and donors only.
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

create temporary table facts as select 'contact'::text st, 'Synthetic Trust'::text n, 'REG-1'::text r, 'Synthetic Road'::text a, 'Synthetic Person'::text p, 'give@example.org'::text e, '1x00000000000000000000AA'::text k;
grant select on facts to anon, authenticated, service_role;
grant usage on schema test to service_role;
grant execute on all functions in schema test to service_role;

-- ====================================================== STARTS CLOSED ==
set role anon;
select test.ok(api.give_public() = '{"state":"closed"}'::jsonb, 'a visitor learns only that it is closed');
select test.expect_error($q$select api.give_settings()$q$, 'permission denied');
select test.expect_error($q$select api.set_give_page('closed','a','b','c','d','e@example.org','k')$q$, 'permission denied');
select test.expect_error($q$select api.give_enquiry('books','Visitor','v@example.org','A question here','h1')$q$, 'permission denied');
select test.expect_error($q$select * from public.give_page$q$, 'permission denied');
select test.expect_error($q$select * from public.give_hits$q$, 'permission denied');
reset role;
select test.as_member('PK-PR1'); set role authenticated;
select test.expect_error($q$select api.give_settings()$q$, 'FUNDRAISING_NOT_AUTHORISED');
select test.expect_error($q$select api.give_enquiry('books','Visitor','v@example.org','A question here','h1')$q$, 'permission denied');
reset role;
select test.as_member('PK-FRH'); set role authenticated;
select test.ok(api.give_settings() ->> 'canChange' = 'false', 'fundraising people can read the settings');
select test.expect_error($q$select api.set_give_page('closed',null,null,null,null,null,null)$q$, 'FINANCE_COUNCIL_ONLY');
reset role;

-- ======================================================= OPENING IT ==
set role service_role;
select test.expect_error($q$select api.give_enquiry('books','Visitor','v@example.org','A question here','h1')$q$, 'GIVE_CLOSED');
reset role;
select test.as_member('PK-EC'); set role authenticated;
select test.expect_error($q$select api.set_give_page(st,n,r,a,p,e,k) from facts$q$, 'GIVE_DESK_NOT_LIVE');
select test.expect_error($q$select api.set_give_page('open',n,r,a,p,e,k) from facts$q$, 'GIVE_STATE_INVALID');
reset role;
select set_config('request.jwt.claims', '', false);
select app.fundraising_go_live();
select test.as_member('PK-EC'); set role authenticated;
select test.expect_error($q$select api.set_give_page(st,n,r,a,p,e,'') from facts$q$, 'GIVE_FACTS_REQUIRED');
select api.set_give_page(st,n,r,a,p,e,k) from facts \gset x_
reset role;
set role anon;
select test.ok(api.give_public() ->> 'state' = 'contact' and api.give_public() ->> 'legalName' = 'Synthetic Trust' and api.give_public() ->> 'changed_by_member_id' is null,
  'once open for contact, a visitor sees the facts and no member');
reset role;

-- ====================================================== A QUESTION ==
set role service_role;
select test.ok(api.give_enquiry('books','Visitor One','v1@example.org','I have books to give','h1') ->> 'ok' = 'true', 'the server can pass a question on');
select test.ok(api.give_enquiry('question','Visitor Two','98765 43210','Please ring me','h1') ->> 'ok' = 'true', 'a phone number works too');
select test.expect_error($q$select api.give_enquiry('books','Visitor','nonsense','A question here','h2')$q$, 'DONOR_');
select test.expect_error($q$select api.give_enquiry('spam','Visitor','v@example.org','A question here','h2')$q$, 'ENQUIRY_TOPIC_INVALID');
select api.give_enquiry('other','Visitor','v1@example.org','Second question','h2') as s2, api.give_enquiry('other','Visitor','v1@example.org','Third question','h3') as s3 \gset
select test.expect_error($q$select api.give_enquiry('other','Visitor','v1@example.org','Fourth question','h4')$q$, 'GIVE_TOO_MANY');
select api.give_enquiry('other','Vi','a1@example.org','More from one place','h9') as s4, api.give_enquiry('other','Va','a2@example.org','More from one place','h9') as s5 \gset
reset role;
select test.ok((select count(*) from public.donor_enquiries where created_by_member_id is null and not is_practice and owner_member_id is null and donor_id is null) >= 4, 'questions wait unassigned and touch no donor');
select test.ok((select count(*) from public.notifications where module = 'fundraising' and event_type = 'enquiry' and (title || body) ~ 'Visitor|@') = 0
  and exists (select 1 from public.notifications where module = 'fundraising' and event_type = 'enquiry'), 'leads are told, and no name is in the notice');
select test.as_member('PK-FRH'); set role authenticated;
select test.ok(exists (select 1 from api.donor_enquiry_board() b), 'the desk sees them');
reset role;
