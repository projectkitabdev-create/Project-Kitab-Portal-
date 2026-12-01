-- =============================================================================
-- Migration 0300: Row Level Security + grants
--
-- Model: signed-in users get SELECT only, filtered by RLS. There are NO insert /
-- update / delete policies or grants for `authenticated` or `anon`: every write
-- must go through an `api.*` SECURITY DEFINER function (migration 0400).
-- Anonymous users get nothing at all.
-- =============================================================================

-- Enable RLS on every table in public.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    -- ENABLE (not FORCE): the table owner, which runs the SECURITY DEFINER
    -- helpers and api.* functions, must bypass RLS to avoid policy recursion.
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;     -- RLS filters every row
grant usage on schema app to authenticated;                       -- helpers used inside policies
grant execute on all functions in schema app to authenticated;    -- they only describe the caller
grant usage on schema api to authenticated;

-- -----------------------------------------------------------------------------
-- Reference data readable by any ACTIVE member (not by any Google account:
-- fixes audit SEC-005, where any Firebase-authenticated user could read).
-- -----------------------------------------------------------------------------
create policy member_read on public.capabilities              for select to authenticated using (app.is_active_member());
create policy member_read on public.role_definitions          for select to authenticated using (app.is_active_member());
create policy member_read on public.role_capabilities         for select to authenticated using (app.is_active_member());
create policy member_read on public.divisions                 for select to authenticated using (app.is_active_member());
create policy member_read on public.departments               for select to authenticated using (app.is_active_member());
create policy member_read on public.onboarding_templates      for select to authenticated using (app.is_active_member());
create policy member_read on public.onboarding_template_items for select to authenticated using (app.is_active_member());
create policy member_read on public.volunteering_config       for select to authenticated using (app.is_active_member());
create policy member_read on public.volunteering_milestones   for select to authenticated using (app.is_active_member());
create policy member_read on public.campaign_status_transitions for select to authenticated using (app.is_active_member());
-- Public recognition feed (as today: names + milestone titles only).
create policy member_read on public.volunteering_milestone_events for select to authenticated using (app.is_active_member());

-- -----------------------------------------------------------------------------
-- Identity & access
-- -----------------------------------------------------------------------------
create policy self_or_admin on public.members for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_capability('hr.members.read')
  or app.has_capability('admin.members.read'));
-- Department leaders see their roster through api.department_roster() (limited columns),
-- not through this table.

create policy self_or_admin on public.member_departments for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_capability('hr.members.read')
  or app.has_capability('admin.members.read'));

create policy self_or_admin on public.role_assignments for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_capability('hr.members.read')
  or app.has_capability('admin.members.read'));

create policy admin_read on public.member_invitations for select to authenticated using (
  app.has_capability('hr.members.read') or app.has_capability('admin.members.read'));

-- Audit: HR auditors see member-lifecycle modules; Council readers see everything.
create policy audit_read on public.audit_log for select to authenticated using (
  app.can_read_council()
  or (app.has_capability('hr.audit.read')
      and module in ('hr', 'administration', 'onboarding', 'work', 'volunteering')));

-- -----------------------------------------------------------------------------
-- Onboarding
-- -----------------------------------------------------------------------------
create policy self_or_hr on public.onboarding_runs for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.onboarding.read'));
create policy self_or_hr on public.onboarding_item_completions for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.onboarding.read'));
create policy self_or_hr on public.onboarding_reviews for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.onboarding.read'));

-- -----------------------------------------------------------------------------
-- Work
-- -----------------------------------------------------------------------------
create policy work_scope on public.work_assignments for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_department_capability('work.read.department', department_id)
  or app.has_capability('work.read.all'));

create policy work_scope on public.work_submissions for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_department_capability('work.read.department', department_id)
  or app.has_capability('work.read.all'));

-- -----------------------------------------------------------------------------
-- Campaigns (portfolio-level, Campaigns leadership / Council)
-- -----------------------------------------------------------------------------
create policy campaigns_read on public.campaigns            for select to authenticated using (app.has_capability('campaigns.read.all'));
create policy campaigns_read on public.campaign_departments for select to authenticated using (app.has_capability('campaigns.read.all'));
create policy campaigns_read on public.campaign_milestones  for select to authenticated using (app.has_capability('campaigns.read.all'));
create policy campaigns_read on public.campaign_workstreams for select to authenticated using (app.has_capability('campaigns.read.all'));
create policy campaigns_read on public.campaign_activity    for select to authenticated using (app.has_capability('campaigns.read.all'));

-- -----------------------------------------------------------------------------
-- Volunteering
-- -----------------------------------------------------------------------------
create policy volunteering_scope on public.volunteering_entries for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_capability('hr.volunteering.read')
  or (review_route = 'department_manager'    and app.has_department_capability('volunteer.hours.review.department', department_id))
  or (review_route = 'integrated_operations' and app.has_capability('volunteer.hours.review.managers'))
  or (review_route = 'executive_council'     and app.has_capability('volunteer.hours.review.executive')));

create policy self_or_hr on public.volunteering_enrolments for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.volunteering.read'));
create policy self_or_hr on public.volunteering_legacy_claims for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.volunteering.read'));
create policy self_or_hr on public.volunteering_certificate_requests for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.volunteering.read'));

-- -----------------------------------------------------------------------------
-- Governance
-- -----------------------------------------------------------------------------
create policy council_read on public.governance_policies           for select to authenticated using (app.can_read_council());
create policy council_read on public.governance_policy_proposals   for select to authenticated using (app.can_read_council());
create policy council_read on public.appointment_requests          for select to authenticated using (
  app.can_read_council() or target_member_id = app.current_member_id());
create policy council_read on public.appointment_approvals         for select to authenticated using (app.can_read_council());
create policy council_read on public.council_decisions             for select to authenticated using (app.can_read_council());
create policy council_read on public.council_votes                 for select to authenticated using (app.can_read_council());
create policy template_requests_read on public.role_template_change_requests for select to authenticated using (
  app.can_read_council() or app.has_capability('hr.members.read') or app.has_capability('admin.members.read'));

-- -----------------------------------------------------------------------------
-- Notifications: strictly own inbox
-- -----------------------------------------------------------------------------
create policy own_inbox on public.notifications for select to authenticated using (
  recipient_member_id = app.current_member_id());

-- The view inherits caller RLS (security_invoker), so grant select explicitly.
grant select on public.volunteering_ledgers to authenticated;
