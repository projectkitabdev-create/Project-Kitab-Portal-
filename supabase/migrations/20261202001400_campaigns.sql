-- =============================================================================
-- Migration 1400: Campaigns Division (ported from Campaigns.gs).
--
-- Portfolio-level planning: campaigns, milestones and departmental deliverables
-- (workstreams), each change recorded in campaign_activity and the audit log.
-- Personal tasks stay in My Work; this module never grants HR access.
--
-- Same rules and error codes as the old build:
--   * Read: an appointed Campaigns Leadership or Executive Council member with
--     campaigns.read.all. Change: also campaigns.manage.
--   * New campaigns start planning/ideation; a target date is required and cannot be
--     before the start date; 1–20 active participating departments.
--   * A milestone may name a department, a deliverable must; it must be participating.
--   * A department cannot leave a campaign while it owns a milestone or deliverable.
--   * Managers of a department are told when it receives a deliverable; the creator of a
--     deliverable is told when its status changes.
-- Difference (decision D7, confirmed): a campaign's STATUS may only move along
-- public.campaign_status_transitions (the old build accepted any status). Stage is free.
-- =============================================================================

-- campaignDate_: '' or null → null; otherwise a real YYYY-MM-DD date.
create or replace function app.campaign_date(p_value text)
returns date language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  if v = '' then return null; end if;
  if v !~ '^\d{4}-\d{2}-\d{2}$' then raise exception using errcode = 'P0001', message = 'CAMPAIGN_DATE_INVALID'; end if;
  begin
    if to_char(v::date, 'YYYY-MM-DD') <> v then raise exception using errcode = 'P0001', message = 'CAMPAIGN_DATE_INVALID'; end if;
    return v::date;
  exception when others then
    raise exception using errcode = 'P0001', message = 'CAMPAIGN_DATE_INVALID';
  end;
end $$;

-- campaignCleanText_ + campaignRequiredText_: strip control characters, trim, cut to max, require min.
create or replace function app.campaign_text(p_value text, p_max int, p_min int, p_code text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text := left(btrim(regexp_replace(coalesce(p_value, ''), '[\x00-\x1f\x7f]', '', 'g')), p_max);
begin
  if length(v) < p_min then raise exception using errcode = 'P0001', message = p_code; end if;
  return v;
end $$;

-- hasCampaignsRead_ / hasCampaignsManage_
create or replace function app.require_campaigns(p_manage boolean)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_read boolean;
begin
  v_read := (select member_type = 'appointed_role' from public.members where member_id = v_actor)
            and (app.has_role('campaigns_leadership') or app.has_role('executive_council'))
            and app.has_capability('campaigns.read.all');
  if p_manage then
    perform app.require(v_read and app.has_capability('campaigns.manage'), 'CAMPAIGNS_MANAGE_NOT_AUTHORISED');
  else
    perform app.require(v_read, 'CAMPAIGNS_NOT_AUTHORISED');
  end if;
  return v_actor;
end $$;

-- campaignValidateDepartments_: 1–20 distinct, all active.
create or replace function app.campaign_departments_valid(p_ids text[])
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare v text[] := array(select distinct btrim(x) from unnest(coalesce(p_ids, '{}')) x where btrim(x) <> '');
begin
  perform app.require(p_ids is not null and cardinality(p_ids) between 1 and 20 and cardinality(v) >= 1, 'CAMPAIGN_DEPARTMENT_LIST_INVALID');
  perform app.require((select count(*) from public.departments where department_id = any (v) and status = 'active') = cardinality(v),
                      'CAMPAIGN_DEPARTMENT_NOT_AVAILABLE');
  return v;
end $$;

create or replace function app.campaign_record(p_campaign text, p_event text, p_summary text, p_actor text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into public.campaign_activity (campaign_id, event_type, summary, actor_member_id)
  values (p_campaign, p_event, left(p_summary, 500), p_actor);
  update public.campaigns set updated_at = now(), updated_by_member_id = p_actor where campaign_id = p_campaign;
end $$;

-- -----------------------------------------------------------------------------
-- Campaigns
-- -----------------------------------------------------------------------------
create or replace function api.create_campaign(p_title text, p_summary text, p_start_date text, p_target_date text, p_department_ids text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_campaigns(true); v_title text; v_start date; v_target date; v_depts text[]; v_id text;
begin
  v_title := app.campaign_text(p_title, 120, 3, 'CAMPAIGN_TITLE_REQUIRED');
  v_start := app.campaign_date(p_start_date);
  v_target := app.campaign_date(p_target_date);
  perform app.require(v_target is not null, 'CAMPAIGN_TARGET_DATE_REQUIRED');
  perform app.require(v_start is null or v_target >= v_start, 'CAMPAIGN_DATE_RANGE_INVALID');
  v_depts := app.campaign_departments_valid(p_department_ids);
  insert into public.campaigns (title, summary, status, stage, start_date, target_date, created_by_member_id, updated_by_member_id)
  values (v_title, app.campaign_text(p_summary, 1500, 0, 'CAMPAIGN_SUMMARY_INVALID'), 'planning', 'ideation', v_start, v_target, v_actor, v_actor)
  returning campaign_id into v_id;
  insert into public.campaign_departments (campaign_id, department_id) select v_id, d from unnest(v_depts) d;
  perform app.campaign_record(v_id, 'campaign.created', 'Campaign created in the planning stage.', v_actor);
  perform app.audit('campaigns', 'campaign.created', null, v_id, null, 'Campaign created.', jsonb_build_object('title', v_title));
  return jsonb_build_object('ok', true, 'campaignId', v_id);
end $$;

-- p_changes may hold any of: title, summary, status, stage, startDate, targetDate, participatingDepartmentIds.
create or replace function api.update_campaign(p_campaign_id text, p_changes jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_campaigns(true); v_c public.campaigns; v jsonb := coalesce(p_changes, '{}'::jsonb);
  v_title text; v_summary text; v_status text; v_stage text; v_start date; v_target date; v_depts text[]; v_old_depts text[];
  v_changed text[] := '{}'; v_text text;
begin
  select * into v_c from public.campaigns where campaign_id = p_campaign_id for update;
  perform app.require(v_c.campaign_id is not null, 'CAMPAIGN_NOT_FOUND');
  v_title := v_c.title; v_summary := v_c.summary; v_status := v_c.status; v_stage := v_c.stage;
  v_start := v_c.start_date; v_target := v_c.target_date;
  v_old_depts := array(select department_id from public.campaign_departments where campaign_id = p_campaign_id order by 1);
  v_depts := v_old_depts;

  if v ? 'title' then v_title := app.campaign_text(v ->> 'title', 120, 3, 'CAMPAIGN_TITLE_REQUIRED'); end if;
  if v ? 'summary' then v_summary := app.campaign_text(v ->> 'summary', 1500, 0, 'CAMPAIGN_SUMMARY_INVALID'); end if;
  if v ? 'status' then
    v_text := lower(btrim(coalesce(v ->> 'status', '')));
    perform app.require(v_text in ('planning', 'active', 'on_hold', 'completed', 'cancelled'), 'CAMPAIGN_STATUS_OR_STAGE_INVALID');
    -- Decision D7: only the agreed lifecycle moves.
    perform app.require(v_text = v_c.status or exists (select 1 from public.campaign_status_transitions
                                                         where from_status = v_c.status and to_status = v_text), 'CAMPAIGN_STATUS_TRANSITION_INVALID');
    v_status := v_text;
  end if;
  if v ? 'stage' then
    v_text := lower(btrim(coalesce(v ->> 'stage', '')));
    perform app.require(v_text in ('ideation', 'planning', 'approval', 'execution', 'monitoring', 'evaluation', 'closed'), 'CAMPAIGN_STATUS_OR_STAGE_INVALID');
    v_stage := v_text;
  end if;
  if v ? 'startDate' then v_start := app.campaign_date(v ->> 'startDate'); end if;
  if v ? 'targetDate' then v_target := app.campaign_date(v ->> 'targetDate'); end if;
  perform app.require(v_target is not null, 'CAMPAIGN_TARGET_DATE_REQUIRED');
  perform app.require(v_start is null or v_target >= v_start, 'CAMPAIGN_DATE_RANGE_INVALID');
  if v ? 'participatingDepartmentIds' then
    perform app.require(jsonb_typeof(v -> 'participatingDepartmentIds') = 'array', 'CAMPAIGN_DEPARTMENT_LIST_INVALID');
    v_depts := array(select x from unnest(app.campaign_departments_valid(array(select jsonb_array_elements_text(v -> 'participatingDepartmentIds')))) x order by 1);
    -- campaignEnsureReferencedDepartmentsRemain_
    perform app.require(not exists (
      select 1 from (select department_id from public.campaign_milestones where campaign_id = p_campaign_id and department_id is not null
                     union select department_id from public.campaign_workstreams where campaign_id = p_campaign_id) r
       where r.department_id <> all (v_depts)), 'CAMPAIGN_DEPARTMENT_HAS_LINKED_DELIVERABLES');
  end if;

  if v_title is distinct from v_c.title then v_changed := v_changed || 'title'::text; end if;
  if v_summary is distinct from v_c.summary then v_changed := v_changed || 'summary'::text; end if;
  if v_status is distinct from v_c.status then v_changed := v_changed || 'status'::text; end if;
  if v_stage is distinct from v_c.stage then v_changed := v_changed || 'stage'::text; end if;
  if v_start is distinct from v_c.start_date then v_changed := v_changed || 'startDate'::text; end if;
  if v_target is distinct from v_c.target_date then v_changed := v_changed || 'targetDate'::text; end if;
  if v_depts is distinct from v_old_depts then v_changed := v_changed || 'participatingDepartmentIds'::text; end if;
  if cardinality(v_changed) = 0 then return jsonb_build_object('ok', true, 'unchanged', true); end if;

  update public.campaigns set title = v_title, summary = v_summary, status = v_status, stage = v_stage,
         start_date = v_start, target_date = v_target where campaign_id = p_campaign_id;
  if 'participatingDepartmentIds' = any (v_changed) then
    delete from public.campaign_departments where campaign_id = p_campaign_id and department_id <> all (v_depts);
    insert into public.campaign_departments (campaign_id, department_id) select p_campaign_id, d from unnest(v_depts) d on conflict do nothing;
  end if;
  perform app.campaign_record(p_campaign_id, 'campaign.updated', 'Campaign fields updated: ' || array_to_string(v_changed, ', '), v_actor);
  perform app.audit('campaigns', 'campaign.updated', null, p_campaign_id, null, 'Campaign fields updated: ' || array_to_string(v_changed, ', '),
                    jsonb_build_object('changed', to_jsonb(v_changed), 'status', v_status));
  return jsonb_build_object('ok', true, 'changed', to_jsonb(v_changed));
end $$;

-- -----------------------------------------------------------------------------
-- Milestones
-- -----------------------------------------------------------------------------
create or replace function api.create_campaign_milestone(p_campaign_id text, p_title text, p_description text, p_due_date text, p_department_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_campaigns(true); v_c public.campaigns; v_title text; v_dept text := nullif(btrim(coalesce(p_department_id, '')), ''); v_id text;
begin
  select * into v_c from public.campaigns where campaign_id = p_campaign_id for update;
  perform app.require(v_c.campaign_id is not null, 'CAMPAIGN_NOT_FOUND');
  v_title := app.campaign_text(p_title, 120, 3, 'CAMPAIGN_MILESTONE_TITLE_REQUIRED');
  perform app.require(v_dept is null or exists (select 1 from public.campaign_departments where campaign_id = p_campaign_id and department_id = v_dept),
                      'CAMPAIGN_DEPARTMENT_NOT_PARTICIPATING');
  insert into public.campaign_milestones (campaign_id, department_id, title, description, status, due_date, created_by_member_id, updated_by_member_id)
  values (p_campaign_id, v_dept, v_title, app.campaign_text(p_description, 800, 0, 'CAMPAIGN_DESCRIPTION_INVALID'), 'pending',
          app.campaign_date(p_due_date), v_actor, v_actor)
  returning milestone_id into v_id;
  perform app.campaign_record(p_campaign_id, 'milestone.created', 'Milestone added: ' || v_title, v_actor);
  perform app.audit('campaigns', 'campaign.milestone_created', null, p_campaign_id, v_dept, 'Milestone added: ' || v_title);
  return jsonb_build_object('ok', true, 'milestoneId', v_id);
end $$;

create or replace function api.update_campaign_milestone(p_campaign_id text, p_milestone_id text, p_status text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_campaigns(true); v_m public.campaign_milestones; v_status text := lower(btrim(coalesce(p_status, ''))); v_summary text;
begin
  select * into v_m from public.campaign_milestones where milestone_id = p_milestone_id for update;
  perform app.require(v_m.milestone_id is not null and v_m.campaign_id = p_campaign_id, 'CAMPAIGN_MILESTONE_NOT_FOUND');
  perform app.require(v_status in ('pending', 'in_progress', 'blocked', 'completed'), 'CAMPAIGN_STATUS_OR_STAGE_INVALID');
  update public.campaign_milestones set status = v_status, updated_at = now(), updated_by_member_id = v_actor where milestone_id = p_milestone_id;
  v_summary := 'Milestone status changed: ' || v_m.title || ' → ' || v_status;
  perform app.campaign_record(p_campaign_id, 'milestone.status_changed', v_summary, v_actor);
  perform app.audit('campaigns', 'campaign.milestone_status_changed', null, p_campaign_id, v_m.department_id, v_summary);
  return jsonb_build_object('ok', true, 'status', v_status);
end $$;

-- -----------------------------------------------------------------------------
-- Departmental deliverables (workstreams)
-- -----------------------------------------------------------------------------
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
  from app.members_with_capability('work.read.department', array['department_director', 'department_manager', 'acting_manager'], v_dept) r
  where r <> v_actor;
  return jsonb_build_object('ok', true, 'workstreamId', v_id);
end $$;

create or replace function api.update_campaign_workstream(p_campaign_id text, p_workstream_id text, p_status text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_campaigns(true); v_w public.campaign_workstreams; v_status text := lower(btrim(coalesce(p_status, ''))); v_summary text;
begin
  select * into v_w from public.campaign_workstreams where workstream_id = p_workstream_id for update;
  perform app.require(v_w.workstream_id is not null and v_w.campaign_id = p_campaign_id, 'CAMPAIGN_WORKSTREAM_NOT_FOUND');
  perform app.require(v_status in ('planned', 'in_progress', 'blocked', 'completed'), 'CAMPAIGN_STATUS_OR_STAGE_INVALID');
  update public.campaign_workstreams set status = v_status, updated_at = now(), updated_by_member_id = v_actor where workstream_id = p_workstream_id;
  v_summary := 'Department deliverable status changed: ' || v_w.title || ' → ' || v_status;
  perform app.campaign_record(p_campaign_id, 'workstream.status_changed', v_summary, v_actor);
  perform app.audit('campaigns', 'campaign.workstream_status_changed', null, p_campaign_id, v_w.department_id, v_summary);
  perform app.notify(v_w.created_by_member_id, 'campaigns', 'campaign.workstream_status_changed', 'Campaign deliverable status updated',
                     '"' || left(v_w.title, 100) || '" is now ' || replace(v_status, '_', ' ') || '.', 'campaigns', p_workstream_id)
  where v_w.created_by_member_id <> v_actor;
  return jsonb_build_object('ok', true, 'status', v_status);
end $$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'api.create_campaign(text, text, text, text, text[])', 'api.update_campaign(text, jsonb)',
    'api.create_campaign_milestone(text, text, text, text, text)', 'api.update_campaign_milestone(text, text, text)',
    'api.create_campaign_workstream(text, text, text, text, text)', 'api.update_campaign_workstream(text, text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['app.campaign_date(text)', 'app.campaign_text(text, int, int, text)', 'app.require_campaigns(boolean)',
                           'app.campaign_departments_valid(text[])', 'app.campaign_record(text, text, text, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
