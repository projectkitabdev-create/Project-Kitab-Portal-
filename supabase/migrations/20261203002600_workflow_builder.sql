-- =============================================================================
-- Migration 2600: workflow builder.
--
--  - Department managers and the roles above them (department directors and acting managers
--    for their own department; the Executive Council and Managing Trustees for any department)
--    design a workflow in the portal: a name, what it is for, 2 to 8 stages and up to 8 task
--    fields (text, choice or date).
--  - It takes effect only after BOTH Human Resources (so HR can update its policies) and
--    Integrated Operations approve it. Two different people, neither of them the proposer.
--  - Either side can send it back with a reason; the proposer edits and sends it again, which
--    clears both approvals. The proposer or a head of the department can withdraw it.
--  - On the second approval the workflow joins the catalogue (workflow_templates and
--    workflow_stages, migration 1600) and, if the proposer asked, becomes the department's
--    workflow for new tasks. Tasks already assigned keep their stages.
--  - Approved workflows are never edited in place: a change is a new proposal.
-- =============================================================================

create table public.workflow_proposals (
  proposal_id          text primary key default ('WFP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  department_id        text not null references public.departments(department_id),
  name                 text not null check (length(name) between 3 and 60),
  description          text not null check (length(description) between 10 and 500),
  submit_note          text not null default '' check (length(submit_note) <= 300),
  stages               jsonb not null check (jsonb_typeof(stages) = 'array'),
  fields               jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array'),
  use_when_approved    boolean not null default true,
  status               text not null default 'pending' check (status in ('pending', 'returned', 'approved', 'withdrawn')),
  proposed_by_member_id text not null references public.members(member_id),
  proposed_at          timestamptz not null default now(),
  hr_approved_by       text references public.members(member_id),
  hr_approved_at       timestamptz,
  hr_note              text check (hr_note is null or length(hr_note) <= 500),
  io_approved_by       text references public.members(member_id),
  io_approved_at       timestamptz,
  io_note              text check (io_note is null or length(io_note) <= 500),
  return_reason        text,
  returned_by_side     text check (returned_by_side is null or returned_by_side in ('hr', 'io')),
  template_id          text references public.workflow_templates(template_id),
  decided_at           timestamptz,
  updated_at           timestamptz not null default now(),
  constraint workflow_approved_has_template check (status <> 'approved' or (template_id is not null and hr_approved_by is not null and io_approved_by is not null)),
  constraint workflow_two_approvers check (hr_approved_by is null or io_approved_by is null or hr_approved_by <> io_approved_by)
);
create index workflow_proposals_status_idx on public.workflow_proposals (status, department_id);

create table public.workflow_proposal_events (
  event_id        uuid primary key default gen_random_uuid(),
  proposal_id     text not null references public.workflow_proposals(proposal_id) on delete cascade,
  kind            text not null check (kind in ('proposed', 'hr_approved', 'io_approved', 'returned', 'revised', 'withdrawn', 'live')),
  actor_member_id text not null references public.members(member_id),
  note            text check (note is null or length(note) <= 500),
  created_at      timestamptz not null default now()
);
create index workflow_proposal_events_idx on public.workflow_proposal_events (proposal_id, created_at);

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows'));

-- ------------------------------------------------------------------- helpers --
create or replace function app.can_propose_workflow(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_department_head(p_department) or app.is_board()
$$;

create or replace function app.can_see_workflow_proposal(p_proposal text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workflow_proposals w where w.proposal_id = p_proposal and (
           w.proposed_by_member_id = app.current_member_id()
        or app.is_department_head(w.department_id)
        or app.has_role('hr_admin') or app.has_role('integrated_operations') or app.is_board()))
$$;

-- Validates and normalises the stages: [{label, hint?}], 2 to 8.
create or replace function app.clean_workflow_stages(p_stages jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare s jsonb; v_out jsonb := '[]'::jsonb; v_labels text[] := '{}'; v_label text;
begin
  if p_stages is null or jsonb_typeof(p_stages) <> 'array' or jsonb_array_length(p_stages) not between 2 and 8 then
    raise exception using errcode = 'P0001', message = 'WORKFLOW_STAGES_INVALID';
  end if;
  for s in select value from jsonb_array_elements(p_stages) loop
    if jsonb_typeof(s) <> 'object' then raise exception using errcode = 'P0001', message = 'WORKFLOW_STAGES_INVALID'; end if;
    v_label := app.clean_text(s->>'label', 2, 40, 'WORKFLOW_STAGE_LABEL_INVALID');
    if lower(v_label) = any (v_labels) then raise exception using errcode = 'P0001', message = 'WORKFLOW_STAGE_DUPLICATE'; end if;
    v_labels := v_labels || lower(v_label);
    v_out := v_out || jsonb_build_array(jsonb_build_object('label', v_label, 'hint', app.clean_text(coalesce(s->>'hint', ''), 0, 200, 'WORKFLOW_STAGE_HINT_INVALID')));
  end loop;
  return v_out;
end $$;

-- Validates and normalises the task fields: [{label, type: text|select|date, required?, hint?, options?}], up to 8.
-- Field names are generated (f1, f2, ...) so they are always safe keys.
create or replace function app.clean_workflow_fields(p_fields jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare f jsonb; v_out jsonb := '[]'::jsonb; v_n int := 0; v_type text; v_opts jsonb; o jsonb; v_clean_opts jsonb; v_label text; v_labels text[] := '{}'; v_field jsonb;
begin
  if p_fields is null then return '[]'::jsonb; end if;
  if jsonb_typeof(p_fields) <> 'array' or jsonb_array_length(p_fields) > 8 then
    raise exception using errcode = 'P0001', message = 'WORKFLOW_FIELDS_INVALID';
  end if;
  for f in select value from jsonb_array_elements(p_fields) loop
    if jsonb_typeof(f) <> 'object' then raise exception using errcode = 'P0001', message = 'WORKFLOW_FIELDS_INVALID'; end if;
    v_n := v_n + 1;
    v_label := app.clean_text(f->>'label', 2, 40, 'WORKFLOW_FIELD_LABEL_INVALID');
    if lower(v_label) = any (v_labels) then raise exception using errcode = 'P0001', message = 'WORKFLOW_FIELD_DUPLICATE'; end if;
    v_labels := v_labels || lower(v_label);
    v_type := coalesce(f->>'type', 'text');
    if v_type not in ('text', 'select', 'date') then raise exception using errcode = 'P0001', message = 'WORKFLOW_FIELD_TYPE_INVALID'; end if;
    v_field := jsonb_build_object('name', 'f' || v_n, 'label', v_label, 'type', v_type,
                                  'required', coalesce((f->>'required')::boolean, false));
    if coalesce(btrim(f->>'hint'), '') <> '' then
      v_field := v_field || jsonb_build_object('hint', app.clean_text(f->>'hint', 1, 120, 'WORKFLOW_FIELD_HINT_INVALID'));
    end if;
    if v_type = 'select' then
      v_opts := f->'options';
      if v_opts is null or jsonb_typeof(v_opts) <> 'array' or jsonb_array_length(v_opts) not between 2 and 10 then
        raise exception using errcode = 'P0001', message = 'WORKFLOW_FIELD_OPTIONS_INVALID';
      end if;
      v_clean_opts := '[]'::jsonb;
      for o in select value from jsonb_array_elements(v_opts) loop
        if jsonb_typeof(o) <> 'string' then raise exception using errcode = 'P0001', message = 'WORKFLOW_FIELD_OPTIONS_INVALID'; end if;
        v_clean_opts := v_clean_opts || to_jsonb(app.clean_text(o #>> '{}', 1, 40, 'WORKFLOW_FIELD_OPTIONS_INVALID'));
      end loop;
      v_field := v_field || jsonb_build_object('options', v_clean_opts);
    end if;
    v_out := v_out || jsonb_build_array(v_field);
  end loop;
  return v_out;
end $$;

create or replace function app.workflow_name_taken(p_name text, p_except text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workflow_templates where lower(name) = lower(p_name))
      or exists (select 1 from public.workflow_proposals where lower(name) = lower(p_name)
                  and status in ('pending', 'returned') and proposal_id is distinct from p_except)
$$;

create or replace function app.locked_workflow_proposal(p_proposal text)
returns public.workflow_proposals language plpgsql volatile security definer set search_path = '' as $$
declare v public.workflow_proposals;
begin
  select * into v from public.workflow_proposals where proposal_id = p_proposal for update;
  perform app.require(found and app.can_see_workflow_proposal(p_proposal), 'WORKFLOW_PROPOSAL_NOT_FOUND');
  return v;
end $$;

create or replace function app.role_holders(p_role text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null and ra.role_code = p_role
$$;

-- ----------------------------------------------------------------------- RLS --
alter table public.workflow_proposals enable row level security;
alter table public.workflow_proposal_events enable row level security;
create policy workflow_proposals_read on public.workflow_proposals for select to authenticated using (app.can_see_workflow_proposal(proposal_id));
create policy workflow_proposal_events_read on public.workflow_proposal_events for select to authenticated using (app.can_see_workflow_proposal(proposal_id));
grant select on public.workflow_proposals, public.workflow_proposal_events to authenticated;

-- ----------------------------------------------------------------------- API --
create or replace function api.propose_workflow(p_department_id text, p_name text, p_description text, p_submit_note text,
  p_stages jsonb, p_fields jsonb default '[]'::jsonb, p_use_when_approved boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_name text; v_id text; v_dept text;
begin
  select name into v_dept from public.departments where department_id = p_department_id and status = 'active';
  perform app.require(v_dept is not null, 'DEPARTMENT_NOT_AVAILABLE');
  perform app.require(app.can_propose_workflow(p_department_id), 'WORKFLOW_NOT_AUTHORISED');
  v_name := app.clean_text(p_name, 3, 60, 'WORKFLOW_NAME_REQUIRED');
  perform app.require(not app.workflow_name_taken(v_name, null), 'WORKFLOW_NAME_TAKEN');
  insert into public.workflow_proposals (department_id, name, description, submit_note, stages, fields, use_when_approved, proposed_by_member_id)
  values (p_department_id, v_name, app.clean_text(p_description, 10, 500, 'WORKFLOW_DESCRIPTION_REQUIRED'),
          app.clean_text(coalesce(p_submit_note, ''), 0, 300, 'WORKFLOW_SUBMIT_NOTE_INVALID'),
          app.clean_workflow_stages(p_stages), app.clean_workflow_fields(p_fields), coalesce(p_use_when_approved, true), v_actor)
  returning proposal_id into v_id;
  insert into public.workflow_proposal_events (proposal_id, kind, actor_member_id) values (v_id, 'proposed', v_actor);
  perform app.audit('work', 'workflow.proposed', null, v_id, p_department_id, v_name, '{}');
  perform app.notify(h, 'work', 'workflow.proposed', 'Workflow to approve: ' || left(v_name, 60),
                     v_dept || ' proposed a new workflow. HR and Integrated Operations both need to approve it.', 'workflows', v_id, 'high')
  from (select app.role_holders('hr_admin') union select app.role_holders('integrated_operations')) r(h) where h <> v_actor;
  return jsonb_build_object('ok', true, 'proposalId', v_id);
end $$;

create or replace function api.approve_workflow(p_proposal_id text, p_side text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.workflow_proposals; v_note text; v_template text; v_live boolean := false; s record; v_dept text;
begin
  v := app.locked_workflow_proposal(p_proposal_id);
  perform app.require(p_side in ('hr', 'io'), 'WORKFLOW_SIDE_INVALID');
  perform app.require(app.has_role(case p_side when 'hr' then 'hr_admin' else 'integrated_operations' end), 'WORKFLOW_APPROVAL_NOT_AUTHORISED');
  perform app.require(v.status = 'pending', 'WORKFLOW_NOT_PENDING');
  perform app.require(v.proposed_by_member_id <> v_actor, 'WORKFLOW_OWN_PROPOSAL');
  perform app.require(case p_side when 'hr' then v.hr_approved_by is null else v.io_approved_by is null end, 'WORKFLOW_ALREADY_APPROVED');
  perform app.require(v_actor is distinct from (case p_side when 'hr' then v.io_approved_by else v.hr_approved_by end), 'WORKFLOW_SECOND_APPROVER_NEEDED');
  v_note := nullif(app.clean_text(coalesce(p_note, ''), 0, 500, 'WORKFLOW_NOTE_INVALID'), '');
  if p_side = 'hr' then
    update public.workflow_proposals set hr_approved_by = v_actor, hr_approved_at = now(), hr_note = v_note, updated_at = now()
    where proposal_id = p_proposal_id returning * into v;
  else
    update public.workflow_proposals set io_approved_by = v_actor, io_approved_at = now(), io_note = v_note, updated_at = now()
    where proposal_id = p_proposal_id returning * into v;
  end if;
  insert into public.workflow_proposal_events (proposal_id, kind, actor_member_id, note) values (p_proposal_id, p_side || '_approved', v_actor, v_note);
  perform app.audit('work', 'workflow.' || p_side || '_approved', null, p_proposal_id, v.department_id, v_note, '{}');

  if v.hr_approved_by is not null and v.io_approved_by is not null then
    perform app.require(not exists (select 1 from public.workflow_templates where lower(name) = lower(v.name)), 'WORKFLOW_NAME_TAKEN');
    v_template := 'wf_' || lower(substr(v.proposal_id, 5));
    insert into public.workflow_templates (template_id, name, description, submit_note, fields, sort_order)
    values (v_template, v.name, v.description, v.submit_note, v.fields,
            100 + (select count(*) from public.workflow_templates)::int);
    for s in select value, ordinality from jsonb_array_elements(v.stages) with ordinality loop
      insert into public.workflow_stages (template_id, stage_id, label, hint, sort_order)
      values (v_template, 's' || s.ordinality, s.value->>'label', coalesce(s.value->>'hint', ''), s.ordinality::int);
    end loop;
    update public.workflow_proposals set status = 'approved', template_id = v_template, decided_at = now(), updated_at = now()
    where proposal_id = p_proposal_id;
    if v.use_when_approved then
      insert into public.department_workflows (department_id, template_id, set_by_member_id)
      values (v.department_id, v_template, v.proposed_by_member_id)
      on conflict (department_id) do update set template_id = excluded.template_id, set_by_member_id = excluded.set_by_member_id, set_at = now();
    end if;
    insert into public.workflow_proposal_events (proposal_id, kind, actor_member_id) values (p_proposal_id, 'live', v_actor);
    perform app.audit('work', 'workflow.live', null, p_proposal_id, v.department_id, v.name, jsonb_build_object('templateId', v_template, 'inUse', v.use_when_approved));
    select name into v_dept from public.departments where department_id = v.department_id;
    perform app.notify(n, 'work', 'workflow.live', 'Workflow approved: ' || left(v.name, 60),
                       case when v.use_when_approved then 'HR and Integrated Operations approved it. New ' || v_dept || ' tasks now follow it.'
                            else 'HR and Integrated Operations approved it. A department leader can now choose it.' end,
                       'workflows', p_proposal_id, 'high')
    from (select v.proposed_by_member_id union select app.department_heads(v.department_id)) x(n) where n <> v_actor;
    v_live := true;
  end if;
  return jsonb_build_object('ok', true, 'live', v_live, 'templateId', v_template);
end $$;

create or replace function api.return_workflow(p_proposal_id text, p_side text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.workflow_proposals; v_reason text;
begin
  v := app.locked_workflow_proposal(p_proposal_id);
  perform app.require(p_side in ('hr', 'io'), 'WORKFLOW_SIDE_INVALID');
  perform app.require(app.has_role(case p_side when 'hr' then 'hr_admin' else 'integrated_operations' end), 'WORKFLOW_APPROVAL_NOT_AUTHORISED');
  perform app.require(v.status = 'pending', 'WORKFLOW_NOT_PENDING');
  perform app.require(v.proposed_by_member_id <> v_actor, 'WORKFLOW_OWN_PROPOSAL');
  v_reason := app.clean_text(p_reason, 10, 500, 'WORKFLOW_REASON_REQUIRED');
  update public.workflow_proposals set status = 'returned', return_reason = v_reason, returned_by_side = p_side,
         hr_approved_by = null, hr_approved_at = null, hr_note = null, io_approved_by = null, io_approved_at = null, io_note = null, updated_at = now()
  where proposal_id = p_proposal_id;
  insert into public.workflow_proposal_events (proposal_id, kind, actor_member_id, note) values (p_proposal_id, 'returned', v_actor, v_reason);
  perform app.audit('work', 'workflow.returned', null, p_proposal_id, v.department_id, v_reason, jsonb_build_object('side', p_side));
  perform app.notify(v.proposed_by_member_id, 'work', 'workflow.returned', 'Workflow sent back: ' || left(v.name, 60), left(v_reason, 250),
                     'workflows', p_proposal_id, 'high');
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.revise_workflow(p_proposal_id text, p_name text, p_description text, p_submit_note text,
  p_stages jsonb, p_fields jsonb default '[]'::jsonb, p_use_when_approved boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.workflow_proposals; v_name text;
begin
  v := app.locked_workflow_proposal(p_proposal_id);
  perform app.require(v.proposed_by_member_id = v_actor or app.is_department_head(v.department_id), 'WORKFLOW_NOT_AUTHORISED');
  perform app.require(v.status in ('pending', 'returned'), 'WORKFLOW_NOT_OPEN');
  v_name := app.clean_text(p_name, 3, 60, 'WORKFLOW_NAME_REQUIRED');
  perform app.require(not app.workflow_name_taken(v_name, p_proposal_id), 'WORKFLOW_NAME_TAKEN');
  update public.workflow_proposals set name = v_name,
         description = app.clean_text(p_description, 10, 500, 'WORKFLOW_DESCRIPTION_REQUIRED'),
         submit_note = app.clean_text(coalesce(p_submit_note, ''), 0, 300, 'WORKFLOW_SUBMIT_NOTE_INVALID'),
         stages = app.clean_workflow_stages(p_stages), fields = app.clean_workflow_fields(p_fields),
         use_when_approved = coalesce(p_use_when_approved, true), status = 'pending',
         hr_approved_by = null, hr_approved_at = null, hr_note = null, io_approved_by = null, io_approved_at = null, io_note = null,
         updated_at = now()
  where proposal_id = p_proposal_id;
  insert into public.workflow_proposal_events (proposal_id, kind, actor_member_id) values (p_proposal_id, 'revised', v_actor);
  perform app.audit('work', 'workflow.revised', null, p_proposal_id, v.department_id, v_name, '{}');
  perform app.notify(h, 'work', 'workflow.proposed', 'Workflow changed: ' || left(v_name, 60),
                     'It was edited and needs both approvals again.', 'workflows', p_proposal_id, 'high')
  from (select app.role_holders('hr_admin') union select app.role_holders('integrated_operations')) r(h) where h <> v_actor;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.withdraw_workflow(p_proposal_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.workflow_proposals; v_reason text;
begin
  v := app.locked_workflow_proposal(p_proposal_id);
  perform app.require(v.proposed_by_member_id = v_actor or app.is_department_head(v.department_id), 'WORKFLOW_NOT_AUTHORISED');
  perform app.require(v.status in ('pending', 'returned'), 'WORKFLOW_NOT_OPEN');
  v_reason := app.clean_text(p_reason, 10, 500, 'WORKFLOW_REASON_REQUIRED');
  update public.workflow_proposals set status = 'withdrawn', decided_at = now(), updated_at = now() where proposal_id = p_proposal_id;
  insert into public.workflow_proposal_events (proposal_id, kind, actor_member_id, note) values (p_proposal_id, 'withdrawn', v_actor, v_reason);
  perform app.audit('work', 'workflow.withdrawn', null, p_proposal_id, v.department_id, v_reason, '{}');
  return jsonb_build_object('ok', true);
end $$;

-- Everything the Workflows page shows, with names, in one call.
create or replace function api.workflow_proposals()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return jsonb_build_object(
    'canApproveHr', app.has_role('hr_admin'),
    'canApproveIo', app.has_role('integrated_operations'),
    'proposeFor', coalesce((select jsonb_agg(jsonb_build_object('id', d.department_id, 'name', d.name) order by d.name)
                              from public.departments d where d.status = 'active' and app.can_propose_workflow(d.department_id)), '[]'::jsonb),
    'proposals', coalesce((select jsonb_agg(to_jsonb(w) || jsonb_build_object(
          'departmentName', d.name,
          'proposerName', pm.display_name,
          'hrApproverName', hm.display_name,
          'ioApproverName', im.display_name,
          'mine', w.proposed_by_member_id = v_actor,
          'canEdit', w.status in ('pending', 'returned') and (w.proposed_by_member_id = v_actor or app.is_department_head(w.department_id)),
          'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at, 'note', e.note, 'by', em.display_name) order by e.created_at)
                                from public.workflow_proposal_events e join public.members em on em.member_id = e.actor_member_id
                               where e.proposal_id = w.proposal_id), '[]'::jsonb))
        order by (w.status = 'pending') desc, w.updated_at desc)
      from public.workflow_proposals w
      join public.departments d on d.department_id = w.department_id
      join public.members pm on pm.member_id = w.proposed_by_member_id
      left join public.members hm on hm.member_id = w.hr_approved_by
      left join public.members im on im.member_id = w.io_approved_by
      where app.can_see_workflow_proposal(w.proposal_id)
        and (w.status in ('pending', 'returned') or w.updated_at > now() - interval '90 days')), '[]'::jsonb));
end $$;

do $$
declare f text;
begin
  foreach f in array array['api.propose_workflow(text, text, text, text, jsonb, jsonb, boolean)', 'api.approve_workflow(text, text, text)',
                           'api.return_workflow(text, text, text)', 'api.revise_workflow(text, text, text, text, jsonb, jsonb, boolean)',
                           'api.withdraw_workflow(text, text)', 'api.workflow_proposals()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['app.can_propose_workflow(text)', 'app.clean_workflow_stages(jsonb)', 'app.clean_workflow_fields(jsonb)',
                           'app.workflow_name_taken(text, text)', 'app.locked_workflow_proposal(text)', 'app.role_holders(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  execute 'revoke all on function app.can_see_workflow_proposal(text) from public, anon';
  execute 'grant execute on function app.can_see_workflow_proposal(text) to authenticated';
end $$;
