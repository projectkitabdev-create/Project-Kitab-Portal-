-- =============================================================================
-- Migration 3400: the first-login portal intro, and the organisation dashboard.
--
-- Intro: every member walks through the portal once, stop by stop, before using
-- it. Each stop they finish is saved here, so a member who leaves half-way picks
-- up at the same stop on any device. Which stops a member sees depends on their
-- roles and is decided by the website; the database records what was done.
--
-- Dashboard: one read-only snapshot of the whole organisation for department
-- managers and everyone above them (directors, Integrated Operations, Campaigns
-- leadership, HR, the Executive Council and the Managing Trustee). It returns
-- counts only: no member is named, so nobody learns more about a person than
-- their own role already shows them. Complaints are never included.
-- =============================================================================

-- ------------------------------------------------------------------- intro --
create table public.portal_intro (
  member_id     text primary key references public.members(member_id) on delete cascade,
  stops_done    text[] not null default '{}',
  started_at    timestamptz not null default now(),
  completed_at  timestamptz,
  updated_at    timestamptz not null default now(),
  constraint portal_intro_stop_count check (cardinality(stops_done) <= 40)
);

alter table public.portal_intro enable row level security;
create policy own_intro on public.portal_intro for select to authenticated
  using (member_id = app.current_member_id());
grant select on public.portal_intro to authenticated;

-- Record one finished stop. Safe to repeat; the order of first completion is kept.
create or replace function api.intro_mark_stop(p_stop text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_stop text := app.valid_slug(p_stop, 40, 'INTRO_STOP_INVALID');
  v_row public.portal_intro;
begin
  insert into public.portal_intro (member_id, stops_done) values (v_actor, array[v_stop])
  on conflict (member_id) do update
     set stops_done = case when v_stop = any (public.portal_intro.stops_done) then public.portal_intro.stops_done
                           else public.portal_intro.stops_done || v_stop end,
         updated_at = now()
  returning * into v_row;
  return jsonb_build_object('stopsDone', to_jsonb(v_row.stops_done), 'completedAt', v_row.completed_at);
end $$;

-- Finish the intro. The member must have finished at least one stop first.
create or replace function api.intro_complete()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_row public.portal_intro;
begin
  update public.portal_intro set completed_at = coalesce(completed_at, now()), updated_at = now()
   where member_id = v_actor and cardinality(stops_done) > 0
  returning * into v_row;
  perform app.require(v_row.member_id is not null, 'INTRO_NOT_STARTED');
  return jsonb_build_object('stopsDone', to_jsonb(v_row.stops_done), 'completedAt', v_row.completed_at);
end $$;

revoke all on function api.intro_mark_stop(text), api.intro_complete() from public, anon;
grant execute on function api.intro_mark_stop(text), api.intro_complete() to authenticated;

-- --------------------------------------------------------------- dashboard --
-- Roles that may see the organisation dashboard: department managers and above.
create or replace function app.can_see_dashboard()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments ra
      join public.members m on m.member_id = ra.member_id and m.status = 'active'
     where ra.member_id = app.current_member_id() and ra.revoked_at is null
       and ra.role_code in ('department_manager', 'acting_manager', 'department_director', 'integrated_operations',
                            'integrated_operations_director', 'campaigns_leadership', 'hr_admin',
                            'executive_council', 'managing_trustee'))
$$;
revoke all on function app.can_see_dashboard() from public, anon;
grant execute on function app.can_see_dashboard() to authenticated;

create or replace function api.organisation_dashboard()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_now timestamptz := now();
  v_month_ago timestamptz := now() - interval '30 days';
  v_people jsonb; v_work jsonb; v_volunteering jsonb; v_drives jsonb; v_requests jsonb; v_issues jsonb;
  v_campaigns jsonb; v_departments jsonb; v_mine text[];
begin
  perform app.require(app.can_see_dashboard(), 'DASHBOARD_NOT_AUTHORISED');

  -- The departments the viewer belongs to or leads, so the page can mark them.
  select coalesce(array_agg(distinct d), '{}') into v_mine from (
    select department_id d from public.member_departments where member_id = v_actor
    union select department_id from public.role_assignments
     where member_id = v_actor and revoked_at is null and department_id is not null) x;

  -- People: active members, open invitations, tiers, induction, who is away today.
  select jsonb_build_object(
    'activeMembers', (select count(*) from public.members where status = 'active'),
    'joinedLast30Days', (select count(*) from public.members where status = 'active' and linked_at >= v_month_ago),
    'openInvitations', (select count(*) from public.member_invitations where status = 'invited' and expires_at > v_now),
    'byTier', (select coalesce(jsonb_object_agg(t, n), '{}') from (
                 select coalesce(tier, 'appointed') t, count(*) n from public.members where status = 'active' group by 1) x),
    'onboarding', (select jsonb_build_object(
                     'notStarted', count(*) filter (where coalesce(r.status, 'not_started') = 'not_started'),
                     'inProgress', count(*) filter (where r.status = 'in_progress'),
                     'awaitingReview', count(*) filter (where r.status = 'member_completed_pending_review'),
                     'completed', count(*) filter (where r.status = 'completed'))
                   from public.members m left join public.onboarding_runs r on r.member_id = m.member_id
                  where m.status = 'active'),
    'awayToday', (select count(distinct member_id) from public.leaves
                   where status = 'approved' and v_today between starts_on and ends_on),
    'introFinished', (select count(*) from public.portal_intro i join public.members m on m.member_id = i.member_id
                       where m.status = 'active' and i.completed_at is not null))
  into v_people;

  -- Work across every department (practice and demo work left out).
  select jsonb_build_object(
    'open', count(*) filter (where status in ('assigned', 'in_progress', 'changes_requested', 'submitted')),
    'awaitingReview', count(*) filter (where status = 'submitted'),
    'changesRequested', count(*) filter (where status = 'changes_requested'),
    'overdue', count(*) filter (where status in ('assigned', 'in_progress', 'changes_requested') and due_date < v_today),
    'dueThisWeek', count(*) filter (where status in ('assigned', 'in_progress', 'changes_requested')
                                     and due_date between v_today and v_today + 7),
    'urgent', count(*) filter (where status in ('assigned', 'in_progress', 'changes_requested', 'submitted')
                                and priority in ('high', 'urgent')),
    'approvedLast30Days', count(*) filter (where status = 'approved' and updated_at >= v_month_ago))
  into v_work from public.work_assignments where not is_demo;

  -- Volunteering hours.
  select jsonb_build_object(
    'hoursApprovedLast30Days', coalesce(sum(approved_hours) filter (where status in ('approved', 'adjusted') and reviewed_at >= v_month_ago), 0),
    'hoursApprovedThisYear', coalesce(sum(approved_hours) filter (where status in ('approved', 'adjusted')
                                        and reviewed_at >= date_trunc('year', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'), 0),
    'entriesAwaitingReview', count(*) filter (where status = 'pending_review'),
    'reviewsOverdue', count(*) filter (where status = 'pending_review' and review_due_at < v_now))
  into v_volunteering from public.volunteering_entries;

  -- Drives: the next ones, by name (drives are open to every member anyway).
  select jsonb_build_object(
    'upcomingCount', (select count(*) from public.drives where status = 'open' and starts_at >= v_now),
    'next', coalesce((select jsonb_agg(x order by x ->> 'startsAt') from (
        select jsonb_build_object('driveId', d.drive_id, 'title', d.title, 'departmentId', d.department_id,
                 'location', d.location, 'startsAt', d.starts_at, 'capacity', d.capacity,
                 'going', (select count(*) from public.drive_rsvps r where r.drive_id = d.drive_id and r.status = 'going')) x
          from public.drives d where d.status = 'open' and d.starts_at >= v_now
         order by d.starts_at limit 5) s), '[]'))
  into v_drives;

  -- Requests between departments.
  select jsonb_build_object(
    'open', count(*) filter (where status in ('sent', 'accepted')),
    'awaitingReply', count(*) filter (where status = 'sent'),
    'replyOverdue', count(*) filter (where status = 'sent' and reply_due_at < v_now),
    'deliveredLast30Days', count(*) filter (where status = 'delivered' and delivered_at >= v_month_ago))
  into v_requests from public.department_requests;

  -- Issues on the escalation ladder: counts by level only.
  select jsonb_build_object(
    'open', count(*) filter (where status = 'open'),
    'byLevel', coalesce((select jsonb_object_agg(level, n) from (
                 select level, count(*) n from public.issues where status = 'open' group by level) x), '{}'),
    'settledLast30Days', count(*) filter (where status = 'settled' and settled_at >= v_month_ago))
  into v_issues from public.issues;

  -- Campaigns: the live ones by name.
  select jsonb_build_object(
    'byStatus', coalesce((select jsonb_object_agg(status, n) from (
                   select status, count(*) n from public.campaigns group by status) x), '{}'),
    'live', coalesce((select jsonb_agg(jsonb_build_object('campaignId', c.campaign_id, 'title', c.title, 'status', c.status,
                       'stage', c.stage, 'targetDate', c.target_date) order by c.target_date nulls last, c.title)
                  from public.campaigns c where c.status in ('active', 'planning', 'on_hold')), '[]'))
  into v_campaigns;

  -- One row per active department, in the structure's order.
  select coalesce(jsonb_agg(jsonb_build_object(
           'departmentId', d.department_id, 'name', d.name, 'divisionId', dv.division_id, 'divisionName', dv.name,
           'mine', d.department_id = any (v_mine),
           'members', (select count(*) from public.member_departments md join public.members m on m.member_id = md.member_id
                        where md.department_id = d.department_id and m.status = 'active'),
           'openWork', (select count(*) from public.work_assignments w where w.department_id = d.department_id and not w.is_demo
                         and w.status in ('assigned', 'in_progress', 'changes_requested', 'submitted')),
           'overdue', (select count(*) from public.work_assignments w where w.department_id = d.department_id and not w.is_demo
                        and w.status in ('assigned', 'in_progress', 'changes_requested') and w.due_date < v_today),
           'awaitingReview', (select count(*) from public.work_assignments w where w.department_id = d.department_id
                               and not w.is_demo and w.status = 'submitted'),
           'hoursLast30Days', (select coalesce(sum(approved_hours), 0) from public.volunteering_entries e
                                where e.department_id = d.department_id and e.status in ('approved', 'adjusted')
                                  and e.reviewed_at >= v_month_ago),
           'upcomingDrives', (select count(*) from public.drives x where x.department_id = d.department_id
                               and x.status = 'open' and x.starts_at >= v_now),
           'requestsWaiting', (select count(*) from public.department_requests r where r.to_department_id = d.department_id
                                and r.status in ('sent', 'accepted')),
           'awayToday', (select count(distinct l.member_id) from public.leaves l where l.department_id = d.department_id
                          and l.status = 'approved' and v_today between l.starts_on and l.ends_on))
         order by dv.sort_order, dv.name, d.sort_order, d.name), '[]')
    into v_departments
    from public.departments d join public.divisions dv on dv.division_id = d.division_id
   where d.status = 'active';

  return jsonb_build_object('generatedAt', v_now, 'people', v_people, 'work', v_work, 'volunteering', v_volunteering,
    'drives', v_drives, 'requests', v_requests, 'issues', v_issues, 'campaigns', v_campaigns, 'departments', v_departments);
end $$;

revoke all on function api.organisation_dashboard() from public, anon;
grant execute on function api.organisation_dashboard() to authenticated;
