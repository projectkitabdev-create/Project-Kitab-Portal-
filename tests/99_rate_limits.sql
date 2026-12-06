-- =============================================================================
-- Migrations 4101 and 4102: per-member rate limits on api.* writes.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('rl_division', 'Synthetic Division');
insert into public.departments (division_id, department_id, name, status) values ('rl_division', 'rl_dept', 'Synthetic Dept', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
  ('41014101-0000-0000-0000-000000000001', 'rl1@example.org', now(), '{"provider":"google"}'),
  ('41014101-0000-0000-0000-000000000002', 'rl2@example.org', now(), '{"provider":"google"}');
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-RL1', '41014101-0000-0000-0000-000000000001', 'Synthetic One', 'rl1@example.org', 'regular_member', 'active', 'tier_1', 'rl_dept', now()),
  ('PK-RL2', '41014101-0000-0000-0000-000000000002', 'Synthetic Two', 'rl2@example.org', 'regular_member', 'active', 'tier_1', 'rl_dept', now());
insert into public.member_departments (member_id, department_id) values ('PK-RL1', 'rl_dept'), ('PK-RL2', 'rl_dept');
insert into public.role_assignments (member_id, role_code) values ('PK-RL1', 'regular_member'), ('PK-RL2', 'regular_member');

-- 1. Complaints: 5 a day go through, the 6th is refused with RATE_LIMITED.
select set_config('request.jwt.claims', '{"sub":"41014101-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.file_complaint('other', 'Synthetic complaint ' || n, 'A synthetic complaint body that is long enough to pass.') from generate_series(1, 5) n;
reset role;
select test.ok((select count(*) from public.complaints where filed_by_member_id = 'PK-RL1') = 5, 'rate limits: 5 complaints in a day go through');
set role authenticated;
select test.expect_error($q$select api.file_complaint('other', 'Sixth complaint', 'A synthetic complaint body that is long enough to pass.')$q$, 'RATE_LIMITED');
reset role;
select test.ok((select count(*) from public.complaints where filed_by_member_id = 'PK-RL1') = 5
               and (select count(*) from public.rate_hits where member_id = 'PK-RL1' and action = 'complaint') = 5,
               'rate limits: the refused complaint is not saved and its hit is not kept');

-- 2. The limit is per member: another member still files.
select set_config('request.jwt.claims', '{"sub":"41014101-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.file_complaint('other', 'Another member', 'A synthetic complaint body that is long enough to pass.') ->> 'ok')::boolean,
               'rate limits: another member is not affected');
reset role;

-- 3. The limit is per action: the first member can still ask for leave.
select set_config('request.jwt.claims', '{"sub":"41014101-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.request_leave('exams', current_date + 5, current_date + 6, 'Synthetic exams this week.') ->> 'ok')::boolean,
               'rate limits: a different action is counted separately');
reset role;

-- 4. The window rolls: hits older than a day no longer count.
update public.rate_hits set at = now() - interval '25 hours' where member_id = 'PK-RL1' and action = 'complaint';
set role authenticated;
select test.ok((api.file_complaint('other', 'Next day complaint', 'A synthetic complaint body that is long enough to pass.') ->> 'ok')::boolean,
               'rate limits: a day later the member can file again');
reset role;

-- 5. app.rate_limit directly: allowed up to max, then blocked; old rows pruned.
insert into public.rate_hits (member_id, action, at) values ('PK-RL1', 'api_write', now() - interval '3 days');
do $$ begin
  perform set_config('request.jwt.claims', '{"sub":"41014101-0000-0000-0000-000000000001"}', true);
  perform app.rate_limit('synthetic_action', 3, interval '1 hour');
  perform app.rate_limit('synthetic_action', 3, interval '1 hour');
  perform app.rate_limit('synthetic_action', 3, interval '1 hour');
end $$;
select test.ok(not exists (select 1 from public.rate_hits where member_id = 'PK-RL1' and at < now() - interval '2 days'),
               'rate limits: rows older than 2 days are pruned as calls run');
select set_config('request.jwt.claims', '{"sub":"41014101-0000-0000-0000-000000000001"}', false);
select test.expect_error($q$select app.rate_limit('synthetic_action', 3, interval '1 hour')$q$, 'RATE_LIMITED');

-- 6. No signed-in member (the founding bootstrap, owner scripts): never limited, nothing recorded.
select set_config('request.jwt.claims', '', false);
do $$ begin
  for i in 1..10 loop perform app.rate_limit('synthetic_action', 1, interval '1 hour'); end loop;
end $$;
select test.ok(true, 'rate limits: calls with no member (owner scripts) are not limited');

-- 7. The safety net: every other api.* write counts toward 300 an hour.
select set_config('request.jwt.claims', '{"sub":"41014101-0000-0000-0000-000000000002"}', false);
insert into public.rate_hits (member_id, action) select 'PK-RL2', 'api_write' from generate_series(1, 300);
set role authenticated;
select test.expect_error($q$select api.withdraw_leave('LVE-NONE')$q$, 'RATE_LIMITED');
reset role;
delete from public.rate_hits where member_id = 'PK-RL2' and action = 'api_write';
set role authenticated;
select test.expect_error($q$select api.withdraw_leave('LVE-NONE')$q$, 'LEAVE_NOT_FOUND');
reset role;

-- 8. Every rate-limited api.* write limits itself with the agreed numbers.
select test.ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'api' and p.prosrc like '%app.rate_limit(%') >= 90,
               'rate limits: the api.* writes call app.rate_limit');
select test.ok(not exists (
  select 1 from (values ('file_complaint', 'complaint'', 5, interval ''1 day'''), ('raise_issue', 'issue'', 10, interval ''1 day'''),
                        ('send_department_request', 'request'', 20, interval ''1 day'''), ('request_leave', 'leave'', 5, interval ''1 day'''),
                        ('submit_volunteering_entry', 'volunteering_entry'', 30, interval ''1 day'''),
                        ('admin_create_invitation', 'invitation'', 40, interval ''1 day'''), ('set_card_photo', 'card_photo'', 10, interval ''1 day'''),
                        ('joint_session_open', 'joint_session'', 5, interval ''1 day'''), ('set_card_style', 'card'', 30, interval ''1 hour'''),
                        ('accept_department_request', 'api_write'', 300, interval ''1 hour''')) as e(fn, call)
   where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'api' and p.proname = e.fn and p.prosrc like '%app.rate_limit(''' || e.call || '%')),
  'rate limits: each action carries its agreed limit');
select test.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                            where n.nspname = 'api' and p.proname in ('claim_invitation', 'my_profile', 'mark_notification_read')
                              and p.prosrc like '%app.rate_limit(%'),
               'rate limits: first sign-in, reads and inbox housekeeping are not limited');

-- 9. Members cannot read or write the hits, or call the limiter themselves.
set role authenticated;
select test.expect_error($q$select count(*) from public.rate_hits$q$, 'permission denied');
select test.expect_error($q$delete from public.rate_hits$q$, 'permission denied');
select test.expect_error($q$select app.rate_limit('complaint', 1000, interval '1 second')$q$, 'permission denied');
reset role;
