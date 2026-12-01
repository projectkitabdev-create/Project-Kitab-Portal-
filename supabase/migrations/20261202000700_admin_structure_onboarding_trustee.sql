-- =============================================================================
-- Migration 0700: Administration structure, onboarding template publishing,
-- and Trustee sign-off on major Council decisions.
--
-- Ported from the Apps Script build (feature reference, snapshot 2026-12-02):
--   AdministrationGovernance.gs  apiAdminSaveDivision, apiAdminSaveDepartment,
--                                adminGovDepartmentUsage_, apiAdminSaveOnboardingTemplate,
--                                adminGovReopenOnboardingRuns_, adminGovOnboardingTemplateId_
--   ExecutiveCouncil.gs          apiExecutiveTrusteeSignoffDecision
--
-- Same rules and error codes as the old build. Differences, all recorded in PARITY.md:
--   * Who may manage structure/templates: the old check lives in Administration.gs
--     (adminCanManageRegularMembers_, not supplied); here it is hr.members.manage,
--     the same capability that already governs invitations.
--   * No 400-member / 450-write ceiling when reopening onboarding runs: one SQL
--     statement updates every affected run inside the same transaction.
--   * The Trustee may also DECLINE a major decision (old: sign-off only), matching
--     the decline path the new build already has for appointments (audit DATA-005).
-- =============================================================================

-- Lower-case identifier used for division, department and onboarding item IDs.
create or replace function app.valid_slug(p_value text, p_max int, p_code text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text := lower(btrim(coalesce(p_value, '')));
begin
  if v = '' or length(v) > p_max or v !~ '^[a-z0-9]+(_[a-z0-9]+)*$' then
    raise exception using errcode = 'P0001', message = p_code;
  end if;
  return v;
end $$;

-- -----------------------------------------------------------------------------
-- Divisions (archive, never delete)
-- -----------------------------------------------------------------------------
create or replace function api.admin_save_division(
  p_mode text, p_division_id text, p_name text, p_grouping_type text, p_status text, p_sort_order int, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_id text; v_name text; v_reason text; v_status text := lower(coalesce(nullif(btrim(p_status), ''), 'active'));
  v_grouping text := coalesce(nullif(btrim(p_grouping_type), ''), 'division');
  v_existing public.divisions;
begin
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_GOV_NOT_AUTHORISED');
  v_id := app.valid_slug(p_division_id, 60, 'ADMIN_STRUCTURE_ID_INVALID');
  perform app.require(lower(coalesce(p_mode, '')) in ('create', 'update'), 'ADMIN_STRUCTURE_MODE_INVALID');
  v_name := app.clean_text(p_name, 3, 120, 'ADMIN_STRUCTURE_NAME_INVALID');
  perform app.require(v_status in ('active', 'inactive'), 'ADMIN_STRUCTURE_STATUS_INVALID');
  perform app.require(v_grouping in ('division', 'separate_division', 'administrative_grouping'), 'ADMIN_GROUPING_TYPE_INVALID');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  perform app.require(coalesce(p_sort_order, 0) between 0 and 999, 'ADMIN_SORT_ORDER_INVALID');

  select * into v_existing from public.divisions where division_id = v_id for update;
  -- Check existence through the fetched row, not FOUND: every PERFORM resets FOUND.
  perform app.require(not (lower(p_mode) = 'create' and v_existing.division_id is not null), 'ADMIN_STRUCTURE_ID_EXISTS');
  perform app.require(not (lower(p_mode) = 'update' and v_existing.division_id is null), 'ADMIN_STRUCTURE_RECORD_NOT_FOUND');
  if v_status <> 'active' then
    perform app.require(not exists (select 1 from public.departments where division_id = v_id and status = 'active'),
                        'ADMIN_DIVISION_HAS_ACTIVE_DEPARTMENTS');
  end if;

  insert into public.divisions (division_id, name, grouping_type, status, sort_order)
  values (v_id, v_name, v_grouping, v_status, coalesce(p_sort_order, 0))
  on conflict (division_id) do update
     set name = excluded.name, grouping_type = excluded.grouping_type, status = excluded.status,
         sort_order = excluded.sort_order, updated_at = now();
  perform app.audit('administration', case when v_existing.division_id is null then 'admin.division_created' else 'admin.division_updated' end,
                    null, v_id, null, v_reason, jsonb_build_object('name', v_name, 'status', v_status, 'groupingType', v_grouping));
  return jsonb_build_object('ok', true, 'id', v_id, 'status', v_status);
end $$;

-- -----------------------------------------------------------------------------
-- Departments (archive, never delete)
-- -----------------------------------------------------------------------------

-- What still depends on a department. Mirrors adminGovDepartmentUsage_: open work
-- includes open campaign workstreams; campaigns count unless completed or cancelled.
create or replace function app.department_usage(p_department text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'activeMembers', (select count(*) from public.member_departments md
                        join public.members m on m.member_id = md.member_id and m.status = 'active'
                       where md.department_id = p_department),
    'openAssignments', (select count(*) from public.work_assignments
                         where department_id = p_department and status not in ('approved', 'cancelled'))
                     + (select count(*) from public.campaign_workstreams
                         where department_id = p_department and status <> 'completed'),
    'activeCampaigns', (select count(*) from public.campaign_departments cd
                          join public.campaigns c on c.campaign_id = cd.campaign_id
                         where cd.department_id = p_department and c.status not in ('completed', 'cancelled')),
    'workstreams', (select count(*) from public.campaign_workstreams where department_id = p_department))
$$;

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
    perform app.require(not (v_in_use and v_moving), 'ADMIN_DEPARTMENT_STRUCTURE_IN_USE');
  end if;

  insert into public.departments (department_id, division_id, name, description, status, sort_order)
  values (v_id, p_division_id, v_name, v_description, v_status, coalesce(p_sort_order, 0))
  on conflict (department_id) do update
     set division_id = excluded.division_id, name = excluded.name, description = excluded.description,
         status = excluded.status, sort_order = excluded.sort_order, updated_at = now();
  perform app.audit('administration', case when v_existing.department_id is null then 'admin.department_created' else 'admin.department_updated' end,
                    null, v_id, v_id, v_reason,
                    jsonb_build_object('name', v_name, 'divisionId', p_division_id, 'status', v_status, 'impact', v_impact));
  return jsonb_build_object('ok', true, 'id', v_id, 'status', v_status, 'impact', v_impact);
end $$;

-- -----------------------------------------------------------------------------
-- Onboarding template publishing (with reopening of affected member runs)
-- -----------------------------------------------------------------------------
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
  c_roles constant text[] := array['department_manager', 'department_director', 'acting_manager', 'integrated_operations',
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

-- -----------------------------------------------------------------------------
-- Trustee sign-off on major Council decisions (apiExecutiveTrusteeSignoffDecision)
-- -----------------------------------------------------------------------------
create or replace function api.trustee_decide_decision(p_decision_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.council_decisions; v_note text; v_next text;
begin
  perform app.require(app.has_role('managing_trustee') and app.has_capability('executive.major_decision.signoff'), 'EXEC_TRUSTEE_SIGNOFF_REQUIRED');
  perform app.require(p_decision in ('approve', 'reject'), 'EXEC_DECISION_INVALID');
  v_note := app.clean_text(p_note, 10, 1000, 'EXEC_REVIEW_NOTE_REQUIRED');
  select * into v_d from public.council_decisions where decision_id = p_decision_id for update;
  perform app.require(found and v_d.status = 'awaiting_trustee_signoff', 'EXEC_TRUSTEE_SIGNOFF_NOT_PENDING');
  perform app.require(v_d.requested_by_member_id <> v_actor, 'EXEC_SELF_REVIEW_BLOCKED');
  v_next := case when p_decision = 'approve' then 'approved' else 'not_approved' end;
  update public.council_decisions
     set status = v_next, trustee_signed_by_member_id = v_actor, trustee_signed_at = now(), trustee_note = v_note
   where decision_id = p_decision_id;
  perform app.audit('executive_council',
                    case when v_next = 'approved' then 'executive.major_decision_trustee_signed' else 'executive.major_decision_trustee_declined' end,
                    null, p_decision_id, null, v_note);
  perform app.notify(v_d.requested_by_member_id, 'executive',
                     case when v_next = 'approved' then 'executive.major_decision_approved' else 'executive.major_decision_declined' end,
                     case when v_next = 'approved' then 'Major decision received Trustee sign-off' else 'Major decision declined by the Trustee' end,
                     '"' || left(v_d.title, 110) || '" ' || case when v_next = 'approved' then 'has received final sign-off.' else 'did not receive final sign-off.' end,
                     'executive', p_decision_id, 'high');
  return jsonb_build_object('ok', true, 'status', v_next);
end $$;

-- -----------------------------------------------------------------------------
-- Grants: signed-in users call api.* only; helpers are internal.
-- -----------------------------------------------------------------------------
revoke all on function api.admin_save_division(text, text, text, text, text, int, text) from public, anon;
revoke all on function api.admin_save_department(text, text, text, text, text, text, int, text) from public, anon;
revoke all on function api.admin_publish_onboarding_template(text, text, text, text, jsonb, boolean, text) from public, anon;
revoke all on function api.trustee_decide_decision(text, text, text) from public, anon;
grant execute on function api.admin_save_division(text, text, text, text, text, int, text) to authenticated;
grant execute on function api.admin_save_department(text, text, text, text, text, text, int, text) to authenticated;
grant execute on function api.admin_publish_onboarding_template(text, text, text, text, jsonb, boolean, text) to authenticated;
grant execute on function api.trustee_decide_decision(text, text, text) to authenticated;
revoke all on function app.valid_slug(text, int, text) from public, anon;
grant execute on function app.valid_slug(text, int, text) to authenticated;
revoke all on function app.department_usage(text) from public, anon, authenticated;
