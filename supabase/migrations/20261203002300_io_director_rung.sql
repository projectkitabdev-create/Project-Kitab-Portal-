-- =============================================================================
-- Migration 2300: owner decision of 2026-12-03. The IO Manager and the IO Director are separate
-- steps of the escalation ladder:
--   department head -> IO Manager -> IO Director -> the board.
--
-- The IO Director is appointed to BOTH the Integrated Operations role (which carries the
-- capabilities, hours routing and Operations access) and the new rung role
-- "integrated_operations_director", which carries no capabilities of its own and only marks
-- the higher rung. IO members without the rung role are the IO Manager step.
-- =============================================================================

-- Live databases already have their role templates (the seed ran once); new databases get the
-- role from seed.sql, which runs after the migrations.
do $$ begin
  if exists (select 1 from public.role_definitions) then
    insert into public.role_definitions (role_code, name, description, member_type, scope_kind, is_protected, is_council_role)
    values ('integrated_operations_director', 'Integrated Operations Director',
            'The IO Director step of the escalation ladder. Held together with the Integrated Operations role.',
            'appointed_role', 'organisation', true, false)
    on conflict (role_code) do nothing;
  end if;
end $$;

alter table public.issues drop constraint issues_level_check;
alter table public.issues add constraint issues_level_check check (level in ('department', 'operations', 'io_director', 'board'));

create or replace function app.is_io_director()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role('integrated_operations_director')
$$;

create or replace function app.handles_issue_level(p_level text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case p_level
           when 'department' then app.is_department_head(p_department)
           when 'operations' then app.has_role('integrated_operations') and not app.is_io_director()
           when 'io_director' then app.is_io_director()
           when 'board' then app.is_board()
           else false end
$$;

create or replace function app.issue_handlers(p_level text, p_department text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id
  from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null and (
        (p_level = 'department' and ra.department_id = p_department and ra.role_code in ('department_director', 'department_manager', 'acting_manager'))
     or (p_level = 'operations' and ra.role_code = 'integrated_operations'
         and not exists (select 1 from public.role_assignments d where d.member_id = ra.member_id and d.revoked_at is null
                          and d.role_code = 'integrated_operations_director'))
     or (p_level = 'io_director' and ra.role_code = 'integrated_operations_director')
     or (p_level = 'board' and ra.role_code in ('executive_council', 'managing_trustee')))
$$;

create or replace function app.can_see_issue(p_issue text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.issues i where i.issue_id = p_issue and (
           i.raised_by_member_id = app.current_member_id()
        or app.is_department_head(i.department_id)
        or app.has_role('integrated_operations') or app.is_io_director()
        or app.is_board()
        or (i.category = 'people' and app.has_role('hr_admin'))))
$$;

-- Send up one level, always with a recommendation: department -> IO Manager -> IO Director -> board.
create or replace function api.escalate_issue(p_issue_id text, p_recommendation text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.issues; v_rec text; v_to text;
begin
  v := app.handled_issue(p_issue_id);
  perform app.require(v.level <> 'board', 'ISSUE_ALREADY_AT_BOARD');
  v_rec := app.clean_text(p_recommendation, 10, 1000, 'ISSUE_RECOMMENDATION_REQUIRED');
  v_to := case v.level when 'department' then 'operations' when 'operations' then 'io_director' else 'board' end;
  update public.issues set level = v_to, level_entered_at = now(), updated_at = now() where issue_id = p_issue_id;
  perform app.mark_issue_response(p_issue_id, v_actor);
  insert into public.issue_events (issue_id, kind, actor_member_id, from_level, to_level, note)
  values (p_issue_id, 'escalated', v_actor, v.level, v_to, v_rec);
  perform app.audit('issues', 'issue.escalated', null, p_issue_id, v.department_id, v_rec, jsonb_build_object('from', v.level, 'to', v_to));
  perform app.notify(h, 'issues', 'issue.escalated', 'Issue sent up to you: ' || left(v.title, 80),
                     'Recommendation: ' || left(v_rec, 220), 'issues', p_issue_id, 'high')
  from app.issue_handlers(v_to, v.department_id) h where h <> v_actor;
  return jsonb_build_object('ok', true, 'level', v_to);
end $$;

revoke all on function app.is_io_director() from public, anon, authenticated;
