-- =============================================================================
-- Migration 20270208000100: links that count visits and sign-ups. SYNTHETIC identities only.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
insert into public.divisions (division_id, name) values ('multimedia_visual_communications', 'Multimedia'), ('people', 'People') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('multimedia_visual_communications', 'social_media_marketing', 'Social Media Marketing', 'active'), ('people', 'hr', 'Human Resources', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('e8e8e8e8-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'l' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 7) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-L1', 'e8e8e8e8-0000-0000-0000-000000000001', 'Synthetic One', 'l1@example.org', 'regular_member', 'active', 'tier_2', 'social_media_marketing'),
  ('PK-L2', 'e8e8e8e8-0000-0000-0000-000000000002', 'Synthetic Two', 'l2@example.org', 'regular_member', 'active', 'tier_2', 'hr'),
  ('PK-L3', 'e8e8e8e8-0000-0000-0000-000000000003', 'Synthetic Three', 'l3@example.org', 'regular_member', 'active', 'tier_2', 'social_media_marketing');
insert into public.member_departments (member_id, department_id) values ('PK-L1', 'social_media_marketing'), ('PK-L2', 'hr'), ('PK-L3', 'social_media_marketing');
insert into public.role_assignments (member_id, role_code) values ('PK-L1', 'regular_member'), ('PK-L2', 'regular_member'), ('PK-L3', 'regular_member');
insert into public.content_posts (post_id, planned_on, platform, pillar, goal, title, shows_people, owner_member_id, created_by_member_id, status, dropped_reason) values
  ('CAL-L', app.ist_today(), 'linkedin', 'join', 'recruit', 'Synthetic volunteers wanted', 'none', 'PK-L1', 'PK-L1', 'planned', null),
  ('CAL-X', app.ist_today(), 'linkedin', 'join', 'recruit', 'Synthetic dropped post', 'none', 'PK-L1', 'PK-L1', 'dropped', 'Synthetic reason');
create function test.as_l(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"e8e8e8e8-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
grant execute on function test.as_l(int) to authenticated, anon;
create function test.days(p_code text) returns text language sql security definer as $$
  select coalesce(sum(visits), 0) || ' visits, ' || coalesce(sum(signups), 0) || ' signups' from public.content_link_days where code = p_code $$;
grant execute on function test.days(text) to authenticated, anon;

-- ---- Making a link ----
set role authenticated;
select test.as_l(2);
select test.expect_error($q$select api.make_content_link('CAL-L', 'volunteer')$q$, 'CONTENT_POST_NOT_FOUND');
select test.expect_error('select api.content_links()', 'CONTENT_NOT_AUTHORISED');
select test.as_l(3);
select test.expect_error($q$select api.make_content_link('CAL-L', 'volunteer')$q$, 'CONTENT_POST_NOT_FOUND');
select test.as_l(1);
select test.expect_error($q$select api.make_content_link('CAL-L', 'elsewhere')$q$, 'CONTENT_LINK_LEADS_INVALID');
select test.expect_error($q$select api.make_content_link('CAL-X', 'volunteer')$q$, 'CONTENT_LINK_DROPPED');
select api.make_content_link('CAL-L', 'volunteer') ->> 'code' as vol \gset
select api.make_content_link('CAL-L', 'apply') ->> 'code' as app \gset
select test.ok(:'vol' ~ '^[a-z0-9]{7}$' and :'vol' <> :'app', 'the owner makes a link for each destination');
select test.ok(api.make_content_link('CAL-L', 'volunteer') ->> 'code' = :'vol', 'asking again gives the same link');
select test.expect_error('select * from public.content_links', 'permission denied');
select test.expect_error('select * from public.content_link_days', 'permission denied');
select test.expect_error($q$select app.count_link('instagram', 5, 5)$q$, 'permission denied');

-- ---- Visits, without signing in ----
set role anon;
select set_config('request.jwt.claims', '{}', false);
select api.link_opened(:'vol'), api.link_opened(upper(:'vol')), api.link_opened('instagram'), api.link_opened('nosuchlink'), api.link_opened(null);
select test.ok(test.days(:'vol') = '2 visits, 0 signups' and test.days('instagram') = '1 visits, 0 signups', 'visits are counted, and an unknown link counts nothing');
select test.expect_error('select api.content_links()', 'permission denied');
select test.expect_error($q$select api.make_content_link('CAL-L', 'volunteer')$q$, 'permission denied');
select test.expect_error($q$select api.volunteer_sign_up('Synthetic', true, '9876543210', 'Pune', 'Kothrud', 'social', true, 'instagram')$q$, 'permission denied');

-- ---- Sign-ups ----
set role authenticated;
select test.as_l(4);
select test.expect_error(format($q$select api.volunteer_sign_up('Synthetic Four', true, '9876543210', 'Pune', 'Kothrud', 'social', true, %L)$q$, :'vol'), 'VOLUNTEER_SIGNUP_CLOSED');
select test.expect_error($q$select app.volunteer_sign_up('Synthetic Four', true, '9876543210', 'Pune', 'Kothrud', 'social', true)$q$, 'permission denied');
reset role;
update public.volunteer_settings set signup_open = true;
set role authenticated;
select api.volunteer_sign_up('Synthetic Four', true, '9876543210', 'Pune', 'Kothrud', 'social', true, :'vol');
select test.expect_error(format($q$select api.volunteer_sign_up('Synthetic Four', true, '9876543210', 'Pune', 'Kothrud', 'social', true, %L)$q$, :'vol'), 'VOLUNTEER_ALREADY_ASKED');
select test.ok(test.days(:'vol') = '2 visits, 1 signups', 'a sign-up counts once, and a refused one does not');
select test.as_l(5);
select test.ok(api.volunteer_sign_up('Synthetic Five', false, null, 'Pune', 'Kothrud', 'social', true, :'app') #>> '{volunteer,status}' = 'waiting' and test.days(:'app') = '0 visits, 0 signups',
  'a link to the other page does not count, and does not stop the sign-up');
select test.as_l(6);
select test.ok(api.volunteer_sign_up('Synthetic Six', true, '9876543212', 'Pune', 'Kothrud', 'friend', true) #>> '{volunteer,status}' = 'waiting', 'signing up without a link works as before');

reset role;
insert into public.recruitment_rounds (round_id, name, opens_on, closes_on, department_ids, created_by_member_id)
values ('RND-L', 'Synthetic round', app.ist_today(), app.ist_today() + 10, array['hr'], 'PK-L2');
set role authenticated;
select test.as_l(7);
select api.apply_to_join('hr', 'Synthetic Seven', 'Pune', '18_24', repeat('I want to help. ', 4), null, null, true, :'app');
select test.ok(test.days(:'app') = '0 visits, 1 signups', 'an application counts on its link');

-- ---- Reading ----
reset role;
insert into public.content_link_days values (:'vol', app.ist_today() - 40, 10, 3);
set role authenticated;
select test.as_l(3);
select test.ok((select x ->> 'visits' = '12' and x ->> 'signups' = '4' and x ->> 'title' = 'Synthetic volunteers wanted' from jsonb_array_elements(api.content_links() -> 'links') x where x ->> 'code' = :'vol'), 'a reader sees the totals');
select test.ok((select x ->> 'visits' = '2' and x ->> 'signups' = '1' from jsonb_array_elements(api.content_links(30) -> 'links') x where x ->> 'code' = :'vol'), 'a period leaves older days out');
select test.ok(api.content_links() -> 'links' -> 0 ->> 'code' = :'vol' and api.content_links() -> 'open' = '{"volunteer": true, "apply": true}'::jsonb, 'most sign-ups first, and whether each page is open');
select test.expect_error('select api.content_links(0)', 'CONTENT_STATS_DAYS_INVALID');
reset role;
select test.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name in ('volunteers', 'volunteer_private', 'applications') and column_name like '%link_code%')
  and not exists (select 1 from public.audit_log a where a.event_type in ('volunteers.asked_to_join', 'hr.application_received') and a::text like '%' || :'vol' || '%'), 'nothing on a person says which link they used');
