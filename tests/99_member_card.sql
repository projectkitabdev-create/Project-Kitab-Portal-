-- =============================================================================
-- Migration 3100: the member card (design choice, photo, who sees it, verification).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'cd', 'Curriculum Development', 'active'), ('programmes', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('99999999-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'm1@example.org'), (3, 'm2@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-MGR', '99999999-0000-0000-0000-000000000001', 'Synthetic CD Manager', 'mgr@example.org', 'appointed_role', 'active', null,     'cd'),
  ('PK-M1',  '99999999-0000-0000-0000-000000000002', 'Synthetic Member 1',   'm1@example.org',  'regular_member', 'active', 'tier_2', 'cd'),
  ('PK-M2',  '99999999-0000-0000-0000-000000000003', 'Synthetic Member 2',   'm2@example.org',  'regular_member', 'active', 'tier_2', 'gd');
insert into public.member_departments (member_id, department_id) values ('PK-MGR', 'cd'), ('PK-M1', 'cd'), ('PK-M2', 'gd');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-MGR', 'PK-M1', 'PK-M2']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MGR', 'department_manager', 'cd');

\set p1 'PK-M1/0b1c2d3e-0000-4000-8000-000000000001.jpg'
\set p2 'PK-M1/0b1c2d3e-0000-4000-8000-000000000002.webp'

-- ============================================================ DESIGN CHOICE ==
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.my_card() ->> 'style') = 'sun_halo', 'a new member gets the Sun halo card');
select test.ok((api.my_card() ->> 'photoPath') is null, 'a new member has no photo');
select test.ok((api.my_card() ->> 'memberSince') is not null, 'the card knows when the member joined');
select api.set_card_style('torn_sheet');
select test.ok((api.my_card() ->> 'style') = 'torn_sheet', 'the member switches to the Torn sheet card');
select test.expect_error($q$select api.set_card_style('gold_foil')$q$, 'CARD_STYLE_INVALID');
-- No direct writes: the table is read-only to members.
select test.expect_error($q$update public.member_cards set card_style = 'sun_halo'$q$, 'permission denied');

-- =============================================================== UPLOADING ==
-- Into their own folder: allowed. Into someone else's: refused by the Storage policy.
insert into storage.objects (bucket_id, name) values ('member-photos', :'p1');
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('member-photos', 'PK-M2/0b1c2d3e-0000-4000-8000-000000000009.jpg')$q$,
                         'row-level security');
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('member-photos', 'loose.jpg')$q$, 'row-level security');

-- Recording the photo: only a real upload, in their own folder, with a valid name and choice.
select test.expect_error(format($q$select api.set_card_photo(%L, 'everyone')$q$, :'p1'), 'PHOTO_VISIBILITY_INVALID');
select test.expect_error($q$select api.set_card_photo('PK-M2/0b1c2d3e-0000-4000-8000-000000000009.jpg', 'members')$q$, 'PHOTO_PATH_INVALID');
select test.expect_error($q$select api.set_card_photo('PK-M1/../PK-M2/x.jpg', 'members')$q$, 'PHOTO_PATH_INVALID');
select test.expect_error($q$select api.set_card_photo('PK-M1/0b1c2d3e-0000-4000-8000-00000000000f.jpg', 'members')$q$, 'PHOTO_NOT_UPLOADED');
select test.ok((api.set_card_photo(:'p1', 'only_me') ->> 'previousPath') is null, 'the first photo is recorded, shown to the member only');
select test.ok((api.my_card() ->> 'photoVisibility') = 'only_me', 'the photo is private to the member');
reset role;

-- ========================================================== WHO SEES IT ==
-- Another member cannot read a private photo.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) from storage.objects where name = :'p1') = 0, 'another member cannot read a photo marked only me');
select test.ok((select count(*) from public.member_cards) = 0, 'another member cannot read anyone else''s card settings');
delete from storage.objects where name = :'p1';
reset role;
select test.ok((select count(*) from storage.objects where name = :'p1') = 1, 'another member cannot delete someone''s photo');

-- The owner shares it with members.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) from storage.objects where name = :'p1') = 1, 'the owner can always read their own photo');
select test.ok((api.set_card_photo_visibility('members') ->> 'visibility') = 'members', 'the owner shows the photo to members');
reset role;

select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) from storage.objects where name = :'p1') = 1, 'signed-in members can read a shared photo');
reset role;

-- Not signed in: nothing.
set role anon;
select test.expect_error($q$select count(*) from storage.objects$q$, 'permission denied');
select test.expect_error($q$select api.my_card()$q$, 'permission denied');
reset role;

-- ============================================== REPLACING AND REMOVING ==
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
insert into storage.objects (bucket_id, name) values ('member-photos', :'p2');
select test.ok((api.set_card_photo(:'p2', 'only_me') ->> 'previousPath') = :'p1', 'a new photo hands back the old one to delete');
delete from storage.objects where name = :'p1';
reset role;

-- The replaced photo was shared, the new one is not: others now see neither.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) from storage.objects where bucket_id = 'member-photos') = 0, 'others see no photo once the new one is private');
reset role;

select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.clear_card_photo() ->> 'previousPath') = :'p2', 'removing the photo hands back the file to delete');
select test.ok((api.my_card() ->> 'photoPath') is null, 'the card has no photo after removal');
select test.expect_error($q$select api.set_card_photo_visibility('members')$q$, 'PHOTO_NOT_SET');
select test.ok((api.my_card() ->> 'style') = 'torn_sheet', 'removing the photo keeps the chosen design');
reset role;
select test.ok((select count(*) from public.audit_log where module = 'profile') = 4, 'photo changes are audited');

-- ============================================================= VERIFYING ==
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
insert into storage.objects (bucket_id, name) values ('member-photos', :'p1');
select api.set_card_photo(:'p1', 'only_me');
select test.ok((api.verify_member('PK-M1') ->> 'current')::boolean, 'a member can verify their own card');
select test.ok((api.verify_member('PK-M1') ->> 'photoPath') = :'p1', 'their own check shows their private photo');
select test.expect_error($q$select api.verify_member('PK-M2')$q$, 'MEMBER_OUT_OF_SCOPE');
select test.expect_error($q$select api.verify_member('PK-NOBODY')$q$, 'MEMBER_NOT_FOUND');
reset role;

-- The department's manager can verify a member of their department, but not see a private photo.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.verify_member('PK-M1') ->> 'displayName') = 'Synthetic Member 1', 'a department manager verifies a member of their department');
select test.ok((api.verify_member('PK-M1') ->> 'photoPath') is null, 'a private photo stays hidden from the manager');
select test.expect_error($q$select api.verify_member('PK-M2')$q$, 'MEMBER_OUT_OF_SCOPE');
reset role;

-- A member who has left shows as not current.
update public.members set status = 'inactive' where member_id = 'PK-M1';
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok(not (api.verify_member('PK-M1') ->> 'current')::boolean, 'an inactive member shows as not current');
reset role;

select 'ALL TESTS PASSED';
