-- =============================================================================
-- Organisation leads read every department (owner decision, 14 Dec 2026).
--
-- Organisation leads are the Executive Council, Integrated Operations (including
-- the Integrated Operations Director), the campaigns_leadership role and HR
-- (hr_admin). They can now read every department's board and records:
--   * tasks and department rosters on every department board (work.read.all, now
--     also held by the Integrated Operations Director);
--   * department requests, issues (except people issues, which stay with HR, the
--     Council and the department's own HR), workflow proposals, KPI items and
--     monthly reports;
--   * the content calendar, the partner register (with contacts), the places
--     register and campaigns.
-- Reading does not add any right to approve, assign, review or edit: those checks
-- are separate and unchanged. Private HR records (leave, check-ins, conduct notes,
-- complaints, onboarding, volunteering and internship records) stay with HR and
-- the Council. Posting in every message group is the messaging migration's job.
--
-- Role groups and role templates normally change through the Council (migration
-- 1000). This change was decided by the owner directly, so it is applied here and
-- audited. As in migration 4700, the grants live in a function that seed.sql calls
-- again for a brand-new project. Safe to call repeatedly.
-- =============================================================================

create or replace function app.is_org_lead(p_member text default app.current_member_id())
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and app.member_holds_role(p_member, array['executive_council', 'integrated_operations',
                                               'integrated_operations_director', 'campaigns_leadership', 'hr_admin'])
$$;
revoke all on function app.is_org_lead(text) from public;
grant execute on function app.is_org_lead(text) to authenticated;

create or replace function app.seed_org_lead_access(p_audit boolean default false)
returns void language plpgsql volatile set search_path = '' as $fn$
declare v_groups int; v_caps int;
begin
  insert into public.role_groups (group_code, role_code)
  select g, r from (values
    ('partner_reader', 'campaigns_leadership'),
    ('places_reader', 'campaigns_leadership'),
    ('kpi_report_reader', 'integrated_operations'),
    ('kpi_report_reader', 'integrated_operations_director'),
    ('kpi_report_reader', 'campaigns_leadership')) v(g, r)
  where not exists (select 1 from public.role_groups x where x.group_code = v.g and x.role_code = v.r);
  get diagnostics v_groups = row_count;

  insert into public.role_allowed_capabilities (role_code, capability_code)
  select d.role_code, c.cap from public.role_definitions d
  join (values ('integrated_operations_director', 'work.read.all'),
               ('integrated_operations', 'campaigns.read.all'),
               ('integrated_operations_director', 'campaigns.read.all'),
               ('hr_admin', 'campaigns.read.all')) c(role, cap) on c.role = d.role_code
  on conflict do nothing;
  insert into public.role_capabilities (role_code, capability_code)
  select d.role_code, c.cap from public.role_definitions d
  join (values ('integrated_operations_director', 'work.read.all'),
               ('integrated_operations', 'campaigns.read.all'),
               ('integrated_operations_director', 'campaigns.read.all'),
               ('hr_admin', 'campaigns.read.all')) c(role, cap) on c.role = d.role_code
  on conflict do nothing;
  get diagnostics v_caps = row_count;

  -- A brand-new project has no roles yet: nothing to audit until seed.sql runs.
  if p_audit and exists (select 1 from public.role_definitions) and (v_groups > 0 or v_caps > 0) then
    insert into public.audit_log (module, event_type, reason, details)
    values ('administration', 'role_template.changed',
            'Owner decision 14 Dec 2026: organisation leads read every department.',
            jsonb_build_object('roleGroupsAdded', v_groups, 'capabilitiesAdded', v_caps,
                               'source', 'migration 20261214008400'));
  end if;
end $fn$;
revoke all on function app.seed_org_lead_access(boolean) from public, authenticated;

select app.seed_org_lead_access(true);

-- Campaigns: organisation leads read; managing still needs campaigns.manage and a campaigns role.
create or replace function app.require_campaigns(p_manage boolean)
returns text language plpgsql stable security definer set search_path = '' as $function$
declare v_actor text := app.require_member(); v_read boolean;
begin
  v_read := (select member_type = 'appointed_role' from public.members where member_id = v_actor)
            and (app.has_role('campaigns_leadership') or (app.has_role('executive_council') or app.has_role('managing_trustee')))
            and app.has_capability('campaigns.read.all');
  if p_manage then
    perform app.require(v_read and app.has_capability('campaigns.manage'), 'CAMPAIGNS_MANAGE_NOT_AUTHORISED');
  else
    perform app.require(v_read or (app.is_org_lead() and app.has_capability('campaigns.read.all')), 'CAMPAIGNS_NOT_AUTHORISED');
  end if;
  return v_actor;
end $function$;

CREATE OR REPLACE FUNCTION app.content_reader(p_member text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.is_org_lead(p_member) or (
  p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (exists (select 1 from public.member_departments md where md.member_id = p_member
                     and md.department_id = any (app.content_departments()))
          or exists (select 1 from unnest(app.content_departments()) d where app.member_in_group(p_member, 'department_head', d))
          or app.member_in_group(p_member, 'board')))
$function$;

CREATE OR REPLACE FUNCTION app.kpi_can_read_item(p_item text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.is_org_lead() or (
  exists (select 1 from public.kpi_items i where i.item_id = p_item
                   and (i.member_id = app.current_member_id()
                        or app.kpi_can_review(app.current_member_id(), i.member_id, i.role_code, i.department_id))))
$function$;

CREATE OR REPLACE FUNCTION app.can_see_workflow_proposal(p_proposal text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.is_org_lead() or (
  exists (select 1 from public.workflow_proposals w where w.proposal_id = p_proposal and (
           w.proposed_by_member_id = app.current_member_id()
        or app.is_department_head(w.department_id)
        or app.has_role('hr_admin') or app.has_role('integrated_operations') or app.is_board())))
$function$;

CREATE OR REPLACE FUNCTION app.can_see_issue(p_issue text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.issues i where i.issue_id = p_issue and (
           i.raised_by_member_id = app.current_member_id()
        or app.is_department_head(i.department_id)
        or app.has_role('integrated_operations') or app.is_io_director()
        or app.is_board()
        or (app.is_org_lead() and i.category <> 'people')
        or (i.category = 'people' and app.has_role('hr_admin'))
        or (i.category = 'people' and app.has_department_capability('hr.department.members', i.department_id))))
$function$;
