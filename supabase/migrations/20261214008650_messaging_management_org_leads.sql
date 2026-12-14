-- =============================================================================
-- Messaging: a Management channel, and organisation leads in every group (owner, 14 Dec 2026).
--
--  - Management: an always-open group for the organisation leads and every department director
--    and manager.
--  - Organisation leads (Executive Council and Managing Trustee, Integrated Operations,
--    Campaigns Leadership, HR) read and post in every team, division, campaign and drive-day
--    channel, in Campaigns leadership and in Management. The Managing Trustee is included
--    because of the decision of 11 Dec 2026 (migration 6900): the same powers as the Council.
--  - Not widened: Announcements (who may post there is unchanged), the HR, Executive Council,
--    Integrated Operations and mentors groups.
--  - Hiding and pinning stay with who had them: being in a channel only as an organisation
--    lead gives neither.
--  - Membership is still derived from roles, never stored.
-- =============================================================================

alter table public.channels drop constraint channels_group_key_check;
alter table public.channels add constraint channels_group_key_check
  check (group_key in ('hr', 'board', 'campaigns', 'operations', 'mentors', 'management'));
insert into public.channels (channel_id, kind, group_key) values ('grp:management', 'group', 'management');

-- Organisation leads for Messaging: those of migration 8400 (app.is_org_lead) and the Managing
-- Trustee (owner, 14 Dec 2026). A separate function, so 8400's department reading is unchanged.
create or replace function app.is_message_org_lead(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_org_lead(p_member)
      or (app.member_holds_role(p_member, array['managing_trustee'])
          and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active'))
$$;

-- In this channel by their own role, team or sign-up: the rules as they were (migration 6010),
-- plus the Management group.
create or replace function app.is_own_channel_member(p_member text, p_channel text)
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
        when 'management' then app.member_in_group(p_member, 'department_head') or app.is_message_org_lead(p_member)
        else false end
      else false end
      from public.channels c
      join public.members m on m.member_id = p_member and m.status = 'active'
     where c.channel_id = p_channel), false)
$$;

-- In this channel at all. Everything that reads or posts asks this.
create or replace function app.is_channel_member(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_own_channel_member(p_member, p_channel)
      or (app.is_message_org_lead(p_member)
          and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
          and exists (select 1 from public.channels c where c.channel_id = p_channel
                         and (c.kind in ('department', 'division', 'campaign', 'drive') or c.group_key in ('campaigns', 'management'))))
$$;

-- Pinning: as before, so only for those who are in the channel in their own right.
create or replace function app.can_pin_channel(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_post_channel(p_member, p_channel) and app.is_own_channel_member(p_member, p_channel)
     and exists (select 1 from public.members m where m.member_id = p_member
                    and (m.tier = 'tier_3' or m.member_type = 'appointed_role'))
$$;

create or replace function app.channel_label(p_channel text)
returns text language sql stable security definer set search_path = '' as $$
  select case c.kind
    when 'announce' then 'Announcements'
    when 'department' then (select d.name from public.departments d where d.department_id = c.department_id)
    when 'division' then (select v.name from public.divisions v where v.division_id = c.division_id)
    when 'campaign' then (select k.title from public.campaigns k where k.campaign_id = c.campaign_id)
    when 'drive' then (select d.title || ' · ' || to_char(d.starts_at at time zone 'Asia/Kolkata', 'Dy DD Mon') from public.drives d where d.drive_id = c.drive_id)
    else case c.group_key when 'hr' then 'Human Resources' when 'board' then 'Executive Council'
                          when 'campaigns' then 'Campaigns leadership' when 'operations' then 'Integrated Operations'
                          when 'management' then 'Management' else 'Tier 3 mentors' end end
  from public.channels c where c.channel_id = p_channel
$$;

-- Why the signed-in member is here, in plain words.
create or replace function app.channel_reason(p_channel text)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when not app.is_own_channel_member(app.current_member_id(), p_channel)
      then 'Organisation lead: you can read and post in every group.'
    when c.kind = 'announce' then 'Everyone in Project Kitab is here. Only leadership posts.'
    when c.kind = 'department' then 'You are here because you belong to this department. People join and leave automatically.'
    when c.kind = 'division' then 'You are here because you lead a department in this division.'
    when c.kind = 'campaign' then 'You are here because your department works on this campaign. It turns read-only when the campaign ends.'
    when c.kind = 'drive' then 'You are here because you are going, run it, or plan drives. It opens 2 days before and turns read-only 3 days after.'
    when c.group_key = 'management' then 'Directors, managers and organisation leads. People join and leave with their roles.'
    else 'You are here because of your role. People join and leave automatically.' end
  from public.channels c where c.channel_id = p_channel
$$;

revoke all on function app.is_message_org_lead(text), app.is_own_channel_member(text, text) from public, anon, authenticated;
