-- =============================================================================
-- One-off bootstrap: first test administrator for the DRAFT build.
--
-- Why: sign-in only works for someone with an invitation, and invitations can only be
-- created by an existing admin. A brand-new database has neither, so this script
-- seeds the very first one. Synthetic data only: a "Sandbox" division/department.
--
-- It is NOT a migration (it holds an email address and runs once per project).
-- Replace __ADMIN_EMAIL__ in a temporary copy; never commit a real address here.
--
-- It runs in two phases. Run the SAME script twice:
--   Phase 1 (before first sign-in): creates the sandbox department, an invited member
--            and a 30-day invitation. Then sign in on the website with that Google account;
--            api.claim_invitation links it and makes the member active.
--   Phase 2 (after first sign-in):  appoints that member to the Executive Council role
--            (organisation-wide admin, HR, operations and campaigns capabilities) and
--            switches them to member_type 'appointed_role', exactly as app.apply_appointment would.
--
-- Safe to re-run. It refuses if a different Executive Council member already exists.
-- Run with:   npx supabase db query --remote -f <temporary copy>
-- =============================================================================
do $$
declare
  v_email  text := lower(btrim('__ADMIN_EMAIL__'));
  v_name   text := 'Dev Test Admin';
  v_member public.members;
  v_inv    text;
begin
  if v_email = lower('__ADMIN' || '_EMAIL__') or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'BOOTSTRAP_EMAIL_NOT_SET: replace __ADMIN_EMAIL__ in a temporary copy of this file';
  end if;

  if exists (select 1 from public.role_assignments ra join public.members m on m.member_id = ra.member_id
              where ra.role_code = 'executive_council' and ra.revoked_at is null and m.email_lower <> v_email) then
    raise exception 'BOOTSTRAP_ALREADY_DONE: another Executive Council member exists; use the app to invite people';
  end if;

  -- Synthetic organisation structure (real divisions/departments arrive with the Firestore import).
  insert into public.divisions (division_id, name, grouping_type, sort_order)
  values ('sandbox', 'Sandbox (synthetic test data)', 'administrative_grouping', 999)
  on conflict do nothing;
  insert into public.departments (department_id, division_id, name, description, sort_order)
  values ('sandbox_test', 'sandbox', 'Sandbox Test Department',
          'Synthetic department for testing the draft build. Not a real department.', 999)
  on conflict do nothing;

  select * into v_member from public.members where email_lower = v_email for update;
  if not found then
    insert into public.members (display_name, email_lower, member_type, status, created_by_member_id)
    values (v_name, v_email, 'regular_member', 'invited', 'SYSTEM-BOOTSTRAP')
    returning * into v_member;
  end if;

  if v_member.status = 'invited' then
    -- Phase 1: make sure exactly one live invitation exists.
    if not exists (select 1 from public.member_invitations
                    where email_lower = v_email and status = 'invited' and expires_at > now()) then
      update public.member_invitations set status = 'expired' where email_lower = v_email and status = 'invited';
      insert into public.member_invitations (member_id, email_lower, display_name, tier, department_ids,
                                             primary_department_id, reason, expires_at, created_by_member_id)
      values (v_member.member_id, v_email, v_name, 'tier_1', array['sandbox_test'], 'sandbox_test',
              'Bootstrap: first test administrator for the draft build.', now() + interval '30 days', 'SYSTEM-BOOTSTRAP')
      returning invitation_id into v_inv;
      perform app.audit('administration', 'admin.bootstrap_invitation', v_member.member_id, v_inv, null,
                        'Bootstrap: first test administrator invitation.');
    end if;
    raise notice 'PHASE 1 DONE: sign in on the website as %, then run this script again.', v_email;

  elsif v_member.status = 'active' then
    -- Phase 2: appoint to the Executive Council (regular_member role is kept, decision D4).
    insert into public.role_assignments (member_id, role_code, granted_by_member_id, source_request_id)
    values (v_member.member_id, 'executive_council', 'SYSTEM-BOOTSTRAP', 'BOOTSTRAP')
    on conflict do nothing;
    if v_member.member_type <> 'appointed_role' then
      update public.members set member_type = 'appointed_role', tier = null, updated_at = now(),
             row_version = row_version + 1
       where member_id = v_member.member_id;
      perform app.audit('administration', 'admin.bootstrap_council_appointment', v_member.member_id, 'BOOTSTRAP', null,
                        'Bootstrap: first test administrator appointed to the Executive Council.',
                        jsonb_build_object('roleCode', 'executive_council'));
    end if;
    raise notice 'PHASE 2 DONE: % is an active Executive Council member.', v_email;

  else
    raise exception 'BOOTSTRAP_MEMBER_STATUS_%: expected invited or active', upper(v_member.status);
  end if;
end $$;
