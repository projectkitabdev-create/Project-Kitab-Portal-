-- Migration 20270116000100: messages keep line breaks. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('lb_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('lb_div', 'lb_a', 'Department A', 'active'), ('lb_div', 'lb_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95119511-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'r' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('95119511-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-LB-A1', 'regular_member', 'tier_1', 'lb_a'), (2, 'PK-LB-A2', 'regular_member', 'tier_2', 'lb_a'),
             (3, 'PK-LB-MGR', 'appointed_role', null, 'lb_a'), (4, 'PK-LB-HR', 'appointed_role', null, 'lb_b'),
             (5, 'PK-LB-B1', 'regular_member', 'tier_2', 'lb_b'), (6, 'PK-LB-MGB', 'appointed_role', null, 'lb_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-LB-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-LB-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-LB-MGR', 'department_manager', 'lb_a'), ('PK-LB-HR', 'hr_admin', null), ('PK-LB-MGB', 'department_manager', 'lb_b');

\set a1  '{"sub":"95119511-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"95119511-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"95119511-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"95119511-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"95119511-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"95119511-0000-0000-0000-000000000006"}'

update public.members set tier = 'tier_2' where member_id = 'PK-LB-A1';
update public.members set tier = 'tier_1' where member_id = 'PK-LB-A2';

-- ---------------------------------------------------------------- line breaks
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.send_message('dep:lb_a', E'  one\r\ntwo\n\n\n\nthree\tend \n') ->> 'messageId' as sent \gset
reset role;
select test.ok((select body = E'one\ntwo\n\nthree end' from public.messages where message_id = :'sent'), 'send keeps line breaks, at most one blank line');
set role authenticated;
select api.edit_message(:'sent', E'four\nfive');
reset role;
select test.ok((select body = E'four\nfive' from public.messages where message_id = :'sent'), 'edit keeps line breaks');
set role authenticated;
select test.expect_error($q$select api.send_message('dep:lb_a', E' \n\n ')$q$, 'MESSAGE_REQUIRED');
reset role;
select test.ok((select count(*) = 0 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'api' and position('app.clean_text(p_body, 1, 4000, ''MESSAGE_REQUIRED'')' in p.prosrc) > 0), 'no message function still flattens lines');
