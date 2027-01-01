-- Department folders on Today: who reads, who saves, and what a folder needs. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('df_div', 'Folders Division') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('df_div', 'df_x', 'Department X', 'active'), ('df_div', 'df_y', 'Department Y', 'active'),
  ('df_div', 'df_old', 'Department Old', 'inactive') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('df_div', 'human_resources', 'Human Resources', 'active'),
  ('df_div', 'executive_council', 'Executive Council', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97189724-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'df' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 7) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-DF-' || r, ('97189724-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'df' || n || '@example.org',
       case when r in ('PLAIN', 'OTHER', 'GONE') then 'regular_member' else 'appointed_role' end, case r when 'GONE' then 'inactive' else 'active' end,
       case when r in ('PLAIN', 'OTHER', 'GONE') then 'tier_1' end, case r when 'OTHER' then 'df_y' else 'df_x' end
from (values (1, 'HEAD'), (2, 'PLAIN'), (3, 'OTHER'), (4, 'HR'), (5, 'TRUSTEE'), (6, 'GONE'), (7, 'DEPTHR')) v(n, r);
insert into public.member_departments (member_id, department_id) values ('PK-DF-PLAIN', 'df_x'), ('PK-DF-OTHER', 'df_y'), ('PK-DF-GONE', 'df_x'), ('PK-DF-DEPTHR', 'df_x') on conflict do nothing;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-DF-HEAD', 'department_manager', 'df_x'), ('PK-DF-HEAD', 'department_manager', 'df_old'),
  ('PK-DF-HR', 'hr_admin', null), ('PK-DF-TRUSTEE', 'managing_trustee', null), ('PK-DF-DEPTHR', 'department_hr', 'df_x');

create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97189724-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
create function test.sees(p text) returns bigint language sql as $$ select count(*) from public.department_folders where department_id = p $$;
grant execute on function test.as_user(int), test.sees(text) to authenticated;

set role authenticated;
-- ---- Saving: the department's heads only ----
select test.as_user(1);
select test.ok((api.save_department_folders('df_x', '[{"title":"Synthetic plans","link":"https://drive.google.com/drive/folders/a"},{"title":"Synthetic photos","link":"https://drive.google.com/drive/folders/b"}]') ->> 'folders')::int = 2, 'a head saves two folders');
select test.ok((select string_agg(title, ',' order by position) from public.department_folders where department_id = 'df_x') = 'Synthetic plans,Synthetic photos', 'folders keep their order');
select test.expect_error($q$select api.save_department_folders('df_y', '[]')$q$, 'FOLDERS_NOT_A_HEAD');
select test.expect_error($q$select api.save_department_folders('df_old', '[]')$q$, 'FOLDERS_NOT_A_HEAD');
select test.expect_error($q$insert into public.department_folders values ('df_x', 3, 'Direct', 'https://drive.google.com/x')$q$, 'permission denied');
select test.expect_error($q$delete from public.department_folders$q$, 'permission denied');
select test.as_user(2);
select test.expect_error($q$select api.save_department_folders('df_x', '[]')$q$, 'FOLDERS_NOT_A_HEAD');
select test.as_user(7);
select test.expect_error($q$select api.save_department_folders('df_x', '[]')$q$, 'FOLDERS_NOT_A_HEAD');
select test.as_user(4);
select test.expect_error($q$select api.save_department_folders('df_x', '[]')$q$, 'FOLDERS_NOT_A_HEAD');
select test.as_user(6);
select test.expect_error($q$select api.save_department_folders('df_x', '[]')$q$, 'NOT_AN_ACTIVE_MEMBER');

-- ---- What a folder needs; a refused save changes nothing ----
select test.as_user(1);
select test.expect_error($q$select api.save_department_folders('df_x', '[{"title":"X","link":"https://drive.google.com/a"}]')$q$, 'FOLDERS_TITLE_INVALID');
select test.expect_error($q$select api.save_department_folders('df_x', '[{"title":"Synthetic","link":"https://drive.google.com.evil.example/a"}]')$q$, 'LEARN_LINK_INVALID');
select test.expect_error($q$select api.save_department_folders('df_x', '[{"title":"Synthetic","link":"javascript:alert(1)"}]')$q$, 'LEARN_LINK_INVALID');
select test.expect_error($q$select api.save_department_folders('df_x', '{"title":"Synthetic"}')$q$, 'FOLDERS_INVALID');
select test.expect_error($q$select api.save_department_folders('df_x', null)$q$, 'FOLDERS_INVALID');
select test.expect_error($q$select api.save_department_folders('df_x', (select jsonb_agg(jsonb_build_object('title', 'Synthetic', 'link', 'https://drive.google.com/a')) from generate_series(1, 5)))$q$, 'FOLDERS_TOO_MANY');
select test.ok(test.sees('df_x') = 2, 'a refused save keeps the old folders');

-- ---- Reading ----
select test.as_user(2);
select test.ok(test.sees('df_x') = 2, 'a member reads their department''s folders');
select test.as_user(3);
select test.ok(test.sees('df_x') = 0, 'another department''s member does not');
select test.as_user(4);
select test.ok(test.sees('df_x') = 2, 'an organisation lead reads them');
select test.as_user(5);
select test.ok(test.sees('df_x') = 2, 'the Managing Trustee reads them');
select test.as_user(6);
select test.ok(test.sees('df_x') = 0, 'an inactive member reads nothing');
set role anon;
select test.expect_error('select * from public.department_folders', 'permission denied');

-- ---- Organisation-wide teams: their leads keep the set ----
set role authenticated;
select test.as_user(4);
select test.ok((api.save_department_folders('human_resources', '[{"title":"Synthetic HR","link":"https://docs.google.com/document/d/a"}]') ->> 'folders')::int = 1, 'the HR Lead keeps HR''s folders');
select test.expect_error($q$select api.save_department_folders('executive_council', '[]')$q$, 'FOLDERS_NOT_A_HEAD');
select test.as_user(5);
select test.ok((api.save_department_folders('executive_council', '[]') ->> 'ok')::boolean, 'the Managing Trustee keeps the Council''s');

select test.as_user(1);
select test.ok((api.save_department_folders('df_x', '[]') ->> 'folders')::int = 0 and test.sees('df_x') = 0, 'an empty set clears the folders');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'department_folders.saved'), 'saves are in the audit log');
