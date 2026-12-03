-- =============================================================================
-- Migration 2200: feature E, the issue tracker and escalation ladder.
-- Source: docs/departments/integrated-operations.md, management.md, executive-council.md.
--
-- Ladder: department head -> Integrated Operations -> the board (Executive Council, trustees and
-- founders). The documents name an IO Manager and an IO Director as two rungs; the portal has one
-- Integrated Operations role, so they share one level until separate roles exist.
--  - First response within 24 h of being raised; settled, or sent up WITH a recommendation, within
--    48 h of reaching its current level. Timers are computed from the timestamps kept here.
--  - Only money, legal/registration and reputation/safety issues may go to the board directly.
--  - The board tags every issue that reaches it as allowed or unauthorised. Unauthorised issues
--    go back to Integrated Operations with the cause recorded.
--  - Conflicts, welfare concerns and complaints about people (category "people") also go to HR.
--  - The Friday digest (decisions needed, settled, open, unauthorised count) is a read function.
-- =============================================================================

create table public.issues (
  issue_id             text primary key default ('ISS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  department_id        text not null references public.departments(department_id),
  category             text not null check (category in ('operations', 'people', 'money', 'legal', 'reputation_safety')),
  title                text not null check (length(title) between 5 and 120),
  details              text not null check (length(details) between 10 and 2000),
  level                text not null check (level in ('department', 'operations', 'board')),
  status               text not null default 'open' check (status in ('open', 'settled')),
  raised_by_member_id  text not null references public.members(member_id),
  raised_at            timestamptz not null default now(),
  went_direct_to_board boolean not null default false,
  level_entered_at     timestamptz not null default now(),
  first_response_at    timestamptz,
  first_response_by_member_id text references public.members(member_id),
  board_tag            text check (board_tag in ('allowed', 'unauthorised')),
  board_tagged_at      timestamptz,
  settled_at           timestamptz,
  settled_by_member_id text references public.members(member_id),
  outcome              text check (outcome is null or length(outcome) between 10 and 1000),
  updated_at           timestamptz not null default now(),
  constraint issue_settled_complete check ((status = 'settled') = (settled_at is not null and outcome is not null))
);
create index issues_open_idx on public.issues (level, status, department_id);

create table public.issue_events (
  event_id        uuid primary key default gen_random_uuid(),
  issue_id        text not null references public.issues(issue_id) on delete cascade,
  kind            text not null check (kind in ('raised', 'response', 'escalated', 'tagged_allowed', 'sent_back', 'settled')),
  actor_member_id text not null references public.members(member_id),
  from_level      text,
  to_level        text,
  note            text not null check (length(note) between 1 and 1000),
  created_at      timestamptz not null default now()
);
create index issue_events_issue_idx on public.issue_events (issue_id, created_at);

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues'));

-- ------------------------------------------------------------------- helpers --
create or replace function app.is_board()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role('executive_council') or app.has_role('managing_trustee')
$$;

create or replace function app.is_department_head(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra
                  where ra.member_id = app.current_member_id() and ra.revoked_at is null and ra.department_id = p_department
                    and ra.role_code in ('department_director', 'department_manager', 'acting_manager'))
$$;

-- Who handles an issue at a given level.
create or replace function app.handles_issue_level(p_level text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case p_level
           when 'department' then app.is_department_head(p_department)
           when 'operations' then app.has_role('integrated_operations')
           when 'board' then app.is_board()
           else false end
$$;

create or replace function app.can_see_issue(p_issue text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.issues i where i.issue_id = p_issue and (
           i.raised_by_member_id = app.current_member_id()
        or app.is_department_head(i.department_id)
        or app.has_role('integrated_operations')
        or app.is_board()
        or (i.category = 'people' and app.has_role('hr_admin'))))
$$;

create or replace function app.issue_handlers(p_level text, p_department text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id
  from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null and (
        (p_level = 'department' and ra.department_id = p_department and ra.role_code in ('department_director', 'department_manager', 'acting_manager'))
     or (p_level = 'operations' and ra.role_code = 'integrated_operations')
     or (p_level = 'board' and ra.role_code in ('executive_council', 'managing_trustee')))
$$;

-- Locks an open issue and checks the caller handles its current level.
create or replace function app.handled_issue(p_issue text)
returns public.issues language plpgsql volatile security definer set search_path = '' as $$
declare v public.issues;
begin
  select * into v from public.issues where issue_id = p_issue for update;
  perform app.require(found and app.can_see_issue(p_issue), 'ISSUE_NOT_FOUND');
  perform app.require(v.status = 'open', 'ISSUE_ALREADY_SETTLED');
  perform app.require(app.handles_issue_level(v.level, v.department_id), 'ISSUE_NOT_YOUR_LEVEL');
  return v;
end $$;

-- First response: the first note or action by a handler counts.
create or replace function app.mark_issue_response(p_issue text, p_actor text)
returns void language sql volatile security definer set search_path = '' as $$
  update public.issues set first_response_at = now(), first_response_by_member_id = p_actor
   where issue_id = p_issue and first_response_at is null
$$;

-- ----------------------------------------------------------------------- RLS --
alter table public.issues enable row level security;
alter table public.issue_events enable row level security;
create policy issues_read on public.issues for select to authenticated using (app.can_see_issue(issue_id));
create policy issue_events_read on public.issue_events for select to authenticated using (app.can_see_issue(issue_id));
grant select on public.issues, public.issue_events to authenticated;

-- ----------------------------------------------------------------------- API --
-- Raise an issue. Department heads raise for their own department; Integrated Operations, HR and
-- the board for any department. It starts with the department head unless it is a money, legal or
-- reputation/safety issue sent straight to the board. Board members may also log a call or message
-- that reached them directly (any category), then tag it.
create or replace function api.raise_issue(p_department_id text, p_category text, p_title text, p_details text, p_to_board boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_title text; v_details text; v_level text; v_id text; v_dept_name text;
begin
  select name into v_dept_name from public.departments where department_id = p_department_id and status = 'active';
  perform app.require(v_dept_name is not null, 'ISSUE_DEPARTMENT_INVALID');
  perform app.require(app.is_department_head(p_department_id) or app.has_role('integrated_operations')
                      or app.has_role('hr_admin') or app.is_board(), 'ISSUE_RAISE_NOT_AUTHORISED');
  perform app.require(p_category in ('operations', 'people', 'money', 'legal', 'reputation_safety'), 'ISSUE_CATEGORY_INVALID');
  perform app.require(not coalesce(p_to_board, false) or p_category in ('money', 'legal', 'reputation_safety') or app.is_board(),
                      'ISSUE_NOT_FOR_BOARD');
  v_title := app.clean_text(p_title, 5, 120, 'ISSUE_TITLE_REQUIRED');
  v_details := app.clean_text(p_details, 10, 2000, 'ISSUE_DETAILS_REQUIRED');
  v_level := case when coalesce(p_to_board, false) then 'board' else 'department' end;
  insert into public.issues (department_id, category, title, details, level, raised_by_member_id, went_direct_to_board)
  values (p_department_id, p_category, v_title, v_details, v_level, v_actor, v_level = 'board')
  returning issue_id into v_id;
  insert into public.issue_events (issue_id, kind, actor_member_id, to_level, note) values (v_id, 'raised', v_actor, v_level, v_title);
  perform app.audit('issues', 'issue.raised', null, v_id, p_department_id, v_title, jsonb_build_object('category', p_category, 'level', v_level));
  perform app.notify(h, 'issues', 'issue.raised', 'New issue: ' || left(v_title, 90),
                     v_dept_name || '. First response due within 24 hours.', 'issues', v_id, 'high')
  from app.issue_handlers(v_level, p_department_id) h where h <> v_actor;
  if p_category = 'people' then
    perform app.notify(h, 'issues', 'issue.people', 'A people issue was raised',
                       v_dept_name || ': ' || left(v_title, 90) || '. HR should hear about it within 48 hours.', 'issues', v_id, 'high')
    from app.members_with_capability('hr.members.read', array['hr_admin']) h where h <> v_actor;
  end if;
  return jsonb_build_object('ok', true, 'issueId', v_id, 'level', v_level);
end $$;

create or replace function api.respond_to_issue(p_issue_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.issues; v_note text;
begin
  v := app.handled_issue(p_issue_id);
  v_note := app.clean_text(p_note, 2, 1000, 'ISSUE_NOTE_REQUIRED');
  insert into public.issue_events (issue_id, kind, actor_member_id, from_level, note) values (p_issue_id, 'response', v_actor, v.level, v_note);
  perform app.mark_issue_response(p_issue_id, v_actor);
  update public.issues set updated_at = now() where issue_id = p_issue_id;
  if v.raised_by_member_id <> v_actor then
    perform app.notify(v.raised_by_member_id, 'issues', 'issue.response', 'Reply on your issue', left(v.title, 80) || ': ' || left(v_note, 200),
                       'issues', p_issue_id, 'normal');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Send up one level, always with a recommendation. Department -> Integrated Operations -> board.
create or replace function api.escalate_issue(p_issue_id text, p_recommendation text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.issues; v_rec text; v_to text;
begin
  v := app.handled_issue(p_issue_id);
  perform app.require(v.level <> 'board', 'ISSUE_ALREADY_AT_BOARD');
  v_rec := app.clean_text(p_recommendation, 10, 1000, 'ISSUE_RECOMMENDATION_REQUIRED');
  v_to := case v.level when 'department' then 'operations' else 'board' end;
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

-- The board tags every issue that reaches it. Unauthorised: back to Integrated Operations with the cause.
create or replace function api.tag_board_issue(p_issue_id text, p_tag text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.issues; v_note text;
begin
  v := app.handled_issue(p_issue_id);
  perform app.require(v.level = 'board', 'ISSUE_NOT_AT_BOARD');
  perform app.require(p_tag in ('allowed', 'unauthorised'), 'ISSUE_TAG_INVALID');
  perform app.require(v.board_tag is null, 'ISSUE_ALREADY_TAGGED');
  v_note := app.clean_text(p_note, case when p_tag = 'unauthorised' then 10 else 2 end, 1000, 'ISSUE_NOTE_REQUIRED');
  update public.issues set board_tag = p_tag, board_tagged_at = now(), updated_at = now(),
         level = case when p_tag = 'unauthorised' then 'operations' else level end,
         level_entered_at = case when p_tag = 'unauthorised' then now() else level_entered_at end
   where issue_id = p_issue_id;
  perform app.mark_issue_response(p_issue_id, v_actor);
  insert into public.issue_events (issue_id, kind, actor_member_id, from_level, to_level, note)
  values (p_issue_id, case when p_tag = 'unauthorised' then 'sent_back' else 'tagged_allowed' end, v_actor, 'board',
          case when p_tag = 'unauthorised' then 'operations' else 'board' end, v_note);
  perform app.audit('issues', 'issue.board_' || p_tag, null, p_issue_id, v.department_id, v_note, '{}');
  if p_tag = 'unauthorised' then
    perform app.notify(h, 'issues', 'issue.sent_back', 'The board sent an issue back: ' || left(v.title, 70),
                       'Not board business. Cause: ' || left(v_note, 200), 'issues', p_issue_id, 'high')
    from app.issue_handlers('operations', v.department_id) h where h <> v_actor;
  end if;
  return jsonb_build_object('ok', true, 'tag', p_tag);
end $$;

create or replace function api.settle_issue(p_issue_id text, p_outcome text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.issues; v_outcome text;
begin
  v := app.handled_issue(p_issue_id);
  perform app.require(v.level <> 'board' or v.board_tag is not null, 'ISSUE_TAG_FIRST');
  v_outcome := app.clean_text(p_outcome, 10, 1000, 'ISSUE_OUTCOME_REQUIRED');
  update public.issues set status = 'settled', settled_at = now(), settled_by_member_id = v_actor, outcome = v_outcome, updated_at = now()
   where issue_id = p_issue_id;
  perform app.mark_issue_response(p_issue_id, v_actor);
  insert into public.issue_events (issue_id, kind, actor_member_id, from_level, note) values (p_issue_id, 'settled', v_actor, v.level, v_outcome);
  perform app.audit('issues', 'issue.settled', null, p_issue_id, v.department_id, v_outcome, jsonb_build_object('level', v.level));
  if v.raised_by_member_id <> v_actor then
    perform app.notify(v.raised_by_member_id, 'issues', 'issue.settled', 'Your issue is settled', left(v.title, 80) || ': ' || left(v_outcome, 200),
                       'issues', p_issue_id, 'normal');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- The Friday digest for the week ending p_week_end (default: now). One row per section item.
create or replace function api.issue_digest(p_week_end timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_end timestamptz := coalesce(p_week_end, now()); v_start timestamptz := coalesce(p_week_end, now()) - interval '7 days';
begin
  perform app.require_member();
  perform app.require(app.has_role('integrated_operations') or app.is_board(), 'ISSUE_DIGEST_NOT_AUTHORISED');
  return jsonb_build_object(
    'weekStart', v_start, 'weekEnd', v_end,
    'decisionsNeeded', coalesce((select jsonb_agg(jsonb_build_object('issueId', issue_id, 'title', title, 'departmentId', department_id,
                                   'category', category, 'since', level_entered_at, 'tag', board_tag) order by level_entered_at)
                                 from public.issues where status = 'open' and level = 'board'), '[]'),
    'settled', coalesce((select jsonb_agg(jsonb_build_object('issueId', issue_id, 'title', title, 'departmentId', department_id,
                           'level', level, 'outcome', outcome, 'settledAt', settled_at) order by settled_at)
                         from public.issues where status = 'settled' and settled_at >= v_start and settled_at < v_end), '[]'),
    'open', coalesce((select jsonb_agg(jsonb_build_object('issueId', issue_id, 'title', title, 'departmentId', department_id,
                        'level', level, 'raisedAt', raised_at, 'overdue', level_entered_at < v_end - interval '48 hours') order by raised_at)
                      from public.issues where status = 'open' and level <> 'board'), '[]'),
    'unauthorised', (select count(*) from public.issues where board_tag = 'unauthorised' and board_tagged_at >= v_start and board_tagged_at < v_end),
    'raised', (select count(*) from public.issues where raised_at >= v_start and raised_at < v_end),
    'respondedIn24h', (select count(*) from public.issues where raised_at >= v_start and raised_at < v_end
                          and first_response_at is not null and first_response_at <= raised_at + interval '24 hours'));
end $$;

do $$
declare f text;
begin
  foreach f in array array['api.raise_issue(text, text, text, text, boolean)', 'api.respond_to_issue(text, text)',
                           'api.escalate_issue(text, text)', 'api.tag_board_issue(text, text, text)', 'api.settle_issue(text, text)',
                           'api.issue_digest(timestamptz)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['app.is_board()', 'app.is_department_head(text)', 'app.handles_issue_level(text, text)',
                           'app.issue_handlers(text, text)', 'app.handled_issue(text)', 'app.mark_issue_response(text, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  -- app.can_see_issue is used by the RLS policies, so authenticated keeps EXECUTE on it.
  execute 'revoke all on function app.can_see_issue(text) from public, anon';
  execute 'grant execute on function app.can_see_issue(text) to authenticated';
end $$;
