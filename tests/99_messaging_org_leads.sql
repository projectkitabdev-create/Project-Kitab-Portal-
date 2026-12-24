-- =============================================================================
-- Migration 8650: the Management channel and organisation leads. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mol_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mol_div', 'mol_a', 'Department A', 'active'), ('mol_div', 'mol_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('80508050-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'o' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 9) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('80508050-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'o' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-OL-CNL', 'appointed_role', null, 'mol_b'), (2, 'PK-OL-IO', 'appointed_role', null, 'mol_b'),
             (3, 'PK-OL-CL', 'appointed_role', null, 'mol_b'), (4, 'PK-OL-HR', 'appointed_role', null, 'mol_b'),
             (5, 'PK-OL-MGR', 'appointed_role', null, 'mol_a'), (6, 'PK-OL-DIR', 'appointed_role', null, 'mol_b'),
             (7, 'PK-OL-T3', 'regular_member', 'tier_3', 'mol_a'), (8, 'PK-OL-MT', 'appointed_role', null, 'mol_b'),
             (9, 'PK-OL-IOD', 'appointed_role', null, 'mol_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id in ('PK-OL-MGR', 'PK-OL-T3');
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-OL-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-OL-CNL', 'executive_council', null), ('PK-OL-IO', 'integrated_operations', null), ('PK-OL-CL', 'campaigns_leadership', null),
  ('PK-OL-HR', 'hr_admin', null), ('PK-OL-MGR', 'department_manager', 'mol_a'), ('PK-OL-DIR', 'department_director', 'mol_b'),
  ('PK-OL-MT', 'managing_trustee', null), ('PK-OL-IOD', 'integrated_operations_director', null);
insert into public.campaigns (campaign_id, title, status, target_date, created_by_member_id, updated_by_member_id) values ('CMP-OL', 'Synthetic campaign', 'active', current_date + 30, 'PK-OL-CL', 'PK-OL-CL');
insert into public.drives (drive_id, department_id, title, location, starts_at, ends_at, poc_member_id, status, created_by_member_id) values
  ('DRV-OL', 'mol_a', 'Synthetic drive', 'Synthetic library', now() + interval '1 day', now() + interval '1 day 3 hours', 'PK-OL-MGR', 'open', 'PK-OL-MGR');

\set cnl '{"sub":"80508050-0000-0000-0000-000000000001"}'
\set io  '{"sub":"80508050-0000-0000-0000-000000000002"}'
\set cl  '{"sub":"80508050-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"80508050-0000-0000-0000-000000000004"}'
\set mgr '{"sub":"80508050-0000-0000-0000-000000000005"}'
\set t3  '{"sub":"80508050-0000-0000-0000-000000000007"}'

-- ---------------------------------------------------------------- who is in what
select test.ok((select bool_and(app.is_channel_member(m, 'grp:management'))
                  from unnest(array['PK-OL-CNL', 'PK-OL-MT', 'PK-OL-IO', 'PK-OL-IOD', 'PK-OL-CL', 'PK-OL-HR', 'PK-OL-MGR', 'PK-OL-DIR']) m),
               'Management: the organisation leads and every director and manager');
select test.ok(not app.is_channel_member('PK-OL-T3', 'grp:management'), 'Management: nobody else');
select test.ok((select bool_and(app.is_channel_member(m, c) and app.can_post_channel(m, c))
                  from unnest(array['PK-OL-CNL', 'PK-OL-MT', 'PK-OL-IO', 'PK-OL-IOD', 'PK-OL-CL', 'PK-OL-HR']) m,
                       unnest(array['dep:mol_a', 'dep:mol_b', 'div:mol_div', 'cmp:CMP-OL', 'drv:DRV-OL', 'grp:campaigns', 'grp:management']) c),
               'organisation leads read and post in every group');
select test.ok(not app.is_channel_member('PK-OL-CL', 'grp:hr') and not app.is_channel_member('PK-OL-IO', 'grp:board')
               and not app.is_channel_member('PK-OL-CNL', 'grp:operations') and not app.is_channel_member('PK-OL-HR', 'grp:mentors'),
               'the HR, Council, Integrated Operations and mentors groups are not widened');
select test.ok(not app.can_post_channel('PK-OL-IO', 'announce') and not app.can_post_channel('PK-OL-CL', 'announce'),
               'who may post in Announcements is unchanged');
select test.ok(not app.is_channel_member('PK-OL-MGR', 'dep:mol_b') and not app.is_channel_member('PK-OL-T3', 'cmp:CMP-OL'),
               'others gain nothing');

-- ---------------------------------------------------------------- hiding and pinning stay
select set_config('request.jwt.claims', :'t3', false);
set role authenticated;
select api.send_message('dep:mol_a', 'Synthetic question.') ->> 'messageId' as q \gset
select test.expect_error($q$select api.send_message('grp:management', 'Hi')$q$, 'CHANNEL_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', :'cnl', false);
set role authenticated;
select test.ok((api.send_message('dep:mol_a', 'The Council answers.') ->> 'ok')::boolean, 'the Council posts in a team it is not part of');
select test.ok((api.channel_messages('dep:mol_a') ->> 'reason') like 'Organisation lead%'
               and not (api.channel_messages('dep:mol_a') ->> 'canPin')::boolean
               and not (api.channel_messages('dep:mol_a') ->> 'canModerate')::boolean,
               'and is told why it is there, without pin or hide');
select test.expect_error(format($q$select api.pin_message(%L)$q$, :'q'), 'PIN_NOT_ALLOWED');
select test.expect_error(format($q$select api.hide_message(%L, 'Not appropriate')$q$, :'q'), 'MODERATION_NOT_ALLOWED');
select test.expect_error($q$select api.post_announcement('dep:mol_a', 'Meeting', 'Saturday at ten.')$q$, 'ANNOUNCE_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'io', false);
set role authenticated;
select test.ok((api.channel_messages('drv:DRV-OL') ->> 'canModerate')::boolean, 'Integrated Operations still hides in drive channels');
select test.ok((select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c) @> '["grp:management", "cmp:CMP-OL", "dep:mol_b"]',
               'every group is in their list');
reset role;
select set_config('request.jwt.claims', :'cl', false);
set role authenticated;
select test.ok((api.channel_messages('cmp:CMP-OL') ->> 'canPin')::boolean, 'Campaigns Leadership still pins in campaign channels');
select test.ok(not (api.channel_messages('dep:mol_a') ->> 'canPin')::boolean, 'but not in teams');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok((api.channel_messages('dep:mol_a') ->> 'canPin')::boolean and (api.channel_messages('dep:mol_a') ->> 'canModerate')::boolean,
               'a manager keeps pinning and hiding in their own team');
select test.ok((api.send_message('grp:management', 'For the leads.') ->> 'ok')::boolean
               and not (api.channel_messages('grp:management') ->> 'canModerate')::boolean, 'a manager posts in Management');
select test.ok((api.channel_messages('grp:management') ->> 'reason') like 'Directors, managers%', 'Management says why');
reset role;

-- ---------------------------------------------------------------- Campaigns leadership and Integrated Operations
reset role;
insert into public.divisions (division_id, name) values ('integrated_operations', 'Integrated Operations') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('integrated_operations', 'integrated_operations', 'Integrated Operations', 'active') on conflict do nothing;
select test.ok((select count(*) = 3 from public.channels where channel_id in ('dep:integrated_operations', 'div:integrated_operations', 'grp:operations')),
               'the three Integrated Operations groups exist');
select test.ok(not exists (select 1 from unnest(array['dep:integrated_operations', 'div:integrated_operations', 'grp:operations']) c
                            where app.is_channel_member('PK-OL-CL', c) or app.can_post_channel('PK-OL-CL', c)),
               'Campaigns leadership is in no Integrated Operations group');
select test.ok((select bool_and(app.is_channel_member(m, c))
                  from unnest(array['PK-OL-CNL', 'PK-OL-MT', 'PK-OL-IO', 'PK-OL-IOD', 'PK-OL-HR']) m,
                       unnest(array['dep:integrated_operations', 'div:integrated_operations']) c),
               'the other organisation leads still are');
select set_config('request.jwt.claims', :'cl', false);
set role authenticated;
select test.ok(not app.can_read_channel('dep:integrated_operations') and not app.can_read_channel('div:integrated_operations')
               and not app.can_read_channel('grp:operations'), 'and cannot read them when signed in');
reset role;
