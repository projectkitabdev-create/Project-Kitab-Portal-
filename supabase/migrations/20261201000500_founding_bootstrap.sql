-- =============================================================================
-- Migration 0500: founding Executive Council bootstrap
--
-- Owner decisions (2026-12-01):
--   * 2 founding Executive Council members.
--   * During development the Council also covers HR (the Council template
--     already carries all hr.* capabilities; there is no separate hr_admin).
--
-- How it works:
--   1. The owner runs app.bootstrap_founding_council(...) ONCE in the Supabase
--      SQL Editor (see supabase/scripts/bootstrap_founding_council.sql).
--   2. It creates "founding invitations" that carry the executive_council role.
--   3. Each founder signs in with Google; api.claim_invitation() links the account
--      and applies the role in the same transaction.
--   4. As soon as any executive_council role has ever been assigned, the
--      bootstrap refuses to run again.
--
-- Founding invitations can ONLY be created by the bootstrap function, which signed-in
-- users cannot call. api.admin_create_invitation still creates regular members only.
-- =============================================================================

-- Invitations can now carry roles. Regular invitations keep exactly {regular_member}.
alter table public.member_invitations
  add column member_type text not null default 'regular_member' check (member_type in ('regular_member', 'appointed_role')),
  add column role_codes  text[] not null default '{regular_member}',
  add column is_founding boolean not null default false;

-- Appointed founding invitations have no tier and may have no department yet.
alter table public.member_invitations alter column tier drop not null;
alter table public.member_invitations alter column primary_department_id drop not null;
alter table public.member_invitations drop constraint member_invitations_department_ids_check;
alter table public.member_invitations drop constraint invitation_primary_in_departments;
alter table public.member_invitations
  add constraint invitation_departments_count check (cardinality(department_ids) between 0 and 10),
  add constraint invitation_shape check (
    (member_type = 'regular_member' and not is_founding and role_codes = '{regular_member}'
       and tier is not null and cardinality(department_ids) >= 1 and primary_department_id = any (department_ids))
    or
    (member_type = 'appointed_role' and is_founding and tier is null
       and role_codes @> '{regular_member,executive_council}' and role_codes <@ '{regular_member,executive_council}'
       and (primary_department_id is null or primary_department_id = any (department_ids)))
  );

-- One-time marker so the history of the bootstrap is explicit.
create table public.system_bootstrap_runs (
  run_id       uuid primary key default gen_random_uuid(),
  run_at       timestamptz not null default now(),
  run_by_db_role text not null default current_user,
  founding_member_ids text[] not null,
  note         text not null
);
alter table public.system_bootstrap_runs enable row level security;
create policy council_read on public.system_bootstrap_runs for select to authenticated using (app.can_read_council());
grant select on public.system_bootstrap_runs to authenticated;

-- -----------------------------------------------------------------------------
-- The bootstrap (SQL Editor only)
-- p_members: [{"displayName": "...", "email": "..."}, ...]  (2 to 5 people)
-- -----------------------------------------------------------------------------
create or replace function app.bootstrap_founding_council(p_members jsonb, p_valid_days int default 90)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_item jsonb; v_name text; v_email text; v_member_id text; v_ids text[] := '{}'; v_emails text[] := '{}';
begin
  -- Never callable from the website: only a database owner session (SQL Editor) may run it.
  perform app.require(auth.uid() is null, 'BOOTSTRAP_SQL_EDITOR_ONLY');
  perform app.require(jsonb_typeof(p_members) = 'array' and jsonb_array_length(p_members) between 2 and 5,
                      'BOOTSTRAP_NEEDS_2_TO_5_MEMBERS');
  perform app.require(p_valid_days between 7 and 365, 'BOOTSTRAP_VALIDITY_DAYS_INVALID');
  -- One-time: refuse once any Council role has EVER existed (active or revoked).
  perform app.require(not exists (select 1 from public.role_assignments where role_code = 'executive_council'),
                      'BOOTSTRAP_ALREADY_COMPLETED');

  -- Re-running before anyone has signed in replaces the earlier unclaimed founding invitations.
  update public.member_invitations set status = 'expired' where is_founding and status = 'invited';

  for v_item in select * from jsonb_array_elements(p_members) loop
    v_name  := app.clean_text(v_item ->> 'displayName', 2, 100, 'BOOTSTRAP_NAME_INVALID');
    v_email := lower(btrim(coalesce(v_item ->> 'email', '')));
    perform app.require(v_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and length(v_email) <= 180, 'BOOTSTRAP_EMAIL_INVALID');
    perform app.require(not (v_email = any (v_emails)), 'BOOTSTRAP_DUPLICATE_EMAIL');
    v_emails := v_emails || v_email;
    perform app.require(not exists (select 1 from public.member_invitations
                                     where email_lower = v_email and status = 'invited' and not is_founding),
                        'BOOTSTRAP_EMAIL_ALREADY_INVITED');

    select member_id into v_member_id from public.members where email_lower = v_email;
    if v_member_id is null then
      insert into public.members (display_name, email_lower, member_type, status, created_by_member_id)
      values (v_name, v_email, 'appointed_role', 'invited', 'SYSTEM-BOOTSTRAP')
      returning member_id into v_member_id;
    else
      -- Only an unlinked placeholder from an earlier bootstrap attempt may be reused.
      perform app.require(exists (select 1 from public.members
                                   where member_id = v_member_id and auth_user_id is null and status = 'invited'),
                          'BOOTSTRAP_EMAIL_ALREADY_A_MEMBER');
      update public.members set display_name = v_name, member_type = 'appointed_role', tier = null, updated_at = now()
       where member_id = v_member_id;
    end if;

    insert into public.member_invitations (member_id, email_lower, display_name, tier, department_ids, primary_department_id,
                                           reason, expires_at, created_by_member_id, member_type, role_codes, is_founding)
    values (v_member_id, v_email, v_name, null, '{}', null,
            'Founding Executive Council member (one-time bootstrap).', now() + make_interval(days => p_valid_days),
            'SYSTEM-BOOTSTRAP', 'appointed_role', '{regular_member,executive_council}', true);
    v_ids := v_ids || v_member_id;
  end loop;

  insert into public.system_bootstrap_runs (founding_member_ids, note)
  values (v_ids, 'Founding Executive Council invitations created; Council also covers HR during development.');
  perform app.audit('administration', 'system.founding_council_invited', null, 'bootstrap', null,
                    'One-time founding Executive Council bootstrap.', jsonb_build_object('memberIds', v_ids, 'validDays', p_valid_days));
  return jsonb_build_object('ok', true, 'foundingMemberIds', v_ids,
                            'next', 'Each founder signs in with Google using exactly that email address.');
end $$;
revoke all on function app.bootstrap_founding_council(jsonb, int) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- claim_invitation: now applies the invitation's member type and roles.
-- Behaviour for regular invitations is unchanged.
-- -----------------------------------------------------------------------------
create or replace function api.claim_invitation()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_user record;
  v_inv public.member_invitations;
  v_member public.members;
begin
  perform app.require(v_uid is not null, 'NOT_SIGNED_IN');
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
                      and v_member.email_lower = v_inv.email_lower and v_member.member_type = v_inv.member_type,
                      'INVITATION_PROFILE_INVALID');
  perform app.require(not exists (
    select 1 from public.departments d where d.department_id = any (v_inv.department_ids) and d.status <> 'active'),
    'INVITATION_DEPARTMENT_UNAVAILABLE');

  update public.members
     set auth_user_id = v_uid, status = 'active', tier = v_inv.tier, member_type = v_inv.member_type,
         primary_department_id = v_inv.primary_department_id,
         linked_at = now(), updated_at = now(), row_version = row_version + 1
   where member_id = v_member.member_id;
  insert into public.member_departments (member_id, department_id, assigned_by_member_id)
  select v_member.member_id, unnest(v_inv.department_ids), v_inv.created_by_member_id
  on conflict do nothing;
  insert into public.role_assignments (member_id, role_code, granted_by_member_id, source_request_id)
  select v_member.member_id, r, v_inv.created_by_member_id, v_inv.invitation_id
  from unnest(v_inv.role_codes) r
  on conflict do nothing;
  update public.member_invitations set status = 'linked', linked_at = now() where invitation_id = v_inv.invitation_id;
  insert into public.onboarding_runs (member_id) values (v_member.member_id) on conflict do nothing;

  perform app.audit('administration',
                    case when v_inv.is_founding then 'system.founding_council_linked' else 'admin.member_invitation_linked' end,
                    v_member.member_id, v_inv.invitation_id, null, 'Verified Google account linked on first sign-in.',
                    jsonb_build_object('roles', v_inv.role_codes));
  perform app.notify(v_member.member_id, 'administration', 'admin.member_welcome', 'Welcome to Project Kitab',
                     'Your Google account is now linked. Open Onboarding to begin your Project Kitab induction.', 'onboarding');
  return jsonb_build_object('ok', true, 'linked', true, 'memberId', v_member.member_id, 'roles', to_jsonb(v_inv.role_codes));
end $$;

-- -----------------------------------------------------------------------------
-- set_onboarding_item: the only change is WHO is told that onboarding awaits review.
-- Previously hr_admin only; while the Council covers HR, Council members holding
-- hr.onboarding.review are notified too.
-- -----------------------------------------------------------------------------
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
    from app.members_with_capability('hr.onboarding.review', array['hr_admin', 'executive_council'], null) r
    where r <> v_actor;
  end if;
  return jsonb_build_object('ok', true, 'completed', v_counts.completed, 'total', v_counts.total, 'pendingReview', v_all_done);
end $$;

-- Re-assert grants for the replaced functions (CREATE OR REPLACE keeps grants, this is belt-and-braces).
revoke all on function api.claim_invitation() from public, anon;
grant execute on function api.claim_invitation() to authenticated;
revoke all on function api.set_onboarding_item(text, text, boolean) from public, anon;
grant execute on function api.set_onboarding_item(text, text, boolean) to authenticated;
