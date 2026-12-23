-- =============================================================================
-- Migration 5000: the briefing pack for drives and events. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('operations', 'Operations'), ('multimedia', 'Multimedia');
insert into public.departments (division_id, department_id, name, status) values
  ('operations', 'vm', 'Volunteer Management', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('50505050-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'poc@example.org'), (3, 'v1@example.org'), (4, 'v2@example.org'), (5, 'gdm@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-BR-MGR', '50505050-0000-0000-0000-000000000001', 'Synthetic VM Manager',  'mgr@example.org', 'appointed_role', 'active', null,     'vm'),
  ('PK-BR-POC', '50505050-0000-0000-0000-000000000002', 'Synthetic POC',         'poc@example.org', 'regular_member', 'active', 'tier_2', 'vm'),
  ('PK-BR-V1',  '50505050-0000-0000-0000-000000000003', 'Synthetic Volunteer 1', 'v1@example.org',  'regular_member', 'active', 'tier_1', 'vm'),
  ('PK-BR-V2',  '50505050-0000-0000-0000-000000000004', 'Synthetic Volunteer 2', 'v2@example.org',  'regular_member', 'active', 'tier_1', 'vm'),
  ('PK-BR-GDM', '50505050-0000-0000-0000-000000000005', 'Synthetic GD Manager',  'gdm@example.org', 'appointed_role', 'active', null,     'gd');
insert into public.member_departments (member_id, department_id) values
  ('PK-BR-MGR', 'vm'), ('PK-BR-POC', 'vm'), ('PK-BR-V1', 'vm'), ('PK-BR-V2', 'vm'), ('PK-BR-GDM', 'gd');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-BR-MGR', 'PK-BR-POC', 'PK-BR-V1', 'PK-BR-V2', 'PK-BR-GDM']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-BR-MGR', 'department_manager', 'vm'), ('PK-BR-GDM', 'department_manager', 'gd');
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id)
values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-BR-MGR');

-- A drive in 2 days, run by the POC. Volunteer 1 is going; volunteer 2 is not.
select test.ready_site('Community library', 'CP', 'PK-BR-POC') as site \gset
select set_config('request.jwt.claims', '{"sub":"50505050-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.create_drive('vm', 'drive', 'Story hour', 'Community library, CP', date_trunc('hour', now()) + interval '2 days',
        date_trunc('hour', now()) + interval '2 days 2 hours', 'Reading with the children.', null, 'PK-BR-POC', :'site') ->> 'driveId') as d1 \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"50505050-0000-0000-0000-000000000003"}', false);
set role authenticated; select api.rsvp_drive(:'d1', true); reset role;

-- ================================================================ ALLOWED ==
select set_config('request.jwt.claims', '{"sub":"50505050-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.mark_drive_briefed(%L)$q$, :'d1'), 'DRIVE_BRIEF_MISSING');
select test.ok((api.save_drive_brief(:'d1', 'Library main gate, 9:45', 'POC on the drive group, or the library desk',
                 'https://maps.example.org/library', 'Kitab T-shirt, closed shoes', 'Water bottle, the story cards',
                 'https://chat.example.org/story-hour', 'Reach 15 minutes early.') ->> 'ok')::boolean, 'the POC writes the briefing pack');
select test.ok(not exists (select 1 from public.notifications where event_type = 'drive.brief_changed'), 'nobody is told before the briefing is done');
select test.ok((api.mark_drive_briefed(:'d1') ->> 'briefedAt') is not null, 'with a pack, the POC marks the briefing done');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-BR-V1' and event_type = 'drive.briefed' and related_record_id = :'d1'),
               'everyone going is told the briefing is ready');
select test.ok(not exists (select 1 from public.notifications where recipient_member_id = 'PK-BR-V2' and event_type = 'drive.briefed'),
               'someone not going is not told');

select set_config('request.jwt.claims', '{"sub":"50505050-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.save_drive_brief(:'d1', 'Library side gate, 9:45', 'POC on the drive group, or the library desk',
                 'https://maps.example.org/library', 'Kitab T-shirt, closed shoes', 'Water bottle, the story cards',
                 'https://chat.example.org/story-hour', 'Reach 15 minutes early.') ->> 'ok')::boolean, 'the department manager changes the pack');
select test.ok((api.save_drive_brief(:'d1', 'Library side gate, 9:45', 'POC on the drive group, or the library desk',
                 'https://maps.example.org/library', 'Kitab T-shirt, closed shoes', 'Water bottle, the story cards',
                 'https://chat.example.org/story-hour', 'Reach 15 minutes early.') ->> 'unchanged')::boolean, 'saving the same pack changes nothing');
select test.ok((select count(*) = 1 from public.drive_briefs), 'the manager reads the pack');
reset role;
select test.ok((select count(*) = 1 from public.notifications where recipient_member_id = 'PK-BR-V1' and event_type = 'drive.brief_changed'),
               'after the briefing, a change is sent once to everyone going');
select test.ok(exists (select 1 from public.audit_log where event_type = 'drive.brief_changed' and target_id = :'d1'), 'the change is audited');

select set_config('request.jwt.claims', '{"sub":"50505050-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select reporting_point = 'Library side gate, 9:45' from public.drive_briefs where drive_id = :'d1'), 'a volunteer going reads the pack');
reset role;

-- ================================================================ BLOCKED ==
select set_config('request.jwt.claims', '{"sub":"50505050-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.drive_briefs), 'someone not going does not see the pack');
select test.expect_error(format($q$select api.save_drive_brief(%L, 'Somewhere', 'Someone')$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error($q$insert into public.drive_briefs (drive_id, reporting_point, contact, updated_by_member_id)
                            select drive_id, 'Gate', 'Me', 'PK-BR-V2' from public.drives limit 1$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', '{"sub":"50505050-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error(format($q$select api.save_drive_brief(%L, 'Somewhere', 'Someone')$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.ok((select count(*) = 0 from public.drive_briefs), 'another department''s manager does not see the pack');
reset role;

select set_config('request.jwt.claims', '{"sub":"50505050-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.save_drive_brief(%L, '', 'Someone')$q$, :'d1'), 'DRIVE_BRIEF_POINT_REQUIRED');
select test.expect_error(format($q$select api.save_drive_brief(%L, 'Main gate', ' ')$q$, :'d1'), 'DRIVE_BRIEF_CONTACT_REQUIRED');
select test.expect_error(format($q$select api.save_drive_brief(%L, 'Main gate', 'Someone', 'http://maps.example.org')$q$, :'d1'), 'DRIVE_BRIEF_LINK_INVALID');
select test.expect_error(format($q$select api.save_drive_brief(%L, 'Main gate', 'Someone', null, '', '', 'not a link')$q$, :'d1'), 'DRIVE_BRIEF_LINK_INVALID');
select test.expect_error(format($q$select api.save_drive_brief(%L, 'Main gate', 'Someone', null, '', '', null, repeat('x', 1001))$q$, :'d1'), 'DRIVE_BRIEF_TOO_LONG');
reset role;

update public.drives set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where drive_id = :'d1';
select set_config('request.jwt.claims', '{"sub":"50505050-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.save_drive_brief(%L, 'Main gate', 'Someone')$q$, :'d1'), 'DRIVE_NOT_OPEN');
reset role;
