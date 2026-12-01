-- =============================================================================
-- Migration 1000: role (access) template changes, with Council approval.
--
-- Ported from AdministrationGovernance.gs: apiAdminSaveAccessTemplate,
-- apiAdminRequestAppointedAccessTemplate, apiAdminReviewAppointedAccessRequest,
-- adminGovAllowedCapabilitiesForRole_, adminGovValidateTemplateCapabilities_.
--
-- Decision D1 (confirmed) changes the meaning: there are no per-member capability
-- lists; a role's template IS the access of everyone holding that role. In the old
-- build saving a template changed nobody until it was applied, and changing an
-- appointed member's access needed a Council approver other than the requester.
-- To keep that guarantee here, EVERY template change is a request (HR or Council),
-- applied only when a DIFFERENT Council voter approves it. Unchanged from the old
-- build: the per-role allow-list, core member permissions that cannot be removed,
-- the locked Executive Council template, reasons/notes of 10+ characters, and the
-- same error codes. "Apply a template to one member" has no equivalent under D1.
-- =============================================================================

-- adminGovAllowedCapabilitiesForRole_: which capabilities each role template may ever hold.
create table public.role_allowed_capabilities (
  role_code       text not null references public.role_definitions(role_code),
  capability_code text not null references public.capabilities(capability_code),
  primary key (role_code, capability_code)
);
alter table public.role_allowed_capabilities enable row level security;
create policy member_read on public.role_allowed_capabilities for select to authenticated using (app.is_active_member());
grant select on public.role_allowed_capabilities to authenticated;

-- The allow-list is catalogue data that depends on the seeded roles and capabilities.
-- Migrations run before seed.sql on a brand-new project, so the data lives in this one
-- function: called here when the catalogue already exists (an existing project) and
-- again at the end of seed.sql (a new project). Safe to call repeatedly.
create or replace function app.seed_role_allowed_capabilities()
returns void language plpgsql volatile set search_path = '' as $fn$
begin
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select 'regular_member', capability_code from public.capabilities where regular_allowed
  on conflict do nothing;
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select r, c from unnest(array['department_manager', 'department_director', 'acting_manager']) r,
                 unnest(array['work.read.department', 'work.assign.department', 'work.review.department', 'volunteer.hours.review.department']) c
  on conflict do nothing;
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select 'hr_admin', c from unnest(array['hr.members.read', 'hr.members.manage', 'hr.tiers.manage', 'hr.onboarding.read',
    'hr.onboarding.review', 'hr.audit.read', 'hr.volunteering.read', 'hr.volunteering.manage']) c
  on conflict do nothing;
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select 'integrated_operations', c from unnest(array['operations.read.all', 'operations.analytics.read', 'work.read.all',
    'work.analytics.all', 'volunteer.hours.review.managers']) c
  on conflict do nothing;
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select 'campaigns_leadership', c from unnest(array['campaigns.read.all', 'campaigns.manage']) c
  on conflict do nothing;
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select r, c from unnest(array['executive_council', 'managing_trustee']) r,
                 unnest(array['admin.members.read', 'admin.members.manage', 'hr.members.read', 'hr.members.manage',
    'hr.tiers.manage', 'hr.onboarding.read', 'hr.onboarding.review', 'hr.audit.read', 'hr.volunteering.read', 'hr.volunteering.manage',
    'operations.read.all', 'operations.analytics.read', 'work.read.all', 'work.analytics.all', 'work.assign.all', 'work.review.all',
    'campaigns.read.all', 'campaigns.manage', 'volunteer.hours.review.managers', 'volunteer.hours.review.executive']) c
  on conflict do nothing;
  insert into public.role_allowed_capabilities (role_code, capability_code) values ('managing_trustee', 'executive.major_decision.signoff')
  on conflict do nothing;
end $fn$;
revoke all on function app.seed_role_allowed_capabilities() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from public.role_definitions) then perform app.seed_role_allowed_capabilities(); end if;
end $$;

-- Requests may also rename a template or change its description (old template editor).
alter table public.role_template_change_requests
  add column proposed_name text check (proposed_name is null or length(proposed_name) between 3 and 100),
  add column proposed_description text check (proposed_description is null or length(proposed_description) between 10 and 500);
create unique index role_template_one_pending_uq on public.role_template_change_requests (role_code) where status = 'pending_approval';

-- adminGovValidateTemplateCapabilities_
create or replace function app.validate_template_capabilities(p_role text, p_codes text[])
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare v text[] := array(select distinct btrim(c) from unnest(coalesce(p_codes, '{}')) c where btrim(c) <> '' order by 1);
begin
  perform app.require(p_codes is not null and cardinality(p_codes) <= 40, 'ADMIN_CAPABILITY_LIST_INVALID');
  perform app.require(not exists (select 1 from unnest(v) c
                                   where not exists (select 1 from public.role_allowed_capabilities a
                                                      where a.role_code = p_role and a.capability_code = c)),
                      'ADMIN_CAPABILITY_NOT_ALLOWED_FOR_ROLE');
  if p_role = 'regular_member' then
    perform app.require(not exists (select 1 from public.capabilities k where k.regular_allowed and not (k.capability_code = any (v))),
                        'ADMIN_REGULAR_BASE_CAPABILITY_REQUIRED');
  end if;
  return v;
end $$;

create or replace function api.admin_request_role_template_change(
  p_role_code text, p_capability_codes text[], p_name text, p_description text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_role public.role_definitions; v_caps text[]; v_reason text;
  v_name text; v_description text; v_id text;
begin
  -- adminGovRequireManage_ (HR); Council members hold the same capability.
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_GOV_NOT_AUTHORISED');
  select * into v_role from public.role_definitions where role_code = p_role_code;
  perform app.require(v_role.role_code is not null, 'ADMIN_TEMPLATE_NOT_FOUND');
  perform app.require(p_role_code <> 'executive_council', 'ADMIN_EXECUTIVE_TEMPLATE_LOCKED');
  perform app.require(not app.has_role(p_role_code) or p_role_code = 'regular_member', 'ADMIN_ACCESS_SELF_CHANGE_BLOCKED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  v_name := nullif(app.clean_text(coalesce(p_name, ''), 0, 100, 'ADMIN_TEMPLATE_NAME_INVALID'), '');
  perform app.require(v_name is null or length(v_name) >= 3, 'ADMIN_TEMPLATE_NAME_INVALID');
  v_description := nullif(app.clean_text(coalesce(p_description, ''), 0, 500, 'ADMIN_TEMPLATE_DESCRIPTION_INVALID'), '');
  perform app.require(v_description is null or length(v_description) >= 10, 'ADMIN_TEMPLATE_DESCRIPTION_INVALID');
  v_caps := app.validate_template_capabilities(p_role_code, p_capability_codes);
  perform app.require(not exists (select 1 from public.role_template_change_requests where role_code = p_role_code and status = 'pending_approval'),
                      'ADMIN_ACCESS_REQUEST_ALREADY_PENDING');
  insert into public.role_template_change_requests (role_code, base_template_version, proposed_capability_codes, proposed_name,
                                                    proposed_description, requested_by_member_id, reason)
  values (p_role_code, v_role.template_version, v_caps, v_name, v_description, v_actor, v_reason)
  returning request_id into v_id;
  perform app.audit('administration', 'admin.role_template_change_requested', null, v_id, null, v_reason,
                    jsonb_build_object('roleCode', p_role_code, 'capabilityCount', cardinality(v_caps), 'baseVersion', v_role.template_version));
  perform app.notify(c, 'administration', 'access.template_change_pending', 'Role permission change awaiting Council review',
                     'A change to the ' || v_role.name || ' permission template needs Council approval.', 'administration', v_id, 'high')
  from app.council_member_ids() c where c <> v_actor;
  return jsonb_build_object('ok', true, 'requestId', v_id, 'status', 'pending_approval', 'capabilityCount', cardinality(v_caps));
end $$;

create or replace function api.council_review_role_template_change(p_request_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_r public.role_template_change_requests; v_role public.role_definitions; v_note text;
  v_caps text[]; v_status text;
begin
  -- adminGovRequireExecutive_: an Executive Council voter.
  perform app.require(app.is_council_voter(), 'ADMIN_GOV_EXECUTIVE_APPROVAL_REQUIRED');
  perform app.require(lower(coalesce(p_decision, '')) in ('approve', 'reject'), 'ADMIN_ACCESS_DECISION_INVALID');
  v_note := app.clean_text(p_note, 10, 1000, 'ADMIN_ACCESS_REVIEW_NOTE_REQUIRED');
  select * into v_r from public.role_template_change_requests where request_id = p_request_id for update;
  perform app.require(v_r.request_id is not null and v_r.status = 'pending_approval', 'ADMIN_ACCESS_REQUEST_NOT_PENDING');
  perform app.require(v_r.requested_by_member_id <> v_actor, 'ADMIN_ACCESS_REQUEST_SELF_REVIEW_BLOCKED');
  perform app.require(not app.has_role(v_r.role_code) or v_r.role_code = 'regular_member', 'ADMIN_ACCESS_SELF_CHANGE_BLOCKED');
  select * into v_role from public.role_definitions where role_code = v_r.role_code for update;
  v_status := case when lower(p_decision) = 'approve' then 'approved' else 'rejected' end;

  if v_status = 'approved' then
    perform app.require(v_role.template_version = v_r.base_template_version, 'ADMIN_ACCESS_ROLE_CHANGED_REFRESH_REQUIRED');
    v_caps := app.validate_template_capabilities(v_r.role_code, v_r.proposed_capability_codes);  -- re-check against today's rules
    delete from public.role_capabilities where role_code = v_r.role_code and capability_code <> all (v_caps);
    insert into public.role_capabilities (role_code, capability_code) select v_r.role_code, c from unnest(v_caps) c on conflict do nothing;
    update public.role_definitions
       set template_version = template_version + 1, name = coalesce(v_r.proposed_name, name),
           description = coalesce(v_r.proposed_description, description), updated_at = now(), updated_by_member_id = v_actor
     where role_code = v_r.role_code;
  end if;
  update public.role_template_change_requests
     set status = v_status, reviewed_by_member_id = v_actor, reviewed_at = now(), review_note = v_note
   where request_id = p_request_id;

  perform app.audit('administration', 'admin.role_template_change_' || v_status, null, p_request_id, null, v_note,
                    jsonb_build_object('roleCode', v_r.role_code, 'requesterMemberId', v_r.requested_by_member_id,
                                       'newVersion', case when v_status = 'approved' then v_role.template_version + 1 end));
  perform app.notify(v_r.requested_by_member_id, 'administration', 'access.template_change_' || v_status,
                     case when v_status = 'approved' then 'Role permission change approved' else 'Role permission change declined' end,
                     case when v_status = 'approved' then 'The ' || v_role.name || ' template was updated after Council review.'
                          else 'The requested change to ' || v_role.name || ' was not approved. Review the Council note.' end,
                     'administration', p_request_id, case when v_status = 'approved' then 'normal' else 'high' end);
  if v_status = 'approved' then
    perform app.notify(ra.member_id, 'administration', 'access.appointed_change_approve', 'Your role access was updated',
                       'The permissions of your ' || v_role.name || ' role were updated after Executive Council review.', 'profile', p_request_id)
    from (select distinct member_id from public.role_assignments where role_code = v_r.role_code and revoked_at is null
            and v_r.role_code <> 'regular_member') ra;
  end if;
  return jsonb_build_object('ok', true, 'status', v_status);
end $$;

revoke all on function api.admin_request_role_template_change(text, text[], text, text, text) from public, anon;
grant execute on function api.admin_request_role_template_change(text, text[], text, text, text) to authenticated;
revoke all on function api.council_review_role_template_change(text, text, text) from public, anon;
grant execute on function api.council_review_role_template_change(text, text, text) to authenticated;
revoke all on function app.validate_template_capabilities(text, text[]) from public, anon, authenticated;
