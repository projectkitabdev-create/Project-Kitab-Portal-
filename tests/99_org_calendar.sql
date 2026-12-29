-- The organisation calendar: who keeps the dates, and that each member sees only what is theirs to see. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('oc_div', 'Calendar Division') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('oc_div', 'oc_x', 'Department X', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97189725-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'oc' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-OC-' || r, ('97189725-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'oc' || n || '@example.org',
       case when r in ('PLAIN', 'OTHER', 'GONE') then 'regular_member' else 'appointed_role' end, case r when 'GONE' then 'inactive' else 'active' end,
       case when r in ('PLAIN', 'OTHER', 'GONE') then 'tier_1' end, 'oc_x'
from (values (1, 'HR'), (2, 'COUNCIL'), (3, 'HEAD'), (4, 'PLAIN'), (5, 'OTHER'), (6, 'GONE')) v(n, r);
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-OC-HR', 'hr_admin', null), ('PK-OC-COUNCIL', 'executive_council', null),
  ('PK-OC-HEAD', 'department_manager', 'oc_x');

select (now() at time zone 'Asia/Kolkata')::date as today \gset
create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97189725-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
create function test.cal() returns jsonb language sql as $$ select api.org_calendar(app.ist_today() - 5, app.ist_today() + 40) $$;
create function test.item(p text) returns jsonb language sql as $$ select x from jsonb_array_elements(test.cal() -> 'items') x where x ->> 'id' = p $$;
create function test.audits(p text) returns bigint language sql security definer as $$ select count(*) from public.audit_log where to_jsonb(audit_log)::text like '%' || p || '%' $$;
grant execute on function test.as_user(int), test.cal(), test.item(text), test.audits(text), app.ist_today() to authenticated;

-- Things that already exist elsewhere in the portal.
insert into public.drives (drive_id, department_id, title, location, starts_at, ends_at, capacity, poc_member_id, created_by_member_id, status, cancel_reason) values
  ('DRV-OC-1', 'oc_x', 'Synthetic reading day', 'Library', now() + interval '3 days', now() + interval '3 days 2 hours', 10, 'PK-OC-HEAD', 'PK-OC-HEAD', 'open', null),
  ('DRV-OC-2', 'oc_x', 'Synthetic called off', 'Library', now() + interval '3 days', now() + interval '3 days 2 hours', 10, 'PK-OC-HEAD', 'PK-OC-HEAD', 'cancelled', 'Rain all week');
insert into public.drive_rsvps (drive_id, member_id, status) values ('DRV-OC-1', 'PK-OC-PLAIN', 'going');
insert into public.meetings (meeting_id, department_id, title, starts_at, ends_at, meet_url, created_by_member_id) values
  ('MTG-OC-1', 'oc_x', 'Synthetic weekly', now() + interval '1 day', now() + interval '1 day 1 hour', 'https://meet.google.com/abc-defg-hij', 'PK-OC-HEAD');
insert into public.meeting_invitees (meeting_id, member_id) values ('MTG-OC-1', 'PK-OC-PLAIN');
insert into public.leaves (leave_id, member_id, department_id, kind, starts_on, ends_on, reason, status, decided_at, decided_by_member_id) values
  ('LV-OC-1', 'PK-OC-PLAIN', 'oc_x', 'medical', :'today'::date + 5, :'today'::date + 7, 'A synthetic private reason', 'approved', now(), 'PK-OC-HR'),
  ('LV-OC-2', 'PK-OC-PLAIN', 'oc_x', 'personal', :'today'::date + 15, :'today'::date + 16, 'A synthetic pending reason', 'pending', null, null);

-- ---- Blocked ----
set role authenticated;
select test.as_user(1);
select test.expect_error('select * from public.org_dates', 'permission denied');
select test.as_user(6);
select test.expect_error('select test.cal()', 'NOT_AN_ACTIVE_MEMBER');
select test.expect_error($q$select api.save_org_date(null, 'Synthetic day', 'holiday', app.ist_today())$q$, 'NOT_AN_ACTIVE_MEMBER');
select test.as_user(4);
select test.expect_error($q$select api.save_org_date(null, 'Synthetic day', 'holiday', app.ist_today())$q$, 'ORG_DATE_NOT_A_LEAD');
select test.expect_error($q$select api.remove_org_date('DAT-NONE')$q$, 'ORG_DATE_NOT_A_LEAD');
select test.as_user(3);
select test.expect_error($q$select api.save_org_date(null, 'Synthetic day', 'holiday', app.ist_today())$q$, 'ORG_DATE_NOT_A_LEAD');
select test.expect_error($q$select api.org_calendar(app.ist_today(), app.ist_today() + 63)$q$, 'CALENDAR_RANGE_INVALID');
select test.expect_error($q$select api.org_calendar(app.ist_today(), app.ist_today() - 1)$q$, 'CALENDAR_RANGE_INVALID');
select test.expect_error($q$select api.org_calendar(null, app.ist_today())$q$, 'CALENDAR_RANGE_INVALID');

-- ---- What a date needs ----
select test.as_user(2);
select test.expect_error($q$select api.save_org_date(null, 'No', 'holiday', app.ist_today())$q$, 'ORG_DATE_TITLE_INVALID');
select test.expect_error($q$select api.save_org_date(null, 'Synthetic day', 'party', app.ist_today())$q$, 'ORG_DATE_KIND_INVALID');
select test.expect_error($q$select api.save_org_date(null, 'Synthetic day', null, app.ist_today())$q$, 'ORG_DATE_KIND_INVALID');
select test.expect_error($q$select api.save_org_date(null, 'Synthetic day', 'holiday', null)$q$, 'ORG_DATE_DAYS_INVALID');
select test.expect_error($q$select api.save_org_date(null, 'Synthetic day', 'holiday', app.ist_today(), app.ist_today() - 1)$q$, 'ORG_DATE_DAYS_INVALID');
select test.expect_error($q$select api.save_org_date(null, 'Synthetic day', 'holiday', app.ist_today(), app.ist_today() + 61)$q$, 'ORG_DATE_DAYS_INVALID');
select test.expect_error($q$select api.save_org_date(null, 'Synthetic day', 'holiday', app.ist_today(), null, repeat('a', 301))$q$, 'ORG_DATE_NOTE_INVALID');
select test.expect_error($q$select api.save_org_date('DAT-NONE', 'Synthetic day', 'holiday', app.ist_today())$q$, 'ORG_DATE_NOT_FOUND');

-- ---- Adding, changing, removing ----
select api.save_org_date(null, 'Synthetic book week', 'campaign', app.ist_today() + 2, app.ist_today() + 8, 'Every department joins in.') ->> 'dateId' as week \gset
select test.ok((test.cal() ->> 'canManage')::boolean, 'the Council keeps the dates');
select test.as_user(4);
select test.ok(test.item(:'week') ->> 'title' = 'Synthetic book week' and test.item(:'week') ->> 'kind' = 'campaign', 'every member sees an organisation date');
select test.ok(not (test.cal() ->> 'canManage')::boolean, 'a member does not keep them');
select test.ok(jsonb_array_length(api.org_calendar(app.ist_today() + 8, app.ist_today() + 9) -> 'items') = 1, 'a long date shows on its last day too');
select test.as_user(1);
select api.save_org_date(:'week', 'Synthetic book fortnight', 'campaign', app.ist_today() + 2, app.ist_today() + 15);
select test.ok(test.item(:'week') ->> 'title' = 'Synthetic book fortnight', 'HR can change one');
select test.ok(test.audits(:'week') >= 2, 'adding and changing are in the audit log');
select api.save_org_date(null, 'Synthetic one day', 'other', app.ist_today() + 4) ->> 'dateId' as one \gset
select test.ok(test.item(:'one') ->> 'day' = test.item(:'one') ->> 'until', 'no end date means one day');
select api.remove_org_date(:'one');
select test.ok(test.item(:'one') is null, 'a removed date is gone from the calendar');
select test.expect_error(format('select api.remove_org_date(%L)', :'one'), 'ORG_DATE_NOT_FOUND');

-- ---- Each member sees only what they could already open ----
select test.as_user(4);
select test.ok((test.item('DRV-OC-1') ->> 'mine')::boolean and (test.item('DRV-OC-1') ->> 'placesLeft')::int = 9, 'a drive you are going to is yours, with places left');
select test.ok(test.item('DRV-OC-2') is null, 'a cancelled drive does not show');
select test.ok(test.item('MTG-OC-1') ->> 'url' = 'https://meet.google.com/abc-defg-hij', 'an invited member sees the meeting and its link');
select test.ok(test.item('LV-OC-1') ->> 'title' = 'You are on leave', 'your own leave shows');
select test.ok(test.item('LV-OC-2') is null, 'leave nobody has approved does not show');
select test.as_user(5);
select test.ok(not (test.item('DRV-OC-1') ->> 'mine')::boolean, 'everyone sees the drive');
select test.ok(test.item('MTG-OC-1') is null, 'a member who is not invited does not see the meeting');
select test.ok(test.item('LV-OC-1') is null, 'nor anyone else''s leave');
select test.as_user(1);
select test.ok(test.item('LV-OC-1') ->> 'title' = 'Synthetic PLAIN is away', 'HR sees who is away');
select test.ok(test.cal()::text not like '%synthetic private reason%' and test.cal()::text not like '%medical%', 'never the reason or the kind of leave');
reset role;
