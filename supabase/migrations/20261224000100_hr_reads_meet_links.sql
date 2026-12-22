-- The HR Lead reads every department's meeting link (owner, 22 Dec 2026). Setting it is unchanged.
create or replace function app.can_read_meet_link(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_departments md
                  where md.member_id = app.current_member_id() and md.department_id = p_department)
      or exists (select 1 from public.role_assignments ra
                  where ra.member_id = app.current_member_id() and ra.department_id = p_department and ra.revoked_at is null)
      or app.can_set_meet_link(app.current_member_id(), p_department)
      or app.is_hr(app.current_member_id())
$$;
