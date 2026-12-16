-- =============================================================================
-- Migration 9300: KPIs for ordinary members. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mvc', 'Media'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('mvc', 'content_writing', 'Content Writing', 'active'), ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('93009300-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'kpi' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 9) n;
-- 1 Content Writing manager (head), 2 and 3 Content Writing members, 4 Content Writing director,
-- 5 HR, 6 Council, 7 an intern in Content Writing, 8 a member of HR (not Content Writing), 9 Managing Trustee.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('93009300-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'kpi' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-HD', 'appointed_role', 'content_writing'), (2, 'PK-M1', 'regular_member', 'content_writing'),
             (3, 'PK-M2', 'regular_member', 'content_writing'), (4, 'PK-DR', 'appointed_role', 'content_writing'),
             (5, 'PK-HRA', 'appointed_role', 'hr'), (6, 'PK-EC', 'appointed_role', null),
             (7, 'PK-IN', 'regular_member', 'content_writing'), (8, 'PK-OUT', 'regular_member', 'hr'),
             (9, 'PK-MT', 'appointed_role', null)) v(n, m, t, d);
insert into public.member_departments (member_id, department_id) values
  ('PK-HD', 'content_writing'), ('PK-M1', 'content_writing'), ('PK-M2', 'content_writing'), ('PK-DR', 'content_writing'),
  ('PK-HRA', 'hr'), ('PK-IN', 'content_writing'), ('PK-OUT', 'hr');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-M1', 'PK-M2', 'PK-IN', 'PK-OUT']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-HD', 'department_manager', 'content_writing'), ('PK-DR', 'department_director', 'content_writing'),
  ('PK-HRA', 'hr_admin', null), ('PK-EC', 'executive_council', null), ('PK-MT', 'managing_trustee', null);
insert into public.internships (member_id, university, started_on, planned_end_on, supervisor_member_id, opened_by_member_id)
values ('PK-IN', 'Synthetic University', current_date - 10, current_date + 60, 'PK-HD', 'PK-HRA');

create function pg_temp.as_member(n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"93009300-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}', false) $$;
create function pg_temp.tid(p_title text) returns text language sql security definer as $$
  select template_id from public.member_kpi_templates where title = p_title $$;
create function pg_temp.iid(p_member text, p_title text) returns text language sql security definer as $$
  select item_id from public.member_kpi_items where member_id = p_member and title = p_title order by period desc limit 1 $$;
create function pg_temp.this_month() returns date language sql as $$ select date_trunc('month', app.ist_today()::timestamp)::date $$;
grant execute on function pg_temp.tid(text), pg_temp.iid(text, text), pg_temp.this_month() to authenticated;

-- ================================================================== WHO ==
select test.ok(app.member_kpi_eligible('PK-M1') and not app.member_kpi_eligible('PK-HD'),
               'member kpis: an ordinary member holds a set; an appointed role does not');
select test.ok(not app.member_kpi_eligible('PK-IN'), 'member kpis: an intern on an open internship is left out');
select test.ok(app.member_kpi_hr('PK-HRA') and not app.member_kpi_hr('PK-EC'), 'member kpis: HR keeps the templates');

-- ============================================================ TEMPLATES ==
select pg_temp.as_member(1); set role authenticated;
select test.expect_error($$select api.save_member_kpi_template(null, 'content_writing', 'Finish tasks', 'Three or more a month', 'checked')$$,
                         'MEMBER_KPI_NOT_AUTHORISED');
reset role;

select pg_temp.as_member(5); set role authenticated;
select api.save_member_kpi_template(null, 'content_writing', 'Finish tasks', 'Three or more tasks approved', 'counted', 'tasks_finished', '>=', 3);
select api.save_member_kpi_template(null, 'content_writing', 'Join a drive', 'Attend one drive', 'counted', 'drives_attended', '>=', 1);
select api.save_member_kpi_template(null, 'content_writing', 'Style guide read', 'Read the new style guide', 'checked');
select api.save_member_kpi_template(null, 'content_writing', 'Nothing overdue', 'No task past its date', 'counted', 'tasks_overdue', '<=', 0);
select api.save_member_kpi_template(null, 'hr', 'HR only goal', 'A goal for HR members', 'checked');
select test.ok((select count(*) from public.member_kpi_templates where department_id = 'content_writing') = 4,
               'member kpis: HR adds a department''s templates');
select test.expect_error($$select api.save_member_kpi_template(null, 'content_writing', 'Bad metric', 'Not a real number', 'counted', 'made_up', '>=', 1)$$,
                         'MEMBER_KPI_SHAPE_INVALID');
select test.expect_error($$select api.save_member_kpi_template(null, 'content_writing', 'No target', 'Counted with no target', 'counted', 'tasks_finished')$$,
                         'MEMBER_KPI_SHAPE_INVALID');
select api.save_member_kpi_template(pg_temp.tid('Style guide read'), 'content_writing', 'Style guide read', 'Read the style guide twice', 'checked');
select test.ok((select target from public.member_kpi_templates where title = 'Style guide read') = 'Read the style guide twice',
               'member kpis: HR edits a template');
reset role;

-- ================================================================== SET ==
select pg_temp.as_member(2); set role authenticated;
select test.expect_error($$select api.set_member_kpis('PK-M2', 'content_writing', pg_temp.this_month(),
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Style guide read')])$$, 'MEMBER_KPI_NOT_AUTHORISED');
reset role;

select pg_temp.as_member(1); set role authenticated;
select test.expect_error($$select api.set_member_kpis('PK-M1', 'content_writing', pg_temp.this_month(),
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive')])$$, 'MEMBER_KPI_COUNT_INVALID');
select test.expect_error($$select api.set_member_kpis('PK-M1', 'content_writing', pg_temp.this_month(),
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('HR only goal')])$$, 'MEMBER_KPI_TEMPLATE_INVALID');
select test.expect_error($$select api.set_member_kpis('PK-IN', 'content_writing', pg_temp.this_month(),
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Style guide read')])$$, 'MEMBER_KPI_MEMBER_INVALID');
select test.expect_error($$select api.set_member_kpis('PK-OUT', 'content_writing', pg_temp.this_month(),
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Style guide read')])$$, 'MEMBER_KPI_MEMBER_INVALID');
select test.expect_error($$select api.set_member_kpis('PK-M1', 'content_writing', (pg_temp.this_month() - interval '1 month')::date,
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Style guide read')])$$, 'MEMBER_KPI_PERIOD_INVALID');
select api.set_member_kpis('PK-M1', 'content_writing', pg_temp.this_month(),
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Style guide read')]);
select api.set_member_kpis('PK-M2', 'content_writing', pg_temp.this_month(),
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Nothing overdue')]);
select test.ok((select count(*) from public.member_kpi_items where member_id = 'PK-M1') = 3, 'member kpis: the head sets a member''s KPIs');
-- Changing the set keeps the KPIs that stay and swaps the rest.
select api.set_member_kpis('PK-M1', 'content_writing', pg_temp.this_month(),
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Style guide read'), pg_temp.tid('Nothing overdue')]);
select test.ok((select count(*) from public.member_kpi_items where member_id = 'PK-M1') = 4, 'member kpis: the head changes the set');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-M1' and event_type = 'member_kpi.set'),
               'member kpis: the member is told their KPIs are set');
select test.ok(exists (select 1 from public.audit_log where event_type = 'member_kpi.set' and target_member_id = 'PK-M1'),
               'member kpis: setting is in the audit log');

-- ================================================================= READ ==
select pg_temp.as_member(2); set role authenticated;
select test.ok((select count(*) from public.member_kpi_items) = 4, 'member kpis: a member sees only their own KPIs');
select test.ok(jsonb_array_length(api.member_kpi_board(null) -> 'mine') = 4 and jsonb_array_length(api.member_kpi_board(null) -> 'departments') = 0,
               'member kpis: the board shows a member their own set and nobody else''s');
select test.ok(api.member_kpi_board(null) -> 'totals' = 'null'::jsonb, 'member kpis: a member sees no department totals');
reset role;
select pg_temp.as_member(1); set role authenticated;
select test.ok((select count(*) from public.member_kpi_items) = 7, 'member kpis: the head sees their members'' KPIs');
select test.ok(jsonb_array_length(api.member_kpi_board(null) -> 'departments' -> 0 -> 'members') = 2,
               'member kpis: the head''s board lists their ordinary members, not the intern');
reset role;
select pg_temp.as_member(4); set role authenticated;
select test.ok((select count(*) from public.member_kpi_items) = 7, 'member kpis: the department''s director sees them');
reset role;
select pg_temp.as_member(5); set role authenticated;
select test.ok((select count(*) from public.member_kpi_items) = 7, 'member kpis: HR sees them');
reset role;
select pg_temp.as_member(6); set role authenticated;
select test.ok((select count(*) from public.member_kpi_items) = 0, 'member kpis: the Council sees no named member''s KPIs');
select test.ok(jsonb_array_length(api.member_kpi_board(null) -> 'departments') = 0
               and (api.member_kpi_board(null) -> 'totals' -> 0 ->> 'members')::int = 2
               and (api.member_kpi_board(null) -> 'totals' -> 0 ->> 'unmarked')::int = 7,
               'member kpis: the Council sees department totals only');
reset role;
select pg_temp.as_member(9); set role authenticated;
select test.ok((select count(*) from public.member_kpi_items) = 0 and jsonb_array_length(api.member_kpi_board(null) -> 'totals') = 1,
               'member kpis: the Trustee sees totals, not names');
reset role;
select pg_temp.as_member(8); set role authenticated;
select test.ok((select count(*) from public.member_kpi_items) = 0, 'member kpis: a member of another department sees none');
reset role;

-- ================================================================= NOTE ==
select pg_temp.as_member(2); set role authenticated;
select api.note_member_kpi(pg_temp.iid('PK-M1', 'Join a drive'), 'The only drive this month was cancelled.');
select test.ok((select member_note from public.member_kpi_items where item_id = pg_temp.iid('PK-M1', 'Join a drive')) is not null,
               'member kpis: the member adds a line of context');
select test.expect_error($$select api.note_member_kpi(pg_temp.iid('PK-M1', 'Finish tasks'), repeat('x', 201))$$, 'MEMBER_KPI_NOTE_INVALID');
reset role;
select pg_temp.as_member(3); set role authenticated;
select test.expect_error($$select api.note_member_kpi(pg_temp.iid('PK-M1', 'Finish tasks'), 'Not mine to write.')$$, 'MEMBER_KPI_NOT_FOUND');
reset role;
select pg_temp.as_member(1); set role authenticated;
select test.expect_error($$select api.note_member_kpi(pg_temp.iid('PK-M1', 'Finish tasks'), 'The head cannot write it.')$$, 'MEMBER_KPI_NOT_FOUND');
reset role;

-- ================================================================= MARK ==
-- A set for next month cannot be marked yet.
select pg_temp.as_member(1); set role authenticated;
select api.set_member_kpis('PK-M2', 'content_writing', (pg_temp.this_month() + interval '1 month')::date,
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Style guide read')]);
select test.expect_error($$select api.mark_member_kpi(pg_temp.iid('PK-M2', 'Style guide read'), 'met')$$, 'MEMBER_KPI_TOO_EARLY');
reset role;
-- Move this month's set into last month, where marking is open.
update public.member_kpi_items set period = (pg_temp.this_month() - interval '1 month')::date where period = pg_temp.this_month();

select pg_temp.as_member(5); set role authenticated;
select test.expect_error($$select api.mark_member_kpi(pg_temp.iid('PK-M1', 'Finish tasks'), 'met')$$, 'MEMBER_KPI_NOT_FOUND');
reset role;
select pg_temp.as_member(2); set role authenticated;
select test.expect_error($$select api.mark_member_kpi(pg_temp.iid('PK-M1', 'Finish tasks'), 'met')$$, 'MEMBER_KPI_NOT_FOUND');
reset role;
select pg_temp.as_member(1); set role authenticated;
select test.expect_error($$select api.mark_member_kpi(pg_temp.iid('PK-M1', 'Finish tasks'), 'great')$$, 'MEMBER_KPI_MARK_INVALID');
select api.mark_member_kpi(pg_temp.iid('PK-M1', 'Finish tasks'), 'missed');
select api.mark_member_kpi(pg_temp.iid('PK-M1', 'Style guide read'), 'met');
select test.ok((select mark from public.member_kpi_items where item_id = pg_temp.iid('PK-M1', 'Finish tasks')) = 'missed'
               and (select measured_value from public.member_kpi_items where item_id = pg_temp.iid('PK-M1', 'Finish tasks')) = 0,
               'member kpis: the head marks a counted KPI and its number is kept');
select test.expect_error($$select api.set_member_kpis('PK-M1', 'content_writing', (pg_temp.this_month() - interval '1 month')::date,
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Style guide read')])$$, 'MEMBER_KPI_PERIOD_INVALID');
reset role;
select pg_temp.as_member(2); set role authenticated;
select test.expect_error($$select api.note_member_kpi(pg_temp.iid('PK-M1', 'Finish tasks'), 'Too late now.')$$, 'MEMBER_KPI_ALREADY_MARKED');
reset role;
select test.ok((select count(*) from public.audit_log where event_type = 'member_kpi.marked') = 2, 'member kpis: every mark is in the audit log');
select test.expect_error($$insert into public.member_kpi_items (period, member_id, department_id, template_id, title, target, kind, set_by_member_id)
  values (pg_temp.this_month(), 'PK-M1', 'content_writing', pg_temp.tid('Style guide read'), 'x', 'y', 'checked', 'PK-M1')$$,
  'member_kpi_items_not_self_set');

-- ============================================================ RETENTION ==
insert into public.member_kpi_items (period, member_id, department_id, template_id, title, target, kind, set_by_member_id,
                                     mark, marked_by_member_id, marked_at)
select (pg_temp.this_month() - interval '14 months')::date, 'PK-M2', 'content_writing', pg_temp.tid(t), t, 'An old target', 'checked',
       'PK-HD', m, 'PK-HD', now() - interval '13 months'
from (values ('Style guide read', 'met'), ('Finish tasks', 'missed')) v(t, m);
select pg_temp.as_member(1); set role authenticated;
select api.set_member_kpis('PK-M2', 'content_writing', pg_temp.this_month(),
  array[pg_temp.tid('Finish tasks'), pg_temp.tid('Join a drive'), pg_temp.tid('Style guide read')]);
reset role;
select test.ok(not exists (select 1 from public.member_kpi_items where period < pg_temp.this_month() - interval '12 months'),
               'member kpis: lines older than twelve months are removed');
select test.ok((select met = 1 and missed = 1 from public.member_kpi_totals where member_id = 'PK-M2'),
               'member kpis: their month''s totals stay');

-- =============================================================== ACCESS ==
select pg_temp.as_member(2); set role authenticated;
select test.ok(api.member_kpi_access(), 'member kpis: an ordinary member has the page');
reset role;
select pg_temp.as_member(7); set role authenticated;
select test.ok(not api.member_kpi_access(), 'member kpis: an intern does not');
reset role;
select pg_temp.as_member(5); set role authenticated;
select api.retire_member_kpi_template(pg_temp.tid('Nothing overdue'));
select test.ok((select status from public.member_kpi_templates where title = 'Nothing overdue') = 'retired', 'member kpis: HR retires a template');
reset role;
