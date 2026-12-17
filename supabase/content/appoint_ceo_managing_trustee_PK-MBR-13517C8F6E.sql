-- =============================================================================
-- Appoint account PK-MBR-13517C8F6E as Managing Trustee with the title
-- "CEO & Managing Trustee" (content, not schema). Owner request, 17 Dec 2026.
--
-- * Granted directly, outside the Council appointment flow, like temp_admin_full_powers.sql.
-- * Needs migration 20261218000100. Safe to re-run.
-- * Undo: set revoked_at on the managing_trustee assignment (the title then ends by itself)
--   and restore the previous member_type and tier recorded in audit_log.
--
-- Apply:  npx supabase db query --linked --yes -f supabase/content/appoint_ceo_managing_trustee_PK-MBR-13517C8F6E.sql
-- =============================================================================
begin;

do $$
declare v_id text := 'PK-MBR-13517C8F6E'; v_m public.members;
begin
  select * into v_m from public.members where member_id = v_id and status in ('active', 'invited') for update;
  if not found then raise exception 'Account % is not active or invited', v_id; end if;

  if not exists (select 1 from public.role_assignments where member_id = v_id and role_code = 'managing_trustee' and revoked_at is null) then
    insert into public.role_assignments (member_id, role_code) values (v_id, 'managing_trustee');
    update public.members set member_type = 'appointed_role', tier = null, updated_at = now(), row_version = row_version + 1
     where member_id = v_id;
    insert into public.audit_log (module, event_type, target_member_id, target_id, reason, details)
    values ('admin', 'trustee_appointed_by_owner', v_id, v_id, 'Appointed Managing Trustee on the owner''s request, 17 Dec 2026.',
            jsonb_build_object('previousMemberType', v_m.member_type, 'previousTier', v_m.tier));
    if v_m.status = 'active' then
      perform app.reopen_onboarding(v_id, 'Your appointed role changed. Complete the induction for your updated role.');
    end if;
  end if;

  if not exists (select 1 from public.member_council_titles where title_code = 'ceo_managing_trustee' and ended_at is null) then
    insert into public.member_council_titles (title_code, member_id, reason)
    values ('ceo_managing_trustee', v_id, 'Appointed on the owner''s request, 17 Dec 2026.');
  end if;
end $$;

select r.role_code, t.title_code
  from public.role_assignments r
  left join public.member_council_titles t on t.member_id = r.member_id and t.ended_at is null
 where r.member_id = 'PK-MBR-13517C8F6E' and r.revoked_at is null;

commit;
