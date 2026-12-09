-- Navigation rework (Draft C, owner 9 Dec 2026): "Needs you".
--
-- One read that says, for the signed-in member, which pages have something waiting on them and how
-- much: work to review, leave to decide, requests to accept, issues at their level, votes, and so on.
-- The rail's "Needs you" section and the Today page both read it. Each source repeats the check of
-- the action it points to (the api.* function that would act on it), so a count never shows something
-- the member could not act on. Counts and the oldest waiting time only: no titles, names or text.

create or replace function api.my_needs()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := app.require_member();
  v_out jsonb := '[]'::jsonb;
  v_n int; v_oldest timestamptz;
  v_today date := app.ist_today();
begin
  -- Work submitted for review in a department the member reviews (api.review_work_submission).
  select count(*), min(s.submitted_at) into v_n, v_oldest
    from public.work_submissions s
    join public.work_assignments a on a.assignment_id = s.assignment_id
   where s.review_status = 'pending_review' and a.status = 'submitted' and a.member_id <> v_me
     and app.has_department_capability('work.review.department', a.department_id);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'reviews', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Volunteering hours to review on the member's route (api.review_volunteering_entry).
  select count(*), min(e.submitted_at) into v_n, v_oldest
    from public.volunteering_entries e
   where e.status = 'pending_review' and e.member_id <> v_me
     and case e.review_route
           when 'department_manager'    then app.has_department_capability('volunteer.hours.review.department', e.department_id)
           when 'integrated_operations' then app.has_capability('volunteer.hours.review.managers')
           when 'executive_council'     then app.has_capability('volunteer.hours.review.executive')
           else false end;
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'volunteering', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Requests sent to a department the member heads (api.accept_department_request).
  select count(*), min(r.sent_at) into v_n, v_oldest
    from public.department_requests r
   where r.status = 'sent' and app.is_department_head(r.to_department_id);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'requests', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Open issues at a level the member handles (app.handled_issue).
  select count(*), min(i.level_entered_at) into v_n, v_oldest
    from public.issues i
   where i.status = 'open' and app.can_see_issue(i.issue_id) and app.handles_issue_level(i.level, i.department_id);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'issues', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Leave to decide: HR (api.decide_leave).
  if app.has_role('hr_admin') then
    select count(*), min(l.requested_at) into v_n, v_oldest
      from public.leaves l where l.status = 'pending' and l.member_id <> v_me;
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'leave', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  -- Council: open votes not yet cast, policy proposals to review, trustee sign-offs.
  if app.is_council_voter() then
    select count(*), min(d.created_at) into v_n, v_oldest
      from public.council_decisions d
     where d.status = 'open_for_vote'
       and not exists (select 1 from public.council_votes v where v.decision_id = d.decision_id and v.voter_member_id = v_me);
    select v_n + count(*), least(v_oldest, min(p.created_at)) into v_n, v_oldest
      from public.governance_policy_proposals p
     where p.status = 'pending_approval' and p.requested_by_member_id <> v_me;
  else
    v_n := 0; v_oldest := null;
  end if;
  if app.has_role('managing_trustee') and app.has_capability('executive.major_decision.signoff') then
    select v_n + count(*), least(v_oldest, min(d.created_at)) into v_n, v_oldest
      from public.council_decisions d
     where d.status = 'awaiting_trustee_signoff' and d.requested_by_member_id <> v_me;
  end if;
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'council', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Onboarding books waiting for HR sign-off (api.hr_review_onboarding).
  if (select member_type = 'appointed_role' from public.members where member_id = v_me)
     and (app.has_role('hr_admin') or app.has_role('executive_council')) and app.has_capability('hr.onboarding.review') then
    select count(*), min(o.updated_at) into v_n, v_oldest
      from public.onboarding_runs o
      join public.members m on m.member_id = o.member_id
     where o.review_status = 'pending_hr_or_department_review' and o.member_id <> v_me and m.status = 'active';
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'members', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  -- Conduct notes waiting for HR (api.decide_conduct_note).
  if app.member_has_capability(v_me, 'hr.members.manage') then
    select count(*), min(c.recorded_at) into v_n, v_oldest
      from public.drive_conduct_notes c where c.status = 'awaiting_hr' and c.member_id <> v_me;
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'conduct', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  -- Monthly reports to review and KPIs to approve (api.review_monthly_report, api.decide_kpi).
  select count(*), min(r.sent_at) into v_n, v_oldest
    from public.monthly_reports r
   where r.reviewed_at is null and r.author_member_id <> v_me and app.report_can_review(v_me, r.report_id);
  if app.has_role_group('board') then
    select v_n + count(*), least(v_oldest, min(k.proposed_at)) into v_n, v_oldest
      from public.kpi_definitions k where k.status = 'proposed' and k.proposed_by_member_id <> v_me;
  end if;
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'reports', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Workflow proposals waiting for this side's approval (api.approve_workflow).
  select count(*), min(w.proposed_at) into v_n, v_oldest
    from public.workflow_proposals w
   where w.status = 'pending' and w.proposed_by_member_id <> v_me
     and ((app.has_role('hr_admin') and w.hr_approved_by is null and w.io_approved_by is distinct from v_me)
       or (app.has_role('integrated_operations') and w.io_approved_by is null and w.hr_approved_by is distinct from v_me));
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'workflows', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Internship reports due from the supervisor (api.send_internship_report): a month in, none sent.
  select count(*), min(i.started_on + 30)::timestamptz into v_n, v_oldest
    from public.internships i
   where i.supervisor_member_id = v_me and i.status = 'open' and v_today >= i.started_on + 30
     and not exists (select 1 from public.internship_reports r where r.internship_id = i.internship_id and r.sent_at is not null);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'internships', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Drives the member runs that start within two days and have not been briefed ("no briefing, no drive").
  select count(*), min(d.starts_at) into v_n, v_oldest
    from public.drives d
   where d.poc_member_id = v_me and d.status = 'open' and d.briefed_at is null
     and d.starts_at > now() and d.starts_at <= now() + interval '2 days';
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'drives', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- New volunteers past their third day and not yet welcomed (the welcome list).
  if app.welcome_reader() then
    select count(*), min(m.created_at) into v_n, v_oldest
      from public.members m
     where app.is_new_volunteer(m.member_id) and m.member_id <> v_me
       and m.created_at < now() - interval '3 days'
       and not exists (select 1 from public.volunteer_welcomes w where w.member_id = m.member_id);
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'welcome', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  return v_out;
end $$;

revoke execute on function api.my_needs() from public, anon;
grant execute on function api.my_needs() to authenticated;
