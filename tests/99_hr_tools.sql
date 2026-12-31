-- HR tools: the quick check after the induction, and the anonymous team pulse. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('ht_div', 'HR Tools Division') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('ht_div', 'ht_a', 'Department A', 'active'), ('ht_div', 'ht_b', 'Department B', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97189726-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'ht' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 14) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-HT-' || n, ('97189726-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'ht' || n || '@example.org',
       case when n <= 3 then 'appointed_role' else 'regular_member' end, case when n = 14 then 'inactive' else 'active' end,
       case when n > 3 then 'tier_1' end, case when n between 4 and 8 then 'ht_a' else 'ht_b' end
from generate_series(1, 14) n;
insert into public.member_departments (member_id, department_id) select member_id, primary_department_id from public.members where member_id like 'PK-HT-%';
insert into public.role_assignments (member_id, role_code) select member_id, 'regular_member' from public.members where member_id like 'PK-HT-%';
-- 1 is the HR Lead, 2 is on the Council, 3 is Department HR for A only.
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-HT-1', 'hr_admin', null), ('PK-HT-2', 'executive_council', null), ('PK-HT-3', 'department_hr', 'ht_a');

create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97189726-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
grant execute on function test.as_user(int) to authenticated;

-- ---- Quick check ----
set role authenticated;
select test.as_user(4);
select test.expect_error('select * from public.quick_check_questions', 'permission denied');
select test.expect_error('insert into public.quick_check_results (member_id, passed_at) values (''PK-HT-4'', now())', 'permission denied');
select test.ok(jsonb_array_length(api.quick_check() -> 'questions') = 5 and api.quick_check()::text not like '%"answer"%' and api.quick_check()::text not like '%"why"%', 'five questions come without their answers');
select test.expect_error('select api.answer_quick_check(array[2,1,2,3])', 'QUICK_CHECK_INCOMPLETE');
select test.expect_error('select api.answer_quick_check(null)', 'QUICK_CHECK_INCOMPLETE');
select test.expect_error('select api.answer_quick_check(array[2,1,2,3,null]::int[])', 'QUICK_CHECK_INCOMPLETE');
select api.answer_quick_check(array[1,1,2,3,1]) as wrong \gset
select test.ok((:'wrong'::jsonb ->> 'right')::int = 4 and :'wrong'::jsonb ->> 'passedAt' is null and :'wrong'::jsonb #>> '{results,0,right}' = 'false', 'one wrong answer does not pass, and says which');
select test.ok((api.answer_quick_check(array[2,1,2,3,1]) ->> 'passedAt') is not null, 'all five right passes');
select test.ok((api.answer_quick_check(array[1,1,1,1,1]) ->> 'passedAt') is not null, 'a pass is never taken away');
select test.ok((select tries from public.quick_check_results) = 3, 'a member reads their own result');
select test.as_user(9);
select test.ok((select count(*) from public.quick_check_results) = 0, 'another member does not see it');
select api.answer_quick_check(array[2,1,2,3,1]);
select test.as_user(1);
select test.ok((select count(*) from public.quick_check_results) = 2, 'the HR Lead sees everyone’s');
select test.as_user(3);
select test.ok((select string_agg(member_id, ',') from public.quick_check_results) = 'PK-HT-4', 'Department HR sees only their department’s');
select test.as_user(14);
select test.expect_error('select api.quick_check()', 'NOT_AN_ACTIVE_MEMBER');
select test.expect_error('select api.answer_quick_check(array[2,1,2,3,1])', 'NOT_AN_ACTIVE_MEMBER');

-- ---- Pulse: who may start one ----
select test.as_user(4);
select test.expect_error('select * from public.pulse_answered', 'permission denied');
select test.expect_error('select * from public.pulse_totals', 'permission denied');
select test.expect_error('select * from public.pulse_rounds', 'permission denied');
select test.expect_error('select api.start_pulse()', 'PULSE_NOT_AUTHORISED');
select test.as_user(3);
select test.expect_error('select api.start_pulse()', 'PULSE_NOT_AUTHORISED');
select test.as_user(1);
select test.expect_error('select * from public.pulse_answered', 'permission denied');
select api.start_pulse() ->> 'roundId' as r \gset
select test.expect_error('select api.start_pulse()', 'PULSE_TOO_SOON');
reset role;
select test.ok((select count(*) from public.notifications where event_type = 'hr.pulse_opened' and recipient_member_id like 'PK-HT-%') = 13, 'every active member is asked, nobody inactive');
set role authenticated;

-- ---- Answering ----
select test.as_user(4);
select test.expect_error(format('select api.answer_pulse(%L, 0, 3, 3)', :'r'), 'PULSE_INCOMPLETE');
select test.expect_error(format('select api.answer_pulse(%L, 3, null, 3)', :'r'), 'PULSE_INCOMPLETE');
select test.expect_error('select api.answer_pulse(''PLS-NONE'', 3, 3, 3)', 'PULSE_CLOSED');
select test.ok(api.pulse() #>> '{open,answered}' = 'false', 'an open pulse waits for an answer');
select api.answer_pulse(:'r', 5, 2, 4);
select test.expect_error(format('select api.answer_pulse(%L, 1, 1, 1)', :'r'), 'PULSE_ALREADY_ANSWERED');
select test.ok(api.pulse() #>> '{open,answered}' = 'true' and not (api.pulse() ->> 'canRead')::boolean and api.pulse() -> 'rounds' = '[]'::jsonb, 'a member sees that they answered, and no results');
select test.as_user(5); select api.answer_pulse(:'r', 4, 3, 4);
select test.as_user(6); select api.answer_pulse(:'r', 4, 3, 4);
select test.as_user(7); select api.answer_pulse(:'r', 4, 3, 4);
select test.as_user(8); select api.answer_pulse(:'r', 3, 4, 4);
select test.as_user(9); select api.answer_pulse(:'r', 1, 5, 1);
select test.as_user(14);
select test.expect_error(format('select api.answer_pulse(%L, 3, 3, 3)', :'r'), 'NOT_AN_ACTIVE_MEMBER');
select test.as_user(1);
select test.ok(api.pulse() -> 'rounds' = '[]'::jsonb, 'HR sees nothing while it is open');
reset role;
select test.ok((select count(*) from public.audit_log where target_id = :'r') = 1, 'only the start is audited, never an answer');
update public.pulse_rounds set opened_at = now() - interval '8 days', closes_at = now() - interval '1 day' where round_id = :'r';
set role authenticated;

-- ---- Results: groups of five, and no working out the rest ----
select test.as_user(10);
select test.expect_error(format('select api.answer_pulse(%L, 3, 3, 3)', :'r'), 'PULSE_CLOSED');
select test.as_user(1);
select test.ok(jsonb_array_length(api.pulse() #> '{rounds,0,departments}') = 1 and api.pulse() #>> '{rounds,0,departments,0,departmentId}' = 'ht_a'
               and (api.pulse() #>> '{rounds,0,departments,0,enjoy}')::numeric = 4.0, 'only the department with five answers is shown, as an average');
select test.ok(api.pulse() #> '{rounds,0,overall}' = 'null'::jsonb and api.pulse()::text not like '%ht_b%', 'the overall figure is held back when it would reveal the small group');
select test.expect_error('select api.start_pulse()', 'PULSE_TOO_SOON');
reset role;
update public.pulse_totals set answers = 5, enjoy_sum = 10, load_sum = 20, support_sum = 10 where round_id = :'r' and department_id = 'ht_b';
set role authenticated;
select test.as_user(2);
select test.ok((api.pulse() #>> '{rounds,0,overall,enjoy}')::numeric = 3.0 and (api.pulse() ->> 'canRead')::boolean, 'the Council reads the overall figure once every group is large enough');
select test.as_user(3);
select test.ok(api.pulse() -> 'rounds' = '[]'::jsonb and not (api.pulse() ->> 'canRead')::boolean, 'Department HR does not read results');
reset role;
update public.pulse_rounds set opened_at = now() - interval '30 days', closes_at = now() - interval '23 days' where round_id = :'r';
set role authenticated;
select test.as_user(1);
select test.ok((api.start_pulse() ->> 'ok')::boolean, 'a new pulse can start after 28 days');
reset role;
set role anon;
select test.expect_error('select api.pulse()', 'permission denied');
select test.expect_error('select api.quick_check()', 'permission denied');
reset role;
