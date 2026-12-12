-- =============================================================================
-- Migration 7200: the portal banner.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('bnr_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('bnr_div', 'bnr_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('72007200-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'b' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 4) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('72007200-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'b' || n || '@example.org',
       t, 'active', tier, 'bnr_a'
from (values (1, 'PK-BN-IO', 'appointed_role', null), (2, 'PK-BN-DIR', 'appointed_role', null),
             (3, 'PK-BN-MGR', 'appointed_role', null), (4, 'PK-BN-VOL', 'regular_member', 'tier_1')) v(n, m, t, tier);
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-BN-IO', 'integrated_operations', null), ('PK-BN-DIR', 'department_director', 'bnr_a'),
  ('PK-BN-MGR', 'department_manager', 'bnr_a'), ('PK-BN-VOL', 'regular_member', null);

\set io  '{"sub":"72007200-0000-0000-0000-000000000001"}'
\set dir '{"sub":"72007200-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"72007200-0000-0000-0000-000000000003"}'
\set vol '{"sub":"72007200-0000-0000-0000-000000000004"}'

-- Who may not: a department manager and a volunteer.
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error($q$select api.post_banner('Hello')$q$, 'BANNER_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'vol', false);
set role authenticated;
select test.expect_error($q$select api.post_banner('Hello')$q$, 'BANNER_NOT_ALLOWED');
select test.expect_error($q$select api.take_down_banner()$q$, 'BANNER_NOT_ALLOWED');
select test.expect_error($q$insert into public.portal_banners (banner_id, body, posted_by) values ('BNR-X', 'Hi', 'PK-BN-VOL')$q$, 'permission denied');
reset role;

-- Integrated Operations puts one up; it runs for 24 hours and everyone reads it.
select set_config('request.jwt.claims', :'io', false);
set role authenticated;
select test.expect_error($q$select api.post_banner('   ')$q$, 'BANNER_TEXT_REQUIRED');
select test.expect_error(format($q$select api.post_banner(%L)$q$, repeat('x', 201)), 'BANNER_TEXT_REQUIRED');
select (api.post_banner('Book drive this Saturday at 10') ->> 'bannerId') as first \gset
reset role;
select test.ok((select ends_at - starts_at = interval '24 hours' from public.portal_banners where banner_id = :'first'), 'a banner runs for 24 hours');
select set_config('request.jwt.claims', :'vol', false);
set role authenticated;
select test.ok((select count(*) = 1 from public.portal_banners where taken_down_at is null and ends_at > now()), 'every member can read the banner');
reset role;

-- A department director replaces it: one banner at a time.
select set_config('request.jwt.claims', :'dir', false);
set role authenticated;
select (api.post_banner('Monthly reports are due Friday') ->> 'bannerId') as second \gset
reset role;
select test.ok((select taken_down_at is not null and taken_down_by = 'PK-BN-DIR' from public.portal_banners where banner_id = :'first'),
               'a new banner takes down the one showing');
select test.ok((select count(*) = 1 from public.portal_banners where taken_down_at is null and ends_at > now()), 'only one banner shows at a time');
select test.ok(exists (select 1 from public.audit_log where event_type = 'banner.posted' and actor_member_id = 'PK-BN-DIR'), 'posting is audited');

-- Taking it down early.
select set_config('request.jwt.claims', :'io', false);
set role authenticated;
select api.take_down_banner();
select test.expect_error($q$select api.take_down_banner()$q$, 'BANNER_NOT_FOUND');
reset role;
select test.ok(not exists (select 1 from public.portal_banners where taken_down_at is null and ends_at > now()), 'taking it down ends it');
