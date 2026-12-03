-- =============================================================================
-- Migration 2700: practice area for the management trial.
--
-- Management members learn the portal on the LIVE site with pretend work, kept apart from real
-- work in two practice departments ("Practice: Writing desk", "Practice: Design desk").
--   * Nothing happens until the owner runs, in the Supabase SQL Editor:
--       select app.load_practice_data();
--     It creates the two departments, four SYNTHETIC practice people (inactive, so they never
--     sign in, count as members or get email), and pretend tasks, requests, issues, a workflow
--     proposal and a drive. Every current leader (department heads, HR, Integrated Operations,
--     Campaigns Leadership, the Executive Council and Managing Trustees) joins both practice
--     departments as their manager, so they can review, accept, escalate and approve there.
--   * After the trial:  select app.remove_practice_data();
--     It deletes everything in the practice departments (including what leaders made there),
--     the practice roles and the practice people. Audit entries stay: the audit log is append-only.
--   * Neither function can be called from the website.
-- =============================================================================

create or replace function app.practice_departments()
returns text[] language sql immutable set search_path = '' as $$
  select array['practice_writing', 'practice_design']
$$;

create or replace function app.practice_people()
returns text[] language sql immutable set search_path = '' as $$
  select array['PK-PRACTICE-LEAD', 'PK-PRACTICE-A', 'PK-PRACTICE-B', 'PK-PRACTICE-C']
$$;

create or replace function app.load_practice_data()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_leaders text[]; v_l text; v_task1 text; v_task2 text; v_task3 text; v_req text; v_iss text; v_wfp text; v_drive text;
  v_sat timestamptz;
begin
  if exists (select 1 from public.departments where department_id = any (app.practice_departments())) then
    raise exception using errcode = 'P0001', message = 'PRACTICE_ALREADY_LOADED';
  end if;

  insert into public.divisions (division_id, name, sort_order) values ('practice', 'Practice area', 999)
  on conflict (division_id) do nothing;
  insert into public.departments (department_id, division_id, name, description, sort_order) values
    ('practice_writing', 'practice', 'Practice: Writing desk', 'Pretend department for learning the portal. Try anything here; it is removed after the trial.', 998),
    ('practice_design',  'practice', 'Practice: Design desk',  'Pretend department for learning the portal. Try anything here; it is removed after the trial.', 999);

  -- Synthetic practice people: inactive, so they never sign in, never get email and are not counted.
  insert into public.members (member_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
    ('PK-PRACTICE-LEAD', 'Practice Lead',        'practice.lead@example.org', 'regular_member', 'inactive', 'tier_1', 'practice_design'),
    ('PK-PRACTICE-A',    'Practice Volunteer A', 'practice.a@example.org',    'regular_member', 'inactive', 'tier_1', 'practice_writing'),
    ('PK-PRACTICE-B',    'Practice Volunteer B', 'practice.b@example.org',    'regular_member', 'inactive', 'tier_1', 'practice_writing'),
    ('PK-PRACTICE-C',    'Practice Volunteer C', 'practice.c@example.org',    'regular_member', 'inactive', 'tier_1', 'practice_design');
  insert into public.member_departments (member_id, department_id) values
    ('PK-PRACTICE-LEAD', 'practice_design'), ('PK-PRACTICE-LEAD', 'practice_writing'),
    ('PK-PRACTICE-A', 'practice_writing'), ('PK-PRACTICE-B', 'practice_writing'), ('PK-PRACTICE-C', 'practice_design');

  -- Every current leader manages both practice departments.
  select coalesce(array_agg(distinct ra.member_id), '{}') into v_leaders
  from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null and ra.role_code in ('department_director', 'department_manager', 'acting_manager', 'hr_admin',
          'integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'executive_council', 'managing_trustee');
  foreach v_l in array v_leaders loop
    insert into public.member_departments (member_id, department_id)
    select v_l, d from unnest(app.practice_departments()) d on conflict do nothing;
    insert into public.role_assignments (member_id, role_code, department_id, source_request_id)
    select v_l, 'department_manager', d, 'PRACTICE' from unnest(app.practice_departments()) d;
  end loop;

  -- Tasks: one waiting for review, one in progress, one approved.
  insert into public.work_assignments (member_id, department_id, title, description, priority, status, due_date, assigned_by_member_id, started_at, submission_count)
  values ('PK-PRACTICE-A', 'practice_writing', 'Practice: blog post on reading circles', 'Write 600 words on how a reading circle runs, for the website blog.', 'normal', 'submitted', current_date + 3, 'PK-PRACTICE-LEAD', now() - interval '2 days', 1)
  returning assignment_id into v_task1;
  insert into public.work_submissions (assignment_id, member_id, department_id, revision_number, note, evidence_url)
  values (v_task1, 'PK-PRACTICE-A', 'practice_writing', 1, 'Draft is in the folder. Sources are listed at the end.', 'https://example.org/practice-draft');
  insert into public.work_assignments (member_id, department_id, title, description, priority, status, due_date, assigned_by_member_id, started_at)
  values ('PK-PRACTICE-B', 'practice_writing', 'Practice: captions for the drive photos', 'Five one-line captions for the Saturday drive photos.', 'high', 'in_progress', current_date + 1, 'PK-PRACTICE-LEAD', now() - interval '1 day')
  returning assignment_id into v_task2;
  insert into public.work_assignments (member_id, department_id, title, description, status, assigned_by_member_id, started_at, submission_count)
  values ('PK-PRACTICE-C', 'practice_design', 'Practice: poster for the library drive', 'A4 poster with the date, place and a QR code to the form.', 'approved', 'PK-PRACTICE-LEAD', now() - interval '6 days', 1)
  returning assignment_id into v_task3;
  insert into public.work_submissions (assignment_id, member_id, department_id, revision_number, note, review_status, reviewed_by_member_id, reviewed_at, review_note)
  values (v_task3, 'PK-PRACTICE-C', 'practice_design', 1, 'Poster exported for print and for Instagram.', 'approved', 'PK-PRACTICE-LEAD', now() - interval '4 days', 'Clear and on brand.');

  -- Requests between the two practice departments.
  insert into public.department_requests (from_department_id, to_department_id, kind, title, brief, needed_by, requested_by_member_id, reply_due_at)
  values ('practice_design', 'practice_writing', 'copy', 'Practice: copy for a recruitment carousel', 'Five slides of copy asking college students to volunteer on Saturdays. Friendly, under 25 words a slide.',
          current_date + 7, 'PK-PRACTICE-LEAD', app.next_working_day_end(now()))
  returning request_id into v_req;
  insert into public.department_request_events (request_id, kind, actor_member_id) values (v_req, 'sent', 'PK-PRACTICE-LEAD');
  insert into public.department_requests (from_department_id, to_department_id, kind, title, brief, needed_by, requested_by_member_id, reply_due_at, status, replied_at, owner_member_id)
  values ('practice_writing', 'practice_design', 'design', 'Practice: thumbnail for the blog post', 'One 1200 × 630 thumbnail for the reading circles post, using the brand colours.',
          current_date + 5, 'PK-PRACTICE-A', now() - interval '1 day', 'accepted', now() - interval '20 hours', 'PK-PRACTICE-C')
  returning request_id into v_req;
  insert into public.department_request_events (request_id, kind, actor_member_id) values (v_req, 'sent', 'PK-PRACTICE-A'), (v_req, 'accepted', 'PK-PRACTICE-LEAD');

  -- Issues at three steps of the ladder.
  insert into public.issues (department_id, category, title, details, level, raised_by_member_id, raised_at, level_entered_at)
  values ('practice_writing', 'operations', 'Practice: two volunteers edited the same draft', 'Both changed the blog draft on the same day and some edits were lost. Who owns a draft once it is assigned?',
          'department', 'PK-PRACTICE-A', now() - interval '5 hours', now() - interval '5 hours')
  returning issue_id into v_iss;
  insert into public.issue_events (issue_id, kind, actor_member_id, to_level, note) values (v_iss, 'raised', 'PK-PRACTICE-A', 'department', 'Practice: two volunteers edited the same draft');
  insert into public.issues (department_id, category, title, details, level, raised_by_member_id, raised_at, level_entered_at, first_response_at, first_response_by_member_id)
  values ('practice_design', 'operations', 'Practice: print shop missed the poster date', 'The print shop delivered the posters a day after the drive. The department head could not settle a refund.',
          'operations', 'PK-PRACTICE-LEAD', now() - interval '2 days', now() - interval '20 hours', now() - interval '40 hours', 'PK-PRACTICE-LEAD')
  returning issue_id into v_iss;
  insert into public.issue_events (issue_id, kind, actor_member_id, from_level, to_level, note) values
    (v_iss, 'raised', 'PK-PRACTICE-LEAD', null, 'department', 'Practice: print shop missed the poster date'),
    (v_iss, 'escalated', 'PK-PRACTICE-LEAD', 'department', 'operations', 'Ask the shop for a partial refund and pick another shop for next month.');
  insert into public.issues (department_id, category, title, details, level, raised_by_member_id, went_direct_to_board)
  values ('practice_design', 'money', 'Practice: a sponsor offered to pay for banners', 'A local shop offered to pay for two banners if its logo is on them. Can we accept?',
          'board', 'PK-PRACTICE-LEAD', true)
  returning issue_id into v_iss;
  insert into public.issue_events (issue_id, kind, actor_member_id, to_level, note) values (v_iss, 'raised', 'PK-PRACTICE-LEAD', 'board', 'Practice: a sponsor offered to pay for banners');

  -- A workflow waiting for HR and Integrated Operations.
  insert into public.workflow_proposals (department_id, name, description, submit_note, stages, fields, proposed_by_member_id)
  values ('practice_writing', 'Practice: newsletter issue', 'One monthly newsletter from outline to final proof.', 'Check every name and photo has consent.',
          '[{"label":"Outline","hint":"Agree the three stories"},{"label":"Draft","hint":""},{"label":"Proofread","hint":"A second person reads it"}]',
          '[{"name":"f1","label":"Issue month","type":"text","required":true},{"name":"f2","label":"Send date","type":"date","required":false}]',
          'PK-PRACTICE-LEAD')
  returning proposal_id into v_wfp;
  insert into public.workflow_proposal_events (proposal_id, kind, actor_member_id) values (v_wfp, 'proposed', 'PK-PRACTICE-LEAD');

  -- A drive next Saturday morning (India time).
  v_sat := ((current_date + ((6 - extract(isodow from current_date)::int + 7) % 7 + case when extract(isodow from current_date) = 6 then 7 else 0 end))::timestamp + interval '10 hours') at time zone 'Asia/Kolkata';
  insert into public.drives (department_id, title, location, starts_at, ends_at, details, capacity, poc_member_id, created_by_member_id)
  values ('practice_writing', 'Practice: reading circle at the community library', 'Community library, children''s room', v_sat, v_sat + interval '3 hours',
          'Pretend drive for the trial. Say you are going, confirm, or pull out; nothing here is real.', 20, 'PK-PRACTICE-LEAD', 'PK-PRACTICE-LEAD')
  returning drive_id into v_drive;

  perform app.notify(l, 'work', 'practice.welcome', 'Welcome to the practice area',
                     'Two pretend departments, "Practice: Writing desk" and "Practice: Design desk", are yours to try things in. Review a task, accept a request, answer an issue. Nothing there is real.',
                     'home', null, 'normal')
  from unnest(v_leaders) l;
  perform app.audit('administration', 'practice.loaded', null, null, null, null, jsonb_build_object('leaders', coalesce(array_length(v_leaders, 1), 0)));
  return jsonb_build_object('ok', true, 'leaders', coalesce(array_length(v_leaders, 1), 0), 'drive', v_drive);
end $$;

create or replace function app.remove_practice_data()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_depts text[] := app.practice_departments(); v_people text[] := app.practice_people(); v_templates text[]; v_ids text[]; v_roles int;
begin
  select coalesce(array_agg(template_id), '{}') into v_templates from public.workflow_proposals where department_id = any (v_depts) and template_id is not null;
  if exists (select 1 from public.department_workflows where template_id = any (v_templates) and not department_id = any (v_depts)) then
    raise exception using errcode = 'P0001', message = 'PRACTICE_WORKFLOW_IN_REAL_USE';
  end if;

  select coalesce(array_agg(id), '{}') into v_ids from (
    select issue_id id from public.issues where department_id = any (v_depts)
    union all select request_id from public.department_requests where from_department_id = any (v_depts) or to_department_id = any (v_depts)
    union all select proposal_id from public.workflow_proposals where department_id = any (v_depts)
    union all select drive_id from public.drives where department_id = any (v_depts)
    union all select assignment_id from public.work_assignments where department_id = any (v_depts)) x;
  delete from public.notifications where related_record_id = any (v_ids) or event_type = 'practice.welcome';

  delete from public.drive_attendance where drive_id in (select drive_id from public.drives where department_id = any (v_depts));
  delete from public.volunteering_entries where department_id = any (v_depts);
  delete from public.drives where department_id = any (v_depts);
  delete from public.no_show_list where member_id = any (v_people);
  delete from public.issues where department_id = any (v_depts);
  delete from public.department_requests where from_department_id = any (v_depts) or to_department_id = any (v_depts);
  delete from public.department_workflows where department_id = any (v_depts);
  delete from public.work_submissions where department_id = any (v_depts);
  delete from public.work_assignments where department_id = any (v_depts);
  delete from public.workflow_proposals where department_id = any (v_depts);
  delete from public.workflow_templates where template_id = any (v_templates);
  delete from public.campaign_departments where department_id = any (v_depts);
  delete from public.role_assignments where department_id = any (v_depts);
  get diagnostics v_roles = row_count;
  delete from public.member_departments where department_id = any (v_depts);
  delete from public.members where member_id = any (v_people);
  update public.members set primary_department_id = null where primary_department_id = any (v_depts);
  delete from public.departments where department_id = any (v_depts);
  delete from public.divisions d where d.division_id = 'practice' and not exists (select 1 from public.departments x where x.division_id = d.division_id);
  perform app.audit('administration', 'practice.removed', null, null, null, null, jsonb_build_object('roles', v_roles));
  return jsonb_build_object('ok', true, 'rolesRemoved', v_roles);
end $$;

revoke all on function app.practice_departments() from public, anon, authenticated;
revoke all on function app.practice_people() from public, anon, authenticated;
revoke all on function app.load_practice_data() from public, anon, authenticated;
revoke all on function app.remove_practice_data() from public, anon, authenticated;
