-- =============================================================================
-- Migration 4300: Feature F, monthly reports and KPIs. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
--
-- The set lock and the review window follow today's date in India, so the checks use the
-- previous month (locked, review open), next month (open, review not yet open) and the date
-- helpers directly; nothing here depends on which day the tests run.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'cd', 'Curriculum Development', 'active'), ('programmes', 'gd', 'Graphic Design', 'active'),
  ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('a1a1a1a1-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'hr@example.org'), (2, 'hrm@example.org'), (3, 'cm@example.org'), (4, 'cdd@example.org'),
             (5, 'ec1@example.org'), (6, 'ec2@example.org'), (7, 'm1@example.org'), (8, 'gdm@example.org'),
             (9, 'io@example.org'), (10, 'iod@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-HR',  'a1a1a1a1-0000-0000-0000-000000000001', 'Synthetic HR Member',  'hr@example.org',  'appointed_role', 'active', null, 'hr'),
  ('PK-HRM', 'a1a1a1a1-0000-0000-0000-000000000002', 'Synthetic HR Manager', 'hrm@example.org', 'appointed_role', 'active', null, 'hr'),
  ('PK-CM',  'a1a1a1a1-0000-0000-0000-000000000003', 'Synthetic CD Manager', 'cm@example.org',  'appointed_role', 'active', null, 'cd'),
  ('PK-CDD', 'a1a1a1a1-0000-0000-0000-000000000004', 'Synthetic CD Director','cdd@example.org', 'appointed_role', 'active', null, 'cd'),
  ('PK-EC1', 'a1a1a1a1-0000-0000-0000-000000000005', 'Synthetic Council 1',  'ec1@example.org', 'appointed_role', 'active', null, null),
  ('PK-EC2', 'a1a1a1a1-0000-0000-0000-000000000006', 'Synthetic Council 2',  'ec2@example.org', 'appointed_role', 'active', null, null),
  ('PK-M1',  'a1a1a1a1-0000-0000-0000-000000000007', 'Synthetic Member 1',   'm1@example.org',  'regular_member', 'active', 'tier_2', 'cd'),
  ('PK-GDM', 'a1a1a1a1-0000-0000-0000-000000000008', 'Synthetic GD Manager', 'gdm@example.org', 'appointed_role', 'active', null, 'gd'),
  ('PK-IO',  'a1a1a1a1-0000-0000-0000-000000000009', 'Synthetic IO Member',  'io@example.org',  'appointed_role', 'active', null, null),
  ('PK-IOD', 'a1a1a1a1-0000-0000-0000-000000000010', 'Synthetic IO Director','iod@example.org', 'appointed_role', 'active', null, null);
insert into public.member_departments (member_id, department_id) values
  ('PK-HR', 'hr'), ('PK-HRM', 'hr'), ('PK-CM', 'cd'), ('PK-CDD', 'cd'), ('PK-M1', 'cd'), ('PK-GDM', 'gd');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-HR', 'PK-HRM', 'PK-CM', 'PK-CDD', 'PK-EC1', 'PK-EC2', 'PK-M1', 'PK-GDM', 'PK-IO', 'PK-IOD']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-HR', 'hr_admin', null), ('PK-HRM', 'department_manager', 'hr'), ('PK-CM', 'department_manager', 'cd'),
  ('PK-CDD', 'department_director', 'cd'), ('PK-EC1', 'executive_council', null), ('PK-EC2', 'executive_council', null),
  ('PK-EC2', 'hr_admin', null), ('PK-GDM', 'department_manager', 'gd'), ('PK-IO', 'integrated_operations', null),
  ('PK-IOD', 'integrated_operations_director', null);

select app.kpi_current_period() as cur, (app.kpi_current_period() - interval '1 month')::date as prev,
       (app.kpi_current_period() + interval '1 month')::date as nxt \gset

-- ================================================================== DATES ==
select test.ok(app.kpi_deadline('2027-01-01', 3) = '2027-01-04', 'a deadline on a Sunday moves to Monday');
select test.ok(app.kpi_deadline('2026-12-01', 5) = '2026-12-07', 'a deadline on a Saturday moves to Monday');
select test.ok(app.kpi_deadline('2027-02-01', 3) = '2027-02-03', 'a weekday deadline stays put');
select test.ok(app.kpi_set_locked(:'prev') and not app.kpi_set_locked(:'nxt'), 'last month is locked, next month is open');
select test.ok(app.kpi_review_open(:'prev') and not app.kpi_review_open(:'nxt'), 'the review is open for last month, not next month');

-- ============================================================ DEFINITIONS ==
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.expect_error($q$select api.propose_kpi('department_manager', null, 'Reviews on time', 'At least 90% in 48 h', 'counted', 'reviews_48h_pct', '>=', 90)$q$,
                         'KPI_PROPOSE_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.propose_kpi('department_manager', null, 'Reviews on time', 'At least 90% in 48 h', 'counted', 'reviews_48h_pct', '>=', null)$q$,
                         'KPI_DEFINITION_INVALID');
select test.expect_error($q$select api.propose_kpi('department_manager', null, 'Reviews on time', 'At least 90% in 48 h', 'counted', 'made_up_metric', '>=', 90)$q$,
                         'KPI_DEFINITION_INVALID');
select test.expect_error($q$select api.propose_kpi('regular_member', null, 'Reviews on time', 'At least 90% in 48 h', 'counted', 'reviews_48h_pct', '>=', 90)$q$,
                         'KPI_HOLDER_ROLE_INVALID');
select api.propose_kpi('department_manager', null, 'Reviews on time', 'At least 90% of submissions reviewed within 48 h',
                       'counted', 'reviews_48h_pct', '>=', 90) ->> 'kpiId' as k_counted \gset
select api.propose_kpi('department_manager', null, 'Monthly report on time', 'Report sent by the 3rd', 'checked') ->> 'kpiId' as k_checked \gset
select api.propose_kpi('department_manager', null, 'Active members', 'Shown for trends', 'tracked', 'members_active') ->> 'kpiId' as k_tracked \gset
select test.expect_error(format($q$select api.decide_kpi(%L, true)$q$, :'k_counted'), 'KPI_APPROVE_NOT_AUTHORISED');
reset role;
select test.ok((select count(*) from public.kpi_definitions where status = 'proposed') = 3, 'HR proposed three standing KPIs');
select test.ok((select count(*) from public.notifications where event_type = 'kpi.proposed') = 6, 'both Council members hear of each proposal');

-- A Council member who is also HR cannot approve their own proposal.
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000006"}', false);
set role authenticated;
select api.propose_kpi('department_manager', null, 'Own proposal', 'Something to approve', 'checked') ->> 'kpiId' as k_own \gset
select test.expect_error(format($q$select api.decide_kpi(%L, true)$q$, :'k_own'), 'KPI_SELF_APPROVAL');
reset role;

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((api.decide_kpi(:'k_counted', true) ->> 'status') = 'active', 'the Council approves a standing KPI');
select test.ok((api.decide_kpi(:'k_checked', true) ->> 'ok')::boolean and (api.decide_kpi(:'k_tracked', true) ->> 'ok')::boolean,
               'the other two are approved');
select test.expect_error(format($q$select api.decide_kpi(%L, false, null)$q$, :'k_own'), 'KPI_REJECT_REASON_REQUIRED');
select test.ok((api.decide_kpi(:'k_own', false, 'Duplicates the report KPI.') ->> 'status') = 'rejected', 'a rejection needs a reason');
select test.expect_error(format($q$select api.decide_kpi(%L, true)$q$, :'k_counted'), 'KPI_NOT_PROPOSED');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'kpi.approved' and target_id = :'k_counted'), 'approval is audited');

-- ================================================================ OPEN SET ==
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.open_my_kpis(:'nxt') ->> 'opened')::int = 3, 'a manager opens next month with the three standing KPIs');
select test.ok((api.open_my_kpis(:'nxt') ->> 'opened')::int = 0, 'opening again adds nothing');
select test.expect_error(format($q$select api.open_my_kpis(%L)$q$, (:'nxt'::date + interval '2 months')::date), 'KPI_PERIOD_INVALID');
select test.expect_error(format($q$select api.open_my_kpis(%L)$q$, :'prev'), 'KPI_PERIOD_INVALID');
select test.ok((select count(*) from public.kpi_items) = 3, 'the manager reads their own set');
select item_id as i_counted from public.kpi_items where kpi_id = :'k_counted' \gset
select item_id as i_checked from public.kpi_items where kpi_id = :'k_checked' \gset
select item_id as i_tracked from public.kpi_items where kpi_id = :'k_tracked' \gset
select test.expect_error($q$insert into public.kpi_items (period, member_id, role_code, title, target, kind, added_by_member_id)
                           values (date_trunc('month', now())::date, 'PK-CM', 'department_manager', 'Self added', 'Not allowed', 'checked', 'PK-CM')$q$,
                         'permission denied');
reset role;

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((api.open_my_kpis(:'nxt') ->> 'opened')::int = 0, 'an ordinary member has no KPI set');
select test.ok((select count(*) from public.kpi_items) = 0, 'an ordinary member reads no KPIs');
select test.expect_error(format($q$select api.department_numbers('cd', %L)$q$, :'prev'), 'REPORT_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000008"}', false);
set role authenticated;
select test.ok((select count(*) from public.kpi_items) = 0, 'another department''s manager reads none of them');
reset role;
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) from public.kpi_items) = 0, 'the HR Manager does not review other departments'' managers');
reset role;

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) from public.kpi_items) = 3, 'the department director reads their manager''s set');
select test.ok((select count(*) = 3 and bool_and(display_name = 'Synthetic CD Manager' and not is_mine and not can_mark and not locked)
                from api.kpi_board(:'nxt')), 'the board view names the holder; next month cannot be marked yet');
select test.ok(exists (select 1 from api.kpi_reviewees() where member_id = 'PK-CM' and role_code = 'department_manager'),
               'the director sees who they review');
reset role;
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((select count(*) from public.kpi_items) = 3, 'the Council reads every set');
reset role;

-- Who reviews whom (decision 2)
select test.ok(app.kpi_can_review('PK-HRM', 'PK-HR', 'hr_admin', null), 'the HR Manager reviews an HR Member (by their own department)');
select test.ok(app.kpi_can_review('PK-IOD', 'PK-IO', 'integrated_operations', null), 'the IO Director reviews an IO member');
select test.ok(not app.kpi_can_review('PK-HRM', 'PK-IO', 'integrated_operations', null), 'the HR Manager does not review IO');
select test.ok(not app.kpi_can_review('PK-CDD', 'PK-HR', 'hr_admin', null), 'another department''s director does not');
select test.ok(app.kpi_can_review('PK-CDD', 'PK-CM', 'department_manager', 'cd'), 'a director reviews their manager');
select test.ok(not app.kpi_can_review('PK-HRM', 'PK-CM', 'department_manager', 'cd'), 'a manager elsewhere does not');
select test.ok(not app.kpi_can_review('PK-CM', 'PK-CDD', 'department_director', 'cd'), 'a manager does not review their director');
select test.ok(app.kpi_can_review('PK-EC1', 'PK-CDD', 'department_director', 'cd'), 'the Council reviews directors (CEO stand-in)');
select test.ok(app.kpi_can_review('PK-EC1', 'PK-EC2', 'executive_council', null), 'a Council member reviews another');
select test.ok(not app.kpi_can_review('PK-EC1', 'PK-EC1', 'executive_council', null), 'nobody reviews themselves');

-- ========================================================= ONE-MONTH KPIs ==
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000004"}', false);
set role authenticated;
select api.add_month_kpi('PK-CM', 'department_manager', 'cd', :'nxt', 'Run the curriculum review', 'Review held and notes shared',
                         'checked') ->> 'itemId' as i_month \gset
select test.ok(:'i_month' like 'KPI-%', 'the director adds a one-month KPI');
select test.expect_error(format($q$select api.add_month_kpi('PK-CM', 'department_manager', 'cd', %L, 'Bad kind', 'Not valid', 'counted')$q$, :'nxt'),
                         'KPI_DEFINITION_INVALID');
select test.expect_error(format($q$select api.add_month_kpi('PK-CM', 'department_manager', 'gd', %L, 'Wrong department', 'Not held', 'checked')$q$, :'nxt'),
                         'KPI_HOLDER_ROLE_MISSING');
select test.expect_error(format($q$select api.add_month_kpi('PK-CM', 'department_manager', 'cd', %L, 'Too late', 'Locked month', 'checked')$q$, :'prev'),
                         'KPI_PERIOD_INVALID');
select test.expect_error(format($q$select api.remove_month_kpi(%L, 'Standing KPIs stay.')$q$, :'i_counted'), 'KPI_STANDING_NOT_REMOVABLE');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CM' and event_type = 'kpi.month_added'),
               'the holder hears of the new KPI');

-- The current month: open until its 5th, locked after.
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$ begin
  if app.kpi_set_locked(app.kpi_current_period()) then
    perform test.expect_error(format($q$select api.add_month_kpi('PK-CM', 'department_manager', 'cd', %L, 'After the 5th', 'Locked', 'checked')$q$,
                                     app.kpi_current_period()), 'KPI_SET_LOCKED');
  else
    perform test.ok((api.add_month_kpi('PK-CM', 'department_manager', 'cd', app.kpi_current_period(), 'Before the 5th', 'Still open',
                                       'checked') ->> 'ok')::boolean, 'a one-month KPI can be added before the 5th');
  end if;
end $$;
reset role;

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000008"}', false);
set role authenticated;
select test.expect_error(format($q$select api.add_month_kpi('PK-CM', 'department_manager', 'cd', %L, 'Not my manager', 'Blocked', 'checked')$q$, :'nxt'),
                         'KPI_REVIEW_NOT_AUTHORISED');
select test.expect_error(format($q$select api.remove_month_kpi(%L, 'Not mine to remove.')$q$, :'i_month'), 'KPI_ITEM_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.add_month_kpi('PK-CM', 'department_manager', 'cd', %L, 'My own', 'Blocked', 'checked')$q$, :'nxt'),
                         'KPI_SELF_MARK');
select test.expect_error(format($q$select api.remove_month_kpi(%L, 'Removing my own KPI.')$q$, :'i_month'), 'KPI_ITEM_NOT_FOUND');

-- ================================================================ HOLDER ==
select test.ok((api.update_my_kpi(:'i_checked', true, 'https://example.org/report', 'Sent on the 2nd.') ->> 'ok')::boolean,
               'the holder ticks a checked KPI with a link');
select test.ok((select holder_done_at is not null and holder_note = 'Sent on the 2nd.' from public.kpi_items where item_id = :'i_checked'),
               'the tick and the line are saved');
select test.expect_error(format($q$select api.update_my_kpi(%L, true)$q$, :'i_counted'), 'KPI_NOT_CHECKED_KIND');
select test.expect_error(format($q$select api.update_my_kpi(%L, true, 'http://example.org')$q$, :'i_checked'), 'KPI_LINK_INVALID');
select test.ok((api.update_my_kpi(:'i_counted', false, null, 'Two reviews slipped.') ->> 'ok')::boolean, 'any KPI takes a one-line note');
select test.expect_error(format($q$select api.mark_kpi(%L, 'met', 'Looks fine to me.')$q$, :'i_checked'), 'KPI_SELF_MARK');
reset role;
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format($q$select api.update_my_kpi(%L, true)$q$, :'i_checked'), 'KPI_ITEM_NOT_FOUND');
select test.expect_error(format($q$select api.mark_kpi(%L, 'met', 'Too early to say.')$q$, :'i_checked'), 'KPI_REVIEW_NOT_OPEN');
select test.ok((api.remove_month_kpi(:'i_month', 'Review moved to the month after.') ->> 'ok')::boolean,
               'the director removes the one-month KPI before the set locks');
reset role;

-- ============================================================= MONTH-END ==
-- Last month's set and one submission in Curriculum Development, reviewed within 48 hours.
insert into public.work_assignments (assignment_id, member_id, department_id, title, description, assigned_by_member_id,
                                     workflow_template_id, stage_id, status, assigned_at)
select 'WA-KPITEST', 'PK-M1', 'cd', 'Lesson plan', 'A synthetic lesson plan.', 'PK-CM', 'general',
       (select stage_id from public.workflow_stages where template_id = 'general' order by sort_order limit 1), 'approved',
       (:'prev'::date + 2)::timestamp at time zone 'Asia/Kolkata';
insert into public.work_submissions (assignment_id, member_id, department_id, revision_number, note, submitted_at, review_status,
                                     reviewed_by_member_id, reviewed_at)
values ('WA-KPITEST', 'PK-M1', 'cd', 1, 'Synthetic draft.', (:'prev'::date + 3)::timestamp at time zone 'Asia/Kolkata', 'approved', 'PK-CM',
        (:'prev'::date + 4)::timestamp at time zone 'Asia/Kolkata');
insert into public.kpi_items (period, member_id, role_code, department_id, kpi_id, title, target, kind, metric_code, comparator, threshold)
select :'prev', 'PK-CM', 'department_manager', 'cd', kpi_id, title, target, kind, metric_code, comparator, threshold
  from public.kpi_definitions where status = 'active';
select item_id as p_counted from public.kpi_items where period = :'prev' and kind = 'counted' \gset
select item_id as p_checked from public.kpi_items where period = :'prev' and kind = 'checked' \gset
select item_id as p_tracked from public.kpi_items where period = :'prev' and kind = 'tracked' \gset
select test.ok(app.kpi_metric('reviews_48h_pct', 'cd', :'prev') = 100, 'reviews within 48 h are counted from the submissions');
select test.ok(app.kpi_metric('tasks_assigned', 'cd', :'prev') = 1 and app.kpi_metric('tasks_approved', 'cd', :'prev') = 1,
               'tasks assigned and approved are counted');
select test.ok(app.kpi_metric('reviews_48h_pct', 'gd', :'prev') is null, 'a percentage with nothing to measure is empty');
select test.ok(app.kpi_metric('members_active', 'cd', :'prev') = 3, 'active members in the department are counted');
select test.ok((select count(*) from jsonb_object_keys(app.kpi_department_numbers('cd', :'prev'))) = cardinality(app.kpi_metric_codes()),
               'a department''s numbers cover every metric');
select test.expect_error($q$select app.kpi_metric('made_up', 'cd', current_date)$q$, 'KPI_METRIC_UNKNOWN');

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000008"}', false);
set role authenticated;
select test.expect_error(format($q$select api.mark_kpi(%L, 'met', 'Not my department.')$q$, :'p_counted'), 'KPI_ITEM_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select bool_and(can_mark = (kind <> 'tracked')) from api.kpi_board(:'prev')), 'last month can be marked, except tracked KPIs');
select test.ok((select live_value = 100 and suggested = 'met' from api.kpi_board(:'prev') where item_id = :'p_counted'),
               'the portal suggests Met from the number');
select test.expect_error(format($q$select api.mark_kpi(%L, 'met', 'Trend only.')$q$, :'p_tracked'), 'KPI_NOT_SCORED');
select test.expect_error(format($q$select api.mark_kpi(%L, 'met', '')$q$, :'p_counted'), 'KPI_REASON_REQUIRED');
select test.expect_error(format($q$select api.mark_kpi(%L, 'maybe', 'Not a mark.')$q$, :'p_counted'), 'KPI_MARK_INVALID');
select test.ok((api.mark_kpi(:'p_counted', 'met', 'Every submission reviewed in time.') ->> 'suggested') = 'met',
               'the director confirms the suggestion');
select test.expect_error(format($q$select api.mark_kpi(%L, 'missed', 'Changed my mind.')$q$, :'p_counted'), 'KPI_ALREADY_MARKED');
select test.expect_error(format($q$select api.mark_kpi(%L, 'missed', 'Not sent.')$q$, :'p_checked'), 'KPI_FIX_REQUIRED');
select test.expect_error(format($q$select api.mark_kpi(%L, 'missed', 'Not sent.', 'Send it by the 3rd.', 'PK-CDD', app.ist_today() + 1)$q$, :'p_checked'),
                         'KPI_FIX_OWNER_INVALID');
select test.expect_error(format($q$select api.mark_kpi(%L, 'missed', 'Not sent.', 'Send it by the 3rd.', 'PK-CM', app.ist_today() - 40)$q$, :'p_checked'),
                         'KPI_FIX_DATE_INVALID');
select test.expect_error(format($q$select api.mark_kpi(%L, 'missed', 'Not sent.', 'Send it by the 3rd.', 'PK-CM', null)$q$, :'p_checked'),
                         'KPI_FIX_DATE_INVALID');
select api.mark_kpi(:'p_checked', 'missed', 'The report was not sent.', 'Send the report by the 3rd.', 'PK-CM', app.ist_today() + 1) as miss \gset
select test.ok((:'miss'::jsonb ->> 'suggested') = 'missed' and (:'miss'::jsonb ->> 'fixAssignmentId') like 'WA-%',
               'a miss records the fix and becomes a task');
reset role;
select test.ok((select member_id = 'PK-CM' and assigned_by_member_id = 'PK-CDD' and department_id = 'cd' and due_date = app.ist_today() + 1
                       and title like 'KPI fix: %' and status = 'assigned'
                from public.work_assignments where assignment_id = (:'miss'::jsonb ->> 'fixAssignmentId')),
               'the fix task goes to the owner in the department with the date');
select test.ok((select measured_value = 100 and mark = 'met' and marked_by_member_id = 'PK-CDD' from public.kpi_items where item_id = :'p_counted'),
               'the number is frozen with the mark');
select test.ok((select count(*) from public.audit_log where event_type = 'kpi.marked') = 2, 'every mark is audited');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CM' and event_type = 'kpi.marked'),
               'the holder hears of the mark');

-- An override against the suggestion is allowed with a reason, and recorded as one.
update public.kpi_items set mark = null, mark_reason = null, marked_by_member_id = null, marked_at = null,
                            measured_value = null, suggested = null where item_id = :'p_counted';
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000005"}', false);
set role authenticated;
select api.mark_kpi(:'p_counted', 'missed', 'Only one submission: too few to judge.', 'Review the queue weekly.', 'PK-CM', app.ist_today() + 2) \gset
reset role;
select test.ok((select (details ->> 'override')::boolean from public.audit_log where event_type = 'kpi.marked' and target_id = :'p_counted'
                order by created_at desc limit 1), 'the Council may override the suggestion, and the override is recorded');

-- ================================================================ REPORTS ==
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.expect_error(format($q$select api.send_monthly_report('cd', %L, 'No open issues.', 'Finish the term plan.')$q$, :'prev'),
                         'REPORT_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.send_monthly_report('cd', %L, 'No open issues.', 'Finish the term plan.')$q$, :'nxt'),
                         'REPORT_PERIOD_NOT_OPEN');
select test.expect_error(format($q$select api.send_monthly_report('cd', %L, '', 'Finish the term plan.')$q$, :'prev'),
                         'REPORT_ISSUES_LINE_REQUIRED');
select api.send_monthly_report('cd', :'prev', 'No open issues.', 'Finish the term plan.') as rep \gset
select test.ok((:'rep'::jsonb ->> 'dueOn')::date = app.kpi_deadline(:'cur', 3), 'the report is due on the 3rd of the next month');
select test.expect_error(format($q$select api.send_monthly_report('cd', %L, 'Again.', 'Again.')$q$, :'prev'), 'REPORT_ALREADY_SENT');
select test.ok((select jsonb_array_length(kpis) = 3 and (numbers ->> 'reviews_48h_pct')::numeric = 100 and author_role = 'department_manager'
                from public.monthly_reports), 'the report freezes the numbers and the author''s KPI lines');
select test.expect_error(format($q$select api.review_monthly_report(%L, 'Looks good.')$q$, :'rep'::jsonb ->> 'reportId'), 'REPORT_SELF_REVIEW');
select test.expect_error($q$update public.monthly_reports set focus = 'Changed afterwards.'$q$, 'permission denied');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CDD' and event_type = 'report.sent'),
               'the director hears the report is ready');

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((select count(*) from public.monthly_reports) = 0 and (select count(*) from api.monthly_reports_list()) = 0,
               'an ordinary member reads no reports');
reset role;
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000008"}', false);
set role authenticated;
select test.ok((select count(*) from public.monthly_reports) = 0, 'another department''s manager reads no report');
reset role;

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select count(*) = 1 and bool_and(not can_review) from api.monthly_reports_list(:'prev')), 'HR reads every department report');
select test.expect_error(format($q$select api.review_monthly_report(%L, 'HR comment.')$q$, :'rep'::jsonb ->> 'reportId'),
                         'REPORT_REVIEW_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) = 1 and bool_and(can_review and author_name = 'Synthetic CD Manager') from api.monthly_reports_list()),
               'the director sees the report to review');
select test.expect_error(format($q$select api.review_monthly_report(%L, '')$q$, :'rep'::jsonb ->> 'reportId'), 'REPORT_REVIEW_NOTE_REQUIRED');
select test.ok((api.review_monthly_report(:'rep'::jsonb ->> 'reportId', 'Good month; keep the review pace.') ->> 'ok')::boolean,
               'the director reviews the report');
select test.expect_error(format($q$select api.review_monthly_report(%L, 'Twice.')$q$, :'rep'::jsonb ->> 'reportId'), 'REPORT_ALREADY_REVIEWED');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CM' and event_type = 'report.reviewed'),
               'the author hears of the review');

select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((select count(*) = 1 and bool_and(reviewer_name = 'Synthetic CD Director') from api.monthly_reports_list()),
               'the Council reads every report');
reset role;

-- ================================================================ RETIRE ==
select set_config('request.jwt.claims', '{"sub":"a1a1a1a1-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error(format($q$select api.retire_kpi(%L, '')$q$, :'k_tracked'), 'KPI_RETIRE_REASON_REQUIRED');
select test.ok((api.retire_kpi(:'k_tracked', 'No longer useful.') ->> 'ok')::boolean, 'the Council retires a standing KPI');
reset role;
select test.ok((select count(*) from public.kpi_items where kpi_id = :'k_tracked') = 2, 'retiring keeps the months already opened');
