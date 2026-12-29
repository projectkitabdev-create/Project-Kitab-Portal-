-- =============================================================================
-- Migration 20270130000200: stats of posts the portal sent. SYNTHETIC identities only.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
grant usage on schema test to service_role;

insert into public.divisions (division_id, name) values ('multimedia_visual_communications', 'Multimedia'), ('people', 'People') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('multimedia_visual_communications', 'social_media_marketing', 'Social Media Marketing', 'active'), ('people', 'hr', 'Human Resources', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('e6e6e6e6-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'e' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 2) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-SM1', 'e6e6e6e6-0000-0000-0000-000000000001', 'Synthetic One', 'e1@example.org', 'regular_member', 'active', 'tier_2', 'social_media_marketing'),
  ('PK-OUT', 'e6e6e6e6-0000-0000-0000-000000000002', 'Synthetic Two', 'e2@example.org', 'regular_member', 'active', 'tier_2', 'hr');
insert into public.member_departments (member_id, department_id) values ('PK-SM1', 'social_media_marketing'), ('PK-OUT', 'hr');
insert into public.role_assignments (member_id, role_code) values ('PK-SM1', 'regular_member'), ('PK-OUT', 'regular_member');
\set sm1 '{"sub":"e6e6e6e6-0000-0000-0000-000000000001"}'
\set out '{"sub":"e6e6e6e6-0000-0000-0000-000000000002"}'

insert into public.social_accounts (account_id, channel_id, org_id, service, name, is_on) values
  ('SOC-I', 'ch-i', 'org', 'instagram', 'Synthetic Insta', true), ('SOC-L', 'ch-l', 'org', 'linkedin', 'Synthetic Page', true);
insert into public.content_posts (post_id, planned_on, platform, pillar, goal, title, shows_people, owner_member_id, created_by_member_id, status, published_at, post_url) values
  ('CAL-A', app.ist_today() - 8, 'instagram', 'impact', 'inform', 'Synthetic older post', 'none', 'PK-SM1', 'PK-SM1', 'published', now() - interval '8 days', 'https://example.org/a'),
  ('CAL-B', app.ist_today() - 2, 'instagram', 'impact', 'inform', 'Synthetic newer post', 'none', 'PK-SM1', 'PK-SM1', 'published', now() - interval '2 days', 'https://example.org/b'),
  ('CAL-C', app.ist_today() - 8, 'instagram', 'impact', 'inform', 'Synthetic typed post', 'none', 'PK-SM1', 'PK-SM1', 'published', now() - interval '8 days', 'https://example.org/c');
update public.content_posts set reach = 7, results_recorded_at = now(), results_by = 'PK-SM1' where post_id = 'CAL-C';
insert into public.content_post_sends (send_id, post_id, account_id, status, due_at, buffer_post_id) values
  ('SND-AI', 'CAL-A', 'SOC-I', 'handed', now(), 'b1'), ('SND-AL', 'CAL-A', 'SOC-L', 'handed', now(), 'b2'),
  ('SND-BI', 'CAL-B', 'SOC-I', 'handed', now(), 'b3'), ('SND-CI', 'CAL-C', 'SOC-I', 'handed', now(), 'b4'), ('SND-BL', 'CAL-B', 'SOC-L', 'failed', now(), null);
update public.content_post_sends set status = 'sent', sent_at = now() - interval '8 days' where status = 'handed';
select test.ok((select count(*) from public.content_post_sends where stats_next_at > now() + interval '23 hours') = 4, 'a sent post is first read a day later; a failed one never');
set role service_role;
select test.ok(api.social_claim_stats() = '[]'::jsonb, 'nothing is read early');
reset role;
update public.content_post_sends set stats_next_at = now() where stats_next_at is not null;
update public.content_post_sends set sent_at = now() - interval '31 days' where send_id = 'SND-CI';
set role service_role;
select test.ok(jsonb_array_length(api.social_claim_stats()) = 4, 'due posts are read');
select test.ok(api.social_claim_stats() = '[]'::jsonb, 'and only once that day');
reset role;
select test.ok((select stats_next_at is null from public.content_post_sends where send_id = 'SND-CI')
               and (select stats_next_at > now() from public.content_post_sends where send_id = 'SND-AI'), 'reading stops after thirty days');
set role service_role;
select api.social_save_stats('SND-AI', '{"reach": 120, "reactions": 30, "saves": 4, "shares": 2, "engagementRate": 12.5, "unknown": 9, "comments": "x"}', now());
select test.expect_error($q$select api.social_save_stats('SND-NO', '{}', now())$q$, 'SOCIAL_SEND_NOT_FOUND');
select test.expect_error($q$select api.social_save_stats('SND-AI', '[]', now())$q$, 'SOCIAL_STATS_INVALID');
reset role;
select test.ok((select count(*) from public.content_post_stats where send_id = 'SND-AI') = 5, 'only numbers we know are kept');
select test.ok((select reach = 120 and saves = 4 and shares = 2 and results_recorded_at is not null and results_by is null from public.content_posts where post_id = 'CAL-A'),
               'the seven-day results fill themselves in');
set role service_role;
select api.social_save_stats('SND-AI', '{"reach": 150}', now());
select api.social_save_stats('SND-BI', '{"reach": 50}', now());
select api.social_save_stats('SND-CI', '{"reach": 900}', now());
reset role;
select test.ok((select value from public.content_post_stats where send_id = 'SND-AI' and metric = 'reach') = 150, 'later numbers replace earlier ones');
select test.ok((select reach from public.content_posts where post_id = 'CAL-C') = 7, 'results a member typed are never overwritten');
select test.ok((select results_recorded_at is null from public.content_posts where post_id = 'CAL-B'), 'results wait for seven days');

select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.ok(jsonb_array_length(api.content_stats(30) -> 'posts') = 3 and jsonb_array_length(api.content_stats(90) -> 'posts') = 4, 'the period is respected, one entry for each account');
select test.ok((select (e -> 'stats' ->> 'reach')::int = 150 and e ->> 'account' = 'Synthetic Insta' from jsonb_array_elements(api.content_stats(30) -> 'posts') e where e ->> 'sendId' = 'SND-AI'), 'with its numbers');
select test.expect_error($q$select api.content_stats(5000)$q$, 'CONTENT_STATS_DAYS_INVALID');
select test.expect_error($q$select api.social_claim_stats()$q$, 'permission denied');
select test.expect_error($q$select api.social_save_stats('SND-AI', '{}', now())$q$, 'permission denied');
select test.expect_error($q$select api.social_note_problem('x')$q$, 'permission denied');
select test.expect_error($q$update public.content_post_stats set value = 1$q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error($q$select api.content_stats()$q$, 'CONTENT_NOT_AUTHORISED');
select test.ok((select count(*) from public.content_post_stats) = 0, 'other departments read no stats');
reset role;
