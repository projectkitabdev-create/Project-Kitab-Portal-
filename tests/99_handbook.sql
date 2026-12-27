-- Handbook shelf: who sees it, who keeps it, reads per edition, alerts. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('hb_div', 'Handbook Division') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('hb_div', 'hb_x', 'Department X', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97189723-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'hb' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 7) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-HB-' || r, ('97189723-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'hb' || n || '@example.org',
       case when r in ('PLAIN', 'PLAIN2', 'GONE') then 'regular_member' else 'appointed_role' end, case r when 'GONE' then 'inactive' else 'active' end,
       case when r in ('PLAIN', 'PLAIN2', 'GONE') then 'tier_1' end, 'hb_x'
from (values (1, 'HR'), (2, 'COUNCIL'), (3, 'IO'), (4, 'PLAIN'), (5, 'PLAIN2'), (6, 'GONE'), (7, 'HEAD')) v(n, r);
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-HB-HR', 'hr_admin', null), ('PK-HB-COUNCIL', 'executive_council', null),
  ('PK-HB-IO', 'integrated_operations', null), ('PK-HB-HEAD', 'department_manager', 'hb_x');

create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97189723-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
create function test.doc(p text) returns jsonb language sql as $$ select x from jsonb_array_elements(api.handbook() -> 'documents') x where x ->> 'documentId' = p $$;
create function test.alerts(p text) returns bigint language sql security definer as $$
  select count(*) from public.notifications where recipient_member_id = p and event_type = 'handbook.must_read' $$;
create function test.see_alerts() returns void language sql security definer as $$
  update public.notifications set is_read = true where event_type = 'handbook.must_read' $$;
grant execute on function test.as_user(int), test.doc(text), test.alerts(text), test.see_alerts() to authenticated;

-- ---- Blocked ----
set role authenticated;
select test.as_user(1);
select test.expect_error('select * from public.handbook_documents', 'permission denied');
select test.expect_error('select * from public.handbook_reads', 'permission denied');
select test.expect_error('select app.tell_handbook_readers()', 'permission denied');
select test.as_user(6);
select test.expect_error('select api.handbook()', 'NOT_AN_ACTIVE_MEMBER');
select test.as_user(4);
select test.expect_error($q$select api.handbook_save(null, 'Synthetic code', '', 'https://drive.google.com/file/d/synthetic', true)$q$, 'HANDBOOK_NOT_A_KEEPER');
select test.as_user(3);
select test.expect_error($q$select api.handbook_save(null, 'Synthetic code', '', 'https://drive.google.com/file/d/synthetic', true)$q$, 'HANDBOOK_NOT_A_KEEPER');
select test.as_user(7);
select test.expect_error($q$select api.handbook_save(null, 'Synthetic code', '', 'https://drive.google.com/file/d/synthetic', true)$q$, 'HANDBOOK_NOT_A_KEEPER');

-- ---- What a document needs ----
select test.as_user(1);
select test.expect_error($q$select api.handbook_save(null, 'No', '', 'https://drive.google.com/file/d/synthetic', true)$q$, 'HANDBOOK_TITLE_INVALID');
select test.expect_error($q$select api.handbook_save(null, repeat('a', 61), '', 'https://drive.google.com/file/d/synthetic', true)$q$, 'HANDBOOK_TITLE_INVALID');
select test.expect_error($q$select api.handbook_save(null, 'Synthetic code', repeat('a', 301), 'https://drive.google.com/file/d/synthetic', true)$q$, 'HANDBOOK_SUMMARY_INVALID');
select test.expect_error($q$select api.handbook_save(null, 'Synthetic code', '', 'https://drive.google.com.evil.example/x', true)$q$, 'LEARN_LINK_INVALID');
select test.expect_error($q$select api.handbook_save(null, 'Synthetic code', '', 'javascript:alert(1)', true)$q$, 'LEARN_LINK_INVALID');
select test.expect_error($q$select api.handbook_save('HBK-NONE', 'Synthetic code', '', 'https://drive.google.com/file/d/synthetic', true)$q$, 'HANDBOOK_NOT_FOUND');
select test.ok(api.handbook() -> 'documents' = '[]'::jsonb, 'a refused save leaves nothing behind');

-- ---- Adding, and one alert ----
select api.handbook_save(null, 'Synthetic code', 'How we treat each other.', 'https://drive.google.com/file/d/synthetic', true) ->> 'documentId' as code \gset
select test.ok(test.alerts('PK-HB-PLAIN') = 1, 'a must-read document tells members');
select test.ok(test.alerts('PK-HB-HR') = 0, 'not the person who added it');
select test.ok(test.alerts('PK-HB-GONE') = 0, 'nor someone who has left');
select test.as_user(2);
select api.handbook_save(null, 'Synthetic safety', '', 'https://docs.google.com/document/d/synthetic', true) ->> 'documentId' as safety \gset
select api.handbook_save(null, 'Synthetic style', '', 'https://docs.google.com/document/d/synthetic2', false) ->> 'documentId' as style \gset
select test.ok(test.alerts('PK-HB-PLAIN') = 1, 'a second one adds no second unread alert');
select test.see_alerts();

-- ---- Reading ----
select test.as_user(4);
select test.ok(jsonb_array_length(api.handbook() -> 'documents') = 3 and not (api.handbook() ->> 'canManage')::boolean, 'every member sees the shelf');
select test.ok(api.handbook() #>> '{documents,2,documentId}' = :'style', 'must-read documents come first');
select test.ok(test.doc(:'code') ->> 'readAt' is null and not test.doc(:'code') ? 'readers', 'unread, and no counts for a member');
select api.handbook_mark_read(:'code', 1);
select api.handbook_mark_read(:'code', 1);
select test.ok(test.doc(:'code') ->> 'readAt' is not null, 'reading is recorded, and twice is harmless');
select test.expect_error(format('select api.handbook_mark_read(%L, 2)', :'code'), 'HANDBOOK_NEW_EDITION');
select test.expect_error($q$select api.handbook_mark_read('HBK-NONE', 1)$q$, 'HANDBOOK_NOT_FOUND');
select test.expect_error(format('select api.handbook_unread(%L)', :'code'), 'HANDBOOK_NOT_A_KEEPER');
select test.expect_error(format('select api.handbook_shelve(%L, false)', :'code'), 'HANDBOOK_NOT_A_KEEPER');
select test.as_user(5);
select test.ok(test.doc(:'code') ->> 'readAt' is null, 'one member''s reading is not another''s');

-- ---- Keeping it ----
select test.as_user(1);
select test.ok((test.doc(:'code') ->> 'readers')::int = 1 and (test.doc(:'code') ->> 'activeMembers')::int >= 6, 'keepers see how many have read it');
select test.ok(api.handbook_unread(:'code') @> '[{"memberId":"PK-HB-PLAIN2"}]' and not api.handbook_unread(:'code') @> '[{"memberId":"PK-HB-PLAIN"}]'
               and not api.handbook_unread(:'code') @> '[{"memberId":"PK-HB-GONE"}]', 'and which active members have not');
select api.handbook_save(:'code', 'Synthetic code of conduct', 'Clearer words.', 'https://drive.google.com/file/d/synthetic', true, false);
select test.ok(test.alerts('PK-HB-PLAIN2') = 1, 'a small correction tells nobody');
select test.as_user(4);
select test.ok(test.doc(:'code') ->> 'readAt' is not null and test.doc(:'code') ->> 'title' = 'Synthetic code of conduct', 'and keeps who read it');
select test.as_user(1);
select api.handbook_save(:'code', 'Synthetic code of conduct', 'Clearer words.', 'https://drive.google.com/file/d/synthetic', true, true);
select test.ok(test.alerts('PK-HB-PLAIN2') = 2, 'a new edition tells members');
select test.as_user(4);
select test.ok(test.doc(:'code') ->> 'readAt' is null and (test.doc(:'code') ->> 'readBefore')::boolean, 'and asks them to read again');
select test.expect_error(format('select api.handbook_mark_read(%L, 1)', :'code'), 'HANDBOOK_NEW_EDITION');

-- ---- Off the shelf and back ----
select test.as_user(1);
select api.handbook_shelve(:'code', false);
select test.ok((test.doc(:'code') ->> 'retired')::boolean, 'a keeper still sees it');
select test.expect_error(format($q$select api.handbook_save(%L, 'Synthetic code', '', 'https://drive.google.com/file/d/synthetic', true)$q$, :'code'), 'HANDBOOK_NOT_FOUND');
select test.as_user(4);
select test.ok(test.doc(:'code') is null, 'members do not');
select test.expect_error(format('select api.handbook_mark_read(%L, 2)', :'code'), 'HANDBOOK_NOT_FOUND');
select test.as_user(2);
select api.handbook_shelve(:'code', true);
select test.as_user(4);
select api.handbook_mark_read(:'code', 2);
select test.ok(test.doc(:'code') ->> 'readAt' is not null, 'back on the shelf, and readable');
reset role;
select test.ok((select count(*) from public.handbook_reads where document_id = :'code' and member_id = 'PK-HB-PLAIN') = 2, 'both editions stay on record');
select test.ok((select count(*) from public.audit_log where target_id = :'code') = 5, 'every change is in the audit log');
