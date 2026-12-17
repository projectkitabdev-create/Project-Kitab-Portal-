-- =============================================================================
-- A title for a Managing Trustee: "CEO & Managing Trustee" (owner request, 17 Dec 2026).
-- Like every title it is a name only. It stays while its holder is an active Managing Trustee,
-- although other titles need the Executive Council role.
-- =============================================================================
insert into public.council_titles (title_code, name, description) values
  ('ceo_managing_trustee', 'CEO & Managing Trustee', 'A Managing Trustee title. It is a name only and grants no powers.')
on conflict (title_code) do nothing;

create or replace function app.end_titles_without_council()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_member text := case when tg_op = 'DELETE' then old.member_id else new.member_id end;
begin
  update public.member_council_titles t
     set ended_at = now(), ended_by_member_id = app.current_member_id(),
         end_reason = 'The holder no longer has the role this title belongs to, or is not active.'
   where t.member_id = v_member and t.ended_at is null
     and not app.is_council_title_holder_eligible(v_member)
     and not (t.title_code = 'ceo_managing_trustee' and exists (
           select 1 from public.role_assignments ra join public.members m on m.member_id = ra.member_id
            where ra.member_id = v_member and ra.role_code = 'managing_trustee' and ra.revoked_at is null
              and m.status in ('active', 'invited')));
  return null;
end $$;
revoke all on function app.end_titles_without_council() from public, anon, authenticated;
