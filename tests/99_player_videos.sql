-- Player videos: who sees them, who keeps them, which links are allowed. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97189724-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'pv' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 4) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier)
select 'PK-PV-' || r, ('97189724-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'pv' || n || '@example.org',
       case when r in ('PLAIN', 'GONE') then 'regular_member' else 'appointed_role' end, case r when 'GONE' then 'inactive' else 'active' end,
       case when r in ('PLAIN', 'GONE') then 'tier_1' end
from (values (1, 'HR'), (2, 'IO'), (3, 'PLAIN'), (4, 'GONE')) v(n, r);
insert into public.role_assignments (member_id, role_code) values ('PK-PV-HR', 'hr_admin'), ('PK-PV-IO', 'integrated_operations');
create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97189724-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
grant execute on function test.as_user(int) to authenticated;

set role authenticated;
select test.as_user(1);
select test.expect_error('select * from public.portal_videos', 'permission denied');
select test.as_user(4);
select test.expect_error('select api.portal_videos()', 'NOT_AN_ACTIVE_MEMBER');
select test.as_user(3);
select test.expect_error($q$select api.portal_video_add('Synthetic drive', 'https://youtu.be/abcdefghijk')$q$, 'VIDEO_NOT_A_KEEPER');
select test.as_user(2);
select test.expect_error($q$select api.portal_video_add('Synthetic drive', 'https://youtu.be/abcdefghijk')$q$, 'VIDEO_NOT_A_KEEPER');

select test.as_user(1);
select test.expect_error($q$select api.portal_video_add('No', 'https://youtu.be/abcdefghijk')$q$, 'VIDEO_TITLE_INVALID');
select test.expect_error($q$select api.portal_video_add('Synthetic drive', 'https://youtube.com.evil.example/watch?v=abcdefghijk')$q$, 'VIDEO_LINK_INVALID');
select test.expect_error($q$select api.portal_video_add('Synthetic drive', 'http://youtu.be/abcdefghijk')$q$, 'VIDEO_LINK_INVALID');
select test.expect_error($q$select api.portal_video_add('Synthetic drive', 'javascript:alert(1)')$q$, 'VIDEO_LINK_INVALID');
select test.expect_error($q$select api.portal_video_add('Synthetic drive', 'https://www.youtube.com/@somechannel')$q$, 'VIDEO_LINK_INVALID');
select api.portal_video_add('Synthetic drive', 'https://www.youtube.com/watch?app=desktop&v=abcdefghijk') ->> 'videoId' as vid \gset
select api.portal_video_add('Synthetic short', 'https://youtube.com/shorts/abcdefghijk?feature=share');
select api.portal_video_add('Synthetic share', 'https://youtu.be/abcdefghijk?si=x');
select api.portal_video_add('Synthetic file', 'https://drive.google.com/file/d/1SyntheticFileId00/view?usp=sharing');

select test.as_user(3);
select test.ok(jsonb_array_length(api.portal_videos() -> 'videos') = 4 and not (api.portal_videos() ->> 'canManage')::boolean, 'every member sees the list');
select test.expect_error(format('select api.portal_video_remove(%L)', :'vid'), 'VIDEO_NOT_A_KEEPER');
select test.as_user(1);
select test.ok((api.portal_videos() ->> 'canManage')::boolean, 'a keeper may change it');
select api.portal_video_remove(:'vid');
select test.ok(jsonb_array_length(api.portal_videos() -> 'videos') = 3, 'a removed video leaves the list');
select test.expect_error(format('select api.portal_video_remove(%L)', :'vid'), 'VIDEO_NOT_FOUND');
reset role;
select test.ok((select count(*) from public.audit_log where module = 'player') = 5, 'every change is in the audit log');
