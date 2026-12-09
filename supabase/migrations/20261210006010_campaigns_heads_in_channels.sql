-- =============================================================================
-- Messaging: the Campaigns department's heads join Campaigns leadership.
--
-- Phase 1 (migration 6000) let into the Campaigns leadership channel only holders of the
-- campaigns_leadership role and the Board. That left out the Campaign Director and the managers
-- of the Campaigns department (department_head roles in the 'campaigns' department). They now
-- join the Campaigns leadership channel and every campaign channel, the same reach the
-- campaigns_leadership role has. Membership stays derived, never stored.
-- =============================================================================

-- Is this member in this channel? Derived, never stored.
create or replace function app.is_channel_member(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case c.kind
      when 'announce' then true
      when 'department' then
        exists (select 1 from public.member_departments md where md.member_id = p_member and md.department_id = c.department_id)
        or exists (select 1 from public.role_assignments ra where ra.member_id = p_member and ra.revoked_at is null and ra.department_id = c.department_id)
      when 'division' then
        exists (select 1 from public.role_assignments ra
                  join public.departments d on d.department_id = ra.department_id
                  join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'department_head'
                 where ra.member_id = p_member and ra.revoked_at is null and d.division_id = c.division_id)
      when 'campaign' then
        app.member_holds_role(p_member, array['campaigns_leadership'])
        or app.member_in_group(p_member, 'department_head', 'campaigns')
        or exists (select 1 from public.campaign_departments cd
                    where cd.campaign_id = c.campaign_id
                      and (exists (select 1 from public.member_departments md where md.member_id = p_member and md.department_id = cd.department_id)
                           or exists (select 1 from public.role_assignments ra where ra.member_id = p_member and ra.revoked_at is null and ra.department_id = cd.department_id)))
      when 'drive' then
        exists (select 1 from public.drives d
                 where d.drive_id = c.drive_id
                   and (d.poc_member_id = p_member
                        or app.member_in_group(p_member, 'department_head', d.department_id)
                        or exists (select 1 from public.drive_rsvps r where r.drive_id = d.drive_id and r.member_id = p_member and r.status = 'going')))
        or app.member_holds_role(p_member, array['integrated_operations', 'integrated_operations_director'])
      when 'group' then case c.group_key
        when 'hr'         then app.member_holds_role(p_member, array['hr_admin'])
        when 'board'      then app.member_in_group(p_member, 'board')
        when 'campaigns'  then app.member_holds_role(p_member, array['campaigns_leadership'])
                            or app.member_in_group(p_member, 'department_head', 'campaigns')
                            or app.member_in_group(p_member, 'board')
        when 'operations' then app.member_holds_role(p_member, array['integrated_operations', 'integrated_operations_director'])
        when 'mentors'    then m.tier = 'tier_3' or app.member_holds_role(p_member, array['department_manager', 'acting_manager'])
        else false end
      else false end
      from public.channels c
      join public.members m on m.member_id = p_member and m.status = 'active'
     where c.channel_id = p_channel), false)
$$;
