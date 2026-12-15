-- =============================================================================
-- Migration 9000: the Managing Trustee votes on Council resolutions and governance policy,
-- and counts towards the resolution roster. Closing a vote stays with the Council.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('tv_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('tv_div', 'tv_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('90009000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'tv' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 5) n;
-- 1-2 Council, 3 Managing Trustee, 4 ordinary member, 5 inactive Managing Trustee.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-TV-' || n, ('90009000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'tv' || n || '@example.org',
       case when n = 4 then 'regular_member' else 'appointed_role' end, case when n = 5 then 'inactive' else 'active' end,
       case when n = 4 then 'tier_1' end, 'tv_a'
from generate_series(1, 5) n;
insert into public.role_assignments (member_id, role_code) select 'PK-TV-' || n, 'regular_member' from generate_series(1, 5) n;
insert into public.role_assignments (member_id, role_code) values
  ('PK-TV-1', 'executive_council'), ('PK-TV-2', 'executive_council'), ('PK-TV-3', 'managing_trustee'), ('PK-TV-5', 'managing_trustee');

create function pg_temp.as_member(n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"90009000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}', false) $$;
create function pg_temp.pending() returns text language sql as $$
  select proposal_id from public.governance_policy_proposals where status = 'pending_approval' $$;
create function pg_temp.decision() returns text language sql as $$
  select decision_id from public.council_decisions order by created_at desc limit 1 $$;
create function pg_temp.council_ask() returns int language sql as $$
  select coalesce((select (x ->> 'count')::int from jsonb_array_elements(api.my_needs()) x where x ->> 'key' = 'council'), 0) $$;

-- ================================================================ ROSTER ==
select test.ok(app.is_resolution_voter('PK-TV-3'), 'trustee votes: the Managing Trustee is a resolution voter');
select test.ok(not app.is_resolution_voter('PK-TV-5'), 'trustee votes: an inactive Trustee is not');
select test.ok(not app.is_resolution_voter('PK-TV-4'), 'trustee votes: an ordinary member is not');
select test.ok((select count(*) = 3 from app.resolution_voter_ids()), 'trustee votes: the roster is both Council voters and the Trustee');
select test.ok((select count(*) = 3 from app.policy_voters()), 'trustee votes: the Trustee is a policy voter');
select test.ok(not app.is_council_voter('PK-TV-3') and (select count(*) = 2 from app.council_member_ids()),
               'trustee votes: Council membership itself is unchanged');

-- ================================================================ POLICY ==
select pg_temp.as_member(1); set role authenticated;
select api.council_propose_policy('{"appointmentApprovalsRequired":1,"councilAppointmentApprovalsRequired":1,"decisionQuorumPercent":100,"decisionApprovalPercent":51,"founderSignoffMajorDecisions":true}',
                                  'Synthetic policy for trustee votes');
reset role;
select pg_temp.as_member(3); set role authenticated;
select test.ok(pg_temp.council_ask() = 1, 'trustee votes: the Trustee is asked to vote on the policy');
select test.ok((api.council_review_policy(pg_temp.pending(), 'approve', 'Agreed by the trustee') ->> 'status') = 'pending_approval',
               'trustee votes: the Trustee votes on policy');
select test.ok(pg_temp.council_ask() = 0, 'trustee votes: once voted, the policy ask goes away');
reset role;
select pg_temp.as_member(2); set role authenticated;
select test.ok((api.council_review_policy(pg_temp.pending(), 'approve', 'Agreed by council') ->> 'status') = 'approved',
               'trustee votes: the last of three votes settles the policy');
reset role;

-- ============================================================ RESOLUTION ==
select pg_temp.as_member(1); set role authenticated;
select api.council_create_decision('Synthetic major resolution', 'A synthetic resolution the Trustee votes on and then signs off.', 'strategic', true);
select api.council_vote(pg_temp.decision(), 'approve', 'Agreed by council one');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-TV-3' and related_record_id = pg_temp.decision()),
               'trustee votes: the Trustee is told about a new resolution');
select pg_temp.as_member(2); set role authenticated;
select api.council_vote(pg_temp.decision(), 'approve', 'Agreed by council two');
-- 100% quorum: two of three is not enough while the Trustee has not voted.
select test.expect_error($q$select api.council_resolve_decision(pg_temp.decision(), 'Closing the synthetic vote')$q$, 'EXEC_DECISION_QUORUM_NOT_MET');
reset role;

select pg_temp.as_member(3); set role authenticated;
select test.ok(pg_temp.council_ask() = 1, 'trustee votes: the Trustee is asked to vote on the resolution');
select test.ok((api.council_vote(pg_temp.decision(), 'approve', 'Agreed by the trustee') ->> 'ok')::boolean, 'trustee votes: the Trustee votes on a resolution');
select test.expect_error($q$select api.council_vote(pg_temp.decision(), 'reject', 'Changing my mind now')$q$, 'EXEC_VOTE_ALREADY_RECORDED');
select test.expect_error($q$select api.council_resolve_decision(pg_temp.decision(), 'Closing the synthetic vote')$q$, 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
reset role;

select pg_temp.as_member(4); set role authenticated;
select test.expect_error($q$select api.council_vote(pg_temp.decision(), 'approve', 'Not a voter at all')$q$, 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
select test.expect_error($q$select api.council_review_policy('EGP-NONE', 'approve', 'Not a voter at all')$q$, 'EXEC_POLICY_VOTE_NOT_AUTHORISED');
reset role;

select pg_temp.as_member(1); set role authenticated;
select test.ok((api.council_resolve_decision(pg_temp.decision(), 'Closing the synthetic vote') ->> 'status') = 'awaiting_trustee_signoff',
               'trustee votes: with the Trustee''s vote, quorum is met and the major resolution waits for sign-off');
reset role;
select test.ok((select council_size_at_resolution = 3 and votes_approve = 3 from public.council_decisions where decision_id = pg_temp.decision()),
               'trustee votes: the Trustee is counted in the roster and the tally');
