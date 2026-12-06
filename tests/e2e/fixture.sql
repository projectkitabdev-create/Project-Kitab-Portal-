-- =============================================================================
-- End-to-end fixture: SYNTHETIC data only, for the LOCAL Supabase stack (`npx supabase start`).
-- Never run this on the live project.
--
-- Loaded by web/e2e/prepare.mjs after the migrations and supabase/seed.sql, and after it has
-- created the five sign-in accounts through the local Auth admin API. This file links those
-- accounts to member rows by email. Personas (README "End-to-end tests"):
--   volunteer  regular member in Content Writing
--   head       Department Director of Content Writing and of PR and Outreach
--   hr         Human Resources
--   io         Integrated Operations (IO Manager step of the issue ladder)
--   council    Executive Council
-- =============================================================================
\set ON_ERROR_STOP 1

insert into public.divisions (division_id, name) values
  ('multimedia', 'Multimedia'), ('outreach', 'Outreach');
insert into public.departments (division_id, department_id, name) values
  ('multimedia', 'content_writing', 'Content Writing'), ('outreach', 'pr', 'PR and Outreach');

-- The accounts must exist already (prepare.mjs creates them); fail loudly if one is missing.
do $$
declare missing text;
begin
  select string_agg(e, ', ') into missing
    from unnest(array['e2e-volunteer@example.org', 'e2e-head@example.org', 'e2e-hr@example.org',
                      'e2e-io@example.org', 'e2e-council@example.org']) e
   where not exists (select 1 from auth.users u where lower(u.email) = e);
  if missing is not null then raise exception 'E2E fixture: create these auth users first: %', missing; end if;
end $$;

insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select p.member_id, u.id, p.display_name, p.email, p.member_type, 'active', p.tier, 'content_writing'
from (values
  ('PK-E2E-VOL',  'Synthetic Volunteer', 'e2e-volunteer@example.org', 'regular_member', 'tier_1'),
  ('PK-E2E-HEAD', 'Synthetic Head',      'e2e-head@example.org',      'appointed_role', null),
  ('PK-E2E-HR',   'Synthetic HR',        'e2e-hr@example.org',        'appointed_role', null),
  ('PK-E2E-IO',   'Synthetic IO',        'e2e-io@example.org',        'appointed_role', null),
  ('PK-E2E-EC',   'Synthetic Council',   'e2e-council@example.org',   'appointed_role', null)
) p(member_id, display_name, email, member_type, tier)
join auth.users u on lower(u.email) = p.email;

insert into public.member_departments (member_id, department_id) values
  ('PK-E2E-VOL', 'content_writing'), ('PK-E2E-HEAD', 'content_writing'), ('PK-E2E-HEAD', 'pr'),
  ('PK-E2E-HR', 'content_writing'), ('PK-E2E-IO', 'content_writing'), ('PK-E2E-EC', 'content_writing');

insert into public.role_assignments (member_id, role_code, department_id)
select m, 'regular_member', null from unnest(array['PK-E2E-VOL', 'PK-E2E-HEAD', 'PK-E2E-HR', 'PK-E2E-IO', 'PK-E2E-EC']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-E2E-HEAD', 'department_director', 'content_writing'), ('PK-E2E-HEAD', 'department_director', 'pr'),
  ('PK-E2E-HR', 'hr_admin', null), ('PK-E2E-IO', 'integrated_operations', null), ('PK-E2E-EC', 'executive_council', null);

-- Everyone has finished the first-sign-in portal intro, so each screen opens straight away.
insert into public.portal_intro (member_id, stops_done, completed_at)
select m, array['welcome', 'home', 'finish'], now() from unnest(array['PK-E2E-VOL', 'PK-E2E-HEAD', 'PK-E2E-HR', 'PK-E2E-IO', 'PK-E2E-EC']) m;

-- HR launches the Volunteering Hours Programme through the real api function, signed in as the
-- HR persona (the same claims PostgREST would set). The launch is then moved 30 days back so a
-- volunteer can log something they finished earlier today.
select set_config('request.jwt.claims', json_build_object('sub', auth_user_id, 'role', 'authenticated')::text, false)
  from public.members where member_id = 'PK-E2E-HR';
set role authenticated;
select api.admin_launch_volunteering_programme(true, 'Launch the programme for the end-to-end tests');
reset role;
update public.volunteering_config set programme_launch_at = now() - interval '30 days';
