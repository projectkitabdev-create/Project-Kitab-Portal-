-- =============================================================================
-- Migration 6700: Executive Council titles. A title is a name only and grants nothing.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

select test.ok((select array_agg(name order by name) from public.council_titles where status = 'active')
                 = array['Chief Executive Officer', 'General Secretary', 'Strategy Director'],
               'council titles: the three titles are there from the start');
select test.ok(not exists (select 1 from public.role_definitions where role_code in (select title_code from public.council_titles))
               and not exists (select 1 from public.role_groups where role_code in (select title_code from public.council_titles)),
               'council titles: no title is a role or sits in a role group');

insert into public.divisions (division_id, name) values ('ct_division', 'Synthetic Division');
insert into public.departments (division_id, department_id, name, status) values ('ct_division', 'ct_one', 'Synthetic One', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('67006700-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'ct' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 5) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-CT-C1', '67006700-0000-0000-0000-000000000001', 'Synthetic Council One',   'ct1@example.org', 'appointed_role', 'active', null,     'ct_one', now()),
  ('PK-CT-C2', '67006700-0000-0000-0000-000000000002', 'Synthetic Council Two',   'ct2@example.org', 'appointed_role', 'active', null,     'ct_one', now()),
  ('PK-CT-C3', '67006700-0000-0000-0000-000000000003', 'Synthetic Council Three', 'ct3@example.org', 'appointed_role', 'active', null,     'ct_one', now()),
  ('PK-CT-T',  '67006700-0000-0000-0000-000000000004', 'Synthetic Trustee',       'ct4@example.org', 'appointed_role', 'active', null,     'ct_one', now()),
  ('PK-CT-M',  '67006700-0000-0000-0000-000000000005', 'Synthetic Member',        'ct5@example.org', 'regular_member', 'active', 'tier_1', 'ct_one', now());
insert into public.member_departments (member_id, department_id)
select m, 'ct_one' from unnest(array['PK-CT-C1', 'PK-CT-C2', 'PK-CT-C3', 'PK-CT-T', 'PK-CT-M']) m;
insert into public.role_assignments (member_id, role_code) values
  ('PK-CT-C1', 'executive_council'), ('PK-CT-C2', 'executive_council'), ('PK-CT-C3', 'executive_council'),
  ('PK-CT-T', 'managing_trustee'), ('PK-CT-M', 'regular_member');

-- What Council Two can do before any title: every capability check, their roles, groups and capabilities.
select set_config('request.jwt.claims', '{"sub":"67006700-0000-0000-0000-000000000002"}', false);
create table test.before_title as
select (select array_agg(c.capability_code order by c.capability_code) from public.capabilities c where app.has_capability(c.capability_code)) as caps,
       api.my_profile() - 'member' - 'unreadNotifications' as profile;

-- ================================================================ BLOCKED ==
select set_config('request.jwt.claims', '{"sub":"67006700-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error($q$select api.council_create_title('Treasurer', '', 'A synthetic new title.')$q$, 'COUNCIL_TITLE_NOT_AUTHORISED');
select test.expect_error($q$select api.council_assign_title('general_secretary', 'PK-CT-C2', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_NOT_AUTHORISED');
select test.expect_error($q$select api.council_remove_title('general_secretary', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_NOT_AUTHORISED');
select test.expect_error($q$select api.council_retire_title('general_secretary', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_NOT_AUTHORISED');
select test.expect_error($q$insert into public.council_titles (title_code, name) values ('x_title', 'X title')$q$, 'permission denied');
select test.expect_error($q$insert into public.member_council_titles (title_code, member_id, reason) values ('general_secretary', 'PK-CT-M', 'x')$q$, 'permission denied');
reset role;
-- A Managing Trustee is not an Executive Council member.
select set_config('request.jwt.claims', '{"sub":"67006700-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.council_create_title('Treasurer', '', 'A synthetic new title.')$q$, 'COUNCIL_TITLE_NOT_AUTHORISED');
reset role;
select test.ok(not has_function_privilege('anon', 'api.council_assign_title(text, text, text)', 'execute'), 'council titles: anon cannot assign');
select test.ok(not has_function_privilege('anon', 'api.council_create_title(text, text, text)', 'execute'), 'council titles: anon cannot create');
select test.ok(not has_table_privilege('anon', 'public.member_council_titles', 'select'), 'council titles: anon cannot read holders');

select set_config('request.jwt.claims', '{"sub":"67006700-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.council_assign_title('general_secretary', 'PK-CT-C1', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_SELF_BLOCKED');
select test.expect_error($q$select api.council_assign_title('general_secretary', 'PK-CT-M', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_HOLDER_NOT_COUNCIL');
select test.expect_error($q$select api.council_assign_title('general_secretary', 'PK-CT-T', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_HOLDER_NOT_COUNCIL');
select test.expect_error($q$select api.council_assign_title('general_secretary', 'PK-CT-C2', 'short')$q$, 'COUNCIL_TITLE_REASON_REQUIRED');
select test.expect_error($q$select api.council_assign_title('no_such_title', 'PK-CT-C2', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_NOT_FOUND');
select test.expect_error($q$select api.council_create_title('chief executive officer', '', 'A synthetic new title.')$q$, 'COUNCIL_TITLE_EXISTS');
select test.expect_error($q$select api.council_create_title('X', '', 'A synthetic new title.')$q$, 'COUNCIL_TITLE_NAME_INVALID');
select test.expect_error($q$select api.council_remove_title('general_secretary', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_NOT_HELD');

-- ================================================================ ALLOWED ==
select test.ok((api.council_create_title('  Treasurer ', 'Keeps the books, in name.', 'A synthetic new title.') ->> 'titleCode') = 'treasurer',
               'council titles: a Council member creates a title');
select test.ok((api.council_assign_title('general_secretary', 'PK-CT-C2', 'A synthetic reason.') ->> 'previousHolder') is null,
               'council titles: a Council member gives a title to another Council member');
select test.ok((select member_id from public.member_council_titles where title_code = 'general_secretary' and ended_at is null) = 'PK-CT-C2',
               'council titles: every member can read who holds a title');
reset role;

-- A title grants nothing: the same capabilities, roles, groups and capabilities in my_profile as before.
select set_config('request.jwt.claims', '{"sub":"67006700-0000-0000-0000-000000000002"}', false);
select test.ok((select caps from test.before_title)
                 is not distinct from (select array_agg(c.capability_code order by c.capability_code) from public.capabilities c where app.has_capability(c.capability_code)),
               'council titles: a title adds no capability');
select test.ok((select profile from test.before_title) = api.my_profile() - 'member' - 'unreadNotifications',
               'council titles: roles, groups and capabilities in my_profile are unchanged');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CT-C2' and event_type = 'executive.title_changed'),
               'council titles: the holder is told');

-- One holder per title: giving it to Council Three ends Council Two's.
select set_config('request.jwt.claims', '{"sub":"67006700-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.council_assign_title('general_secretary', 'PK-CT-C2', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_UNCHANGED');
select test.ok((api.council_assign_title('general_secretary', 'PK-CT-C3', 'A synthetic handover.') ->> 'previousHolder') = 'PK-CT-C2',
               'council titles: a title moves to its new holder');
select test.ok((select count(*) from public.member_council_titles where title_code = 'general_secretary' and ended_at is null) = 1,
               'council titles: one holder at a time');
select test.ok((api.council_remove_title('general_secretary', 'A synthetic removal.') ->> 'memberId') = 'PK-CT-C3',
               'council titles: a Council member takes a title away');
select api.council_retire_title('treasurer', 'A synthetic retirement.');
select test.ok((select status from public.council_titles where title_code = 'treasurer') = 'retired',
               'council titles: a title can be retired');
select test.expect_error($q$select api.council_assign_title('treasurer', 'PK-CT-C2', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_NOT_FOUND');
select api.council_assign_title('strategy_director', 'PK-CT-C2', 'A synthetic reason.');
reset role;

-- Losing the Executive Council role ends the title.
update public.role_assignments set revoked_at = now(), revoked_by_member_id = 'PK-CT-C1' where member_id = 'PK-CT-C2' and role_code = 'executive_council';
select test.ok(not exists (select 1 from public.member_council_titles where member_id = 'PK-CT-C2' and ended_at is null),
               'council titles: ending the Council role ends the title');
select test.ok((select count(*) from public.audit_log where event_type like 'executive.title_%') = 6,
               'council titles: every change is audited');
