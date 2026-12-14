-- =============================================================================
-- Migration 8300: governance policy votes need every Council voter and every Integrated Operations
-- member; more than half yes passes. SYNTHETIC identities only. Runs in its own fresh database.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('pv_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('pv_div', 'pv_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('83008300-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'pv' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 7) n;
-- 1-3 Council, 4 Integrated Operations, 5 IO Director, 6 ordinary member, 7 inactive Council member.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-PV-' || n, ('83008300-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'pv' || n || '@example.org',
       case when n = 6 then 'regular_member' else 'appointed_role' end, case when n = 7 then 'inactive' else 'active' end,
       case when n = 6 then 'tier_1' end, 'pv_a'
from generate_series(1, 7) n;
insert into public.role_assignments (member_id, role_code) select 'PK-PV-' || n, 'regular_member' from generate_series(1, 7) n;
insert into public.role_assignments (member_id, role_code) values
  ('PK-PV-1', 'executive_council'), ('PK-PV-2', 'executive_council'), ('PK-PV-3', 'executive_council'),
  ('PK-PV-4', 'integrated_operations'), ('PK-PV-5', 'integrated_operations_director'), ('PK-PV-7', 'executive_council');

create function pg_temp.as_member(n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"83008300-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}', false) $$;
create function pg_temp.pending() returns text language sql as $$
  select proposal_id from public.governance_policy_proposals where status = 'pending_approval' $$;

select test.ok((select count(*) = 5 from app.policy_voters()), 'voters are the three active Council voters and both IO members');

-- Proposal 1: passes 4 to 1.
select pg_temp.as_member(1); set role authenticated;
select test.ok((api.council_propose_policy('{"appointmentApprovalsRequired":1,"councilAppointmentApprovalsRequired":2,"decisionQuorumPercent":50,"decisionApprovalPercent":51}',
                'Initial synthetic policy') ->> 'status') = 'pending_approval', 'proposing counts as a yes and waits for the others');
select test.expect_error($$select api.council_review_policy(pg_temp.pending(), 'approve', 'Voting twice here')$$, 'EXEC_POLICY_ALREADY_VOTED');
reset role;

select pg_temp.as_member(4); set role authenticated;
select test.ok(exists (select 1 from public.governance_policy_proposals), 'an IO member reads the proposal');
select test.ok((select (x ->> 'count')::int = 1 from jsonb_array_elements(api.my_needs()) x where x ->> 'key' = 'council'), 'an IO member is asked to vote');
select test.ok((api.council_review_policy(pg_temp.pending(), 'approve', 'Agreed by operations') ->> 'status') = 'pending_approval', 'an IO member votes; still open');
select test.ok(not exists (select 1 from jsonb_array_elements(api.my_needs()) x where x ->> 'key' = 'council'), 'once voted, the ask goes away');
reset role;

select pg_temp.as_member(6); set role authenticated;
select test.ok(not exists (select 1 from public.governance_policy_proposals), 'an ordinary member cannot read proposals');
select test.expect_error($$select api.council_review_policy('EGP-NONE', 'approve', 'Not a voter here')$$, 'EXEC_POLICY_VOTE_NOT_AUTHORISED');
reset role;

select pg_temp.as_member(2); set role authenticated;
select api.council_review_policy(pg_temp.pending(), 'reject', 'I would rather wait');
select test.ok((select count(*) = 5 from jsonb_array_elements(api.policy_vote_board(pg_temp.pending()))), 'the vote board lists every voter');
reset role;
select pg_temp.as_member(3); set role authenticated;
select api.council_review_policy(pg_temp.pending(), 'approve', 'Agreed by council');
select test.ok(app.current_policy() is null, 'no policy until everyone has voted');
reset role;
select pg_temp.as_member(5); set role authenticated;
select test.ok((api.council_review_policy(pg_temp.pending(), 'approve', 'Agreed by the director') ->> 'status') = 'approved', 'the last vote settles it: 4 of 5 yes passes');
reset role;
select test.ok((app.current_policy()).version = 1, 'policy version 1 is in force');

-- Proposal 2: a 2-3 split is rejected.
select pg_temp.as_member(1); set role authenticated;
select api.council_propose_policy('{"appointmentApprovalsRequired":2,"councilAppointmentApprovalsRequired":2,"decisionQuorumPercent":60,"decisionApprovalPercent":60}', 'Tighter synthetic policy');
reset role;
select pg_temp.as_member(2); set role authenticated; select api.council_review_policy(pg_temp.pending(), 'approve', 'Agree with this'); reset role;
select pg_temp.as_member(3); set role authenticated; select api.council_review_policy(pg_temp.pending(), 'reject', 'Too strict for now'); reset role;
select pg_temp.as_member(4); set role authenticated; select api.council_review_policy(pg_temp.pending(), 'reject', 'Too strict for now'); reset role;
select pg_temp.as_member(5); set role authenticated;
select test.ok((api.council_review_policy(pg_temp.pending(), 'reject', 'Too strict for now') ->> 'status') = 'rejected', 'two of five yes is rejected');
reset role;
select test.ok((app.current_policy()).version = 1, 'a rejected proposal leaves the policy as it was');

-- Proposal 3: a voter leaves before voting; the rest settle it by hand.
select pg_temp.as_member(1); set role authenticated;
select api.council_propose_policy('{"appointmentApprovalsRequired":1,"councilAppointmentApprovalsRequired":2,"decisionQuorumPercent":55,"decisionApprovalPercent":55}', 'Small synthetic change');
reset role;
select pg_temp.as_member(2); set role authenticated; select api.council_review_policy(pg_temp.pending(), 'approve', 'Fine by me here'); reset role;
select pg_temp.as_member(3); set role authenticated; select api.council_review_policy(pg_temp.pending(), 'approve', 'Fine by me here'); reset role;
select pg_temp.as_member(4); set role authenticated; select api.council_review_policy(pg_temp.pending(), 'approve', 'Fine by me here'); reset role;
update public.members set status = 'inactive' where member_id = 'PK-PV-5';
select pg_temp.as_member(1); set role authenticated;
select test.ok((api.settle_policy_proposal(pg_temp.pending()) ->> 'status') = 'approved', 'when a voter leaves, the others settle it');
reset role;
select test.ok((app.current_policy()).version = 2, 'policy version 2 is in force');
