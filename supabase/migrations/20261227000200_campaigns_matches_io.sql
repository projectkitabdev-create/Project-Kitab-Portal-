-- =============================================================================
-- Campaigns leadership holds the same powers as Integrated Operations, and reviews submitted work in
-- every department (owner, 23 Dec 2026).
-- =============================================================================
-- A function, so seed.sql can repeat it on a new project (role definitions come from the seed).
create or replace function app.seed_campaigns_matches_io(p_audit boolean default false)
returns void language plpgsql volatile set search_path = '' as $fn$
declare v_added int;
begin
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select d.role_code, c.capability_code from public.role_definitions d,
         (select capability_code from public.role_capabilities where role_code = 'integrated_operations' union select 'work.review.all') c
   where d.role_code = 'campaigns_leadership'
  on conflict do nothing;

  insert into public.role_capabilities (role_code, capability_code)
  select d.role_code, c.capability_code from public.role_definitions d,
         (select capability_code from public.role_capabilities where role_code = 'integrated_operations' union select 'work.review.all') c
   where d.role_code = 'campaigns_leadership'
  on conflict do nothing;
  get diagnostics v_added = row_count;

  if p_audit and v_added > 0 then
    insert into public.audit_log (module, event_type, reason, details)
    values ('administration', 'role_template.changed',
            'Owner decision 23 Dec 2026: Campaigns leadership matches Integrated Operations and reviews work everywhere.',
            jsonb_build_object('roles', array['campaigns_leadership'], 'source', 'migration 20261227000200'));
  end if;
end $fn$;
revoke all on function app.seed_campaigns_matches_io(boolean) from public, anon, authenticated;
select app.seed_campaigns_matches_io(true);

-- Not the two groups that only say who reviews Integrated Operations' own hours and KPIs.
insert into public.role_groups (group_code, role_code)
select group_code, 'campaigns_leadership' from public.role_groups
 where role_code = 'integrated_operations' and group_code not in ('council_reviewed_volunteering', 'kpi_reviewed_by_io_director')
on conflict do nothing;

-- Wherever the database asks for Integrated Operations by name, Campaigns leadership answers too.
create or replace function app.has_role(p_role text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments ra
    where ra.member_id = app.current_member_id()
      and (ra.role_code = p_role or p_role = 'integrated_operations' and ra.role_code = 'campaigns_leadership')
      and ra.revoked_at is null)
$$;

create or replace function app.role_holders(p_role text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null and (ra.role_code = p_role or p_role = 'integrated_operations' and ra.role_code = 'campaigns_leadership')
$$;

create or replace function app.is_policy_voter(p_member text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_resolution_voter(coalesce(p_member, app.current_member_id()))
      or exists (select 1 from public.role_assignments ra
                   join public.members m on m.member_id = ra.member_id and m.status = 'active'
                  where ra.member_id = coalesce(p_member, app.current_member_id()) and ra.revoked_at is null
                    and ra.role_code in ('integrated_operations', 'integrated_operations_director', 'campaigns_leadership'))
$$;

create or replace function app.issue_handlers(p_level text, p_department text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id
  from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null and (
        (p_level = 'department' and ra.department_id = p_department and ra.role_code = any (app.role_group_roles('department_head')))
     or (p_level = 'operations' and ra.role_code in ('integrated_operations', 'campaigns_leadership')
         and not exists (select 1 from public.role_assignments d where d.member_id = ra.member_id and d.revoked_at is null
                          and d.role_code = 'integrated_operations_director'))
     or (p_level = 'io_director' and ra.role_code = 'integrated_operations_director')
     or (p_level = 'board' and ra.role_code = any (app.role_group_roles('board'))))
$$;
