-- =============================================================================
-- Migration 20270130000400: videos on planned posts. SYNTHETIC identities only.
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


insert into public.social_accounts (account_id, channel_id, org_id, service, name, is_on) values ('SOC-I', 'ch-i', 'org', 'instagram', 'Synthetic Insta', true);
insert into public.content_posts (post_id, planned_on, platform, pillar, goal, title, shows_people, owner_member_id, created_by_member_id, consent_confirmed_by, consent_confirmed_at) values
  ('CAL-V', app.ist_today() + 2, 'instagram', 'impact', 'inform', 'Synthetic reel', 'adults', 'PK-SM1', 'PK-SM1', 'PK-SM1', now());
select test.ok((select file_size_limit = 52428800 and not public and 'video/mp4' = any (allowed_mime_types) and 'image/jpeg' = any (allowed_mime_types)
                  from storage.buckets where id = 'post-media'), 'the private bucket takes videos up to 50 MB');

select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('post-media', 'PK-OUT/v.mp4')$q$, 'row-level security');
reset role;
select set_config('request.jwt.claims', :'sm1', false);
set role authenticated;
insert into storage.objects (bucket_id, name, metadata) values ('post-media', 'PK-SM1/v.mp4', '{"size": 40000000}'), ('post-media', 'PK-SM1/w.mov', '{"size": 40000000}'),
  ('post-media', 'PK-SM1/a.jpg', '{"size": 200000}'), ('post-media', 'PK-SM1/huge.jpg', '{"size": 40000000}');
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('post-media', 'PK-SM1/v.exe')$q$, 'row-level security');
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('post-media', 'PK-OUT/v.mp4')$q$, 'row-level security');
select test.expect_error($q$select api.save_content_details('CAL-V', 'Hello', '10:00', array['SOC-I'], '[{"path":"PK-SM1/v.mp4","alt":"Children reading"},{"path":"PK-SM1/a.jpg","alt":"Books"}]')$q$, 'CONTENT_VIDEO_ALONE');
select test.expect_error($q$select api.save_content_details('CAL-V', 'Hello', '10:00', array['SOC-I'], '[{"path":"PK-SM1/v.mp4","alt":"Children reading"},{"path":"PK-SM1/w.mov","alt":"More reading"}]')$q$, 'CONTENT_VIDEO_ALONE');
select test.expect_error($q$select api.save_content_details('CAL-V', 'Hello', '10:00', array['SOC-I'], '[{"path":"PK-SM1/huge.jpg","alt":"Books"}]')$q$, 'IMAGE_TOO_LARGE');
select test.expect_error($q$select api.save_content_details('CAL-V', 'Hello', '10:00', array['SOC-I'], '[{"path":"PK-SM1/v.mp4","alt":""}]')$q$, 'CONTENT_ALT_REQUIRED');
select test.ok((api.save_content_details('CAL-V', 'Hello', '10:00', array['SOC-I'], '[{"path":"PK-SM1/v.mp4","alt":"Children reading","coverMs":2500.4}]') ->> 'consentCleared')::boolean,
               'a new video clears the consent check');
select test.ok((select c.pictures #>> '{0,kind}' = 'video' and (c.pictures #>> '{0,coverMs}')::int = 2500 from api.content_calendar() c where c.post_id = 'CAL-V'), 'the calendar shows the video and its cover');
select test.expect_error($q$select app.post_media_kind('x')$q$, 'permission denied');
insert into storage.objects (bucket_id, name) select 'post-media', 'PK-SM1/more' || n || '.mp4' from generate_series(1, 7) n;
insert into storage.objects (bucket_id, name) values ('post-media', 'PK-SM1/tenth.mp4');
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('post-media', 'PK-SM1/eleventh.mp4')$q$, 'row-level security');
insert into storage.objects (bucket_id, name) values ('post-media', 'PK-SM1/b.jpg');
select test.ok(true, 'only ten videos wait at a time; pictures still fit');
reset role;

update public.content_posts set status = 'scheduled', consent_confirmed_by = 'PK-SM1', consent_confirmed_at = now() where post_id = 'CAL-V';
update public.content_post_sends set status = 'queued', due_at = now() where post_id = 'CAL-V';
set role service_role;
select api.social_claim() as claimed \gset
reset role;
select test.ok(:'claimed'::jsonb #> '{sends,0,pictures}' = '[{"path": "PK-SM1/v.mp4", "alt": "Children reading", "kind": "video", "coverMs": 2500}]'::jsonb, 'a due Reel is handed over as a video');
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'post-media';
select test.ok(not exists (select 1 from app.social_unused_pictures() n where n = 'PK-SM1/v.mp4') and exists (select 1 from app.social_unused_pictures() n where n = 'PK-SM1/w.mov'),
               'a waiting video is kept, an unused one is cleared');
update public.content_posts set status = 'published', published_at = now(), post_url = 'https://example.org/r' where post_id = 'CAL-V';
select test.ok(exists (select 1 from app.social_unused_pictures() n where n = 'PK-SM1/v.mp4'), 'once the Reel is out, its file is cleared');
