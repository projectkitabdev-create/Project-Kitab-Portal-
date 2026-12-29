-- =============================================================================
-- Migration 20270131000100: the Social insights page. SYNTHETIC identities only.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
grant usage on schema test to service_role;

insert into public.divisions (division_id, name) values ('multimedia_visual_communications', 'Multimedia'), ('people', 'People'), ('campaigns', 'Campaigns') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('multimedia_visual_communications', 'social_media_marketing', 'Social Media Marketing', 'active'), ('multimedia_visual_communications', 'graphic_design', 'Graphic Design', 'active'), ('campaigns', 'campaigns', 'Campaigns', 'active'), ('people', 'hr', 'Human Resources', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('e7e7e7e7-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'e' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-SM1', 'e7e7e7e7-0000-0000-0000-000000000001', 'Synthetic One', 'e1@example.org', 'regular_member', 'active', 'tier_2', 'social_media_marketing'),
  ('PK-OUT', 'e7e7e7e7-0000-0000-0000-000000000002', 'Synthetic Two', 'e2@example.org', 'regular_member', 'active', 'tier_2', 'hr');
insert into public.member_departments (member_id, department_id) values ('PK-SM1', 'social_media_marketing'), ('PK-OUT', 'hr');
insert into public.role_assignments (member_id, role_code) values ('PK-SM1', 'regular_member'), ('PK-OUT', 'regular_member');
\set sm1 '{"sub":"e7e7e7e7-0000-0000-0000-000000000001"}'
\set out '{"sub":"e7e7e7e7-0000-0000-0000-000000000002"}'


insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-GD1', 'e7e7e7e7-0000-0000-0000-000000000003', 'Synthetic Three', 'e3@example.org', 'regular_member', 'active', 'tier_2', 'graphic_design'),
  ('PK-CA1', 'e7e7e7e7-0000-0000-0000-000000000004', 'Synthetic Four', 'e4@example.org', 'regular_member', 'active', 'tier_2', 'campaigns'),
  ('PK-IO1', 'e7e7e7e7-0000-0000-0000-000000000005', 'Synthetic Five', 'e5@example.org', 'appointed_role', 'active', null, null),
  ('PK-EC1', 'e7e7e7e7-0000-0000-0000-000000000006', 'Synthetic Six', 'e6@example.org', 'appointed_role', 'active', null, null);
insert into public.member_departments (member_id, department_id) values ('PK-GD1', 'graphic_design'), ('PK-CA1', 'campaigns');
insert into public.role_assignments (member_id, role_code) values ('PK-GD1', 'regular_member'), ('PK-CA1', 'regular_member'), ('PK-IO1', 'integrated_operations'), ('PK-EC1', 'executive_council');
\set gd1 '{"sub":"e7e7e7e7-0000-0000-0000-000000000003"}'
\set ca1 '{"sub":"e7e7e7e7-0000-0000-0000-000000000004"}'
\set io1 '{"sub":"e7e7e7e7-0000-0000-0000-000000000005"}'
\set ec1 '{"sub":"e7e7e7e7-0000-0000-0000-000000000006"}'

insert into public.social_accounts (account_id, channel_id, org_id, service, name, is_on) values
  ('SOC-I', 'ch-i', 'org', 'instagram', 'Synthetic Insta', true), ('SOC-L', 'ch-l', 'org', 'linkedin', 'Synthetic Page', false);
insert into public.content_posts (post_id, planned_on, platform, pillar, goal, title, shows_people, owner_member_id, created_by_member_id, status, published_at, post_url)
select 'CAL-' || n, app.ist_today() - ago, 'instagram', 'impact', 'inform', 'Synthetic post ' || n, 'none', 'PK-SM1', 'PK-SM1', 'published', now() - make_interval(days => ago), 'https://example.org/' || n
  from (values ('NEW', 5), ('PREV', 40), ('OLD', 100)) x(n, ago);
insert into public.content_post_sends (send_id, post_id, account_id, status, due_at, sent_at, buffer_post_id)
select 'SND-' || n, 'CAL-' || n, 'SOC-I', 'sent', now(), now() - make_interval(days => ago), 'b' || n from (values ('NEW', 5), ('PREV', 40), ('OLD', 100)) x(n, ago);

-- Four daily readings; on the third the network corrects itself downwards.
set role service_role;
select api.social_save_stats('SND-NEW', '{"reach": 100, "reactions": 10, "engagementRate": 4.5, "averageTimeWatched": 6.2, "totalTimeWatched": 31}', now() - interval '3 days');
select api.social_save_stats('SND-NEW', '{"reach": 160, "reactions": 10}', now() - interval '2 days');
select api.social_save_stats('SND-NEW', '{"reach": 150, "reactions": 11}', now() - interval '1 day');
select api.social_save_stats('SND-NEW', '{"reach": 180, "reactions": 11}', now());
select api.social_save_stats('SND-NEW', '{"reach": 185, "reactions": 11}', now());
select api.social_save_stats('SND-PREV', '{"reach": 70}', now() - interval '35 days');
reset role;
select test.ok((select count(*) from public.content_post_stat_days where send_id = 'SND-NEW' and metric = 'reach') = 4, 'one reading is kept for each day');
select test.ok((select value from public.content_post_stats where send_id = 'SND-NEW' and metric = 'averageTimeWatched') = 6.2, 'Reel watch time is kept');
select test.ok(not exists (select 1 from public.content_post_stat_days where metric not in ('reach', 'reactions')), 'rates and averages have no daily totals');

create temp table seen as select null::jsonb as j; grant all on seen to authenticated;
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
update seen set j = api.social_insights(30) where true;
select test.ok((select string_agg(e ->> 'sendId', ',') from seen, jsonb_array_elements(j -> 'posts') e) = 'SND-NEW,SND-PREV', 'this period and the one before it, newest first, and nothing older');
select test.ok((select string_agg(e ->> 'n', ',' order by e ->> 'day') from seen, jsonb_array_elements(j -> 'daily') e where e ->> 'metric' = 'reach') = '100,60,25',
               'each day shows what it added, and a correction is not counted twice');
select test.ok((select sum((e ->> 'n')::numeric) from seen, jsonb_array_elements(j -> 'daily') e where e ->> 'metric' = 'reach') = 185, 'the days add up to the latest total');
select test.ok((select jsonb_array_length(j -> 'accounts') = 1 and (j ->> 'canRecord')::boolean from seen), 'accounts in use are listed');
select test.expect_error($q$select api.social_insights(0)$q$, 'CONTENT_STATS_DAYS_INVALID');
select test.expect_error($q$select api.social_insights(5000)$q$, 'CONTENT_STATS_DAYS_INVALID');
select api.record_followers('SOC-I', 900, app.ist_today() - 7);
select api.record_followers('SOC-I', 950);
select api.record_followers('SOC-I', 960);
select test.ok((select api.social_insights(30) -> 'accounts' -> 0 -> 'followers' -> 1 ->> 'n') = '960'
               and (select count(*) from public.social_follower_counts) = 2, 'typing the same day again corrects it');
select test.expect_error($q$select api.record_followers('SOC-NO', 5)$q$, 'SOCIAL_ACCOUNT_NOT_FOUND');
select test.expect_error($q$select api.record_followers('SOC-I', -1)$q$, 'SOCIAL_FOLLOWERS_INVALID');
select test.expect_error($q$select api.record_followers('SOC-I', null)$q$, 'SOCIAL_FOLLOWERS_INVALID');
select test.expect_error($q$select api.record_followers('SOC-I', 5, app.ist_today() + 1)$q$, 'SOCIAL_FOLLOWERS_DAY_INVALID');
select test.expect_error($q$insert into public.social_follower_counts (account_id, counted_on, followers, recorded_by) values ('SOC-I', current_date - 3, 1, 'PK-SM1')$q$, 'permission denied');
select test.expect_error($q$delete from public.content_post_stat_days where true$q$, 'permission denied');
select test.expect_error($q$select api.social_save_stats('SND-NEW', '{}', now())$q$, 'permission denied');
reset role;
select test.ok((select count(*) from public.audit_log where event_type = 'social.followers_recorded') = 3, 'follower counts are in the audit log');

-- Who may open it, and who may type follower counts.
select set_config('request.jwt.claims', :'gd1', false);
set role authenticated;
select test.ok((api.social_insights() ->> 'canRecord') = 'false', 'Graphic Design reads it');
select test.expect_error($q$select api.record_followers('SOC-I', 1)$q$, 'SOCIAL_FOLLOWERS_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'ca1', false);
set role authenticated;
select test.ok((api.social_insights() ->> 'canRecord') = 'true', 'a Campaigns member reads it and may type follower counts');
reset role;
select set_config('request.jwt.claims', :'io1', false);
set role authenticated;
select test.ok((api.social_insights() ->> 'ok') = 'true' and (select count(*) from public.content_post_stat_days) > 0, 'Integrated Operations reads it');
reset role;
select set_config('request.jwt.claims', :'ec1', false);
set role authenticated;
select test.ok((api.social_insights() ->> 'canRecord') = 'true', 'the board reads it');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error($q$select api.social_insights()$q$, 'CONTENT_NOT_AUTHORISED');
select test.expect_error($q$select api.record_followers('SOC-I', 1)$q$, 'SOCIAL_FOLLOWERS_NOT_ALLOWED');
select test.ok((select count(*) from public.content_post_stat_days) = 0 and (select count(*) from public.social_follower_counts) = 0, 'other departments read nothing');
reset role;
