-- =============================================================================
-- Migration 20261217000300: link previews, several pictures, stickers.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mr_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mr_div', 'mr_a', 'Department A', 'active'), ('mr_div', 'mr_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95039503-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'r' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('95039503-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MR-A1', 'regular_member', 'tier_1', 'mr_a'), (2, 'PK-MR-A2', 'regular_member', 'tier_2', 'mr_a'),
             (3, 'PK-MR-MGR', 'appointed_role', null, 'mr_a'), (4, 'PK-MR-HR', 'appointed_role', null, 'mr_b'),
             (5, 'PK-MR-B1', 'regular_member', 'tier_2', 'mr_b'), (6, 'PK-MR-MGB', 'appointed_role', null, 'mr_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-MR-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-MR-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MR-MGR', 'department_manager', 'mr_a'), ('PK-MR-HR', 'hr_admin', null), ('PK-MR-MGB', 'department_manager', 'mr_b');

\set a1  '{"sub":"95039503-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"95039503-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"95039503-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"95039503-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"95039503-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"95039503-0000-0000-0000-000000000006"}'

update public.members set tier = 'tier_2' where member_id = 'PK-MR-A1';
update public.members set tier = 'tier_1' where member_id = 'PK-MR-A2';
insert into storage.objects (bucket_id, name, metadata)
select 'message-files', 'PK-MR-A1/' || n || '.jpg', '{"size": 1000}' from generate_series(1, 12) n;

-- ---------------------------------------------------------------- pictures
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.send_images('dep:mr_a', '[{"path":"PK-MR-A1/1.jpg","width":10,"height":10},{"path":"PK-MR-A1/2.jpg","width":20,"height":20}]', 'Two') ->> 'messageId' as pics \gset
select test.ok((select jsonb_array_length(e -> 'images') = 2 and e -> 'images' -> 1 ->> 'path' = 'PK-MR-A1/2.jpg' and e -> 'image' ->> 'path' = 'PK-MR-A1/1.jpg'
                  from jsonb_array_elements(api.channel_messages('dep:mr_a') -> 'messages') e where e ->> 'messageId' = :'pics'), 'both pictures, in order');
select test.expect_error($q$select api.send_images('dep:mr_a', '[]')$q$, 'IMAGE_COUNT_INVALID');
select test.expect_error($q$select api.send_images('dep:mr_a', (select jsonb_agg(jsonb_build_object('path', 'PK-MR-A1/' || n || '.jpg', 'width', 1, 'height', 1)) from generate_series(3, 8) n))$q$, 'IMAGE_COUNT_INVALID');
select test.expect_error($q$select api.send_images('dep:mr_a', '[{"path":"PK-MR-A1/3.jpg","width":1,"height":1},{"path":"PK-MR-A1/3.jpg","width":1,"height":1}]')$q$, 'IMAGE_NOT_UPLOADED');
select test.expect_error($q$select api.send_images('dep:mr_a', '[{"path":"PK-MR-A1/1.jpg","width":1,"height":1}]')$q$, 'IMAGE_NOT_UPLOADED');
select test.expect_error(format($q$select api.forward_message(%L, 'dep:mr_a', array['PK-MR-A1/4.jpg'])$q$, :'pics'), 'IMAGE_NOT_UPLOADED');
select api.forward_message(:'pics', 'dep:mr_a', array['PK-MR-A1/4.jpg', 'PK-MR-A1/5.jpg']) ->> 'messageId' as fwd \gset
select test.ok((select count(*) from public.message_files where message_id = :'fwd') = 2, 'forwarding copies both pictures');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.send_images('dep:mr_a', '[{"path":"PK-MR-A1/6.jpg","width":1,"height":1}]')$q$, 'IMAGE_NOT_ALLOWED');

-- ---------------------------------------------------------------- stickers
select api.send_sticker('dep:mr_a', 'shabash') ->> 'messageId' as st \gset
select test.ok((select e ->> 'sticker' = 'shabash' and not (e ->> 'canEdit')::boolean
                  from jsonb_array_elements(api.channel_messages('dep:mr_a') -> 'messages') e where e ->> 'messageId' = :'st'), 'a sticker shows and cannot be edited');
select test.expect_error($q$select api.send_sticker('dep:mr_a', '<b>')$q$, 'STICKER_INVALID');
select test.expect_error(format($q$select api.edit_message(%L, 'Other words')$q$, :'st'), 'messages_sticker_body');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error($q$select api.send_sticker('dep:mr_a', 'shabash')$q$, 'CHANNEL_NOT_FOUND');
reset role;

-- ---------------------------------------------------------------- link previews
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.send_message('dep:mr_a', 'See https://example.org/synthetic-page.') ->> 'messageId' as ln \gset
select test.ok(api.link_preview_target(:'ln') ->> 'url' = 'https://example.org/synthetic-page', 'the link is offered, without the full stop');
select api.send_message('dep:mr_a', 'Doc https://docs.google.com/document/d/SYNTHETIC000000000000/edit') ->> 'messageId' as doc \gset
select test.ok(api.link_preview_target(:'doc') ->> 'url' is null, 'Drive links keep their own card');
select test.expect_error(format($q$select api.save_link_preview(%L, 'https://example.org/synthetic-page', 'Forged')$q$, :'ln'), 'permission denied');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.expect_error(format($q$select api.link_preview_target(%L)$q$, :'ln'), 'MESSAGE_NOT_FOUND');
reset role;
set role service_role;
select api.save_link_preview(:'ln', 'https://example.org/synthetic-page', 'A synthetic page', 'About it', 'data:image/jpeg;base64,AAAA');
select api.save_link_preview(:'doc', 'https://example.org/not-in-it', 'Wrong');
reset role;
select test.ok((select count(*) from public.link_previews) = 1, 'saved, and only for a link the message holds');
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.ok((select count(*) from public.link_previews) = 0, 'RLS: an outsider sees no preview');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok((select e -> 'preview' ->> 'title' = 'A synthetic page' and (e -> 'preview' ->> 'hasImage')::boolean
                  from jsonb_array_elements(api.channel_messages('dep:mr_a') -> 'messages') e where e ->> 'messageId' = :'ln'), 'the preview travels with the message');
select api.delete_message(:'ln');
reset role;
select test.ok((select count(*) from public.link_previews) = 0, 'deleting the message drops the preview');
