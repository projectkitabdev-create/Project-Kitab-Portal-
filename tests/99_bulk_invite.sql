-- =============================================================================
-- Migration 6400: bulk invite. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name) values
  ('programmes', 'dept_a', 'Department A'), ('programmes', 'dept_b', 'Department B');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('64646464-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'hr@example.org'), (2, 'm1@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-HR', '64646464-0000-0000-0000-000000000001', 'Synthetic HR',     'hr@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-M1', '64646464-0000-0000-0000-000000000002', 'Synthetic Member', 'm1@example.org', 'regular_member', 'active', 'tier_1', 'dept_a');
insert into public.member_departments (member_id, department_id) values ('PK-HR', 'dept_a'), ('PK-M1', 'dept_a');
insert into public.role_assignments (member_id, role_code) values ('PK-HR', 'regular_member'), ('PK-M1', 'regular_member'), ('PK-HR', 'hr_admin');

select test.ok(not has_function_privilege('anon', 'api.admin_bulk_create_invitations(jsonb, text)', 'execute'), 'anon cannot bulk invite');
select test.ok(has_function_privilege('authenticated', 'api.admin_bulk_create_invitations(jsonb, text)', 'execute'), 'signed-in members can call it (rights are checked inside)');

-- ------------------------------------------------------------------ blocked --
select set_config('request.jwt.claims', '{"sub":"64646464-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_bulk_create_invitations('[{"name":"Synthetic A","email":"a@example.org","tier":"tier_1","departmentIds":["dept_a"]}]', 'A member tries to invite people')$q$,
                         'ADMIN_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"64646464-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_bulk_create_invitations('[{"name":"Synthetic A","email":"a@example.org","tier":"tier_1","departmentIds":["dept_a"]}]', 'short')$q$,
                         'ADMIN_REASON_REQUIRED');
select test.expect_error($q$select api.admin_bulk_create_invitations('[]', 'Spring volunteer intake')$q$, 'ADMIN_BULK_SIZE_INVALID');
select test.expect_error($q$select api.admin_bulk_create_invitations('{"name":"x"}', 'Spring volunteer intake')$q$, 'ADMIN_BULK_SIZE_INVALID');
select test.expect_error(format($q$select api.admin_bulk_create_invitations(%L, 'Spring volunteer intake')$q$,
                                (select jsonb_agg(jsonb_build_object('name', 'Synthetic ' || n, 'email', 'over' || n || '@example.org',
                                                                     'tier', 'tier_1', 'departmentIds', jsonb_build_array('dept_a')))
                                   from generate_series(1, 41) n)), 'ADMIN_BULK_SIZE_INVALID');
reset role;
select test.ok(not exists (select 1 from public.members where email_lower like 'over%'), 'an oversized batch invites nobody');

-- A cancelled invitation, so the batch can reissue it.
select set_config('request.jwt.claims', '{"sub":"64646464-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.admin_create_invitation('Synthetic Lapsed', 'lapsed@example.org', 'tier_1', array['dept_a'], 'dept_a', 'Recruited for the reading programme') ->> 'memberId') as lapsed \gset
select api.admin_cancel_member_invitation(:'lapsed', 'Candidate postponed joining');

-- ------------------------------------------------- allowed: a mixed batch --
select api.admin_bulk_create_invitations($j$[
  {"name":"Synthetic New One","email":"New.One@Example.org","tier":"tier_1","departmentIds":["dept_a"]},
  {"name":"Synthetic New Two","email":"new.two@example.org","tier":"tier_2","departmentIds":["dept_a","dept_b"],"primaryDepartmentId":"dept_b"},
  {"name":"Synthetic Bad Email","email":"not-an-email","tier":"tier_1","departmentIds":["dept_a"]},
  {"name":"Synthetic Copy","email":"new.one@example.org","tier":"tier_1","departmentIds":["dept_a"]},
  {"name":"Synthetic Member","email":"m1@example.org","tier":"tier_1","departmentIds":["dept_a"]},
  {"name":"Synthetic Nowhere","email":"nowhere@example.org","tier":"tier_1","departmentIds":["dept_zz"]},
  {"name":"Synthetic Tierless","email":"tierless@example.org","tier":"tier_9","departmentIds":["dept_a"]},
  "just a string",
  {"name":"Synthetic No Dept","email":"nodept@example.org","tier":"tier_1"},
  {"name":"Synthetic Self","email":"hr@example.org","tier":"tier_1","departmentIds":["dept_a"]},
  {"name":"Synthetic Lapsed","email":"lapsed@example.org","tier":"tier_3","departmentIds":["dept_b"]}
]$j$::jsonb, 'Spring volunteer intake') as batch \gset
reset role;

select test.ok((:'batch'::jsonb ->> 'invited')::int = 2 and (:'batch'::jsonb ->> 'reissued')::int = 1 and (:'batch'::jsonb ->> 'skipped')::int = 8,
               'two invited, one reissued, eight skipped');
select test.ok((select string_agg(coalesce(r ->> 'code', r ->> 'status'), ',' order by (r ->> 'row')::int)
                  from jsonb_array_elements(:'batch'::jsonb -> 'results') r)
               = 'invited,invited,ADMIN_EMAIL_INVALID,ADMIN_BULK_DUPLICATE_ROW,ADMIN_EMAIL_ALREADY_REGISTERED,ADMIN_DEPARTMENT_UNAVAILABLE,'
                 'ADMIN_TIER_INVALID,ADMIN_BULK_ROW_INVALID,ADMIN_BULK_ROW_INVALID,ADMIN_SELF_INVITATION_NOT_ALLOWED,reissued',
               'every row has its own outcome, in order');
select test.ok((select status = 'invited' and created_by_member_id = 'PK-HR' from public.members where email_lower = 'new.one@example.org'),
               'a good row becomes an invited member, email lower-cased');
select test.ok((select tier = 'tier_2' and primary_department_id = 'dept_b' and department_ids @> array['dept_a', 'dept_b']
                  from public.member_invitations where email_lower = 'new.two@example.org' and status = 'invited'),
               'tier, departments and primary department are kept');
select test.ok((select primary_department_id = 'dept_a' from public.member_invitations where email_lower = 'new.one@example.org'), 'the primary department defaults to the first one');
select test.ok((select count(*) = 1 from public.member_invitations where email_lower = 'lapsed@example.org' and status = 'invited' and tier = 'tier_3'),
               'a cancelled invitation is reissued with the new details');
select test.ok(not exists (select 1 from public.members where email_lower in ('not-an-email', 'nowhere@example.org', 'tierless@example.org', 'nodept@example.org')),
               'bad rows create nobody');
select test.ok((select count(*) = 1 from public.audit_log where event_type = 'admin.members_bulk_invited' and actor_member_id = 'PK-HR'
                  and details ->> 'invited' = '2' and details ->> 'skipped' = '8'), 'the batch is audited once, with its counts');
select test.ok((select count(*) = 2 from public.audit_log where event_type = 'admin.member_invited' and target_member_id in
                  (select member_id from public.members where email_lower in ('new.one@example.org', 'new.two@example.org'))),
               'each invitation keeps its own audit entry');

-- ------------------------------------------- the shared 40-a-day invitation limit --
-- Top HR up to 39 invitations today, so one more row goes through and the next is skipped.
insert into public.rate_hits (member_id, action)
select 'PK-HR', 'invitation' from generate_series(1, 39 - (select count(*) from public.rate_hits where member_id = 'PK-HR' and action = 'invitation'));
select set_config('request.jwt.claims', '{"sub":"64646464-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.admin_bulk_create_invitations($j$[
  {"name":"Synthetic Last","email":"last@example.org","tier":"tier_1","departmentIds":["dept_a"]},
  {"name":"Synthetic Late","email":"late@example.org","tier":"tier_1","departmentIds":["dept_a"]}
]$j$::jsonb, 'Spring volunteer intake, part two') as limited \gset
reset role;
select test.ok((select string_agg(coalesce(r ->> 'code', r ->> 'status'), ',' order by (r ->> 'row')::int)
                  from jsonb_array_elements(:'limited'::jsonb -> 'results') r) = 'invited,RATE_LIMITED',
               'rows past the daily invitation limit are skipped, not the whole batch');
select test.ok(not exists (select 1 from public.members where email_lower = 'late@example.org'), 'the skipped row invites nobody');
