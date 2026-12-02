-- =============================================================================
-- Migration 1600: Department workspaces (feature A in docs/departments/README.md).
--
-- Each department works through its own stages (Curriculum: research → create →
-- practical check; Design: brief check → concept → design → brand check; ...), and its
-- tasks carry its own fields (topic and age group; format and publish date; ...).
--   * Workflows are DATA: workflow_templates (fields) + workflow_stages. Changed only by
--     migrations, readable by every active member.
--   * A department leader picks their department's workflow (department_workflows).
--     A department that hasn't picked one uses "general". Existing tasks keep theirs.
--   * Stages are the member's own progress BEFORE submission. Submission, review,
--     changes requested and approval stay exactly as they are (work_submissions).
--   * Only the assignee moves their task between stages; leaders see the board.
-- No read access changes: members still see only their own tasks, leaders their department.
-- =============================================================================

create table public.workflow_templates (
  template_id  text primary key check (template_id ~ '^[a-z][a-z0-9_]{2,40}$'),
  name         text not null,
  description  text not null default '',
  submit_note  text not null default '',
  -- [{name, label, type: text|select|date, options?, required?, hint?}]
  fields       jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array'),
  sort_order   int not null default 0
);

create table public.workflow_stages (
  template_id  text not null references public.workflow_templates(template_id) on delete cascade,
  stage_id     text not null check (stage_id ~ '^[a-z][a-z0-9_]{1,40}$'),
  label        text not null,
  hint         text not null default '',
  sort_order   int not null,
  primary key (template_id, stage_id),
  unique (template_id, sort_order)
);

create table public.department_workflows (
  department_id    text primary key references public.departments(department_id),
  template_id      text not null references public.workflow_templates(template_id),
  set_by_member_id text not null references public.members(member_id),
  set_at           timestamptz not null default now()
);

alter table public.work_assignments
  add column workflow_template_id text,
  add column stage_id             text,
  add column details              jsonb not null default '{}'::jsonb,
  add column stage_changed_at     timestamptz,
  add constraint work_stage_fk foreign key (workflow_template_id, stage_id)
      references public.workflow_stages(template_id, stage_id),
  add constraint work_stage_pair check ((workflow_template_id is null) = (stage_id is null)),
  add constraint work_details_object check (jsonb_typeof(details) = 'object');

-- -----------------------------------------------------------------------------
-- The starting catalogue (from the department workflow documents)
-- -----------------------------------------------------------------------------
insert into public.workflow_templates (template_id, name, description, submit_note, fields, sort_order) values
('general', 'General', 'Plan it, do it, check it, then send it for review.', '', '[]', 0),
('curriculum_module', 'Curriculum module',
 'Child-centred, practical modules for one age group, usable with minimal resources.',
 'No AI-written content: AI may be used only for reference or research.',
 $j$[{"name":"topic","label":"Topic","type":"text","required":true},
     {"name":"age_group","label":"Target age group","type":"text","required":true,"hint":"For example: 6 to 8 years"},
     {"name":"requirements","label":"Requirements","type":"text","hint":"Materials, format or anything the module must include"}]$j$, 1),
('content_piece', 'Content piece',
 'Researched, original writing for one platform, in the Project Kitab voice.',
 'AI may help you outline, never write the piece. Put your sources in the note.',
 $j$[{"name":"format","label":"Format","type":"select","required":true,"options":["LinkedIn article","Carousel copy","Website blog","Caption","Other"]},
     {"name":"publish_date","label":"Target publish date","type":"date"}]$j$, 2),
('design_piece', 'Design piece',
 'Final copy in, one consistent look out, ready for its platform.',
 'Add the export link. Confirm the alt text is included and every photo has consent.',
 $j$[{"name":"format","label":"Format","type":"select","required":true,"options":["Static post","Carousel","Poster or flyer","Thumbnail","Deck or document","Other"]},
     {"name":"size","label":"Size or platform","type":"text","hint":"For example: Instagram 1080 × 1350"},
     {"name":"requested_by","label":"Requested by","type":"text","hint":"Department or person who needs it"},
     {"name":"publish_date","label":"Publish date","type":"date"}]$j$, 3),
('social_post', 'Social post',
 'Planned two weeks ahead; every post has a job.',
 'Confirm consent for every photo, and include alt text.',
 $j$[{"name":"platform","label":"Platform","type":"select","required":true,"options":["Instagram","LinkedIn","Website","Other"]},
     {"name":"pillar","label":"Content pillar","type":"select","options":["Impact","Learn with us","Join us","Partners and news","Campaigns"]},
     {"name":"publish_date","label":"Publish date","type":"date","required":true}]$j$, 4),
('pr_outreach', 'Outreach',
 'One owner per relationship; every contact logged the same day.',
 'Say what was agreed and the next step. Never commit volunteers without Volunteer Management.',
 $j$[{"name":"organisation","label":"Organisation","type":"text","required":true},
     {"name":"org_type","label":"Type","type":"select","options":["School","NGO","College","Company","Community","Media","Other"]}]$j$, 5);

insert into public.workflow_stages (template_id, stage_id, label, hint, sort_order) values
('general', 'plan', 'Plan', 'Work out what done looks like.', 1),
('general', 'do', 'Do the work', '', 2),
('general', 'check', 'Check it', 'Read it through before you send it.', 3),
('curriculum_module', 'research', 'Research', 'Understand the topic and the age group.', 1),
('curriculum_module', 'create', 'Create the module', 'Activities that work with minimal resources.', 2),
('curriculum_module', 'practical_check', 'Practical check', 'Could a volunteer run this tomorrow?', 3),
('content_piece', 'brainstorm', 'Brainstorm', 'Find the angle and the hook.', 1),
('content_piece', 'research', 'Research', 'Credible sources for every claim.', 2),
('content_piece', 'draft', 'Draft', '', 3),
('content_piece', 'self_edit', 'Self-edit', 'Accuracy, readability, voice.', 4),
('design_piece', 'brief_check', 'Brief check', 'Final copy, size and deadline in hand?', 1),
('design_piece', 'concept', 'Concept', 'One or two rough directions.', 2),
('design_piece', 'design', 'Design', 'Use a template where one exists.', 3),
('design_piece', 'brand_check', 'Brand check', 'Palette, fonts, legibility, alt text, consent.', 4),
('social_post', 'briefs_out', 'Briefs out', 'Copy to Content Writing, design to Graphic Design.', 1),
('social_post', 'assets_in', 'Assets in', 'Approved caption and final visuals.', 2),
('social_post', 'assemble', 'Assemble', 'Caption, tags, alt text, consent check.', 3),
('social_post', 'schedule', 'Schedule', '', 4),
('pr_outreach', 'research', 'Research', 'Who decides, and what each side gains.', 1),
('pr_outreach', 'contact', 'First contact', 'Logged the same day.', 2),
('pr_outreach', 'meeting', 'Meeting', 'Notes within 24 hours.', 3),
('pr_outreach', 'follow_up', 'Follow-up', 'Within 3 working days.', 4);

-- Existing tasks join the general workflow at the stage that matches their status.
update public.work_assignments
   set workflow_template_id = 'general',
       stage_id = case when status in ('assigned', 'cancelled') then 'plan'
                       when status in ('in_progress', 'changes_requested') then 'do' else 'check' end;

-- -----------------------------------------------------------------------------
-- Row Level Security: reference data for every active member. No write grants.
-- -----------------------------------------------------------------------------
alter table public.workflow_templates   enable row level security;
alter table public.workflow_stages      enable row level security;
alter table public.department_workflows enable row level security;
create policy member_read on public.workflow_templates   for select to authenticated using (app.is_active_member());
create policy member_read on public.workflow_stages      for select to authenticated using (app.is_active_member());
create policy member_read on public.department_workflows for select to authenticated using (app.is_active_member());
revoke all on public.workflow_templates, public.workflow_stages, public.department_workflows from anon, authenticated;
grant select on public.workflow_templates, public.workflow_stages, public.department_workflows to authenticated;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function app.department_template(p_department text)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select template_id from public.department_workflows where department_id = p_department), 'general')
$$;

-- Checks a task's details against its workflow's fields; returns only known, cleaned values.
create or replace function app.clean_work_details(p_template text, p_details jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_fields jsonb; f jsonb; k text; v text; v_out jsonb := '{}'::jsonb;
  v_in jsonb := coalesce(p_details, '{}'::jsonb);
begin
  perform app.require(jsonb_typeof(v_in) = 'object', 'WORK_DETAILS_INVALID');
  select fields into v_fields from public.workflow_templates where template_id = p_template;
  perform app.require(v_fields is not null, 'WORKFLOW_TEMPLATE_NOT_FOUND');
  for k in select jsonb_object_keys(v_in) loop
    perform app.require(exists (select 1 from jsonb_array_elements(v_fields) e where e ->> 'name' = k), 'WORK_DETAIL_UNKNOWN');
    perform app.require(jsonb_typeof(v_in -> k) in ('string', 'null'), 'WORK_DETAILS_INVALID');
  end loop;
  for f in select * from jsonb_array_elements(v_fields) loop
    v := nullif(app.clean_text(v_in ->> (f ->> 'name'), 0, 200, 'WORK_DETAIL_TOO_LONG'), '');
    if v is null then
      perform app.require(not coalesce((f ->> 'required')::boolean, false), 'WORK_DETAIL_REQUIRED');
      continue;
    end if;
    if f ->> 'type' = 'select' then
      perform app.require((f -> 'options') ? v, 'WORK_DETAIL_OPTION_INVALID');
    elsif f ->> 'type' = 'date' then
      perform app.require(v ~ '^\d{4}-\d{2}-\d{2}$', 'WORK_DETAIL_DATE_INVALID');
      begin
        perform v::date;
      exception when others then
        perform app.require(false, 'WORK_DETAIL_DATE_INVALID');
      end;
    end if;
    v_out := v_out || jsonb_build_object(f ->> 'name', v);
  end loop;
  return v_out;
end $$;

-- -----------------------------------------------------------------------------
-- api: assign a task in the department's workflow
-- -----------------------------------------------------------------------------
create or replace function api.assign_department_task(
  p_department_id text, p_assignee text, p_title text, p_description text, p_due_date date,
  p_priority text default 'normal', p_details jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text; v_template text; v_stage text; v_details jsonb;
begin
  perform app.require(app.has_department_capability('work.assign.department', p_department_id)
                      or app.has_capability('work.assign.all'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(p_assignee <> v_actor, 'CANNOT_ASSIGN_TO_SELF');
  perform app.require(exists (select 1 from public.departments where department_id = p_department_id and status = 'active'), 'DEPARTMENT_NOT_AVAILABLE');
  perform app.require(exists (select 1 from public.member_departments md join public.members m on m.member_id = md.member_id
                               where md.member_id = p_assignee and md.department_id = p_department_id and m.status = 'active'),
                      'WORK_MEMBER_OUT_OF_DEPARTMENT');
  perform app.require(app.member_has_capability(p_assignee, 'work.submit.self'), 'MEMBER_WORK_NOT_ENABLED');
  perform app.require(coalesce(p_priority, 'normal') in ('low', 'normal', 'high', 'urgent'), 'WORK_PRIORITY_INVALID');
  v_template := app.department_template(p_department_id);
  v_details := app.clean_work_details(v_template, p_details);
  select stage_id into v_stage from public.workflow_stages where template_id = v_template order by sort_order limit 1;
  insert into public.work_assignments (member_id, department_id, title, description, priority, due_date, assigned_by_member_id,
                                       workflow_template_id, stage_id, details)
  values (p_assignee, p_department_id, app.clean_text(p_title, 4, 160, 'WORK_TITLE_INVALID'),
          app.clean_text(p_description, 8, 1200, 'WORK_DESCRIPTION_INVALID'), coalesce(p_priority, 'normal'), p_due_date, v_actor,
          v_template, v_stage, v_details)
  returning assignment_id into v_id;
  perform app.audit('work', 'work.assigned', p_assignee, v_id, p_department_id, null,
                    jsonb_build_object('templateId', v_template, 'stageId', v_stage));
  perform app.notify(p_assignee, 'work', 'work.assignment_received', 'New work assigned',
                     'A new assignment was added to your workspace.', 'work', v_id);
  return jsonb_build_object('ok', true, 'assignmentId', v_id, 'templateId', v_template, 'stageId', v_stage);
end $$;

-- The original function keeps working and now places the task in the department's workflow.
create or replace function api.create_work_assignment(
  p_department_id text, p_assignee text, p_title text, p_description text, p_due_date date, p_priority text default 'normal')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  return api.assign_department_task(p_department_id, p_assignee, p_title, p_description, p_due_date, p_priority, '{}'::jsonb);
end $$;

-- -----------------------------------------------------------------------------
-- api: the assignee moves their own task between stages
-- -----------------------------------------------------------------------------
create or replace function api.move_my_work_stage(p_assignment_id text, p_stage_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_a public.work_assignments;
begin
  perform app.require(app.has_capability('work.start.self'), 'WORK_START_NOT_AUTHORISED');
  select * into v_a from public.work_assignments where assignment_id = p_assignment_id for update;
  perform app.require(found and v_a.member_id = v_actor, 'WORK_ASSIGNMENT_NOT_FOUND');
  perform app.require(v_a.status in ('assigned', 'in_progress', 'changes_requested'), 'WORK_STAGE_NOT_MOVABLE');
  perform app.require(v_a.workflow_template_id is not null, 'WORK_HAS_NO_WORKFLOW');
  perform app.require(exists (select 1 from public.workflow_stages
                               where template_id = v_a.workflow_template_id and stage_id = p_stage_id), 'WORK_STAGE_INVALID');
  if v_a.stage_id = p_stage_id and v_a.status = 'in_progress' then
    return jsonb_build_object('ok', true, 'unchanged', true, 'stageId', p_stage_id, 'status', v_a.status);
  end if;
  update public.work_assignments
     set stage_id = p_stage_id, stage_changed_at = now(), status = 'in_progress',
         started_at = coalesce(started_at, now()), updated_at = now()
   where assignment_id = p_assignment_id;
  perform app.audit('work', 'work.stage_moved', v_actor, p_assignment_id, v_a.department_id, null,
                    jsonb_build_object('from', v_a.stage_id, 'to', p_stage_id));
  return jsonb_build_object('ok', true, 'stageId', p_stage_id, 'status', 'in_progress');
end $$;

-- -----------------------------------------------------------------------------
-- api: a department leader chooses the department's workflow (new tasks only)
-- -----------------------------------------------------------------------------
create or replace function api.set_department_workflow(p_department_id text, p_template_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_previous text;
begin
  perform app.require(app.has_department_capability('work.assign.department', p_department_id)
                      or app.has_capability('work.assign.all'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(exists (select 1 from public.departments where department_id = p_department_id and status = 'active'), 'DEPARTMENT_NOT_AVAILABLE');
  perform app.require(exists (select 1 from public.workflow_templates where template_id = p_template_id), 'WORKFLOW_TEMPLATE_NOT_FOUND');
  v_previous := app.department_template(p_department_id);
  if v_previous = p_template_id and exists (select 1 from public.department_workflows where department_id = p_department_id) then
    return jsonb_build_object('ok', true, 'unchanged', true, 'templateId', p_template_id);
  end if;
  insert into public.department_workflows (department_id, template_id, set_by_member_id)
  values (p_department_id, p_template_id, v_actor)
  on conflict (department_id) do update set template_id = excluded.template_id, set_by_member_id = excluded.set_by_member_id, set_at = now();
  perform app.audit('work', 'work.workflow_set', null, p_department_id, p_department_id, null,
                    jsonb_build_object('previous', v_previous, 'next', p_template_id));
  return jsonb_build_object('ok', true, 'templateId', p_template_id, 'previous', v_previous);
end $$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'api.assign_department_task(text, text, text, text, date, text, jsonb)',
    'api.create_work_assignment(text, text, text, text, date, text)',
    'api.move_my_work_stage(text, text)', 'api.set_department_workflow(text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['app.department_template(text)', 'app.clean_work_details(text, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
