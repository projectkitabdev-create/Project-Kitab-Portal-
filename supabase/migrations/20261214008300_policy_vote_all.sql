-- =============================================================================
-- Governance policy votes (owner, 14 Dec 2026; README §5 D5 changed). A policy change no longer needs just
-- one other Council voter: every active Executive Council voter and every active Integrated Operations member
-- (including the Integrated Operations Director) votes. The proposal stays open until all of them have voted,
-- and passes if more than half of the votes are yes. Proposing counts as the proposer's yes.
-- =============================================================================

-- Who votes on governance policy.
create or replace function app.is_policy_voter(p_member text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_council_voter(coalesce(p_member, app.current_member_id()))
      or exists (select 1 from public.role_assignments ra
                   join public.members m on m.member_id = ra.member_id and m.status = 'active'
                  where ra.member_id = coalesce(p_member, app.current_member_id())
                    and ra.role_code in ('integrated_operations', 'integrated_operations_director'))
$$;

create or replace function app.policy_voters()
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct m.member_id from public.members m where m.status = 'active' and app.is_policy_voter(m.member_id)
$$;
revoke all on function app.is_policy_voter(text), app.policy_voters() from public, anon;
grant execute on function app.is_policy_voter(text) to authenticated;

create table public.governance_policy_votes (
  proposal_id text not null references public.governance_policy_proposals (proposal_id) on delete cascade,
  member_id   text not null references public.members (member_id),
  vote        text not null check (vote in ('approve', 'reject')),
  note        text,
  voted_at    timestamptz not null default now(),
  primary key (proposal_id, member_id)
);
alter table public.governance_policy_votes enable row level security;
revoke all on public.governance_policy_votes from anon, authenticated;
grant select on public.governance_policy_votes to authenticated;
create policy policy_votes_read on public.governance_policy_votes for select to authenticated
  using (app.can_read_council() or app.is_policy_voter());

-- Integrated Operations members read the policy and its proposals so they can vote.
create policy policy_voters_read on public.governance_policies for select to authenticated using (app.is_policy_voter());
create policy policy_voters_read on public.governance_policy_proposals for select to authenticated using (app.is_policy_voter());

-- Settle a proposal once every current voter has voted: approved if more than half the votes are yes.
create or replace function app.settle_policy_proposal(p_proposal_id text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_p public.governance_policy_proposals; v_yes int; v_all int; v_current public.governance_policies; v_status text; v_last text;
begin
  select * into v_p from public.governance_policy_proposals where proposal_id = p_proposal_id for update;
  if not found or v_p.status <> 'pending_approval' then return coalesce(v_p.status, 'missing'); end if;
  if exists (select 1 from app.policy_voters() v(member_id)
              where not exists (select 1 from public.governance_policy_votes gv where gv.proposal_id = p_proposal_id and gv.member_id = v.member_id)) then
    return 'pending_approval';
  end if;
  select count(*) filter (where vote = 'approve'), count(*) into v_yes, v_all from public.governance_policy_votes where proposal_id = p_proposal_id;
  v_status := case when v_yes * 2 > v_all then 'approved' else 'rejected' end;
  -- Recorded as reviewer: the last voter other than the proposer (a proposal is never reviewed by its proposer).
  select member_id into v_last from public.governance_policy_votes
   where proposal_id = p_proposal_id and member_id <> v_p.requested_by_member_id order by voted_at desc limit 1;
  if v_status = 'approved' then
    v_current := app.current_policy();
    perform app.require(coalesce(v_current.version, 0) = v_p.base_policy_version, 'EXEC_POLICY_VERSION_CONFLICT');
    insert into public.governance_policies (version, appointment_approvals_required, council_appointment_approvals_required,
           decision_quorum_percent, decision_approval_percent, founder_signoff_major_decisions, founder_signoff_council_appointments,
           minimum_voting_days, proposal_id, approved_by_member_id)
    values (v_p.base_policy_version + 1, v_p.appointment_approvals_required, v_p.council_appointment_approvals_required,
            v_p.decision_quorum_percent, v_p.decision_approval_percent, v_p.founder_signoff_major_decisions,
            v_p.founder_signoff_council_appointments, v_p.minimum_voting_days, v_p.proposal_id, coalesce(v_last, v_p.requested_by_member_id));
  end if;
  update public.governance_policy_proposals set status = v_status, reviewed_by_member_id = v_last, reviewed_at = now(),
         review_note = v_yes || ' of ' || v_all || ' votes yes' where proposal_id = p_proposal_id;
  perform app.audit('executive_council', 'executive.governance_policy_' || case when v_status = 'approved' then 'approve' else 'reject' end,
                    null, p_proposal_id, null, v_yes || ' of ' || v_all || ' votes yes');
  return v_status;
end $$;
revoke all on function app.settle_policy_proposal(text) from public, anon, authenticated;

-- Proposing: unchanged, plus the proposer's own yes vote.
create or replace function api.council_propose_policy(p_policy jsonb, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text; v_current public.governance_policies;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_council_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  v_current := app.current_policy();
  insert into public.governance_policy_proposals (base_policy_version, appointment_approvals_required, council_appointment_approvals_required,
         decision_quorum_percent, decision_approval_percent, founder_signoff_major_decisions, founder_signoff_council_appointments,
         minimum_voting_days, requested_by_member_id, reason)
  values (coalesce(v_current.version, 0), (p_policy ->> 'appointmentApprovalsRequired')::int,
          (p_policy ->> 'councilAppointmentApprovalsRequired')::int, (p_policy ->> 'decisionQuorumPercent')::int,
          (p_policy ->> 'decisionApprovalPercent')::int, coalesce((p_policy ->> 'founderSignoffMajorDecisions')::boolean, false),
          coalesce((p_policy ->> 'founderSignoffCouncilAppointments')::boolean, false),
          coalesce((p_policy ->> 'minimumVotingDays')::int, 0), v_actor, app.clean_text(p_reason, 10, 1000, 'EXEC_REASON_REQUIRED'))
  returning proposal_id into v_id;
  insert into public.governance_policy_votes (proposal_id, member_id, vote, note) values (v_id, v_actor, 'approve', 'Proposed it.');
  perform app.audit('executive_council', 'executive.governance_policy_proposed', null, v_id, null, p_reason, p_policy);
  return jsonb_build_object('ok', true, 'proposalId', v_id, 'status', app.settle_policy_proposal(v_id));
end $$;

-- Voting: one vote each, final once cast. The last vote settles the proposal.
create or replace function api.council_review_policy(p_proposal_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_p public.governance_policy_proposals; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_policy_voter(), 'EXEC_POLICY_VOTE_NOT_AUTHORISED');
  perform app.require(p_decision in ('approve', 'reject'), 'EXEC_DECISION_INVALID');
  v_note := app.clean_text(p_note, 10, 1000, 'EXEC_REVIEW_NOTE_REQUIRED');
  select * into v_p from public.governance_policy_proposals where proposal_id = p_proposal_id for update;
  perform app.require(found and v_p.status = 'pending_approval', 'EXEC_POLICY_PROPOSAL_NOT_PENDING');
  perform app.require(not exists (select 1 from public.governance_policy_votes where proposal_id = p_proposal_id and member_id = v_actor),
                      'EXEC_POLICY_ALREADY_VOTED');
  insert into public.governance_policy_votes (proposal_id, member_id, vote, note) values (p_proposal_id, v_actor, p_decision, v_note);
  perform app.audit('executive_council', 'executive.governance_policy_voted', null, p_proposal_id, null, v_note, jsonb_build_object('vote', p_decision));
  return jsonb_build_object('ok', true, 'status', app.settle_policy_proposal(p_proposal_id));
end $$;

-- Settle by hand when a voter left (became inactive) after everyone else had voted.
create or replace function api.settle_policy_proposal(p_proposal_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_policy_voter(), 'EXEC_POLICY_VOTE_NOT_AUTHORISED');
  return jsonb_build_object('ok', true, 'status', app.settle_policy_proposal(p_proposal_id));
end $$;

-- Who votes and how they voted, for the Council page (names of the voters only).
create or replace function api.policy_vote_board(p_proposal_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_policy_voter() or app.can_read_council(), 'EXEC_POLICY_VOTE_NOT_AUTHORISED');
  return coalesce((
    select jsonb_agg(jsonb_build_object('memberId', x.member_id, 'name', m.display_name, 'vote', gv.vote, 'note', gv.note,
                                        'votedAt', gv.voted_at, 'me', x.member_id = v_me) order by gv.voted_at nulls last, m.display_name)
      from (select member_id from app.policy_voters() v(member_id)
            union select member_id from public.governance_policy_votes where proposal_id = p_proposal_id) x
      join public.members m on m.member_id = x.member_id
      left join public.governance_policy_votes gv on gv.proposal_id = p_proposal_id and gv.member_id = x.member_id), '[]'::jsonb);
end $$;

revoke all on function api.council_propose_policy(jsonb, text), api.council_review_policy(text, text, text),
  api.settle_policy_proposal(text), api.policy_vote_board(text) from public, anon;
grant execute on function api.council_propose_policy(jsonb, text), api.council_review_policy(text, text, text),
  api.settle_policy_proposal(text), api.policy_vote_board(text) to authenticated;

-- api.my_needs, from 20261212006600_department_hr.sql: policy votes count for everyone who still has to vote.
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

  -- Leave to decide: HR Lead, or Department HR for their departments' members (api.decide_leave).
  if app.has_role('hr_admin') or app.is_department_hr() then
    select count(*), min(l.requested_at) into v_n, v_oldest
      from public.leaves l where l.status = 'pending' and l.member_id <> v_me
       and (app.has_role('hr_admin') or app.department_hr_covers(l.member_id));
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'leave', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  -- Council: open votes not yet cast, policy proposals to review, trustee sign-offs.
  if app.is_council_voter() then
    select count(*), min(d.created_at) into v_n, v_oldest
      from public.council_decisions d
     where d.status = 'open_for_vote'
       and not exists (select 1 from public.council_votes v where v.decision_id = d.decision_id and v.voter_member_id = v_me);
  else
    v_n := 0; v_oldest := null;
  end if;
  -- Policy votes (migration 8300): every Council voter and Integrated Operations member who has not voted yet.
  if app.is_policy_voter() then
    select v_n + count(*), least(v_oldest, min(p.created_at)) into v_n, v_oldest
      from public.governance_policy_proposals p
     where p.status = 'pending_approval'
       and not exists (select 1 from public.governance_policy_votes gv where gv.proposal_id = p.proposal_id and gv.member_id = v_me);
  end if;
  if app.has_role('managing_trustee') and app.has_capability('executive.major_decision.signoff') then
    select v_n + count(*), least(v_oldest, min(d.created_at)) into v_n, v_oldest
      from public.council_decisions d
     where d.status = 'awaiting_trustee_signoff' and d.requested_by_member_id <> v_me;
  end if;
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'council', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Onboarding books waiting for HR sign-off (api.hr_review_onboarding).
  if (select member_type = 'appointed_role' from public.members where member_id = v_me)
     and ((app.has_role('hr_admin') or app.has_role('executive_council')) and app.has_capability('hr.onboarding.review')
          or app.is_department_hr()) then
    select count(*), min(o.updated_at) into v_n, v_oldest
      from public.onboarding_runs o
      join public.members m on m.member_id = o.member_id
     where o.review_status = 'pending_hr_or_department_review' and o.member_id <> v_me and m.status = 'active'
       and ((app.has_role('hr_admin') or app.has_role('executive_council')) and app.has_capability('hr.onboarding.review')
            or app.department_hr_covers(o.member_id));
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'members', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  -- Conduct notes waiting for HR (api.decide_conduct_note).
  if app.member_has_capability(v_me, 'hr.members.manage') or app.is_department_hr() then
    select count(*), min(c.recorded_at) into v_n, v_oldest
      from public.drive_conduct_notes c where c.status = 'awaiting_hr' and c.member_id <> v_me
       and (app.member_has_capability(v_me, 'hr.members.manage') or app.department_hr_covers(c.member_id));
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

  -- Event timeline stages due within three days or late (migration 6500).
  select count(*), min(s.due_at) into v_n, v_oldest
    from public.drives d cross join lateral app.event_open_stages(d.drive_id) s
   where d.kind = 'event' and d.status = 'open' and d.starts_at > now()
     and s.due_at <= now() + interval '3 days' and app.can_manage_drive(d.drive_id);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'events', 'count', v_n, 'oldestAt', v_oldest); end if;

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
