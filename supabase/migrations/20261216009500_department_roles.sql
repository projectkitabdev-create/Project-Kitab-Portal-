-- Department roles (owner, 16 Dec 2026): each person linked to a department has a role there, so the
-- department's board lists the people who actually work in it rather than everyone with access.
--
--   lead, co_lead, volunteer, intern  shown on the board, leads first
--   oversight                         keeps the link (and so any access it gives) but is hidden from the board
--
-- The role is a label only: it gives and takes away no powers. Managing a department still comes from
-- appointments (role_assignments), exactly as before. HR, the Executive Council and the Managing Trustee
-- set it (app.is_team_manager, migration 9100), as do members with hr.members.manage.
--
-- Existing links are sorted once by app.default_department_role; admins then correct any mistakes.
-- New links (HR adding a department, invitations, appointments) get the same default by trigger.

alter table public.member_departments
  add column department_role text check (department_role in ('lead', 'co_lead', 'volunteer', 'intern', 'oversight')),
  add column role_set_by_member_id text references public.members(member_id),
  add column role_set_at timestamptz;

-- ------------------------------------------------------------------ default --
-- 1. A department head appointment for this department (director, division director, manager, acting
--    manager) makes them its Lead.
-- 2. Any other leadership role (the practice_leader group: heads elsewhere, HR, Operations, Campaigns
--    leadership, Council, Trustee) linked to a department that is not their primary one: Oversight.
-- 3. An open internship: Intern.
-- 4. Everyone else: Volunteer.
create or replace function app.default_department_role(p_member text, p_department text)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.role_assignments ra
                  where ra.member_id = p_member and ra.revoked_at is null and ra.department_id = p_department
                    and ra.role_code = any (app.role_group_roles('department_head'))) then 'lead'
    when exists (select 1 from public.role_assignments ra
                  where ra.member_id = p_member and ra.revoked_at is null
                    and ra.role_code = any (app.role_group_roles('practice_leader')))
         and p_department is distinct from (select m.primary_department_id from public.members m where m.member_id = p_member)
      then 'oversight'
    when exists (select 1 from public.internships i where i.member_id = p_member and i.status = 'open') then 'intern'
    else 'volunteer'
  end
$$;
revoke all on function app.default_department_role(text, text) from public, anon;

update public.member_departments set department_role = app.default_department_role(member_id, department_id);
alter table public.member_departments alter column department_role set not null;

create or replace function app.member_departments_default_role()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.department_role is null then
    new.department_role := app.default_department_role(new.member_id, new.department_id);
  end if;
  return new;
end $$;
revoke all on function app.member_departments_default_role() from public, anon, authenticated;
create trigger member_departments_default_role before insert on public.member_departments
  for each row execute function app.member_departments_default_role();

-- ---------------------------------------------------------------------- set --
create or replace function api.set_department_role(p_member_id text, p_department_id text, p_role text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_prev text; v_dept text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_team_manager() or app.has_capability('hr.members.manage'), 'DEPARTMENT_ROLE_NOT_AUTHORISED');
  perform app.require(p_member_id is distinct from v_actor, 'DEPARTMENT_ROLE_SELF');
  perform app.require(p_role in ('lead', 'co_lead', 'volunteer', 'intern', 'oversight'), 'DEPARTMENT_ROLE_INVALID');
  select md.department_role into v_prev
    from public.member_departments md join public.members m on m.member_id = md.member_id and m.status = 'active'
   where md.member_id = p_member_id and md.department_id = p_department_id
     for update of md;
  perform app.require(found, 'DEPARTMENT_ROLE_NOT_IN_DEPARTMENT');
  if v_prev = p_role then
    return jsonb_build_object('ok', true, 'unchanged', true);
  end if;
  update public.member_departments
     set department_role = p_role, role_set_by_member_id = v_actor, role_set_at = now()
   where member_id = p_member_id and department_id = p_department_id;
  select d.name into v_dept from public.departments d where d.department_id = p_department_id;
  perform app.audit('hr', 'hr.department_role_set', p_member_id, p_member_id, p_department_id, null,
                    jsonb_build_object('previous', v_prev, 'next', p_role));
  perform app.notify(p_member_id, 'hr', 'hr.department_role_set', 'Your role in ' || coalesce(v_dept, p_department_id) || ' changed',
                     case p_role
                       when 'lead' then 'You are now shown as Lead of ' || coalesce(v_dept, p_department_id) || '.'
                       when 'co_lead' then 'You are now shown as Co-lead of ' || coalesce(v_dept, p_department_id) || '.'
                       when 'volunteer' then 'You are now shown as a Volunteer in ' || coalesce(v_dept, p_department_id) || '.'
                       when 'intern' then 'You are now shown as an Intern in ' || coalesce(v_dept, p_department_id) || '.'
                       else 'You keep your access to ' || coalesce(v_dept, p_department_id) || ' but are no longer listed on its board.'
                     end, 'profile');
  return jsonb_build_object('ok', true, 'previous', v_prev, 'role', p_role);
end $$;
revoke all on function api.set_department_role(text, text, text) from public, anon;
grant execute on function api.set_department_role(text, text, text) to authenticated;

-- ------------------------------------------------------------------- roster --
-- The board's member list: the department's own people, leads first, without Oversight links.
-- Latest definition from 20261201000400_api.sql, plus department_role (new column, so drop and recreate).
drop function api.department_roster(text);
create function api.department_roster(p_department_id text)
returns table (member_id text, display_name text, member_type text, tier text, can_receive_work boolean, department_role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.has_department_capability('work.read.department', p_department_id)
                      or app.has_capability('work.read.all'), 'DEPARTMENT_OUT_OF_SCOPE');
  return query
    select m.member_id, m.display_name, m.member_type, m.tier,
           app.member_has_capability(m.member_id, 'work.submit.self'), md.department_role
    from public.member_departments md
    join public.members m on m.member_id = md.member_id and m.status = 'active'
    where md.department_id = p_department_id and md.department_role <> 'oversight'
    order by case md.department_role when 'lead' then 0 when 'co_lead' then 1 else 2 end, m.display_name;
end $$;
revoke all on function api.department_roster(text) from public, anon;
grant execute on function api.department_roster(text) to authenticated;
