-- =============================================================================
-- Migration 2000: owner decisions of 2026-12-03 (second round) on the no-show list.
--
-- 1. The member is told when they are added (an inbox notification with the reason).
-- 2. Who may add AND take off (same rule both ways):
--    - Executive Council: any member of the organisation.
--    - Integrated Operations and Campaigns Leadership: any member EXCEPT someone who holds
--      the Integrated Operations, Campaigns Leadership or Executive Council role.
--    - Department heads (Department Director, Department Manager, Acting Manager): only
--      members of a department they head.
--    HR keeps seeing the lists but no longer adds or removes.
-- =============================================================================

create or replace function app.can_manage_no_show_list(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role('executive_council')
      or ((app.has_role('integrated_operations') or app.has_role('campaigns_leadership'))
          and not exists (select 1 from public.role_assignments ra
                           where ra.member_id = p_member and ra.revoked_at is null
                             and ra.role_code in ('integrated_operations', 'campaigns_leadership', 'executive_council')))
      or exists (select 1 from public.role_assignments ra
                  join public.member_departments md on md.department_id = ra.department_id and md.member_id = p_member
                  where ra.member_id = app.current_member_id() and ra.revoked_at is null
                    and ra.role_code in ('department_director', 'department_manager', 'acting_manager'))
$$;

create or replace function api.add_to_no_show_list(p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text; v_count int;
begin
  perform app.require(exists (select 1 from public.members where member_id = p_member_id and status = 'active'), 'MEMBER_NOT_FOUND');
  perform app.require(app.can_manage_no_show_list(p_member_id), 'NO_SHOW_LIST_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 500, 'NO_SHOW_REASON_REQUIRED');
  perform pg_advisory_xact_lock(hashtext('no_show:' || p_member_id));
  perform app.require(not exists (select 1 from public.no_show_list where member_id = p_member_id and removed_at is null), 'NO_SHOW_ALREADY_LISTED');
  v_count := app.drive_no_shows(p_member_id);
  insert into public.no_show_list (member_id, reason, no_shows_at_add, added_by_member_id) values (p_member_id, v_reason, v_count, v_actor);
  perform app.audit('drives', 'drive.no_show_list_added', p_member_id, p_member_id, null, v_reason, jsonb_build_object('noShows', v_count));
  perform app.notify(p_member_id, 'drives', 'drive.no_show_listed', 'You’re on the no-show list',
                     'You were added to the no-show list. Reason: ' || left(v_reason, 200)
                       || ' Drive POCs will see this. Talk to your department head if you have questions.',
                     'drives', null, 'high');
  return jsonb_build_object('ok', true, 'noShows', v_count);
end $$;

create or replace function api.remove_from_no_show_list(p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text;
begin
  perform app.require(app.can_manage_no_show_list(p_member_id), 'NO_SHOW_LIST_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 500, 'NO_SHOW_REASON_REQUIRED');
  update public.no_show_list set removed_at = now(), removed_by_member_id = v_actor, removal_reason = v_reason
   where member_id = p_member_id and removed_at is null;
  perform app.require(found, 'NO_SHOW_NOT_LISTED');
  perform app.audit('drives', 'drive.no_show_list_removed', p_member_id, p_member_id, null, v_reason, '{}');
  return jsonb_build_object('ok', true);
end $$;

-- The lists now say, per row, whether the viewer may add or take off (so buttons show only where allowed).
drop function api.member_activity_flags(text);
create function api.member_activity_flags(p_department_id text default null)
returns table (member_id text, display_name text, primary_department_id text, member_type text, last_activity_at timestamptz,
               inactive boolean, inactive_since timestamptz, check_in_due timestamptz, no_shows int,
               on_no_show_list boolean, suggested_for_list boolean, listed_at timestamptz, list_reason text, can_change_list boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean;
begin
  perform app.require_member();
  v_all := app.has_capability('hr.members.read') or app.has_capability('operations.read.all');
  perform app.require(v_all or (p_department_id is not null and (app.has_department_capability('work.read.department', p_department_id)
                                                                 or app.has_capability('work.read.all'))), 'ACTIVITY_FLAGS_NOT_AUTHORISED');
  return query
    with base as (
      select m.member_id, m.display_name, m.primary_department_id, m.member_type, app.member_last_activity(m.member_id) as last_at,
             app.drive_no_shows(m.member_id) as ns, l.added_at, l.reason
      from public.members m
      left join public.no_show_list l on l.member_id = m.member_id and l.removed_at is null
      where m.status = 'active'
        and (p_department_id is null or exists (select 1 from public.member_departments md
                                                 where md.member_id = m.member_id and md.department_id = p_department_id)))
    select b.member_id, b.display_name, b.primary_department_id, b.member_type, b.last_at,
           b.last_at < now() - interval '6 weeks',
           case when b.last_at < now() - interval '6 weeks' then b.last_at + interval '6 weeks' end,
           case when b.last_at < now() - interval '6 weeks' then b.last_at + interval '8 weeks' end,
           b.ns, b.added_at is not null, b.added_at is null and b.ns >= 3, b.added_at, b.reason,
           app.can_manage_no_show_list(b.member_id)
    from base b
    where b.last_at < now() - interval '6 weeks' or b.ns >= 3 or b.added_at is not null
    order by b.last_at;
end $$;

-- Replaced by app.can_manage_no_show_list.
drop function app.can_follow_up(text);

revoke all on function app.can_manage_no_show_list(text) from public, anon, authenticated;
revoke all on function api.member_activity_flags(text) from public, anon;
grant execute on function api.member_activity_flags(text) to authenticated;
