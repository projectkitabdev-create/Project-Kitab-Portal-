-- =============================================================================
-- Migration 7100: the portal records that a member opened it as an installed app.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('ain_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('ain_div', 'ain_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('71007100-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'i' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 2) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('71007100-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'i' || n || '@example.org',
       'regular_member', 'active', 'tier_1', 'ain_a'
from (values (1, 'PK-IN-1'), (2, 'PK-IN-2')) v(n, m);
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-IN-%';

\set m1 '{"sub":"71007100-0000-0000-0000-000000000001"}'
\set m2 '{"sub":"71007100-0000-0000-0000-000000000002"}'

-- Not signed in: refused.
set role anon;
select test.expect_error($q$select api.mark_app_installed()$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', :'m1', false);
set role authenticated;
select test.ok(not exists (select 1 from public.app_installs), 'nothing is recorded before the app is opened');
select api.mark_app_installed();
select api.mark_app_installed();
select test.ok((select count(*) = 1 from public.app_installs where member_id = 'PK-IN-1'), 'opening the app records it once, safe to repeat');
reset role;

-- Members read only their own row.
select set_config('request.jwt.claims', :'m2', false);
set role authenticated;
select test.ok(not exists (select 1 from public.app_installs), 'another member cannot see who installed the app');
select test.expect_error($q$insert into public.app_installs (member_id) values ('PK-IN-2')$q$, 'permission denied');
reset role;
