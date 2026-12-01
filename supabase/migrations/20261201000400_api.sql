-- =============================================================================
-- Migration 0400: api.* write/workflow functions (the ONLY write path)
--
-- Conventions
--   * SECURITY DEFINER, `set search_path = ''`, fully-qualified names.
--   * The actor is always app.require_member(); never a parameter.
--   * Errors: raise P0001 with a stable CODE (client maps code → message).
--   * Rows being changed are locked with SELECT … FOR UPDATE, so concurrent
--     reviews/submissions serialise instead of overwriting each other.
--   * Each function = one transaction: data + audit + notifications commit together.
--
-- DRAFT COVERAGE: identity, HR, work, onboarding, volunteering review,
-- appointments/revocations, Council decisions, policy, notifications.
-- Not yet ported (see README §6): campaigns RPCs, structure admin, template
-- publishing, volunteering submission/credit calculation, certificates,
-- legacy claims, registry export.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Internal helpers for workflow functions
-- -----------------------------------------------------------------------------
create or replace function app.member_has_capability(p_member text, p_capability text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments ra
    join public.role_capabilities rc on rc.role_code = ra.role_code and rc.capability_code = p_capability
    join public.members m on m.member_id = ra.member_id and m.status = 'active'
    where ra.member_id = p_member and ra.revoked_at is null)
$$;

create or replace function app.current_policy()
returns public.governance_policies language sql stable security definer set search_path = '' as $$
  select p.* from public.governance_policies p order by p.version desc limit 1
$$;

create or replace function app.council_member_ids()
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id
  from public.role_assignments ra
  join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.role_code = 'executive_council' and ra.revoked_at is null
    and app.is_council_voter(ra.member_id)
$$;

-- Templates that apply to a member. Missing templates do NOT raise (audit DATA-002).
create or replace function app.member_onboarding_templates(p_member text)
returns setof public.onboarding_templates language sql stable security definer set search_path = '' as $$
  select t.*
  from public.onboarding_templates t
  join public.members m on m.member_id = p_member
  where t.status = 'published'
    and (   t.scope_type = 'organisation'
         or (t.scope_type = 'department' and exists (
               select 1 from public.member_departments md where md.member_id = m.member_id and md.department_id = t.scope_id))
         or (t.scope_type = 'tier' and m.member_type = 'regular_member' and m.tier = t.scope_id)
         or (t.scope_type = 'role' and exists (
               select 1 from public.role_assignments ra
               where ra.member_id = m.member_id and ra.revoked_at is null
                 and ra.role_code = t.scope_id and ra.role_code <> 'regular_member')))
$$;

create or replace function app.onboarding_counts(p_member text, out total int, out completed int)
language sql stable security definer set search_path = '' as $$
  select count(*)::int,
         count(c.item_id)::int
  from app.member_onboarding_templates(p_member) t
  join public.onboarding_template_items i on i.template_id = t.template_id and i.required
  left join public.onboarding_item_completions c
         on c.member_id = p_member and c.template_id = i.template_id and c.item_id = i.item_id
$$;

-- Reopen onboarding after a profile change (department/tier/role) — same transaction.
create or replace function app.reopen_onboarding(p_member text, p_reason text)
returns void language sql volatile security definer set search_path = '' as $$
  update public.onboarding_runs r
     set status = case when exists (select 1 from public.onboarding_item_completions c where c.member_id = r.member_id)
                       then 'in_progress' else 'not_started' end,
         review_status = 'not_requested', member_completed_at = null,
         reopened_at = now(), reopen_reason = p_reason, updated_at = now()
   where r.member_id = p_member;
$$;

-- =============================================================================
-- Identity
-- =============================================================================

-- Replaces apiBootstrap: who am I, what can I do. Called once per page load.
create or replace function api.my_profile()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_member text := app.current_member_id(); v jsonb;
begin
  if v_member is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_PROVISIONED');
  end if;
  select jsonb_build_object(
    'ok', true,
    'member', jsonb_build_object('memberId', m.member_id, 'displayName', m.display_name, 'email', m.email_lower,
                                 'memberType', m.member_type, 'tier', m.tier, 'primaryDepartmentId', m.primary_department_id),
    'departments', coalesce((select jsonb_agg(md.department_id order by md.department_id)
                             from public.member_departments md where md.member_id = m.member_id), '[]'::jsonb),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('roleCode', ra.role_code, 'departmentId', ra.department_id))
                       from public.role_assignments ra where ra.member_id = m.member_id and ra.revoked_at is null), '[]'::jsonb),
    'capabilities', coalesce((select jsonb_agg(distinct jsonb_build_object(
                                 'code', rc.capability_code, 'departmentId', ra.department_id))
                              from public.role_assignments ra
                              join public.role_capabilities rc on rc.role_code = ra.role_code
                              where ra.member_id = m.member_id and ra.revoked_at is null), '[]'::jsonb),
    'unreadNotifications', (select count(*) from public.notifications n where n.recipient_member_id = m.member_id and not n.is_read))
  into v
  from public.members m where m.member_id = v_member;
  return v;
end $$;

-- First sign-in: link the verified Google identity to a pending invitation.
-- Replaces adminLinkPendingInvitation_. Safe to call repeatedly (idempotent).
create or replace function api.claim_invitation()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_user record;
  v_inv public.member_invitations;
  v_member public.members;
begin
  perform app.require(v_uid is not null, 'NOT_SIGNED_IN');
  -- Already linked? Nothing to do (existing links are never remapped).
  select * into v_member from public.members where auth_user_id = v_uid;
  if found then
    return jsonb_build_object('ok', true, 'linked', false, 'status', v_member.status);
  end if;

  select u.email, u.email_confirmed_at, coalesce(u.raw_app_meta_data ->> 'provider', '') as provider
    into v_user from auth.users u where u.id = v_uid;
  perform app.require(v_user.email_confirmed_at is not null and v_user.provider = 'google', 'GOOGLE_VERIFIED_EMAIL_REQUIRED');

  select * into v_inv from public.member_invitations
   where email_lower = lower(v_user.email) and status = 'invited'
   for update;
  if not found or v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'NOT_PROVISIONED');
  end if;

  select * into v_member from public.members where member_id = v_inv.member_id for update;
  perform app.require(v_member.status = 'invited' and v_member.auth_user_id is null
                      and v_member.email_lower = v_inv.email_lower, 'INVITATION_PROFILE_INVALID');
  perform app.require(not exists (
    select 1 from public.departments d where d.department_id = any (v_inv.department_ids) and d.status <> 'active'),
    'INVITATION_DEPARTMENT_UNAVAILABLE');

  update public.members
     set auth_user_id = v_uid, status = 'active', tier = v_inv.tier,
         primary_department_id = v_inv.primary_department_id,
         linked_at = now(), updated_at = now(), row_version = row_version + 1
   where member_id = v_member.member_id;
  insert into public.member_departments (member_id, department_id, assigned_by_member_id)
  select v_member.member_id, unnest(v_inv.department_ids), v_inv.created_by_member_id
  on conflict do nothing;
  insert into public.role_assignments (member_id, role_code, granted_by_member_id, source_request_id)
  values (v_member.member_id, 'regular_member', v_inv.created_by_member_id, v_inv.invitation_id);
  update public.member_invitations set status = 'linked', linked_at = now() where invitation_id = v_inv.invitation_id;
  insert into public.onboarding_runs (member_id) values (v_member.member_id) on conflict do nothing;

  perform app.audit('administration', 'admin.member_invitation_linked', v_member.member_id, v_inv.invitation_id, null,
                    'Verified Google account linked on first sign-in.');
  perform app.notify(v_member.member_id, 'administration', 'admin.member_welcome', 'Welcome to Project Kitab',
                     'Your Google account is now linked. Open Onboarding to begin your Project Kitab induction.', 'onboarding');
  return jsonb_build_object('ok', true, 'linked', true, 'memberId', v_member.member_id);
end $$;

-- =============================================================================
-- Administration / HR
-- =============================================================================
create or replace function api.admin_create_invitation(
  p_display_name text, p_email text, p_tier text, p_department_ids text[], p_primary_department_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text; v_reason text; v_member_id text; v_existing public.members; v_inv_id text;
begin
  -- HR and Executive Council templates carry hr.members.manage; Managing Trustee does not (matches today).
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_NOT_AUTHORISED');
  v_name   := app.clean_text(p_display_name, 2, 100, 'ADMIN_NAME_INVALID');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  perform app.require(v_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and length(v_email) <= 180, 'ADMIN_EMAIL_INVALID');
  perform app.require(p_tier in ('tier_1', 'tier_2', 'tier_3'), 'ADMIN_TIER_INVALID');
  perform app.require(cardinality(p_department_ids) between 1 and 10, 'ADMIN_DEPARTMENT_LIST_INVALID');
  perform app.require(p_primary_department_id = any (p_department_ids), 'ADMIN_PRIMARY_DEPARTMENT_INVALID');
  perform app.require((select count(*) from public.departments d
                        where d.department_id = any (p_department_ids) and d.status = 'active')
                      = cardinality(array(select distinct unnest(p_department_ids))), 'ADMIN_DEPARTMENT_UNAVAILABLE');
  perform app.require(v_email <> (select email_lower from public.members where member_id = v_actor), 'ADMIN_SELF_INVITATION_NOT_ALLOWED');

  -- Exact duplicate check on the unique email column (no 400-row scan).
  select * into v_existing from public.members where email_lower = v_email for update;
  if found then
    perform app.require(v_existing.auth_user_id is null and v_existing.status in ('invited', 'inactive'), 'ADMIN_EMAIL_ALREADY_REGISTERED');
    perform app.require(not exists (select 1 from public.member_invitations
                                     where email_lower = v_email and status = 'invited' and expires_at > now()),
                        'ADMIN_INVITATION_ALREADY_EXISTS');
    update public.member_invitations set status = 'expired' where email_lower = v_email and status = 'invited';
    update public.members set display_name = v_name, status = 'invited', member_type = 'regular_member', tier = null,
           primary_department_id = null, updated_at = now(), row_version = row_version + 1
     where member_id = v_existing.member_id;
    v_member_id := v_existing.member_id;
  else
    insert into public.members (display_name, email_lower, member_type, status, created_by_member_id)
    values (v_name, v_email, 'regular_member', 'invited', v_actor)
    returning member_id into v_member_id;
  end if;

  insert into public.member_invitations (member_id, email_lower, display_name, tier, department_ids, primary_department_id,
                                         reason, expires_at, created_by_member_id)
  values (v_member_id, v_email, v_name, p_tier, array(select distinct unnest(p_department_ids)), p_primary_department_id,
          v_reason, now() + interval '30 days', v_actor)
  returning invitation_id into v_inv_id;

  perform app.audit('administration', case when v_existing.member_id is null then 'admin.member_invited' else 'admin.member_invitation_reissued' end,
                    v_member_id, v_inv_id, null, v_reason, jsonb_build_object('departmentIds', p_department_ids, 'tier', p_tier));
  return jsonb_build_object('ok', true, 'memberId', v_member_id, 'invitationId', v_inv_id, 'reissued', v_existing.member_id is not null);
end $$;

-- Department MEMBERSHIP only. Appointed management scope lives in role_assignments
-- and cannot be changed here, which closes audit SEC-001.
create or replace function api.hr_update_member_departments(
  p_member_id text, p_department_ids text[], p_primary_department_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_reason text; v_member public.members; v_depts text[]; v_previous text[];
begin
  perform app.require(app.has_capability('hr.members.manage'), 'HR_NOT_AUTHORISED');
  perform app.require(p_member_id <> v_actor, 'HR_SELF_CHANGE_NOT_ALLOWED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'HR_REASON_REQUIRED');
  v_depts := array(select distinct unnest(p_department_ids) order by 1);
  perform app.require(cardinality(v_depts) between 1 and 10, 'HR_DEPARTMENT_LIST_INVALID');
  perform app.require(p_primary_department_id = any (v_depts), 'HR_PRIMARY_DEPARTMENT_INVALID');
  perform app.require((select count(*) from public.departments d where d.department_id = any (v_depts) and d.status = 'active')
                      = cardinality(v_depts), 'HR_DEPARTMENT_NOT_AVAILABLE');

  select * into v_member from public.members where member_id = p_member_id for update;
  perform app.require(found and v_member.status = 'active', 'HR_MEMBER_NOT_ACTIVE');
  v_previous := array(select department_id from public.member_departments where member_id = p_member_id order by 1);
  if v_previous = v_depts and v_member.primary_department_id = p_primary_department_id then
    return jsonb_build_object('ok', true, 'unchanged', true);
  end if;

  delete from public.member_departments where member_id = p_member_id and department_id <> all (v_depts);
  insert into public.member_departments (member_id, department_id, assigned_by_member_id)
  select p_member_id, d, v_actor from unnest(v_depts) d on conflict do nothing;
  update public.members set primary_department_id = p_primary_department_id, updated_at = now(), row_version = row_version + 1
   where member_id = p_member_id;

  perform app.reopen_onboarding(p_member_id, 'Your department assignment changed. Complete the induction steps for your updated departments.');
  perform app.audit('hr', 'hr.member_departments_updated', p_member_id, p_member_id, null, v_reason,
                    jsonb_build_object('previous', v_previous, 'next', v_depts, 'primary', p_primary_department_id));
  perform app.notify(p_member_id, 'hr', 'hr.departments_changed', 'Your department assignment changed',
                     'HR updated your department assignment. Please review your workspace and any reopened induction steps.', 'profile');
  return jsonb_build_object('ok', true, 'departmentIds', v_depts);
end $$;

create or replace function api.hr_set_member_status(p_member_id text, p_status text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text; v_member public.members;
begin
  perform app.require(app.has_capability('hr.members.manage'), 'HR_NOT_AUTHORISED');
  perform app.require(p_member_id <> v_actor, 'HR_SELF_STATUS_CHANGE_NOT_ALLOWED');
  perform app.require(p_status in ('active', 'inactive', 'suspended'), 'HR_STATUS_INVALID');
  v_reason := app.clean_text(p_reason, 10, 1000, 'HR_REASON_REQUIRED');
  select * into v_member from public.members where member_id = p_member_id for update;
  perform app.require(found and v_member.auth_user_id is not null, 'HR_MEMBER_NOT_FOUND');
  -- Appointed members are suspended/ended through the Council revocation workflow.
  perform app.require(v_member.member_type = 'regular_member', 'HR_APPOINTED_MEMBER_STATUS_CHANGE_NOT_ALLOWED');
  if v_member.status = p_status then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  update public.members set status = p_status, updated_at = now(), row_version = row_version + 1 where member_id = p_member_id;
  perform app.audit('hr', 'hr.member_status_changed', p_member_id, p_member_id, null, v_reason,
                    jsonb_build_object('previous', v_member.status, 'next', p_status));
  if p_status = 'active' then
    perform app.notify(p_member_id, 'hr', 'hr.membership_reactivated', 'Your Project Kitab access has been restored',
                       'Your membership is active again. Sign in to continue using your workspace.', 'home', null, 'high');
  end if;
  return jsonb_build_object('ok', true, 'status', p_status);
end $$;

create or replace function api.hr_change_member_tier(p_member_id text, p_tier text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text; v_member public.members; v_from int; v_to int;
begin
  perform app.require(app.has_capability('hr.tiers.manage'), 'HR_NOT_AUTHORISED');
  perform app.require(p_member_id <> v_actor, 'HR_SELF_CHANGE_NOT_ALLOWED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'HR_REASON_REQUIRED');
  perform app.require(p_tier in ('tier_1', 'tier_2', 'tier_3'), 'HR_TIER_INVALID');
  select * into v_member from public.members where member_id = p_member_id for update;
  perform app.require(found and v_member.status = 'active' and v_member.member_type = 'regular_member', 'HR_TIER_NOT_APPLICABLE');
  if v_member.tier = p_tier then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  v_from := right(v_member.tier, 1)::int; v_to := right(p_tier, 1)::int;
  perform app.require(abs(v_to - v_from) = 1, 'HR_TIER_STEP_INVALID');
  update public.members set tier = p_tier, updated_at = now(), row_version = row_version + 1 where member_id = p_member_id;
  perform app.reopen_onboarding(p_member_id, 'Your member tier changed. Complete the induction steps for your new tier.');
  perform app.audit('hr', 'hr.member_tier_changed', p_member_id, p_member_id, null, v_reason,
                    jsonb_build_object('previous', v_member.tier, 'next', p_tier));
  perform app.notify(p_member_id, 'hr', 'hr.tier_changed', 'Your member tier has changed',
                     'HR updated your tier. Please complete the induction steps for your new tier.', 'onboarding');
  return jsonb_build_object('ok', true, 'tier', p_tier);
end $$;

-- =============================================================================
-- Work
-- =============================================================================

-- Limited-column roster for department leaders (no emails, no capabilities).
create or replace function api.department_roster(p_department_id text)
returns table (member_id text, display_name text, member_type text, tier text, can_receive_work boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.has_department_capability('work.read.department', p_department_id)
                      or app.has_capability('work.read.all'), 'DEPARTMENT_OUT_OF_SCOPE');
  return query
    select m.member_id, m.display_name, m.member_type, m.tier,
           app.member_has_capability(m.member_id, 'work.submit.self')
    from public.member_departments md
    join public.members m on m.member_id = md.member_id and m.status = 'active'
    where md.department_id = p_department_id
    order by m.display_name;
end $$;

create or replace function api.create_work_assignment(
  p_department_id text, p_assignee text, p_title text, p_description text, p_due_date date, p_priority text default 'normal')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text;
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
  insert into public.work_assignments (member_id, department_id, title, description, priority, due_date, assigned_by_member_id)
  values (p_assignee, p_department_id, app.clean_text(p_title, 4, 160, 'WORK_TITLE_INVALID'),
          app.clean_text(p_description, 8, 1200, 'WORK_DESCRIPTION_INVALID'), coalesce(p_priority, 'normal'), p_due_date, v_actor)
  returning assignment_id into v_id;
  perform app.audit('work', 'work.assigned', p_assignee, v_id, p_department_id, null);
  perform app.notify(p_assignee, 'work', 'work.assignment_received', 'New work assigned',
                     'A new assignment was added to your workspace.', 'work', v_id);
  return jsonb_build_object('ok', true, 'assignmentId', v_id);
end $$;

create or replace function api.start_my_work(p_assignment_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_a public.work_assignments;
begin
  perform app.require(app.has_capability('work.start.self'), 'WORK_START_NOT_AUTHORISED');
  select * into v_a from public.work_assignments where assignment_id = p_assignment_id for update;
  perform app.require(found and v_a.member_id = v_actor, 'WORK_ASSIGNMENT_NOT_FOUND');
  if v_a.status = 'in_progress' then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  perform app.require(v_a.status in ('assigned', 'changes_requested'), 'WORK_STATUS_NOT_STARTABLE');
  update public.work_assignments set status = 'in_progress', started_at = coalesce(started_at, now()), updated_at = now()
   where assignment_id = p_assignment_id;
  perform app.audit('work', 'work.started', v_actor, p_assignment_id, v_a.department_id, null);
  return jsonb_build_object('ok', true, 'status', 'in_progress');
end $$;

create or replace function api.submit_my_work(p_assignment_id text, p_note text, p_evidence_url text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_a public.work_assignments;
  v_note text := nullif(app.clean_text(p_note, 0, 1500, 'WORK_NOTE_TOO_LONG'), '');
  v_url text := app.https_url_or_null(p_evidence_url, 'INVALID_WORK_EVIDENCE_URL');
  v_submission uuid;
begin
  perform app.require(app.has_capability('work.submit.self'), 'WORK_SUBMIT_NOT_AUTHORISED');
  perform app.require(v_note is not null or v_url is not null, 'WORK_SUBMISSION_EMPTY');
  select * into v_a from public.work_assignments where assignment_id = p_assignment_id for update;
  perform app.require(found and v_a.member_id = v_actor, 'WORK_ASSIGNMENT_NOT_FOUND');
  perform app.require(v_a.status in ('assigned', 'in_progress', 'changes_requested'), 'WORK_STATUS_NOT_SUBMITTABLE');
  insert into public.work_submissions (assignment_id, member_id, department_id, revision_number, note, evidence_url)
  values (p_assignment_id, v_actor, v_a.department_id, v_a.submission_count + 1, v_note, v_url)
  returning submission_id into v_submission;
  update public.work_assignments set status = 'submitted', submission_count = submission_count + 1, updated_at = now()
   where assignment_id = p_assignment_id;
  perform app.audit('work', 'work.submitted', v_actor, p_assignment_id, v_a.department_id, null,
                    jsonb_build_object('submissionId', v_submission));
  perform app.notify(v_a.assigned_by_member_id, 'work', 'work.submitted_for_review', 'Work submitted for review',
                     'A member submitted work for your review.', 'management', p_assignment_id);
  return jsonb_build_object('ok', true, 'submissionId', v_submission);
end $$;

create or replace function api.review_work_submission(p_submission_id uuid, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_s public.work_submissions; v_a public.work_assignments;
  v_note text := app.clean_text(p_note, 0, 1000, 'REVIEW_NOTE_TOO_LONG'); v_next text;
begin
  perform app.require(p_decision in ('approve', 'request_changes'), 'INVALID_REVIEW_DECISION');
  perform app.require(p_decision = 'approve' or length(v_note) >= 5, 'REVIEW_NOTE_REQUIRED');
  select * into v_s from public.work_submissions where submission_id = p_submission_id for update;
  perform app.require(found, 'WORK_REVIEW_ITEM_NOT_FOUND');
  select * into v_a from public.work_assignments where assignment_id = v_s.assignment_id for update;
  perform app.require(app.has_department_capability('work.review.department', v_a.department_id)
                      or app.has_capability('work.review.all'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(v_a.member_id <> v_actor, 'SELF_REVIEW_NOT_ALLOWED');
  perform app.require(v_s.review_status = 'pending_review' and v_a.status = 'submitted', 'WORK_SUBMISSION_NOT_CURRENT');
  v_next := case p_decision when 'approve' then 'approved' else 'changes_requested' end;
  update public.work_submissions set review_status = v_next, reviewed_by_member_id = v_actor, reviewed_at = now(),
         review_note = nullif(v_note, '') where submission_id = p_submission_id;
  update public.work_assignments set status = v_next, updated_at = now() where assignment_id = v_a.assignment_id;
  perform app.audit('work', 'work.' || v_next, v_a.member_id, v_a.assignment_id, v_a.department_id, nullif(v_note, ''));
  perform app.notify(v_a.member_id, 'work', 'work.' || v_next,
                     case when v_next = 'approved' then 'Work approved' else 'Changes requested on your work' end,
                     case when v_next = 'approved' then 'Your submission was approved.' else 'Your reviewer requested changes. Open My Work to see the note.' end,
                     'work', v_a.assignment_id, case when v_next = 'approved' then 'normal' else 'high' end);
  return jsonb_build_object('ok', true, 'status', v_next);
end $$;

-- New: cancel an assignment in-app (audit DATA-005).
create or replace function api.cancel_work_assignment(p_assignment_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_a public.work_assignments; v_reason text;
begin
  v_reason := app.clean_text(p_reason, 10, 1000, 'WORK_CANCEL_REASON_REQUIRED');
  select * into v_a from public.work_assignments where assignment_id = p_assignment_id for update;
  perform app.require(found, 'WORK_ASSIGNMENT_NOT_FOUND');
  perform app.require(app.has_department_capability('work.assign.department', v_a.department_id)
                      or app.has_capability('work.assign.all'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(v_a.status not in ('approved', 'cancelled'), 'WORK_STATUS_NOT_CANCELLABLE');
  update public.work_submissions set review_status = 'superseded' where assignment_id = p_assignment_id and review_status = 'pending_review';
  update public.work_assignments set status = 'cancelled', cancelled_at = now(), cancelled_by_member_id = v_actor,
         cancel_reason = v_reason, updated_at = now() where assignment_id = p_assignment_id;
  perform app.audit('work', 'work.cancelled', v_a.member_id, p_assignment_id, v_a.department_id, v_reason);
  perform app.notify(v_a.member_id, 'work', 'work.cancelled', 'An assignment was cancelled', v_reason, 'work', p_assignment_id);
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end $$;

-- =============================================================================
-- Onboarding
-- =============================================================================
create or replace function api.set_onboarding_item(p_template_id text, p_item_id text, p_completed boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_run public.onboarding_runs; v_version int;
  v_counts record; v_all_done boolean; v_was_pending boolean;
begin
  perform app.require(app.has_capability('onboarding.complete.self'), 'ONBOARDING_COMPLETION_NOT_AUTHORISED');
  perform app.require(p_completed is not null, 'INVALID_COMPLETION_VALUE');
  select t.version into v_version from app.member_onboarding_templates(v_actor) t where t.template_id = p_template_id;
  perform app.require(v_version is not null, 'ONBOARDING_SCOPE_DENIED');
  perform app.require(exists (select 1 from public.onboarding_template_items
                               where template_id = p_template_id and item_id = p_item_id and required), 'ONBOARDING_ITEM_NOT_FOUND');

  insert into public.onboarding_runs (member_id) values (v_actor) on conflict do nothing;
  select * into v_run from public.onboarding_runs where member_id = v_actor for update;   -- per-member lock, not global
  perform app.require(v_run.review_status <> 'approved' and v_run.status <> 'completed', 'ONBOARDING_ALREADY_APPROVED');
  v_was_pending := v_run.review_status = 'pending_hr_or_department_review';

  if p_completed then
    insert into public.onboarding_item_completions (member_id, template_id, item_id, template_version)
    values (v_actor, p_template_id, p_item_id, v_version) on conflict do nothing;
  else
    delete from public.onboarding_item_completions where member_id = v_actor and template_id = p_template_id and item_id = p_item_id;
  end if;

  select * into v_counts from app.onboarding_counts(v_actor);
  v_all_done := v_counts.total > 0 and v_counts.completed = v_counts.total;
  update public.onboarding_runs
     set status = case when v_all_done then 'member_completed_pending_review'
                       when v_counts.completed > 0 then 'in_progress' else 'not_started' end,
         review_status = case when v_all_done then 'pending_hr_or_department_review' else 'not_requested' end,
         member_completed_at = case when v_all_done then coalesce(member_completed_at, now()) else null end,
         updated_at = now()
   where member_id = v_actor;
  perform app.audit('onboarding', case when p_completed then 'onboarding_item_completed' else 'onboarding_item_reopened' end,
                    v_actor, p_template_id || '/' || p_item_id, null, null);
  -- Notify HR only on the transition into "pending review" (no duplicates on re-ticks).
  if v_all_done and not v_was_pending then
    perform app.notify(r, 'onboarding', 'onboarding.member_completed', 'Onboarding awaiting review',
                       'A member has completed all required onboarding steps.', 'hr', v_actor, 'high')
    from app.members_with_capability('hr.onboarding.review', array['hr_admin'], null) r
    where r <> v_actor;
  end if;
  return jsonb_build_object('ok', true, 'completed', v_counts.completed, 'total', v_counts.total, 'pendingReview', v_all_done);
end $$;

-- =============================================================================
-- Volunteering review (submission/credit calculation still to be ported)
-- =============================================================================
create or replace function api.review_volunteering_entry(
  p_entry_id text, p_decision text, p_awarded_hours numeric, p_note text, p_output_verified boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_e public.volunteering_entries; v_note text; v_award numeric; v_status text;
  v_live numeric; v_legacy numeric; ms record;
begin
  perform app.require(p_decision in ('approve', 'adjust', 'reject'), 'VOLUNTEERING_REVIEW_DECISION_INVALID');
  v_note := app.clean_text(p_note, 0, 1000, 'VOLUNTEERING_REVIEW_NOTE_TOO_LONG');
  perform app.require(p_decision = 'approve' or length(v_note) >= 10, 'VOLUNTEERING_REVIEW_NOTE_REQUIRED');

  select * into v_e from public.volunteering_entries where entry_id = p_entry_id for update;
  perform app.require(found, 'VOLUNTEERING_ENTRY_NOT_FOUND');
  perform app.require(v_e.status = 'pending_review', 'VOLUNTEERING_ENTRY_NOT_PENDING');
  perform app.require(v_e.member_id <> v_actor, 'VOLUNTEERING_SELF_REVIEW_NOT_ALLOWED');
  perform app.require(case v_e.review_route
      when 'department_manager'    then app.has_department_capability('volunteer.hours.review.department', v_e.department_id)
      when 'integrated_operations' then app.has_capability('volunteer.hours.review.managers')
      when 'executive_council'     then app.has_capability('volunteer.hours.review.executive') end,
    'VOLUNTEERING_REVIEW_NOT_AUTHORISED');
  perform app.require(p_decision = 'reject' or not v_e.requires_output or p_output_verified is true, 'VOLUNTEERING_OUTPUT_NOT_VERIFIED');
  perform app.require(not exists (select 1 from public.volunteering_enrolments
                                   where member_id = v_e.member_id and programme_status = 'removed'), 'VOLUNTEERING_PROGRAMME_REMOVED');

  if p_decision = 'approve' then v_award := least(v_e.calculated_hours, v_e.max_awarded_hours); v_status := 'approved';
  elsif p_decision = 'adjust' then
    perform app.require(p_awarded_hours > 0 and p_awarded_hours <= v_e.max_awarded_hours, 'VOLUNTEERING_AWARD_OUT_OF_RANGE');
    perform app.require(p_awarded_hours < v_e.calculated_hours, 'VOLUNTEERING_ADJUSTMENT_MUST_REDUCE');
    v_award := round(p_awarded_hours, 2); v_status := 'adjusted';
  else v_award := 0; v_status := 'rejected';
  end if;

  update public.volunteering_entries
     set status = v_status, approved_hours = v_award, output_verified = coalesce(p_output_verified, false),
         reviewer_member_id = v_actor, reviewed_at = now(), review_decision = p_decision, review_note = nullif(v_note, '')
   where entry_id = p_entry_id;

  -- Milestones from the derived ledger. Legacy credit counts only up to level 3.
  select coalesce(sum(approved_hours), 0) into v_live from public.volunteering_entries
   where member_id = v_e.member_id and status in ('approved', 'adjusted');
  select coalesce(max(credited_hours_on_approval) filter (where status = 'approved'), 0) into v_legacy
    from public.volunteering_legacy_claims where member_id = v_e.member_id;
  for ms in select * from public.volunteering_milestones order by level loop
    if v_live >= ms.hours or (ms.level <= 3 and v_live + v_legacy >= ms.hours) then
      insert into public.volunteering_milestone_events (member_id, level, source, announcement_text)
      values (v_e.member_id, ms.level, 'live', 'reached ' || ms.title)
      on conflict (member_id, level) do nothing;
    end if;
  end loop;

  perform app.audit('volunteering', 'volunteer.entry_' || v_status, v_e.member_id, p_entry_id, v_e.department_id, nullif(v_note, ''),
                    jsonb_build_object('awardedHours', v_award, 'calculatedHours', v_e.calculated_hours));
  perform app.notify(v_e.member_id, 'volunteering', 'volunteer.entry_' || v_status,
                     case when v_status = 'rejected' then 'Volunteering entry not approved' else 'Volunteering hours verified' end,
                     case when v_status = 'rejected' then 'Open Volunteering to read the reviewer note.'
                          else v_award || ' hours were added to your verified total.' end,
                     'volunteering', p_entry_id);
  return jsonb_build_object('ok', true, 'status', v_status, 'approvedHours', v_award);
end $$;

-- =============================================================================
-- Executive Council: appointments AND revocations (audit SEC-002)
-- =============================================================================
create or replace function app.apply_appointment(p_request text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_r public.appointment_requests; v_member public.members; v_scope text; v_remaining int;
begin
  select * into v_r from public.appointment_requests where request_id = p_request for update;
  select * into v_member from public.members where member_id = v_r.target_member_id for update;
  perform app.require(v_member.status = 'active', 'EXEC_TARGET_MEMBER_CHANGED');
  select scope_kind into v_scope from public.role_definitions where role_code = v_r.role_code;

  if v_r.action = 'appoint' then
    if v_scope = 'department' then
      insert into public.role_assignments (member_id, role_code, department_id, granted_by_member_id, source_request_id)
      select v_r.target_member_id, v_r.role_code, d, app.current_member_id(), v_r.request_id
      from unnest(v_r.department_ids) d
      on conflict do nothing;
    else
      insert into public.role_assignments (member_id, role_code, granted_by_member_id, source_request_id)
      values (v_r.target_member_id, v_r.role_code, app.current_member_id(), v_r.request_id)
      on conflict do nothing;
    end if;
    -- regular_member role is KEPT so self-service capabilities continue.
    update public.members set member_type = 'appointed_role', tier = null, updated_at = now(), row_version = row_version + 1
     where member_id = v_r.target_member_id;
  else
    update public.role_assignments
       set revoked_at = now(), revoked_by_member_id = app.current_member_id(), revoke_reason = v_r.reason
     where member_id = v_r.target_member_id and role_code = v_r.role_code and revoked_at is null
       and (cardinality(v_r.department_ids) = 0 or department_id = any (v_r.department_ids));
    select count(*) into v_remaining
      from public.role_assignments ra join public.role_definitions rd on rd.role_code = ra.role_code
     where ra.member_id = v_r.target_member_id and ra.revoked_at is null and rd.member_type = 'appointed_role';
    if v_remaining = 0 then
      perform app.require(v_r.return_tier is not null, 'EXEC_RETURN_TIER_REQUIRED');
      update public.members set member_type = 'regular_member', tier = v_r.return_tier, updated_at = now(),
             row_version = row_version + 1 where member_id = v_r.target_member_id;
    end if;
  end if;
  perform app.reopen_onboarding(v_r.target_member_id, 'Your appointed role changed. Complete the induction for your updated role.');
  update public.appointment_requests set status = 'applied', decided_by_member_id = app.current_member_id(), decided_at = now(),
         updated_at = now() where request_id = p_request;
  perform app.audit('executive_council', 'executive.appointment_' || v_r.action || '_applied', v_r.target_member_id, p_request, null,
                    v_r.reason, jsonb_build_object('roleCode', v_r.role_code, 'departmentIds', v_r.department_ids));
  perform app.notify(v_r.target_member_id, 'executive', 'executive.appointment_applied',
                     case when v_r.action = 'appoint' then 'Organisational appointment completed' else 'An appointed role was ended' end,
                     'Your appointed-role access was updated after Executive Council approval.', 'profile', p_request, 'high');
end $$;

create or replace function api.council_request_appointment(
  p_action text, p_target text, p_role_code text, p_department_ids text[], p_reason text, p_return_tier text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_policy public.governance_policies; v_reason text;
  v_scope text; v_is_council_role boolean; v_required int; v_id text; v_target public.members;
begin
  perform app.require(app.can_read_council() and app.has_capability('admin.members.manage'), 'EXEC_MANAGE_NOT_AUTHORISED');
  perform app.require(p_action in ('appoint', 'revoke'), 'EXEC_ACTION_INVALID');
  perform app.require(p_target <> v_actor, 'EXEC_SELF_APPOINTMENT_BLOCKED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'EXEC_REASON_REQUIRED');
  v_policy := app.current_policy();
  perform app.require(v_policy.version is not null, 'EXEC_POLICY_NOT_CONFIGURED');
  select scope_kind, is_council_role into v_scope, v_is_council_role
    from public.role_definitions where role_code = p_role_code and member_type = 'appointed_role';
  perform app.require(v_scope is not null, 'EXEC_ROLE_INVALID');
  select * into v_target from public.members where member_id = p_target;
  perform app.require(found and v_target.status = 'active', 'EXEC_TARGET_MEMBER_UNAVAILABLE');
  -- Appointing a department role needs 1-10 departments; a revocation with no list ends ALL departments.
  perform app.require(v_scope = 'organisation' or p_action = 'revoke'
                      or cardinality(coalesce(p_department_ids, '{}')) between 1 and 10, 'EXEC_DEPARTMENT_SCOPE_REQUIRED');
  perform app.require(cardinality(coalesce(p_department_ids, '{}')) <= 10, 'EXEC_DEPARTMENTS_INVALID');
  perform app.require((select count(*) from public.departments where department_id = any (coalesce(p_department_ids, '{}')) and status = 'active')
                      = cardinality(coalesce(p_department_ids, '{}')), 'EXEC_DEPARTMENT_UNAVAILABLE');
  if p_action = 'revoke' then
    perform app.require(exists (select 1 from public.role_assignments where member_id = p_target and role_code = p_role_code and revoked_at is null),
                        'EXEC_ROLE_NOT_ASSIGNED');
  end if;
  v_required := case when v_is_council_role then v_policy.council_appointment_approvals_required else v_policy.appointment_approvals_required end;

  insert into public.appointment_requests (action, target_member_id, role_code, department_ids, return_tier, policy_version,
                                           required_approvals, trustee_signoff_required, requested_by_member_id, reason)
  values (p_action, p_target, p_role_code, coalesce(p_department_ids, '{}'), p_return_tier, v_policy.version, v_required,
          p_role_code = 'executive_council' and v_policy.founder_signoff_council_appointments, v_actor, v_reason)
  returning request_id into v_id;
  perform app.audit('executive_council', 'executive.appointment_' || p_action || '_requested', p_target, v_id, null, v_reason,
                    jsonb_build_object('roleCode', p_role_code));
  perform app.notify(c, 'executive', 'executive.appointment_pending', 'Appointment request requires Council review',
                     'A role ' || p_action || ' request is awaiting Council review.', 'executive', v_id, 'high')
  from app.council_member_ids() c where c <> v_actor;
  return jsonb_build_object('ok', true, 'requestId', v_id, 'requiredApprovals', v_required);
end $$;

create or replace function api.council_review_appointment(p_request_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_r public.appointment_requests; v_note text; v_valid int;
begin
  perform app.require(app.is_council_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  perform app.require(p_decision in ('approve', 'reject'), 'EXEC_DECISION_INVALID');
  v_note := app.clean_text(p_note, 10, 1000, 'EXEC_REVIEW_NOTE_REQUIRED');
  select * into v_r from public.appointment_requests where request_id = p_request_id for update;
  perform app.require(found and v_r.status = 'pending_approval', 'EXEC_APPOINTMENT_NOT_PENDING');
  perform app.require(v_actor not in (v_r.requested_by_member_id, v_r.target_member_id), 'EXEC_SELF_REVIEW_BLOCKED');

  if p_decision = 'reject' then
    update public.appointment_requests set status = 'rejected', decided_by_member_id = v_actor, decided_at = now(),
           decision_note = v_note, updated_at = now() where request_id = p_request_id;
    perform app.audit('executive_council', 'executive.appointment_rejected', v_r.target_member_id, p_request_id, null, v_note);
    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;

  insert into public.appointment_approvals (request_id, member_id, note) values (p_request_id, v_actor, v_note);  -- PK blocks duplicates
  select count(*) into v_valid from public.appointment_approvals a
   where a.request_id = p_request_id and a.member_id in (select app.council_member_ids());
  perform app.audit('executive_council', 'executive.appointment_approval_recorded', v_r.target_member_id, p_request_id, null, v_note,
                    jsonb_build_object('approvals', v_valid, 'required', v_r.required_approvals));
  if v_valid >= v_r.required_approvals then
    if v_r.trustee_signoff_required then
      update public.appointment_requests set status = 'awaiting_trustee_signoff', updated_at = now() where request_id = p_request_id;
      return jsonb_build_object('ok', true, 'status', 'awaiting_trustee_signoff');
    end if;
    perform app.apply_appointment(p_request_id);
    return jsonb_build_object('ok', true, 'status', 'applied');
  end if;
  return jsonb_build_object('ok', true, 'status', 'pending_approval', 'approvals', v_valid, 'required', v_r.required_approvals);
end $$;

-- Trustee can sign off OR decline (no more stuck requests; audit DATA-005).
create or replace function api.trustee_decide_appointment(p_request_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_r public.appointment_requests; v_note text;
begin
  perform app.require(app.has_role('managing_trustee') and app.has_capability('executive.major_decision.signoff'), 'EXEC_TRUSTEE_SIGNOFF_REQUIRED');
  perform app.require(p_decision in ('approve', 'reject'), 'EXEC_DECISION_INVALID');
  v_note := app.clean_text(p_note, 10, 1000, 'EXEC_REVIEW_NOTE_REQUIRED');
  select * into v_r from public.appointment_requests where request_id = p_request_id for update;
  perform app.require(found and v_r.status = 'awaiting_trustee_signoff', 'EXEC_TRUSTEE_SIGNOFF_NOT_PENDING');
  perform app.require(v_actor not in (v_r.requested_by_member_id, v_r.target_member_id), 'EXEC_SELF_REVIEW_BLOCKED');
  if p_decision = 'reject' then
    update public.appointment_requests set status = 'rejected', decided_by_member_id = v_actor, decided_at = now(),
           decision_note = v_note, updated_at = now() where request_id = p_request_id;
    perform app.audit('executive_council', 'executive.appointment_trustee_declined', v_r.target_member_id, p_request_id, null, v_note);
    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;
  update public.appointment_requests set decision_note = v_note where request_id = p_request_id;
  perform app.apply_appointment(p_request_id);
  return jsonb_build_object('ok', true, 'status', 'applied');
end $$;

-- =============================================================================
-- Executive Council: governance policy and resolutions
-- =============================================================================

-- Proposal by one voter; approval by ONE different voter. This matches today's rule.
-- Audit SEC-004 suggests requiring more approvers for policy changes. That is an
-- owner decision (README D5), deliberately NOT implemented in this draft.
-- New field minimum_voting_days (default 0 = today's behaviour) sets the earliest a
-- resolution can be closed.
create or replace function api.council_propose_policy(p_policy jsonb, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text; v_current public.governance_policies;
begin
  perform app.require(app.is_council_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  v_current := app.current_policy();
  insert into public.governance_policy_proposals (base_policy_version, appointment_approvals_required, council_appointment_approvals_required,
         decision_quorum_percent, decision_approval_percent, founder_signoff_major_decisions, founder_signoff_council_appointments,
         minimum_voting_days, requested_by_member_id, reason)
  values (coalesce(v_current.version, 0), (p_policy ->> 'appointmentApprovalsRequired')::int,
          (p_policy ->> 'councilAppointmentApprovalsRequired')::int, (p_policy ->> 'decisionQuorumPercent')::int,
          (p_policy ->> 'decisionApprovalPercent')::int, coalesce((p_policy ->> 'founderSignoffMajorDecisions')::boolean, false),
          coalesce((p_policy ->> 'founderSignoffCouncilAppointments')::boolean, false),
          coalesce((p_policy ->> 'minimumVotingDays')::int, 0), v_actor, app.clean_text(p_reason, 10, 1000, 'EXEC_REASON_REQUIRED'))
  returning proposal_id into v_id;
  perform app.audit('executive_council', 'executive.governance_policy_proposed', null, v_id, null, p_reason, p_policy);
  return jsonb_build_object('ok', true, 'proposalId', v_id);
end $$;

create or replace function api.council_review_policy(p_proposal_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_p public.governance_policy_proposals; v_current public.governance_policies; v_note text;
begin
  perform app.require(app.is_council_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  perform app.require(p_decision in ('approve', 'reject'), 'EXEC_DECISION_INVALID');
  v_note := app.clean_text(p_note, 10, 1000, 'EXEC_REVIEW_NOTE_REQUIRED');
  select * into v_p from public.governance_policy_proposals where proposal_id = p_proposal_id for update;
  perform app.require(found and v_p.status = 'pending_approval', 'EXEC_POLICY_PROPOSAL_NOT_PENDING');
  perform app.require(v_p.requested_by_member_id <> v_actor, 'EXEC_SELF_REVIEW_BLOCKED');
  v_current := app.current_policy();
  perform app.require(coalesce(v_current.version, 0) = v_p.base_policy_version, 'EXEC_POLICY_VERSION_CONFLICT');
  update public.governance_policy_proposals set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
         reviewed_by_member_id = v_actor, reviewed_at = now(), review_note = v_note where proposal_id = p_proposal_id;
  if p_decision = 'approve' then
    insert into public.governance_policies (version, appointment_approvals_required, council_appointment_approvals_required,
           decision_quorum_percent, decision_approval_percent, founder_signoff_major_decisions, founder_signoff_council_appointments,
           minimum_voting_days, proposal_id, approved_by_member_id)
    values (v_p.base_policy_version + 1, v_p.appointment_approvals_required, v_p.council_appointment_approvals_required,
            v_p.decision_quorum_percent, v_p.decision_approval_percent, v_p.founder_signoff_major_decisions,
            v_p.founder_signoff_council_appointments, v_p.minimum_voting_days, v_p.proposal_id, v_actor);
  end if;
  perform app.audit('executive_council', 'executive.governance_policy_' || p_decision, null, p_proposal_id, null, v_note);
  return jsonb_build_object('ok', true, 'status', case when p_decision = 'approve' then 'approved' else 'rejected' end);
end $$;

create or replace function api.council_create_decision(p_title text, p_summary text, p_category text, p_is_major boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_policy public.governance_policies; v_id text;
begin
  perform app.require(app.is_council_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  v_policy := app.current_policy();
  perform app.require(v_policy.version is not null, 'EXEC_POLICY_NOT_CONFIGURED');
  insert into public.council_decisions (title, summary, category, is_major, policy_version, quorum_percent, approval_percent,
         founder_signoff_required, earliest_resolution_at, requested_by_member_id)
  values (app.clean_text(p_title, 5, 180, 'EXEC_DECISION_TITLE_INVALID'), app.clean_text(p_summary, 20, 3000, 'EXEC_DECISION_SUMMARY_INVALID'),
          p_category, coalesce(p_is_major, false), v_policy.version, v_policy.decision_quorum_percent, v_policy.decision_approval_percent,
          coalesce(p_is_major, false) and v_policy.founder_signoff_major_decisions,
          now() + make_interval(days => v_policy.minimum_voting_days), v_actor)
  returning decision_id into v_id;
  perform app.audit('executive_council', 'executive.resolution_created', null, v_id, null, p_title);
  perform app.notify(c, 'executive', 'executive.resolution_opened', 'New Council resolution for voting',
                     'A resolution is open for Council review and voting.', 'executive', v_id, 'high')
  from app.council_member_ids() c where c <> v_actor;
  return jsonb_build_object('ok', true, 'decisionId', v_id);
end $$;

create or replace function api.council_vote(p_decision_id text, p_vote text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_status text;
begin
  perform app.require(app.is_council_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  perform app.require(p_vote in ('approve', 'reject', 'abstain'), 'EXEC_VOTE_INVALID');
  select status into v_status from public.council_decisions where decision_id = p_decision_id for share;
  perform app.require(v_status = 'open_for_vote', 'EXEC_DECISION_NOT_OPEN');
  begin
    insert into public.council_votes (decision_id, voter_member_id, vote, note)
    values (p_decision_id, v_actor, p_vote, app.clean_text(p_note, 10, 1000, 'EXEC_VOTE_NOTE_REQUIRED'));
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'EXEC_VOTE_ALREADY_RECORDED';
  end;
  perform app.audit('executive_council', 'executive.resolution_vote_recorded', null, p_decision_id, null, null, jsonb_build_object('vote', p_vote));
  return jsonb_build_object('ok', true, 'vote', p_vote);
end $$;

create or replace function api.council_resolve_decision(p_decision_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_d public.council_decisions; v_note text;
  v_size int; v_approve int; v_reject int; v_abstain int; v_quorum int; v_passed boolean; v_next text;
begin
  perform app.require(app.is_council_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  v_note := app.clean_text(p_note, 10, 1000, 'EXEC_RESOLUTION_NOTE_REQUIRED');
  select * into v_d from public.council_decisions where decision_id = p_decision_id for update;
  perform app.require(found and v_d.status = 'open_for_vote', 'EXEC_DECISION_NOT_OPEN');
  perform app.require(now() >= v_d.earliest_resolution_at, 'EXEC_VOTING_WINDOW_OPEN');
  select count(*) into v_size from app.council_member_ids();
  perform app.require(v_size > 0, 'EXEC_COUNCIL_ROSTER_EMPTY');
  select count(*) filter (where vote = 'approve'), count(*) filter (where vote = 'reject'), count(*) filter (where vote = 'abstain')
    into v_approve, v_reject, v_abstain
    from public.council_votes where decision_id = p_decision_id and voter_member_id in (select app.council_member_ids());
  v_quorum := ceil(v_size * v_d.quorum_percent / 100.0);
  perform app.require(v_approve + v_reject + v_abstain >= v_quorum, 'EXEC_DECISION_QUORUM_NOT_MET');
  v_passed := (v_approve + v_reject) > 0 and v_approve * 100.0 / (v_approve + v_reject) >= v_d.approval_percent;
  v_next := case when v_passed and v_d.founder_signoff_required then 'awaiting_trustee_signoff'
                 when v_passed then 'approved' else 'not_approved' end;
  update public.council_decisions set status = v_next, council_size_at_resolution = v_size, votes_approve = v_approve,
         votes_reject = v_reject, votes_abstain = v_abstain, resolved_by_member_id = v_actor, resolved_at = now(),
         resolution_note = v_note where decision_id = p_decision_id;
  perform app.audit('executive_council', 'executive.resolution_' || v_next, null, p_decision_id, null, v_note,
                    jsonb_build_object('approve', v_approve, 'reject', v_reject, 'abstain', v_abstain, 'quorum', v_quorum, 'councilSize', v_size));
  perform app.notify(v_d.requested_by_member_id, 'executive', 'executive.resolution_' || v_next, 'Council resolution recorded',
                     'A resolution you raised has been recorded as ' || replace(v_next, '_', ' ') || '.', 'executive', p_decision_id);
  return jsonb_build_object('ok', true, 'status', v_next);
end $$;

-- =============================================================================
-- Notifications
-- =============================================================================
create or replace function api.mark_notification_read(p_notification_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_count int;
begin
  update public.notifications set is_read = true, read_at = now()
   where notification_id = p_notification_id and recipient_member_id = v_actor and not is_read;
  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'updated', v_count);
end $$;

-- Marks ALL of the member's unread items (not an arbitrary 60; audit DATA-001).
create or replace function api.mark_all_notifications_read()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_count int;
begin
  update public.notifications set is_read = true, read_at = now() where recipient_member_id = v_actor and not is_read;
  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'updated', v_count);
end $$;

-- -----------------------------------------------------------------------------
-- Grants: only signed-in users may call api.*; nobody else.
-- -----------------------------------------------------------------------------
revoke all on all functions in schema api from public, anon;
grant execute on all functions in schema api to authenticated;
revoke all on all functions in schema app from public, anon;
grant execute on all functions in schema app to authenticated;
-- Mutating helpers are callable only from inside api.* (which run as the owner),
-- never directly by a signed-in user, even if the app schema were exposed by mistake.
revoke execute on function app.audit(text, text, text, text, text, text, jsonb) from authenticated;
revoke execute on function app.notify(text, text, text, text, text, text, text, text) from authenticated;
revoke execute on function app.reopen_onboarding(text, text) from authenticated;
revoke execute on function app.apply_appointment(text) from authenticated;
