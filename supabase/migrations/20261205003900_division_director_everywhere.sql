-- Division Directors count as department heads in the remaining places that list head roles:
-- volunteering routing, campaign workstreams, the no-show list, practice data and onboarding
-- template publishing. Each function is its latest definition with division_director added next
-- to department_director; nothing else changes. Grants carry over (create or replace).

-- api.submit_volunteering_entry (from 20261202000800_volunteering_programme.sql)
create or replace function api.submit_volunteering_entry(
  p_department_id text, p_activity_id text, p_activity_completed_at timestamptz, p_values jsonb,
  p_output_description text, p_evidence_url text, p_pre_approval_reference text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_member public.members; v_dept public.departments;
  v_group text; v_rule public.volunteering_activities; v_cfg public.volunteering_config;
  v_values jsonb := case when jsonb_typeof(p_values) = 'object' then p_values else '{}'::jsonb end;
  v_output text; v_url text; v_pre text; v_hours numeric; v_late_hours numeric; v_band text; v_max numeric;
  v_route text; v_reference text; v_units int := 0; v_current int; v_date date; v_due timestamptz; v_id text; v_kept jsonb;
begin
  perform app.require(app.has_capability('volunteer.hours.submit.self') and app.has_capability('volunteer.hours.read.self'),
                      'VOLUNTEERING_SUBMIT_NOT_AUTHORISED');
  select * into v_member from public.members where member_id = v_actor;
  perform app.require(exists (select 1 from public.member_departments where member_id = v_actor and department_id = p_department_id),
                      'VOLUNTEERING_DEPARTMENT_NOT_ASSIGNED');
  select * into v_dept from public.departments where department_id = p_department_id;
  perform app.require(v_dept.status = 'active', 'VOLUNTEERING_DEPARTMENT_NOT_ACTIVE');
  v_group := app.department_rule_group(p_department_id);
  perform app.require(v_group is not null, 'VOLUNTEERING_RULES_NOT_PUBLISHED_FOR_DEPARTMENT');
  select * into v_rule from public.volunteering_activities where rule_group = v_group and activity_id = p_activity_id;
  perform app.require(v_rule.activity_id is not null, 'VOLUNTEERING_ACTIVITY_NOT_AVAILABLE');
  v_output := app.clean_text(p_output_description, 10, 1200, 'VOLUNTEERING_OUTPUT_DESCRIPTION_REQUIRED');
  v_url := app.https_url_or_null(p_evidence_url, 'VOLUNTEERING_EVIDENCE_URL_INVALID');
  -- The scope reference may arrive as its own argument or as the activity's form field.
  v_pre := nullif(left(btrim(regexp_replace(coalesce(nullif(p_pre_approval_reference, ''), v_values ->> 'preApprovalReference', ''),
                                            '[\x00-\x1f\x7f]', '', 'g')), 160), '');
  v_hours := app.volunteering_credit(v_rule.calculation, v_rule.params, v_values, v_pre);
  perform app.require(not v_rule.requires_pre_approval or v_pre is not null, 'VOLUNTEERING_PREAPPROVAL_REQUIRED');

  perform app.require(p_activity_completed_at is not null, 'VOLUNTEERING_ACTIVITY_TIME_REQUIRED');
  select * into v_cfg from public.volunteering_config where singleton;
  perform app.require(v_cfg.singleton is not null, 'VOLUNTEERING_PROGRAMME_NOT_INITIALISED');
  perform app.require(p_activity_completed_at >= v_cfg.programme_launch_at, 'VOLUNTEERING_PRE_LAUNCH_USE_LEGACY');
  perform app.require(p_activity_completed_at <= now() + interval '5 minutes', 'VOLUNTEERING_FUTURE_ACTIVITY_NOT_ALLOWED');
  perform app.require(not app.volunteering_programme_removed(v_actor), 'VOLUNTEERING_PROGRAMME_REMOVED');

  -- One submission at a time per member, so the daily cap cannot be raced.
  perform pg_advisory_xact_lock(hashtext('volunteering:' || v_actor));
  v_date := (p_activity_completed_at at time zone 'Asia/Kolkata')::date;

  v_late_hours := round(greatest(0, extract(epoch from (now() - p_activity_completed_at)) / 3600.0)::numeric, 2);
  v_band := case when v_late_hours <= 48 then 'on_time' when v_late_hours <= 168 then 'late_48h_to_7d' else 'over_7_days' end;
  v_max := case when v_band = 'over_7_days' then round(v_hours * 0.8, 2) else v_hours end;

  v_route := case
    when v_member.member_type = 'appointed_role' and exists (select 1 from public.role_assignments where member_id = v_actor and revoked_at is null
           and role_code in ('integrated_operations', 'executive_council')) then 'executive_council'
    when v_member.member_type = 'appointed_role' and exists (select 1 from public.role_assignments where member_id = v_actor and revoked_at is null
           and role_code in ('department_director', 'division_director', 'department_manager', 'acting_manager')) then 'integrated_operations'
    else 'department_manager' end;

  if v_rule.requires_unique_reference then
    v_reference := left(btrim(coalesce(v_values ->> 'moduleReference', '')), 160);
    perform app.require(length(v_reference) >= 3, 'VOLUNTEERING_UNIQUE_REFERENCE_REQUIRED');
    perform app.require(not exists (select 1 from public.volunteering_entries
                                     where member_id = v_actor and department_id = p_department_id and activity_id = p_activity_id
                                       and lower(unique_reference) = lower(v_reference) and status <> 'rejected'),
                        'VOLUNTEERING_ACTIVITY_ALREADY_LOGGED');
  end if;

  if coalesce(v_rule.daily_max, 0) > 0 then
    -- volunteerInteger_: whole units only, 1..dailyMax.
    perform app.require(btrim(coalesce(v_values ->> 'callCount', '')) ~ '^[0-9]+$', 'VOLUNTEERING_DAILY_ACTIVITY_LIMIT');
    v_units := (v_values ->> 'callCount')::int;
    perform app.require(v_units between 1 and v_rule.daily_max, 'VOLUNTEERING_DAILY_ACTIVITY_LIMIT');
    select coalesce(sum(daily_units), 0) into v_current from public.volunteering_entries
     where member_id = v_actor and activity_id = p_activity_id and activity_date = v_date and status <> 'rejected';
    perform app.require(v_current + v_units <= v_rule.daily_max, 'VOLUNTEERING_DAILY_ACTIVITY_LIMIT');
  end if;

  -- Keep only the activity's own form fields (volunteerSafeValues_).
  select coalesce(jsonb_object_agg(f ->> 'name', v_values -> (f ->> 'name')), '{}'::jsonb) into v_kept
    from jsonb_array_elements(v_rule.fields) f where v_values ? (f ->> 'name');
  v_due := app.add_working_days(now(), 5, v_cfg.holiday_dates);
  insert into public.volunteering_enrolments (member_id) values (v_actor) on conflict do nothing;
  insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date,
         activity_completed_at, calculated_hours, max_awarded_hours, output_description, evidence_url, pre_approval_reference,
         requires_output, requires_pre_approval, input_values, unique_reference, daily_units, review_route, late_band, review_due_at)
  values (v_actor, p_department_id, v_group, p_activity_id, v_rule.label, v_rule.rule_version, v_date, p_activity_completed_at,
          v_hours, v_max, v_output, v_url, v_pre, v_rule.requires_output, v_rule.requires_pre_approval, v_kept, v_reference, v_units,
          v_route, v_band, v_due)
  returning entry_id into v_id;

  perform app.audit('volunteering', 'volunteer.entry_submitted', v_actor, v_id, p_department_id, 'Volunteering entry submitted for verification.',
                    jsonb_build_object('calculatedHours', v_hours, 'lateBand', v_band, 'reviewRoute', v_route));
  perform app.notify(r, 'volunteering', 'volunteer.entry_pending_review', 'Volunteering entry awaiting review',
                     left(v_member.display_name, 100) || ' submitted a volunteering entry for ' || left(v_dept.name, 100) || '.',
                     'volunteering', v_id)
  from (select * from app.members_with_capability('volunteer.hours.review.department', array['department_manager', 'department_director', 'division_director', 'acting_manager'], p_department_id)
         where v_route = 'department_manager'
        union select * from app.members_with_capability('volunteer.hours.review.managers', array['integrated_operations'], null)
         where v_route = 'integrated_operations'
        union select * from app.members_with_capability('volunteer.hours.review.executive', array['executive_council'], null)
         where v_route = 'executive_council') x(r)
  where r <> v_actor;
  return jsonb_build_object('ok', true, 'entryId', v_id, 'status', 'pending_review', 'calculatedHours', v_hours,
                            'lateBand', v_band, 'maxAwardedHours', v_max, 'reviewDueAt', v_due, 'reviewRoute', v_route);
end $$;

-- api.create_campaign_workstream (from 20261202001400_campaigns.sql)
create or replace function api.create_campaign_workstream(p_campaign_id text, p_title text, p_description text, p_department_id text, p_due_date text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_campaigns(true); v_c public.campaigns; v_title text; v_dept text; v_id text; v_dept_name text;
begin
  select * into v_c from public.campaigns where campaign_id = p_campaign_id for update;
  perform app.require(v_c.campaign_id is not null, 'CAMPAIGN_NOT_FOUND');
  v_title := app.campaign_text(p_title, 140, 3, 'CAMPAIGN_DELIVERABLE_TITLE_REQUIRED');
  v_dept := app.campaign_text(p_department_id, 100, 1, 'CAMPAIGN_DEPARTMENT_REQUIRED');
  perform app.require(exists (select 1 from public.campaign_departments where campaign_id = p_campaign_id and department_id = v_dept),
                      'CAMPAIGN_DEPARTMENT_NOT_PARTICIPATING');
  insert into public.campaign_workstreams (campaign_id, department_id, title, description, status, due_date, created_by_member_id, updated_by_member_id)
  values (p_campaign_id, v_dept, v_title, app.campaign_text(p_description, 800, 0, 'CAMPAIGN_DESCRIPTION_INVALID'), 'planned',
          app.campaign_date(p_due_date), v_actor, v_actor)
  returning workstream_id into v_id;
  perform app.campaign_record(p_campaign_id, 'workstream.created', 'Department deliverable added: ' || v_title, v_actor);
  perform app.audit('campaigns', 'campaign.workstream_created', null, p_campaign_id, v_dept, 'Department deliverable added: ' || v_title);
  select name into v_dept_name from public.departments where department_id = v_dept;
  perform app.notify(r, 'campaigns', 'campaign.department_deliverable_created', 'Campaign deliverable assigned to your department',
                     '"' || left(v_title, 120) || '" was added to the ' || coalesce(v_dept_name, v_dept) || ' campaign workstream.', 'management', v_id)
  from app.members_with_capability('work.read.department', array['department_director', 'division_director', 'department_manager', 'acting_manager'], v_dept) r
  where r <> v_actor;
  return jsonb_build_object('ok', true, 'workstreamId', v_id);
end $$;

-- app.can_manage_no_show_list (from 20261203002000_no_show_list_roles_and_notice.sql)
create or replace function app.can_manage_no_show_list(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role('executive_council')
      or ((app.has_role('integrated_operations') or app.has_role('campaigns_leadership'))
          and not exists (select 1 from public.role_assignments ra
                           where ra.member_id = p_member and ra.revoked_at is null
                             and ra.role_code in ('integrated_operations', 'campaigns_leadership', 'executive_council')))
      or exists (select 1 from public.role_assignments ra
                  join public.member_departments md on md.department_id = ra.department_id and md.member_id = p_member
                  where ra.member_id = app.current_member_id() and ra.revoked_at is null
                    and ra.role_code in ('department_director', 'division_director', 'department_manager', 'acting_manager'))
$$;

-- app.load_practice_data (from 20261203002700_practice_area.sql)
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
  where ra.revoked_at is null and ra.role_code in ('department_director', 'division_director', 'department_manager', 'acting_manager', 'hr_admin',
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

-- api.admin_publish_onboarding_template (from 20261202000700_admin_structure_onboarding_trustee.sql)
create or replace function api.admin_publish_onboarding_template(
  p_scope_type text, p_scope_id text, p_title text, p_description text, p_items jsonb,
  p_content_approved boolean, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_scope text := lower(coalesce(p_scope_type, ''));
  v_scope_id text := btrim(coalesce(p_scope_id, ''));
  v_template_id text; v_title text; v_description text; v_reason text; v_version int;
  v_item jsonb; v_item_id text; v_ids text[] := '{}'; v_minutes numeric; v_order int := 0;
  v_reopened int := 0; v_member text;
  c_roles constant text[] := array['department_manager', 'department_director', 'division_director', 'acting_manager', 'integrated_operations',
                                   'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee'];
begin
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_GOV_NOT_AUTHORISED');
  -- Template IDs follow adminGovOnboardingTemplateId_ exactly.
  v_template_id := case
    when v_scope = 'organisation' and v_scope_id = 'project_kitab' then 'organisation_v1'
    when v_scope = 'department' and v_scope_id ~ '^[a-z0-9]+(_[a-z0-9]+)*$' then 'department_' || v_scope_id || '_v1'
    when v_scope = 'tier' and v_scope_id in ('tier_1', 'tier_2', 'tier_3') then 'tier_' || v_scope_id || '_v1'
    when v_scope = 'role' and v_scope_id = any (c_roles) then 'role_' || v_scope_id || '_v1'
  end;
  perform app.require(v_template_id is not null, 'ADMIN_ONBOARDING_SCOPE_INVALID');
  v_title := app.clean_text(p_title, 3, 140, 'ADMIN_ONBOARDING_TITLE_INVALID');
  v_description := app.clean_text(p_description, 10, 1000, 'ADMIN_ONBOARDING_DESCRIPTION_INVALID');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  perform app.require(p_content_approved is true, 'ADMIN_ONBOARDING_CONTENT_APPROVAL_REQUIRED');
  perform app.require(jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) between 1 and 40, 'ADMIN_ONBOARDING_ITEMS_INVALID');
  if v_scope = 'department' then
    perform app.require(exists (select 1 from public.departments where department_id = v_scope_id and status = 'active'),
                        'ADMIN_DEPARTMENT_UNAVAILABLE');
  end if;

  -- One template per scope; publishing a new version replaces its steps.
  insert into public.onboarding_templates (template_id, scope_type, scope_id, title, description, version, status, review_status, updated_by_member_id)
  values (v_template_id, v_scope, v_scope_id, v_title, v_description, 1, 'published', 'published_by_hr', v_actor)
  on conflict (template_id) do update
     set title = excluded.title, description = excluded.description, version = public.onboarding_templates.version + 1,
         status = 'published', review_status = 'published_by_hr', updated_at = now(), updated_by_member_id = v_actor
  returning version into v_version;
  delete from public.onboarding_template_items where template_id = v_template_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_item_id := app.valid_slug(v_item ->> 'id', 100, 'ADMIN_STRUCTURE_ID_INVALID');
    perform app.require(not (v_item_id = any (v_ids)), 'ADMIN_ONBOARDING_DUPLICATE_ITEM');
    v_ids := v_ids || v_item_id;
    v_minutes := case when (v_item ->> 'estimatedMinutes') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' then (v_item ->> 'estimatedMinutes')::numeric end;
    perform app.require(v_minutes between 1 and 240, 'ADMIN_ONBOARDING_ITEM_INVALID');
    v_order := v_order + 1;
    insert into public.onboarding_template_items (template_id, item_id, title, description, required, completion_type, estimated_minutes, sort_order)
    values (v_template_id, v_item_id,
            app.clean_text(v_item ->> 'title', 3, 160, 'ADMIN_ONBOARDING_ITEM_INVALID'),
            app.clean_text(v_item ->> 'description', 8, 800, 'ADMIN_ONBOARDING_ITEM_INVALID'),
            coalesce((v_item ->> 'required')::boolean, true), 'member_acknowledgement', round(v_minutes)::int, v_order);
  end loop;

  -- Reopen every affected active member's run (adminGovReopenOnboardingRuns_).
  for v_member in
    select m.member_id from public.members m
     where m.status = 'active'
       and exists (select 1 from public.onboarding_runs r where r.member_id = m.member_id)
       and (   v_scope = 'organisation'
            or (v_scope = 'department' and exists (select 1 from public.member_departments md
                                                    where md.member_id = m.member_id and md.department_id = v_scope_id))
            or (v_scope = 'tier' and m.member_type = 'regular_member' and m.tier = v_scope_id)
            or (v_scope = 'role' and m.member_type = 'appointed_role' and exists (
                  select 1 from public.role_assignments ra
                   where ra.member_id = m.member_id and ra.role_code = v_scope_id and ra.revoked_at is null)))
  loop
    perform app.reopen_onboarding(v_member, 'A new onboarding template version (' || v_version || ') was published for this member scope.');
    v_reopened := v_reopened + 1;
  end loop;

  perform app.audit('administration', 'admin.onboarding_template_published', null, v_template_id,
                    case when v_scope = 'department' then v_scope_id end, v_reason,
                    jsonb_build_object('title', v_title, 'scopeType', v_scope, 'scopeId', v_scope_id, 'version', v_version, 'reopenedRuns', v_reopened));
  return jsonb_build_object('ok', true, 'templateId', v_template_id, 'version', v_version, 'reopenedRuns', v_reopened);
end $$;

