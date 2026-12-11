-- =============================================================================
-- Migration 6900: the Founder / Managing Trustee has the Executive Council's powers.
-- Council membership (votes, Council size, holding a title) stays with the Council;
-- the final sign-off stays with the Managing Trustee.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- ============================================================ CATALOGUE ==
select test.ok(not exists (select capability_code from public.role_capabilities where role_code = 'executive_council'
                           except
                           select capability_code from public.role_capabilities where role_code = 'managing_trustee'),
               'trustee: holds every capability the Council holds');
select test.ok(exists (select 1 from public.role_capabilities where role_code = 'managing_trustee' and capability_code = 'executive.major_decision.signoff')
               and not exists (select 1 from public.role_capabilities where role_code = 'executive_council' and capability_code = 'executive.major_decision.signoff'),
               'trustee: the final sign-off stays with the Managing Trustee alone');
select test.ok(not exists (select capability_code from public.role_capabilities where role_code = 'managing_trustee'
                           except
                           select capability_code from public.role_allowed_capabilities where role_code = 'managing_trustee'),
               'trustee: every capability is allowed for the role template');
select test.ok(not exists (select group_code from public.role_groups where role_code = 'executive_council'
                           except
                           select group_code from public.role_groups where role_code = 'managing_trustee'),
               'trustee: in every role group the Council is in');
-- Safe to run again: no duplicates, no audit entry when nothing was added.
select app.seed_trustee_matches_council(true);
select test.ok(not exists (select 1 from public.audit_log where reason like 'Owner decision 11 Dec 2026%'),
               'trustee: a repeat grant adds nothing and writes no audit entry');

insert into public.divisions (division_id, name) values ('tc_division', 'Synthetic Division');
insert into public.departments (division_id, department_id, name, status) values ('tc_division', 'tc_one', 'Synthetic One', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('69006900-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'tc' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 4) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-TC-C1', '69006900-0000-0000-0000-000000000001', 'Synthetic Council One', 'tc1@example.org', 'appointed_role', 'active', null,     'tc_one', now()),
  ('PK-TC-C2', '69006900-0000-0000-0000-000000000002', 'Synthetic Council Two', 'tc2@example.org', 'appointed_role', 'active', null,     'tc_one', now()),
  ('PK-TC-T',  '69006900-0000-0000-0000-000000000003', 'Synthetic Trustee',     'tc3@example.org', 'appointed_role', 'active', null,     'tc_one', now()),
  ('PK-TC-M',  '69006900-0000-0000-0000-000000000004', 'Synthetic Member',      'tc4@example.org', 'regular_member', 'active', 'tier_1', 'tc_one', now());
insert into public.member_departments (member_id, department_id)
select m, 'tc_one' from unnest(array['PK-TC-C1', 'PK-TC-C2', 'PK-TC-T', 'PK-TC-M']) m;
insert into public.role_assignments (member_id, role_code) values
  ('PK-TC-C1', 'executive_council'), ('PK-TC-C2', 'executive_council'),
  ('PK-TC-T', 'managing_trustee'), ('PK-TC-M', 'regular_member');

-- The Trustee and a Council member pass the same capability checks (bar the sign-off).
select set_config('request.jwt.claims', '{"sub":"69006900-0000-0000-0000-000000000001"}', false);
create table test.council_caps as
select array_agg(c.capability_code order by c.capability_code) as caps from public.capabilities c where app.has_capability(c.capability_code);
select set_config('request.jwt.claims', '{"sub":"69006900-0000-0000-0000-000000000003"}', false);
select test.ok((select caps from test.council_caps)
                 = (select array_agg(c.capability_code order by c.capability_code) from public.capabilities c
                     where app.has_capability(c.capability_code) and c.capability_code <> 'executive.major_decision.signoff'),
               'trustee: passes exactly the Council''s capability checks, plus the sign-off');

-- ================================================================ ALLOWED ==
select test.ok(app.can_manage_no_show_list(app.current_member_id()), 'trustee: manages the no-show list');
select test.ok(app.has_role_group('no_show_protected') and app.has_role_group('council_reviewed_volunteering'),
               'trustee: protected from the no-show list; own hours go to executive review');
set role authenticated;
select test.ok((api.complaints() ->> 'handles')::boolean, 'trustee: handles complaints as the Council does');
select test.ok(api.integrated_operations_snapshot(30) is not null, 'trustee: reads the operations snapshot');
select test.ok(api.my_needs() is not null, 'trustee: my_needs runs');
select test.ok((api.council_create_title('Treasurer', '', 'A synthetic new title.') ->> 'titleCode') = 'treasurer',
               'trustee: creates a Council title');
select test.ok((api.council_assign_title('treasurer', 'PK-TC-C2', 'A synthetic reason.') ->> 'previousHolder') is null,
               'trustee: gives a title to a Council member');
select test.ok((api.council_remove_title('treasurer', 'A synthetic reason.') ->> 'ok')::boolean,
               'trustee: removes a title');
reset role;

-- ================================================================ BLOCKED ==
-- Council membership stays with the Council.
select set_config('request.jwt.claims', '{"sub":"69006900-0000-0000-0000-000000000003"}', false);
select test.ok(not app.is_council_voter(), 'trustee: does not vote as a Council member');
select test.ok(not ('PK-TC-T' = any(array(select app.council_member_ids()))), 'trustee: not counted as a Council member');
-- A Council member cannot give the Trustee a title: titles are for Council members.
select set_config('request.jwt.claims', '{"sub":"69006900-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.council_assign_title('general_secretary', 'PK-TC-T', 'A synthetic reason.')$q$, 'COUNCIL_TITLE_HOLDER_NOT_COUNCIL');
reset role;
-- A regular member gets none of it.
select set_config('request.jwt.claims', '{"sub":"69006900-0000-0000-0000-000000000004"}', false);
select test.ok(not app.can_manage_no_show_list(app.current_member_id()), 'trustee: a regular member does not manage the no-show list');
set role authenticated;
select test.ok(not coalesce((api.complaints() ->> 'handles')::boolean, false), 'trustee: a regular member does not handle complaints');
select test.expect_error($q$select api.council_create_title('Registrar', '', 'A synthetic new title.')$q$, 'COUNCIL_TITLE_NOT_AUTHORISED');
reset role;
select test.ok(not has_function_privilege('anon', 'app.seed_trustee_matches_council(boolean)', 'execute')
               and not has_function_privilege('authenticated', 'app.seed_trustee_matches_council(boolean)', 'execute'),
               'trustee: nobody signed in can run the grant');
