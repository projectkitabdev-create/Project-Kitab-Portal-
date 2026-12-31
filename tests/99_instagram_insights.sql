-- =============================================================================
-- Migration 20270201000100: Instagram insights from Meta. SYNTHETIC identities only.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
grant usage on schema test to service_role;

insert into public.divisions (division_id, name) values ('multimedia_visual_communications', 'Multimedia'), ('people', 'People'), ('campaigns', 'Campaigns') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('multimedia_visual_communications', 'social_media_marketing', 'Social Media Marketing', 'active'), ('multimedia_visual_communications', 'graphic_design', 'Graphic Design', 'active'), ('campaigns', 'campaigns', 'Campaigns', 'active'), ('people', 'hr', 'Human Resources', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('e8e8e8e8-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'e' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-SM1', 'e8e8e8e8-0000-0000-0000-000000000001', 'Synthetic One', 'e1@example.org', 'regular_member', 'active', 'tier_2', 'social_media_marketing'),
  ('PK-OUT', 'e8e8e8e8-0000-0000-0000-000000000002', 'Synthetic Two', 'e2@example.org', 'regular_member', 'active', 'tier_2', 'hr');
insert into public.member_departments (member_id, department_id) values ('PK-SM1', 'social_media_marketing'), ('PK-OUT', 'hr');
insert into public.role_assignments (member_id, role_code) values ('PK-SM1', 'regular_member'), ('PK-OUT', 'regular_member');
\set sm1 '{"sub":"e8e8e8e8-0000-0000-0000-000000000001"}'
\set out '{"sub":"e8e8e8e8-0000-0000-0000-000000000002"}'


insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-GD1', 'e8e8e8e8-0000-0000-0000-000000000003', 'Synthetic Three', 'e3@example.org', 'regular_member', 'active', 'tier_2', 'graphic_design'),
  ('PK-CA1', 'e8e8e8e8-0000-0000-0000-000000000004', 'Synthetic Four', 'e4@example.org', 'regular_member', 'active', 'tier_2', 'campaigns'),
  ('PK-IO1', 'e8e8e8e8-0000-0000-0000-000000000005', 'Synthetic Five', 'e5@example.org', 'appointed_role', 'active', null, null),
  ('PK-EC1', 'e8e8e8e8-0000-0000-0000-000000000006', 'Synthetic Six', 'e6@example.org', 'appointed_role', 'active', null, null);
insert into public.member_departments (member_id, department_id) values ('PK-GD1', 'graphic_design'), ('PK-CA1', 'campaigns');
insert into public.role_assignments (member_id, role_code) values ('PK-GD1', 'regular_member'), ('PK-CA1', 'regular_member'), ('PK-IO1', 'integrated_operations'), ('PK-EC1', 'executive_council');
\set gd1 '{"sub":"e8e8e8e8-0000-0000-0000-000000000003"}'
\set ca1 '{"sub":"e8e8e8e8-0000-0000-0000-000000000004"}'
\set io1 '{"sub":"e8e8e8e8-0000-0000-0000-000000000005"}'
\set ec1 '{"sub":"e8e8e8e8-0000-0000-0000-000000000006"}'

insert into public.social_accounts (account_id, channel_id, org_id, service, name, is_on) values
  ('SOC-I', 'ch-i', 'org', 'instagram', 'Synthetic Insta', true), ('SOC-L', 'ch-l', 'org', 'linkedin', 'Synthetic Page', false);

insert into public.content_posts (post_id, planned_on, platform, pillar, goal, title, shows_people, owner_member_id, created_by_member_id, status, published_at, post_url) values
  ('CAL-P', app.ist_today() - 5, 'instagram', 'impact', 'inform', 'Synthetic portal Reel', 'none', 'PK-SM1', 'PK-SM1', 'published', now() - interval '5 days', 'https://example.org/p');
insert into public.content_post_sends (send_id, post_id, account_id, status, due_at, sent_at, buffer_post_id, url) values
  ('SND-P', 'CAL-P', 'SOC-I', 'sent', now(), now() - interval '5 days', 'b1', 'https://www.instagram.com/reel/PORTAL_1-a/');
update public.social_accounts set name = 'Synthetic_Insta' where account_id = 'SOC-I';

-- A pretend Vault: the real one exists only on Supabase.
create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text, secret text);
create view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(text, text, text) returns uuid language sql as $f$ insert into vault.secrets (secret, name) values ($1, $2) returning id $f$;
create function vault.update_secret(uuid, text) returns void language sql as $f$ update vault.secrets set secret = $2 where id = $1 $f$;

create temp table seen as select null::jsonb as j; grant all on seen to authenticated, service_role;

-- Not set up: nothing runs, and the page says so.
select test.ok(not app.instagram_tick() and (select next_at is null from public.instagram_connection), 'nothing runs until the board asks');
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
select test.ok((api.social_insights() -> 'instagram' ->> 'on') = 'false' and (api.social_insights() -> 'instagram' ->> 'canCheck') = 'false', 'the page knows it is not connected');
select test.expect_error($q$select api.check_instagram()$q$, 'SOCIAL_BOARD_ONLY');
reset role;
select set_config('request.jwt.claims', :'ec1', false);
set role authenticated;
select test.ok((api.check_instagram() ->> 'ok') = 'true', 'the board may start it');
reset role;
select test.ok((select asked_at is not null and next_at > now() from public.instagram_connection), 'a start that gets no answer is tried again');

-- The token.
set role service_role;
update seen set j = api.instagram_start(repeat('a', 64)) where true;
select test.ok((select j ->> 'token' is null and j ->> 'renew' = 'false' and jsonb_array_length(j -> 'days') = 30 from seen), 'first run: the typed token, a month of days, no renewal on the first day');
select test.expect_error($q$select api.instagram_start('short')$q$, 'INSTAGRAM_TOKEN_INVALID');
reset role;
update public.instagram_connection set seed_seen_at = now() - interval '25 hours' where singleton;
set role service_role;
select test.ok((api.instagram_start(repeat('a', 64)) ->> 'renew') = 'true', 'a day later it is renewed');
select api.instagram_keep_token('synthetic-renewed-token-1', 5184000);
update seen set j = api.instagram_start(repeat('a', 64)) where true;
select test.ok((select j ->> 'token' = 'synthetic-renewed-token-1' and j ->> 'renew' = 'false' from seen), 'the renewed token is used, and not renewed again at once');
reset role;
update public.instagram_connection set renewed_at = now() - interval '7 days' where singleton;
set role service_role;
select test.ok((api.instagram_start(repeat('a', 64)) ->> 'renew') = 'true', 'it is renewed every week');
select api.instagram_keep_token('synthetic-renewed-token-2', 5184000);
select test.ok((api.instagram_start(repeat('a', 64)) ->> 'token') = 'synthetic-renewed-token-2', 'the newest one wins');
select test.ok((api.instagram_start(repeat('b', 64)) ->> 'token') is null, 'a token typed anew wins over a renewed one');
reset role;
select test.ok((select count(*) from vault.secrets) = 1, 'one renewed token is kept');

-- The account, its days and followers.
select app.instagram_today() as igday \gset
set role service_role;
select api.instagram_save_account('synthetic_insta', 1240, jsonb_build_array(
  jsonb_build_object('day', :'igday'::date - 1, 'numbers', '{"reach": 50, "views": 90, "profile_views": 4, "unknown": 7, "website_clicks": "x"}'::jsonb),
  jsonb_build_object('day', :'igday'::date - 6, 'numbers', '{"reach": 20}'::jsonb), jsonb_build_object('day', :'igday'::date - 300, 'numbers', '{"reach": 20}'::jsonb)));
select api.instagram_save_account('synthetic_insta', 1250, jsonb_build_array(jsonb_build_object('day', :'igday'::date - 1, 'numbers', '{"reach": 60}'::jsonb)));
update seen set j = api.instagram_start(repeat('b', 64)) where true;
select test.ok((select jsonb_array_length(j -> 'days') = 29 and j -> 'days' ->> 0 = (:'igday'::date - 1)::text from seen), 'days already read are skipped, except the last three');
reset role;
select test.ok((select count(*) from public.instagram_days) = 4 and (select value from public.instagram_days where day = :'igday'::date - 1 and metric = 'reach') = 60, 'known numbers are kept, and later ones replace them');
select test.ok((select followers = 1250 and recorded_by is null from public.social_follower_counts where account_id = 'SOC-I'), 'followers fill in by themselves');

-- Posts: the portal's own is left to Buffer.
set role service_role;
update seen set j = api.instagram_save_posts(jsonb_build_array(
  jsonb_build_object('id', 'm-portal', 'url', 'https://www.instagram.com/p/PORTAL_1-a/', 'caption', 'Same Reel', 'kind', 'reel', 'postedAt', now() - interval '5 days'),
  jsonb_build_object('id', 'm-new', 'url', 'https://www.instagram.com/p/NEW1/', 'caption', E'Synthetic\n\ncaption ' || repeat('x', 300), 'kind', 'post', 'postedAt', now() - interval '1 day'),
  jsonb_build_object('id', 'm-old', 'url', 'https://www.instagram.com/reel/OLD1/', 'caption', null, 'kind', 'reel', 'postedAt', now() - interval '20 days'),
  jsonb_build_object('id', 'm-older', 'url', 'https://www.instagram.com/p/OLDER1/', 'caption', null, 'kind', 'post', 'postedAt', now() - interval '200 days'),
  jsonb_build_object('id', 'm-bad', 'url', 'https://www.instagram.com/stories/x/', 'caption', null, 'kind', 'post', 'postedAt', now()))) where true;
select test.ok((select j = '["m-new", "m-old", "m-older"]'::jsonb from seen), 'every outside post is read, newest first; the portal''s own is not');
select api.instagram_save_post_stats('m-new', '{"reach": 40, "reactions": 5, "watch": 9}');
select api.instagram_save_post_stats('m-old', '{"reach": 900}');
select api.instagram_save_post_stats('m-older', '{}');
select test.expect_error($q$select api.instagram_save_post_stats('m-none', '{}')$q$, 'INSTAGRAM_ANSWER_INVALID');
select test.ok(api.instagram_save_posts('[]') = '[]'::jsonb, 'nothing is read twice in a day');
reset role;
update public.instagram_posts set read_at = now() - interval '1 day' where true;
update public.instagram_post_days set day = day - 1 where true;
set role service_role;
select test.ok(api.instagram_save_posts('[]') = '["m-new", "m-old"]'::jsonb, 'the next day only posts of the last 35 days are read');
select api.instagram_save_post_stats('m-new', '{"reach": 65}');
select api.instagram_save_post_stats('m-old', '{"reach": 910}');
select api.instagram_finish(null, false);
reset role;
select test.ok((select problem is null and checked_at is not null and (next_at at time zone 'Asia/Kolkata')::time = '15:00' and next_at > now() from public.instagram_connection), 'the next reading is tomorrow at 3 pm');

-- The page.
select set_config('request.jwt.claims', :'gd1', false);
set role authenticated;
update seen set j = api.social_insights(30) where true;
select test.ok((select string_agg(e ->> 'sendId', ',') from seen, jsonb_array_elements(j -> 'posts') e) = 'm-new,SND-P,m-old', 'posts from both sides, one list, the shared one once');
select test.ok((select (e ->> 'outside')::boolean and e ->> 'accountId' = 'SOC-I' and e -> 'stats' ->> 'reach' = '65' and length(e ->> 'title') = 200 and e ->> 'title' like 'Synthetic caption x%'
                  from seen, jsonb_array_elements(j -> 'posts') e where e ->> 'sendId' = 'm-new'), 'an outside post shows its caption and latest numbers');
select test.ok((select string_agg((e ->> 'sendId') || ':' || (e ->> 'n'), ',' order by e ->> 'day', e ->> 'sendId') from seen, jsonb_array_elements(j -> 'daily') e where e ->> 'metric' = 'reach')
               = 'm-new:40,m-new:25,m-old:10', 'an old post''s past does not land on the day it was first read');
select test.ok((select j -> 'instagram' ->> 'on' = 'true' and j -> 'instagram' ->> 'username' = 'synthetic_insta' and jsonb_array_length(j -> 'instagram' -> 'days') = 4 from seen), 'the account''s own days come along');
select test.ok((select j::text not like '%token%' and j::text not like '%' || repeat('b', 64) || '%' from seen), 'nothing about the token is shown');
select test.expect_error($q$select * from public.instagram_connection$q$, 'permission denied');
select test.expect_error($q$select api.instagram_start(repeat('a', 64))$q$, 'permission denied');
select test.expect_error($q$select api.instagram_keep_token('synthetic-renewed-token-3', 5)$q$, 'permission denied');
select test.expect_error($q$select api.instagram_save_posts('[]')$q$, 'permission denied');
select test.expect_error($q$select api.instagram_finish('x', true)$q$, 'permission denied');
select test.expect_error($q$delete from public.instagram_posts where true$q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error($q$select api.social_insights()$q$, 'CONTENT_NOT_AUTHORISED');
select test.expect_error($q$select api.check_instagram()$q$, 'SOCIAL_BOARD_ONLY');
select test.ok((select count(*) from public.instagram_posts) = 0 and (select count(*) from public.instagram_days) = 0 and (select count(*) from public.instagram_post_days) = 0, 'other departments read nothing');
reset role;

-- Trouble.
set role service_role;
select api.instagram_finish('Synthetic trouble', true);
reset role;
select test.ok((select problem = 'Synthetic trouble' and checked_at is not null and next_at between now() + interval '59 minutes' and now() + interval '61 minutes' from public.instagram_connection), 'a busy Instagram is asked again in an hour, and the trouble is shown');
