-- =============================================================================
-- Campaigns leadership is not in any Integrated Operations chat group (owner, 24 Dec 2026): not the
-- Integrated Operations group, department channel or division channel. Another organisation-lead
-- role (Council, Managing Trustee, HR, Integrated Operations itself) or own membership still counts.
-- =============================================================================
create or replace function app.is_channel_member(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_own_channel_member(p_member, p_channel)
      or (app.is_message_org_lead(p_member)
          and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
          and exists (select 1 from public.channels c where c.channel_id = p_channel
                         and (c.kind in ('department', 'division', 'campaign', 'drive') or c.group_key in ('campaigns', 'management'))
                         and (c.channel_id not in ('dep:integrated_operations', 'div:integrated_operations')
                              or app.member_holds_role(p_member, array['executive_council', 'managing_trustee', 'hr_admin',
                                                                       'integrated_operations', 'integrated_operations_director']))))
$$;
