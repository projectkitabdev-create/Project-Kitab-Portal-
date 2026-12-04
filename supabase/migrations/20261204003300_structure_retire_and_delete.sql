-- =============================================================================
-- Migration 3300: Retiring departments and deleting unused structure.
--
-- * app.retire_department(old, new): takes a department out of the structure.
--   - With a NEW department: everything that pointed at OLD (members, roles,
--     pending invitations, work, requests, drives, issues, workflows, leave,
--     campaigns, volunteering) is moved to NEW, then OLD is deleted.
--   - Without one: OLD's work and records are deleted (as the practice remover
--     does), member links and department roles are removed, leave keeps its
--     record without a department, and OLD is deleted.
--   A pending invitation that would be left with no department stops the whole
--   change (STRUCTURE_INVITATION_WOULD_BE_EMPTY), so nobody invited loses access.
--   Audit entries stay: the audit log is append-only. Not callable from the website:
--   used by supabase/content/official_structure.sql, run once by the owner.
-- * api.admin_delete_division / api.admin_delete_department: HR (hr.members.manage)
--   may delete a division with no departments, or a department nothing has ever
--   used. Anything with history is archived instead (admin_save_* with inactive).
-- =============================================================================

create or replace function app.retire_department(p_old text, p_new text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ids text[]; v_templates text[]; v_division text;
begin
  select division_id into v_division from public.departments where department_id = p_old;
  if v_division is null then
    return jsonb_build_object('ok', true, 'retired', null);
  end if;
  if p_new is not null and not exists (select 1 from public.departments where department_id = p_new) then
    raise exception using errcode = 'P0001', message = 'STRUCTURE_TARGET_DEPARTMENT_MISSING';
  end if;
  if p_new = p_old then
    raise exception using errcode = 'P0001', message = 'STRUCTURE_TARGET_DEPARTMENT_MISSING';
  end if;

  -- Pending invitations first: they decide whether someone can still sign in.
  update public.member_invitations i
     set department_ids = x.ids,
         primary_department_id = case when i.primary_department_id = p_old then coalesce(p_new, x.ids[1]) else i.primary_department_id end
    from (select invitation_id,
                 array(select distinct d from unnest(case when p_new is null then array_remove(department_ids, p_old)
                                                          else array_replace(department_ids, p_old, p_new) end) d order by d) ids
            from public.member_invitations where status = 'invited' and p_old = any (department_ids)) x
   where i.invitation_id = x.invitation_id and cardinality(x.ids) > 0;
  if exists (select 1 from public.member_invitations where status = 'invited' and p_old = any (department_ids)) then
    raise exception using errcode = 'P0001', message = 'STRUCTURE_INVITATION_WOULD_BE_EMPTY';
  end if;

  if p_new is not null then
    -- Move everything across.
    insert into public.member_departments (member_id, department_id, assigned_at, assigned_by_member_id)
    select member_id, p_new, assigned_at, assigned_by_member_id from public.member_departments where department_id = p_old
    on conflict do nothing;
    delete from public.member_departments where department_id = p_old;
    update public.members set primary_department_id = p_new where primary_department_id = p_old;
    -- A role the member already holds in NEW is closed rather than duplicated.
    update public.role_assignments r set revoked_at = now()
     where r.department_id = p_old and r.revoked_at is null
       and exists (select 1 from public.role_assignments x where x.member_id = r.member_id and x.role_code = r.role_code
                     and x.department_id = p_new and x.revoked_at is null);
    update public.role_assignments set department_id = p_new where department_id = p_old;
    update public.work_assignments set department_id = p_new where department_id = p_old;
    update public.work_submissions set department_id = p_new where department_id = p_old;
    update public.volunteering_entries set department_id = p_new where department_id = p_old;
    update public.drives set department_id = p_new where department_id = p_old;
    update public.issues set department_id = p_new where department_id = p_old;
    update public.department_requests set from_department_id = p_new where from_department_id = p_old;
    update public.department_requests set to_department_id = p_new where to_department_id = p_old;
    update public.workflow_proposals set department_id = p_new where department_id = p_old;
    update public.leaves set department_id = p_new where department_id = p_old;
    if exists (select 1 from public.department_workflows where department_id = p_new) then
      delete from public.department_workflows where department_id = p_old;
    else
      update public.department_workflows set department_id = p_new where department_id = p_old;
    end if;
    insert into public.campaign_departments (campaign_id, department_id)
    select campaign_id, p_new from public.campaign_departments where department_id = p_old on conflict do nothing;
    update public.campaign_milestones set department_id = p_new where department_id = p_old;
    update public.campaign_workstreams set department_id = p_new where department_id = p_old;
    delete from public.campaign_departments where department_id = p_old;
  else
    -- Delete the department's work and records.
    select coalesce(array_agg(template_id), '{}') into v_templates from public.workflow_proposals where department_id = p_old and template_id is not null;
    select coalesce(array_agg(id), '{}') into v_ids from (
      select issue_id id from public.issues where department_id = p_old
      union all select request_id from public.department_requests where from_department_id = p_old or to_department_id = p_old
      union all select proposal_id from public.workflow_proposals where department_id = p_old
      union all select drive_id from public.drives where department_id = p_old
      union all select assignment_id from public.work_assignments where department_id = p_old) x;
    delete from public.notifications where related_record_id = any (v_ids);
    delete from public.volunteering_entries where department_id = p_old;
    delete from public.drives where department_id = p_old;
    delete from public.issues where department_id = p_old;
    delete from public.department_requests where from_department_id = p_old or to_department_id = p_old;
    delete from public.department_workflows where department_id = p_old;
    delete from public.work_submissions where department_id = p_old;
    delete from public.work_assignments where department_id = p_old;
    delete from public.workflow_proposals where department_id = p_old;
    delete from public.workflow_templates t where t.template_id = any (v_templates)
       and not exists (select 1 from public.department_workflows w where w.template_id = t.template_id);
    delete from public.campaign_milestones where department_id = p_old;
    delete from public.campaign_workstreams where department_id = p_old;
    delete from public.campaign_departments where department_id = p_old;
    update public.leaves set department_id = null where department_id = p_old;
    delete from public.role_assignments where department_id = p_old;
    delete from public.member_departments where department_id = p_old;
    update public.members set primary_department_id = null where primary_department_id = p_old;
  end if;

  delete from public.departments where department_id = p_old;
  delete from public.divisions d where d.division_id = v_division
     and not exists (select 1 from public.departments x where x.division_id = d.division_id);
  perform app.audit('administration', 'admin.department_retired', null, p_old, p_old, null,
                    jsonb_build_object('movedTo', p_new));
  return jsonb_build_object('ok', true, 'retired', p_old, 'movedTo', p_new);
end $$;
revoke all on function app.retire_department(text, text) from public, anon, authenticated;

-- Has anything ever pointed at this department? (Members, invitations of any status,
-- roles, work, records, campaigns, volunteering, leave.)
create or replace function app.department_has_history(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_departments where department_id = p_department)
      or exists (select 1 from public.members where primary_department_id = p_department)
      or exists (select 1 from public.member_invitations where p_department = any (department_ids))
      or exists (select 1 from public.role_assignments where department_id = p_department)
      or exists (select 1 from public.work_assignments where department_id = p_department)
      or exists (select 1 from public.volunteering_entries where department_id = p_department)
      or exists (select 1 from public.drives where department_id = p_department)
      or exists (select 1 from public.issues where department_id = p_department)
      or exists (select 1 from public.department_requests where from_department_id = p_department or to_department_id = p_department)
      or exists (select 1 from public.workflow_proposals where department_id = p_department)
      or exists (select 1 from public.department_workflows where department_id = p_department)
      or exists (select 1 from public.campaign_departments where department_id = p_department)
      or exists (select 1 from public.leaves where department_id = p_department)
$$;
revoke all on function app.department_has_history(text) from public, anon, authenticated;

create or replace function api.admin_delete_department(p_department_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text; v_row public.departments;
begin
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_GOV_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  select * into v_row from public.departments where department_id = p_department_id for update;
  perform app.require(v_row.department_id is not null, 'ADMIN_STRUCTURE_RECORD_NOT_FOUND');
  perform app.require(not app.department_has_history(p_department_id), 'ADMIN_DEPARTMENT_HAS_HISTORY');
  delete from public.departments where department_id = p_department_id;
  perform app.audit('administration', 'admin.department_deleted', null, p_department_id, p_department_id, v_reason,
                    jsonb_build_object('name', v_row.name, 'divisionId', v_row.division_id));
  return jsonb_build_object('ok', true, 'id', p_department_id);
end $$;

create or replace function api.admin_delete_division(p_division_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text; v_row public.divisions;
begin
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_GOV_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  select * into v_row from public.divisions where division_id = p_division_id for update;
  perform app.require(v_row.division_id is not null, 'ADMIN_STRUCTURE_RECORD_NOT_FOUND');
  perform app.require(not exists (select 1 from public.departments where division_id = p_division_id), 'ADMIN_DIVISION_HAS_DEPARTMENTS');
  delete from public.divisions where division_id = p_division_id;
  perform app.audit('administration', 'admin.division_deleted', null, p_division_id, null, v_reason,
                    jsonb_build_object('name', v_row.name));
  return jsonb_build_object('ok', true, 'id', p_division_id);
end $$;

revoke all on function api.admin_delete_department(text, text) from public, anon;
revoke all on function api.admin_delete_division(text, text) from public, anon;
grant execute on function api.admin_delete_department(text, text) to authenticated;
grant execute on function api.admin_delete_division(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Editing: a department may now move to another division while it has members or
-- work. A division is only a grouping, so nothing breaks; the move and what it
-- carried are recorded in the audit log. (Old build: blocked; see PARITY.md.)
-- Archiving a department in use stays blocked.
-- -----------------------------------------------------------------------------
create or replace function api.admin_save_department(
  p_mode text, p_department_id text, p_name text, p_division_id text, p_description text,
  p_status text, p_sort_order int, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_id text; v_name text; v_reason text; v_status text := lower(coalesce(nullif(btrim(p_status), ''), 'active'));
  v_description text := left(btrim(regexp_replace(coalesce(p_description, ''), '[\x00-\x1f\x7f]', ' ', 'g')), 500);
  v_existing public.departments; v_impact jsonb := jsonb_build_object('activeMembers', 0, 'openAssignments', 0, 'activeCampaigns', 0, 'workstreams', 0);
  v_archiving boolean; v_moving boolean; v_in_use boolean;
begin
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_GOV_NOT_AUTHORISED');
  v_id := app.valid_slug(p_department_id, 60, 'ADMIN_STRUCTURE_ID_INVALID');
  perform app.require(lower(coalesce(p_mode, '')) in ('create', 'update'), 'ADMIN_STRUCTURE_MODE_INVALID');
  v_name := app.clean_text(p_name, 3, 120, 'ADMIN_STRUCTURE_NAME_INVALID');
  perform app.require(v_status in ('active', 'inactive'), 'ADMIN_STRUCTURE_STATUS_INVALID');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  perform app.require(coalesce(p_sort_order, 0) between 0 and 999, 'ADMIN_SORT_ORDER_INVALID');
  perform app.require(exists (select 1 from public.divisions where division_id = p_division_id and status = 'active'),
                      'ADMIN_DIVISION_UNAVAILABLE');

  select * into v_existing from public.departments where department_id = v_id for update;
  -- Check existence through the fetched row, not FOUND: every PERFORM resets FOUND.
  perform app.require(not (lower(p_mode) = 'create' and v_existing.department_id is not null), 'ADMIN_STRUCTURE_ID_EXISTS');
  perform app.require(not (lower(p_mode) = 'update' and v_existing.department_id is null), 'ADMIN_STRUCTURE_RECORD_NOT_FOUND');

  v_archiving := v_status <> 'active' and (v_existing.department_id is null or v_existing.status = 'active');
  v_moving := v_existing.department_id is not null and v_existing.division_id <> p_division_id;
  if v_archiving or v_moving then
    v_impact := app.department_usage(v_id);
    v_in_use := (v_impact ->> 'activeMembers')::int > 0 or (v_impact ->> 'openAssignments')::int > 0
                or (v_impact ->> 'activeCampaigns')::int > 0;
    perform app.require(not (v_in_use and v_archiving), 'ADMIN_DEPARTMENT_IN_USE');
    -- Moving while in use is allowed: the impact is recorded below.
  end if;

  insert into public.departments (department_id, division_id, name, description, status, sort_order)
  values (v_id, p_division_id, v_name, v_description, v_status, coalesce(p_sort_order, 0))
  on conflict (department_id) do update
     set division_id = excluded.division_id, name = excluded.name, description = excluded.description,
         status = excluded.status, sort_order = excluded.sort_order, updated_at = now();
  perform app.audit('administration', case when v_existing.department_id is null then 'admin.department_created' else 'admin.department_updated' end,
                    null, v_id, v_id, v_reason,
                    jsonb_build_object('name', v_name, 'divisionId', p_division_id, 'fromDivisionId', v_existing.division_id,
                                       'status', v_status, 'impact', v_impact));
  return jsonb_build_object('ok', true, 'id', v_id, 'status', v_status, 'impact', v_impact);
end $$;
