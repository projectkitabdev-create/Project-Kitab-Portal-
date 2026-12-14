-- =============================================================================
-- Campaigns leadership may set any department's meeting link (owner, 14 Dec 2026).
-- Migration 8700 let a department's Director or Division Director, Integrated Operations, the
-- Executive Council and the Managing Trustee add, change or remove the Google Meet link shown on
-- a department board. Campaigns leadership joins the organisation-wide group. Data only: the
-- check in app.can_set_meet_link and the board read role groups, so no function changes.
-- =============================================================================

insert into public.role_groups (group_code, role_code)
select 'meet_link_setter_all', 'campaigns_leadership'
where not exists (select 1 from public.role_groups
                   where group_code = 'meet_link_setter_all' and role_code = 'campaigns_leadership');
