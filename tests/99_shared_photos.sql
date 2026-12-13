-- =============================================================================
-- Migration 7400: profile photos shown to everyone are readable by members (for Messages).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('sp_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('sp_div', 'sp_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('74007400-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'p' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 4) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-SP-' || n, ('74007400-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'p' || n || '@example.org',
       'regular_member', case when n = 4 then 'inactive' else 'active' end, 'tier_1', 'sp_a'
from generate_series(1, 4) n;
insert into public.role_assignments (member_id, role_code) select 'PK-SP-' || n, 'regular_member' from generate_series(1, 4) n;
insert into public.member_cards (member_id, photo_path, photo_visibility) values
  ('PK-SP-1', 'PK-SP-1/a.jpg', 'members'), ('PK-SP-2', 'PK-SP-2/b.jpg', 'only_me'), ('PK-SP-3', null, 'members');

select set_config('request.jwt.claims', '{"sub":"74007400-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) = 1 from public.member_cards where member_id = 'PK-SP-1'), 'a photo shown to everyone is readable by members');
select test.ok(not exists (select 1 from public.member_cards where member_id = 'PK-SP-2'), 'an only-me photo stays private');
select test.ok(exists (select 1 from public.member_cards where member_id = 'PK-SP-3'), 'a member still reads their own card');
reset role;

select set_config('request.jwt.claims', '{"sub":"74007400-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) = 2 from public.member_cards), 'the owner of an only-me photo sees their own and the shared one');
reset role;

select set_config('request.jwt.claims', '{"sub":"74007400-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok(not exists (select 1 from public.member_cards where member_id = 'PK-SP-1'), 'an inactive member sees no one else''s photo');
reset role;

set role anon;
select test.expect_error($q$select * from public.member_cards$q$, 'permission denied');
reset role;
