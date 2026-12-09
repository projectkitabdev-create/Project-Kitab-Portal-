-- =============================================================================
-- Migration 6010: the Campaigns department's heads join Campaigns leadership and every campaign
-- channel. SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('campaigns', 'Campaigns'), ('cmh_other', 'Other division');
insert into public.departments (division_id, department_id, name, status) values
  ('campaigns', 'campaigns', 'Campaigns Department', 'active'), ('cmh_other', 'cmh_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('60106010-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'c' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 5) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('60106010-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'c' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-CH-DIR', 'appointed_role', null, 'campaigns'), (2, 'PK-CH-MGR', 'appointed_role', null, 'campaigns'),
             (3, 'PK-CH-LEAD', 'appointed_role', null, 'cmh_b'), (4, 'PK-CH-OTHMGR', 'appointed_role', null, 'cmh_b'),
             (5, 'PK-CH-OUT', 'regular_member', 'tier_2', 'cmh_b')) v(n, m, t, tier, d);
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-CH-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-CH-DIR', 'department_director', 'campaigns'), ('PK-CH-MGR', 'department_manager', 'campaigns'),
  ('PK-CH-LEAD', 'campaigns_leadership', null), ('PK-CH-OTHMGR', 'department_manager', 'cmh_b');

-- A campaign run by Department B only; the Campaigns department is not listed on it.
insert into public.campaigns (campaign_id, title, target_date, created_by_member_id, updated_by_member_id)
values ('cmp_heads', 'Synthetic campaign', current_date + 30, 'PK-CH-LEAD', 'PK-CH-LEAD');
insert into public.campaign_departments (campaign_id, department_id) values ('cmp_heads', 'cmh_b');

-- Allowed: the Campaign Director and a Campaigns manager, next to the campaigns_leadership role.
select test.ok(app.is_channel_member('PK-CH-DIR', 'grp:campaigns'), 'the Campaign Director is in Campaigns leadership');
select test.ok(app.is_channel_member('PK-CH-MGR', 'grp:campaigns'), 'a Campaigns department manager is in Campaigns leadership');
select test.ok(app.is_channel_member('PK-CH-LEAD', 'grp:campaigns'), 'the campaigns_leadership role is still in Campaigns leadership');
select test.ok(app.is_channel_member('PK-CH-DIR', 'cmp:cmp_heads'), 'the Campaign Director is in every campaign channel');

-- Blocked: a head of another department, and an ordinary member.
select test.ok(not app.is_channel_member('PK-CH-OTHMGR', 'grp:campaigns'), 'a head of another department is not in Campaigns leadership');
select test.ok(not app.is_channel_member('PK-CH-OUT', 'grp:campaigns'), 'an ordinary member is not in Campaigns leadership');

-- Through the api, the Director sees the channel and its people include the Director.
\set dir '{"sub":"60106010-0000-0000-0000-000000000001"}'
\set out '{"sub":"60106010-0000-0000-0000-000000000005"}'
select set_config('request.jwt.claims', :'dir', false);
set role authenticated;
select test.ok((select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c) ? 'grp:campaigns',
               'the Campaign Director''s channel list has Campaigns leadership');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error($q$select api.channel_people('grp:campaigns')$q$, 'CHANNEL_NOT_FOUND');
reset role;
