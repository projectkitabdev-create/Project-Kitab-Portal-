-- =============================================================================
-- Migration 20261220000100: recognition and leaderboard. SYNTHETIC identities only.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mc_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mc_div', 'mc_a', 'Department A', 'active'), ('mc_div', 'mc_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95049504-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'c' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('95049504-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MC-A1', 'regular_member', 'tier_1', 'mc_a'), (2, 'PK-MC-A2', 'regular_member', 'tier_2', 'mc_a'),
             (3, 'PK-MC-MGR', 'appointed_role', null, 'mc_a'), (4, 'PK-MC-HR', 'appointed_role', null, 'mc_b'),
             (5, 'PK-MC-B1', 'regular_member', 'tier_2', 'mc_b'), (6, 'PK-MC-MGB', 'appointed_role', null, 'mc_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-MC-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-MC-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MC-MGR', 'department_manager', 'mc_a'), ('PK-MC-HR', 'hr_admin', null), ('PK-MC-MGB', 'department_manager', 'mc_b');

\set a1  '{"sub":"95049504-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"95049504-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"95049504-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"95049504-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"95049504-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"95049504-0000-0000-0000-000000000006"}'

-- A1 runs the department (lead); A2 is a tier 1 volunteer; B1 is outside it.
update public.members set tier = 'tier_1' where member_id = 'PK-MC-A2';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MC-A1', 'department_director', 'mc_a')
  on conflict do nothing;
update public.member_departments set department_role = 'lead' where member_id = 'PK-MC-A1' and department_id = 'mc_a';
update public.member_departments set department_role = 'volunteer' where member_id = 'PK-MC-A2' and department_id = 'mc_a';

-- ---------------------------------------------------------------- rules
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.set_channel_rules('dep:mc_a', 'moderators', 'default', 'default', 0)$q$, 'CHANNEL_EDIT_NOT_ALLOWED');

reset role;
create function pg_temp.hours(p_member text, p_dept text, p_hours numeric, p_status text, p_date date) returns void language sql as $f$
  insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version,
    activity_date, activity_completed_at, calculated_hours, max_awarded_hours, approved_hours, output_description, status,
    review_route, late_band, review_due_at, reviewed_at)
  values (p_member, p_dept, 'synthetic', 'synthetic', 'Synthetic activity', 'v1', p_date, p_date, p_hours, p_hours,
    case when p_status = 'pending_review' then 0 else p_hours end, 'Synthetic output description', p_status,
    'department_manager', 'on_time', now(), case when p_status = 'pending_review' then null else now() end)
$f$;
select (now() at time zone 'Asia/Kolkata')::date as today \gset
select pg_temp.hours('PK-MC-A1', 'mc_a', 5, 'approved', :'today');
select pg_temp.hours('PK-MC-A2', 'mc_a', 9, 'approved', :'today');
select pg_temp.hours('PK-MC-B1', 'mc_b', 7, 'adjusted', :'today');
select pg_temp.hours('PK-MC-MGR', 'mc_a', 50, 'pending_review', :'today');
select pg_temp.hours('PK-MC-A1', 'mc_a', 100, 'approved', (:'today'::date - 70));

select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.leaderboard() as b \gset
select test.ok(:'b'::jsonb -> 'top' -> 0 ->> 'memberId' = 'PK-MC-A2' and jsonb_array_length(:'b'::jsonb -> 'top') = 3, 'this month, verified hours only, most first');
select test.ok((:'b'::jsonb -> 'mine' ->> 'rank')::int = 3 and (:'b'::jsonb ->> 'totalHours')::numeric = 105, 'my rank and all-time hours');
select test.ok(jsonb_array_length(api.leaderboard(null, 'mc_b') -> 'top') = 1, 'a department board holds that department''s hours');
select test.expect_error(format('select api.leaderboard(%L)', (:'today'::date + 40)), 'MONTH_INVALID');
select test.expect_error(format('select api.leaderboard(%L)', (:'today'::date - 800)), 'MONTH_INVALID');
select test.expect_error($q$select * from public.leaderboard_optouts$q$, 'permission denied');
reset role;

-- Opting out removes you from everyone's board; your own hours stay yours.
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.set_leaderboard_optout(true);
select test.ok((api.leaderboard() ->> 'optedOut')::boolean and api.leaderboard() -> 'mine' = 'null'::jsonb
               and (api.leaderboard() ->> 'myHours')::numeric = 9, 'opted out: no rank, hours kept');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok(jsonb_array_length(api.leaderboard() -> 'top') = 2, 'an opted-out member is not listed');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.set_leaderboard_optout(false);
select test.ok(jsonb_array_length(api.leaderboard() -> 'top') = 3, 'and can come back');
reset role;
