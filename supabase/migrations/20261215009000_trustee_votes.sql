-- =============================================================================
-- Migration 9000: the Managing Trustee votes on Council resolutions and on governance
-- policy (owner decision, 15 Dec 2026).
--
-- Until now only Executive Council voters voted on resolutions, and Council voters plus
-- Integrated Operations members voted on policy. The Managing Trustee now votes on both,
-- and counts towards the resolution roster (quorum and Council size at resolution).
--
-- Unchanged:
--   * app.is_council_voter() and app.council_member_ids() still mean Executive Council
--     membership, so appointments, raising resolutions, proposing policy and closing a
--     vote stay with the Council.
--   * The Trustee's final sign-off on major resolutions stays as it is, including on a
--     resolution the Trustee voted on.
-- =============================================================================

-- Who votes on Council resolutions: Council voters, plus an active Managing Trustee who
-- holds the sign-off capability (the same capability test style as app.is_council_voter).
create or replace function app.is_resolution_voter(p_member text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_council_voter(coalesce(p_member, app.current_member_id()))
      or exists (
        select 1
        from public.role_assignments ra
        join public.members m on m.member_id = ra.member_id and m.status = 'active'
        join public.role_capabilities rc on rc.role_code = ra.role_code and rc.capability_code = 'executive.major_decision.signoff'
        where ra.member_id = coalesce(p_member, app.current_member_id())
          and ra.role_code = 'managing_trustee'
          and ra.revoked_at is null)
$$;

create or replace function app.resolution_voter_ids()
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct m.member_id from public.members m where m.status = 'active' and app.is_resolution_voter(m.member_id)
$$;
revoke all on function app.is_resolution_voter(text), app.resolution_voter_ids() from public, anon;
grant execute on function app.is_resolution_voter(text) to authenticated;

-- Policy voters (migration 8300) gain the Trustee. app.policy_voters() reads this, so the
-- vote board and settling follow without further change.
create or replace function app.is_policy_voter(p_member text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_resolution_voter(coalesce(p_member, app.current_member_id()))
      or exists (select 1 from public.role_assignments ra
                   join public.members m on m.member_id = ra.member_id and m.status = 'active'
                  where ra.member_id = coalesce(p_member, app.current_member_id())
                    and ra.role_code in ('integrated_operations', 'integrated_operations_director'))
$$;

-- Casting a resolution vote: any resolution voter.
create or replace function api.council_vote(p_decision_id text, p_vote text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_status text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  perform app.require(app.is_resolution_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  perform app.require(p_vote in ('approve', 'reject', 'abstain'), 'EXEC_VOTE_INVALID');
  select status into v_status from public.council_decisions where decision_id = p_decision_id for share;
  perform app.require(v_status = 'open_for_vote', 'EXEC_DECISION_NOT_OPEN');
  begin
    insert into public.council_votes (decision_id, voter_member_id, vote, note)
    values (p_decision_id, v_actor, p_vote, app.clean_text(p_note, 10, 1000, 'EXEC_VOTE_NOTE_REQUIRED'));
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'EXEC_VOTE_ALREADY_RECORDED';
  end;
  perform app.audit('executive_council', 'executive.resolution_vote_recorded', null, p_decision_id, null, null, jsonb_build_object('vote', p_vote));
  return jsonb_build_object('ok', true, 'vote', p_vote);
end $$;

-- Closing a vote: still a Council voter's job; the roster and the tally now include the Trustee.
create or replace function api.council_resolve_decision(p_decision_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_d public.council_decisions; v_note text;
  v_size int; v_approve int; v_reject int; v_abstain int; v_quorum int; v_passed boolean; v_next text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  perform app.require(app.is_council_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  v_note := app.clean_text(p_note, 10, 1000, 'EXEC_RESOLUTION_NOTE_REQUIRED');
  select * into v_d from public.council_decisions where decision_id = p_decision_id for update;
  perform app.require(found and v_d.status = 'open_for_vote', 'EXEC_DECISION_NOT_OPEN');
  perform app.require(now() >= v_d.earliest_resolution_at, 'EXEC_VOTING_WINDOW_OPEN');
  select count(*) into v_size from app.resolution_voter_ids();
  perform app.require(v_size > 0, 'EXEC_COUNCIL_ROSTER_EMPTY');
  select count(*) filter (where vote = 'approve'), count(*) filter (where vote = 'reject'), count(*) filter (where vote = 'abstain')
    into v_approve, v_reject, v_abstain
    from public.council_votes where decision_id = p_decision_id and voter_member_id in (select app.resolution_voter_ids());
  v_quorum := ceil(v_size * v_d.quorum_percent / 100.0);
  perform app.require(v_approve + v_reject + v_abstain >= v_quorum, 'EXEC_DECISION_QUORUM_NOT_MET');
  v_passed := (v_approve + v_reject) > 0 and v_approve * 100.0 / (v_approve + v_reject) >= v_d.approval_percent;
  v_next := case when v_passed and v_d.founder_signoff_required then 'awaiting_trustee_signoff'
                 when v_passed then 'approved' else 'not_approved' end;
  update public.council_decisions set status = v_next, council_size_at_resolution = v_size, votes_approve = v_approve,
         votes_reject = v_reject, votes_abstain = v_abstain, resolved_by_member_id = v_actor, resolved_at = now(),
         resolution_note = v_note where decision_id = p_decision_id;
  perform app.audit('executive_council', 'executive.resolution_' || v_next, null, p_decision_id, null, v_note,
                    jsonb_build_object('approve', v_approve, 'reject', v_reject, 'abstain', v_abstain, 'quorum', v_quorum, 'councilSize', v_size));
  perform app.notify(v_d.requested_by_member_id, 'executive', 'executive.resolution_' || v_next, 'Council resolution recorded',
                     'A resolution you raised has been recorded as ' || replace(v_next, '_', ' ') || '.', 'executive', p_decision_id);
  return jsonb_build_object('ok', true, 'status', v_next);
end $$;

-- Two functions patched in place (the pattern used by migration 6900): the Trustee is told
-- about a new resolution, and "Needs you" counts open resolutions the Trustee has not voted on.
-- The migration fails if a pattern is no longer there, so a later rewrite cannot be skipped silently.
do $$
declare
  v_fn record; v_def text; v_new text;
begin
  for v_fn in
    select * from (values
      ('api.council_create_decision(text,text,text,boolean)',
       $p$from app\.council_member_ids\(\) c where c <> v_actor$p$,
       $p$from app.resolution_voter_ids() c where c <> v_actor$p$),
      ('api.my_needs()',
       $p$if app\.is_council_voter\(\) then(\s+select count\(\*\), min\(d\.created_at\) into v_n, v_oldest\s+from public\.council_decisions d)$p$,
       $p$if app.is_resolution_voter() then\1$p$)
    ) as t(sig, pat, rep)
  loop
    v_def := pg_get_functiondef(v_fn.sig::regprocedure);
    v_new := regexp_replace(v_def, v_fn.pat, v_fn.rep);
    if v_new = v_def then
      raise exception 'Migration 9000: pattern not found in %', v_fn.sig;
    end if;
    execute v_new;
  end loop;
end $$;
