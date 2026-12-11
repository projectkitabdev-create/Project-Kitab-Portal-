-- =============================================================================
-- Migration 6900: the Founder / Managing Trustee gets the Executive Council's
-- powers (owner's decision, 11 Dec 2026).
--
-- Before this migration the Council held 20 capabilities and the Managing
-- Trustee 4. The owner decided the two should have the same powers and level
-- of authority. From here on the Managing Trustee also:
--   * holds every capability the Council holds (HR members, tiers, onboarding
--     review, volunteering, HR audit, all work, operations, campaigns, and
--     review of managers' and executives' volunteering hours);
--   * is in the two role groups only the Council was in:
--     council_reviewed_volunteering (their own hours go to executive review) and
--     no_show_protected (they cannot be put on the no-show list);
--   * passes every check that named the Council role directly: handling
--     complaints against HR, managing the no-show list, onboarding review,
--     the operations snapshot, campaigns, and creating, retiring, giving and
--     removing Executive Council titles. They are also told about onboarding
--     submissions, legacy volunteering claims and executive hours to review,
--     as the Council is.
--
-- Unchanged on purpose: Council membership itself. Only Council members vote on
-- resolutions and appointments, count towards the Council's size, and can hold
-- a Council title. The final sign-off on major decisions
-- (executive.major_decision.signoff) stays with the Managing Trustee alone.
--
-- Role templates normally change through a Council-approved request (migration
-- 1000). This change was decided by the owner directly, so it is applied here
-- and written to the audit log as a role template change, as migration 4700 did.
-- Migrations run before seed.sql on a brand-new project, so the grant lives in a
-- function: called here when the roles already exist (the live project) and again
-- at the end of seed.sql. Safe to call repeatedly.
-- =============================================================================

create or replace function app.seed_trustee_matches_council(p_audit boolean default false)
returns void language plpgsql set search_path = '' as $$
declare v_added text[];
begin
  if not exists (select 1 from public.role_definitions where role_code = 'managing_trustee')
     or not exists (select 1 from public.role_definitions where role_code = 'executive_council') then
    return;
  end if;

  insert into public.role_allowed_capabilities (role_code, capability_code)
  select 'managing_trustee', rc.capability_code from public.role_capabilities rc
   where rc.role_code = 'executive_council'
  on conflict do nothing;

  with added as (
    insert into public.role_capabilities (role_code, capability_code)
    select 'managing_trustee', rc.capability_code from public.role_capabilities rc
     where rc.role_code = 'executive_council'
    on conflict do nothing
    returning capability_code
  )
  select array_agg(capability_code order by capability_code) into v_added from added;

  if p_audit and v_added is not null then
    insert into public.audit_log (module, event_type, reason, details)
    values ('administration', 'role_template.changed',
            'Owner decision 11 Dec 2026: the Managing Trustee has the same powers as the Executive Council.',
            jsonb_build_object('role', 'managing_trustee', 'added', to_jsonb(v_added),
                               'source', 'migration 20261212006900'));
  end if;
end $$;
revoke all on function app.seed_trustee_matches_council(boolean) from public, anon, authenticated;

select app.seed_trustee_matches_council(true);

insert into public.role_groups (group_code, role_code) values
  ('council_reviewed_volunteering', 'managing_trustee'),
  ('no_show_protected', 'managing_trustee')
on conflict do nothing;

-- Checks that named the Council role directly now accept the Managing Trustee too.
-- Each function is patched in its current definition; the migration fails if a
-- pattern is no longer there, so a later rewrite cannot be skipped silently.
do $$
declare
  v_fn record; v_def text; v_new text;
  c_role constant text := $p$app\.has_role\('executive_council'\)$p$;
  c_role_to constant text := $p$(app.has_role('executive_council') or app.has_role('managing_trustee'))$p$;
begin
  for v_fn in
    select * from (values
      ('app.can_handle_complaint(text)', c_role, c_role_to),
      ('api.complaints()', c_role, c_role_to),
      ('app.can_manage_no_show_list(text)', c_role, c_role_to),
      ('api.hr_review_onboarding(text,text,text)', c_role, c_role_to),
      ('api.my_needs()', c_role, c_role_to),
      ('api.integrated_operations_snapshot(integer)', c_role, c_role_to),
      ('app.require_campaigns(boolean)', c_role, c_role_to),
      ('api.council_create_title(text,text,text)', c_role, c_role_to),
      ('api.council_retire_title(text,text)', c_role, c_role_to),
      ('api.council_assign_title(text,text,text)', c_role, c_role_to),
      ('api.council_remove_title(text,text)', c_role, c_role_to),
      ('app.complaint_handlers(text)', $p$ra\.role_code = 'executive_council'$p$,
                                       $p$ra.role_code in ('executive_council', 'managing_trustee')$p$),
      ('api.set_onboarding_item(text,text,boolean)', $p$array\['hr_admin', 'executive_council'\]$p$,
                                                    $p$array['hr_admin', 'executive_council', 'managing_trustee']$p$),
      ('api.submit_legacy_volunteering_claim(numeric,text,text)', $p$array\['hr_admin', 'executive_council'\]$p$,
                                                    $p$array['hr_admin', 'executive_council', 'managing_trustee']$p$),
      ('api.submit_volunteering_entry(text,text,timestamp with time zone,jsonb,text,text,text)',
                                       $p$array\['executive_council'\]$p$,
                                       $p$array['executive_council', 'managing_trustee']$p$)
    ) as t(sig, pat, rep)
  loop
    v_def := pg_get_functiondef(v_fn.sig::regprocedure);
    v_new := regexp_replace(v_def, v_fn.pat, v_fn.rep, 'g');
    if v_new = v_def then
      raise exception 'Migration 6900: pattern not found in %', v_fn.sig;
    end if;
    execute v_new;
  end loop;
end $$;
