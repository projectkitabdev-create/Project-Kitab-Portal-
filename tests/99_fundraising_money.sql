-- =============================================================================
-- Migration 20270115000100: money in rehearsal. SYNTHETIC identities and donors only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('pr_outreach', 'PR and Outreach'), ('fundraising', 'Fundraising'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('pr_outreach', 'pr_outreach', 'PR and Outreach', 'active'), ('fundraising', 'fundraising', 'Fundraising', 'inactive'),
  ('people', 'human_resources', 'Human Resources', 'active');
create temporary table who (n int, m text, t text, d text, r text, rd text);
insert into who values
  (1, 'PK-EC', 'appointed_role', null, 'executive_council', null), (2, 'PK-MT', 'appointed_role', null, 'managing_trustee', null),
  (3, 'PK-IO', 'appointed_role', null, 'integrated_operations', null), (4, 'PK-CL', 'appointed_role', null, 'campaigns_leadership', null),
  (5, 'PK-HR', 'appointed_role', 'human_resources', 'hr_admin', null), (6, 'PK-PRH', 'appointed_role', 'pr_outreach', 'department_director', 'pr_outreach'),
  (7, 'PK-FRH', 'appointed_role', 'fundraising', 'department_director', 'fundraising'), (8, 'PK-PR1', 'regular_member', 'pr_outreach', null, null),
  (9, 'PK-PR2', 'regular_member', 'pr_outreach', null, null), (10, 'PK-FR1', 'regular_member', 'fundraising', null, null),
  (11, 'PK-HR1', 'regular_member', 'human_resources', null, null), (12, 'PK-HRH', 'appointed_role', 'human_resources', 'department_manager', 'human_resources'),
  (13, 'PK-DHR', 'appointed_role', 'pr_outreach', 'department_hr', 'pr_outreach'), (14, 'PK-IOD', 'appointed_role', null, 'integrated_operations_director', null),
  (15, 'PK-OLD', 'regular_member', 'pr_outreach', null, null);
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('f1f1f1f1-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'f' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 20) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('f1f1f1f1-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org', t, 'active',
       case when t = 'regular_member' then 'tier_3' end, d from who;
insert into public.member_departments (member_id, department_id) select m, d from who where d is not null;
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from who;
insert into public.role_assignments (member_id, role_code, department_id) select m, r, rd from who where r is not null;

create function test.as_member(p text) returns void language sql as $$
  select set_config('request.jwt.claims', (select json_build_object('sub', auth_user_id)::text from public.members where member_id = p), false)
$$;

create function test.as_officer(p text) returns void language sql as $$
  select set_config('request.jwt.claims', (select json_build_object('sub', auth_user_id, 'aal', 'aal2')::text from public.members where member_id = p), false)
$$;
select app.ist_today() as today \gset

-- A practice donor each for the PR head and the Council.
select test.as_member('PK-PRH'); set role authenticated;
select api.add_donor('Synthetic Asha', 'person', 'Pune', 'event') ->> 'donorId' as d1 \gset
reset role;
select test.as_member('PK-FRH'); set role authenticated;
select api.add_donor('Synthetic Private', 'person', null, 'event', null, null, null, true) ->> 'donorId' as d2 \gset
reset role;

-- ============================================================ OFFICERS ==
select test.as_member('PK-FRH'); set role authenticated;
select test.expect_error($q$select api.set_finance_officer('PK-IO', true)$q$, 'FINANCE_COUNCIL_ONLY');
reset role;
select test.as_member('PK-EC'); set role authenticated;
select test.expect_error($q$select api.set_finance_officer('PK-EC', true)$q$, 'FINANCE_NOT_YOURSELF');
select test.expect_error($q$select api.set_finance_officer('PK-PR1', true)$q$, 'FUNDRAISING_PERSON_INVALID');
select api.set_finance_officer('PK-IO', true), api.set_finance_officer('PK-HR', true) \gset x_
reset role;
select test.ok(app.finance_officer('PK-IO') and app.finance_officer('PK-HR') and not app.finance_officer('PK-EC'), 'officers are exactly those named');

-- Everyone outside: ordinary member, non-member account, visitor; direct tables.
create temporary table calls (q text);
insert into calls values ($$api.money_board()$$), ($$api.set_finance_officer('PK-IO', true)$$), ($$api.record_pledge('X', 100, 'general')$$), ($$api.drop_pledge('X')$$),
  ($$api.record_gift('X', 100, 'cash', current_date, 'general')$$), ($$api.load_bank_entries('[]')$$), ($$api.match_bank_entry('X', 'Y', 'general')$$),
  ($$api.hold_bank_entry('X', true)$$), ($$api.confirm_gift('X')$$), ($$api.reject_gift('X', 'a long reason')$$), ($$api.reverse_gift('X', 'a long reason')$$),
  ($$api.propose_payment_details('a@example', 'N', '000012345', 'ABCD0123456')$$), ($$api.decide_payment_details('X', true)$$);
grant select on calls to anon, authenticated;
select test.as_member('PK-PR1'); set role authenticated;
select test.expect_error('select * from ' || q, 'FUNDRAISING_NOT_AUTHORISED') from calls;
reset role;
select set_config('request.jwt.claims', '{"sub":"f1f1f1f1-0000-0000-0000-000000000020","aal":"aal2"}', false); set role authenticated;
select test.expect_error('select * from ' || q, 'NOT_AN_ACTIVE_MEMBER') from calls;
reset role; set role anon;
select test.expect_error('select * from ' || q, 'permission denied') from calls;
reset role;
select test.as_officer('PK-IO'); set role authenticated;
select test.expect_error('select * from public.' || t, 'permission denied')
  from unnest(array['finance_officers', 'gift_pledges', 'bank_entries', 'gifts', 'gift_receipts', 'receipt_counter', 'payment_details']) t;
reset role;

-- ====================================================== THE EXTRA CODE ==
select test.as_member('PK-IO'); set role authenticated;
select test.expect_error(format($q$select api.load_bank_entries('[{"happened_on":"%s","amount_paise":50000,"reference":"0000TEST1"}]')$q$, :'today'), 'FINANCE_CODE_REQUIRED');
select test.expect_error(format($q$select api.record_gift(%L, 500, 'cash', %L, 'general')$q$, :'d1', :'today'), 'FINANCE_CODE_REQUIRED');
select test.ok(api.money_board() #>> '{me,officer}' = 'true' and api.money_board() #>> '{me,hasCode}' = 'false', 'an officer without the code is told so');
reset role;
select test.as_officer('PK-CL'); set role authenticated;
select test.expect_error($q$select api.confirm_gift('X')$q$, 'FINANCE_OFFICER_ONLY');
select test.expect_error(format($q$select api.record_gift(%L, 500, 'cash', %L, 'general')$q$, :'d1', :'today'), 'FINANCE_OFFICER_ONLY');
reset role;

-- ====================================================== PLEDGE TO GIFT ==
select test.as_member('PK-PRH'); set role authenticated;
select api.record_pledge(:'d1', 150000, 'library') ->> 'pledgeId' as p1 \gset
select test.expect_error(format($q$select api.record_pledge(%L, 150000, 'library')$q$, :'d2'), 'DONOR_NOT_FOUND');
select test.expect_error(format($q$select api.record_pledge(%L, 50, 'library')$q$, :'d1'), 'GIFT_AMOUNT_INVALID');
reset role;
select test.as_officer('PK-IO'); set role authenticated;
select test.expect_error(format($q$select api.load_bank_entries('[{"happened_on":"%s","amount_paise":150000,"reference":"HDFC998877"}]')$q$, :'today'), 'STATEMENT_PRACTICE_ONLY');
select test.ok((api.load_bank_entries(format('[{"happened_on":"%1$s","amount_paise":150000,"reference":"0000TEST1","note":"%2$s"},{"happened_on":"%1$s","amount_paise":700,"reference":"0000TEST2"}]', :'today', :'p1')::jsonb)) ->> 'added' = '2', 'two lines loaded');
select test.ok((api.load_bank_entries(format('[{"happened_on":"%s","amount_paise":150000,"reference":"0000test1"}]', :'today')::jsonb)) ->> 'alreadyThere' = '1', 'the same line is not counted twice');
select x ->> 'entry_id' as e1 from jsonb_array_elements(api.money_board() -> 'entries') x where x ->> 'reference' = '0000TEST1' \gset
select x ->> 'entry_id' as e2 from jsonb_array_elements(api.money_board() -> 'entries') x where x ->> 'reference' = '0000TEST2' \gset
select test.ok((select x ->> 'suggested' from jsonb_array_elements(api.money_board() -> 'entries') x where x ->> 'entry_id' = :'e1') = :'p1', 'the pledge is suggested for its amount');
select api.match_bank_entry(:'e1', :'d1', 'library', :'p1') ->> 'giftId' as g1 \gset
select test.expect_error(format($q$select api.match_bank_entry(%L, %L, 'general')$q$, :'e1', :'d1'), 'STATEMENT_ENTRY_NOT_OPEN');
select test.expect_error(format($q$select api.confirm_gift(%L)$q$, :'g1'), 'GIFT_SECOND_PERSON_REQUIRED');
select api.hold_bank_entry(:'e2', true) \gset x_
select test.expect_error(format($q$select api.match_bank_entry(%L, %L, 'general')$q$, :'e2', :'d1'), 'STATEMENT_ENTRY_NOT_OPEN');
reset role;
select test.as_officer('PK-HR'); set role authenticated;
select test.ok(api.confirm_gift(:'g1') ->> 'receipt' = 'PRACTICE-0001', 'a second officer confirms and a receipt is numbered');
select test.expect_error(format($q$select api.confirm_gift(%L)$q$, :'g1'), 'GIFT_NOT_WAITING');
select api.record_gift(:'d2', 2500, 'cash', :'today', 'general') ->> 'giftId' as g2 \gset
reset role;
select test.as_officer('PK-IO'); set role authenticated;
select test.expect_error(format($q$select api.reject_gift(%L, 'short')$q$, :'g2'), 'GIFT_REASON_REQUIRED');
select test.ok(api.confirm_gift(:'g2') ->> 'receipt' = 'PRACTICE-0002', 'receipt numbers run without gaps');
select api.reverse_gift(:'g2', 'Cash counted wrongly in rehearsal') \gset x_
select test.expect_error(format($q$select api.reverse_gift(%L, 'Cash counted wrongly in rehearsal')$q$, :'g2'), 'GIFT_NOT_CONFIRMED');
reset role;
select test.ok((select cancelled_at is not null and wording like 'PRACTICE RECEIPT%' from public.gift_receipts where gift_id = :'g2'), 'a reversed gift keeps its receipt, cancelled');
select test.expect_error(format('update public.gifts set amount_paise = 999 where gift_id = %L', :'g1'), 'GIFT_IS_FINAL');
select test.expect_error(format('update public.gifts set status = %L where gift_id = %L', 'confirmed', :'g2'), 'GIFT_IS_FINAL');

-- ================================================== WHAT EACH ONE SEES ==
select test.as_member('PK-CL'); set role authenticated;
select test.ok((select x ->> 'amount' from jsonb_array_elements(api.money_board() -> 'gifts') x where x ->> 'gift_id' = :'g1') = '₹1500', 'Campaigns leadership sees exact amounts');
select test.ok((select x ->> 'donor' from jsonb_array_elements(api.money_board() -> 'gifts') x where x ->> 'gift_id' = :'g2') = 'Private donor', 'a private donor stays unnamed to the desk');
select test.ok(api.money_board() -> 'entries' = '[]' and api.money_board() -> 'details' = '[]', 'bank lines and payment details are not for the desk');
reset role;
select test.as_member('PK-PRH'); set role authenticated;
select test.ok((select x ->> 'amount' from jsonb_array_elements(api.money_board() -> 'gifts') x where x ->> 'gift_id' = :'g1') = '₹1,000 to ₹9,999'
  and (select x -> 'receipt' from jsonb_array_elements(api.money_board() -> 'gifts') x where x ->> 'gift_id' = :'g1') = 'null', 'PR sees bands and no receipts');
reset role;
-- HR without officer rights: totals only.
select test.as_member('PK-EC'); set role authenticated;
select api.set_finance_officer('PK-HR', false) \gset x_
reset role;
select test.as_member('PK-HR'); set role authenticated;
select test.ok(api.money_board() -> 'gifts' = '[]' and api.money_board() #>> '{totals,confirmed}' = '150000', 'HR sees totals only');
reset role;

-- =================================================== PAYMENT DETAILS ==
select test.as_member('PK-FRH'); set role authenticated;
select test.expect_error($q$select api.propose_payment_details('trust@okbank', 'Name', '000012345', 'ABCD0123456')$q$, 'PAYMENT_PRACTICE_ONLY');
select test.expect_error($q$select api.propose_payment_details('trust@example', 'Name', '123456789', 'ABCD0123456')$q$, 'PAYMENT_PRACTICE_ONLY');
select api.propose_payment_details('trust@example', 'Practice Trust', '000012345', 'ABCD0123456') ->> 'detailId' as y1 \gset
select test.expect_error($q$select api.propose_payment_details('two@example', 'Practice Trust', '000012345', 'ABCD0123456')$q$, 'PAYMENT_ALREADY_PROPOSED');
select test.expect_error(format($q$select api.decide_payment_details(%L, true)$q$, :'y1'), 'FINANCE_COUNCIL_ONLY');
reset role;
select test.as_member('PK-IO'); set role authenticated;
select test.expect_error(format($q$select api.decide_payment_details(%L, true)$q$, :'y1'), 'FINANCE_COUNCIL_ONLY');
reset role;
select test.as_member('PK-EC'); set role authenticated;
select api.decide_payment_details(:'y1', true) \gset x_
select test.ok(api.money_board() #>> '{details,0,status}' = 'approved', 'the Council approves what another proposed');
reset role;
-- A Council member who is also an officer cannot approve their own proposal.
select test.as_member('PK-MT'); set role authenticated;
select api.set_finance_officer('PK-EC', true) \gset x_
reset role;
select test.as_officer('PK-EC'); set role authenticated;
select api.propose_payment_details('next@example', 'Practice Trust', '000054321', 'ABCD0123456') ->> 'detailId' as y2 \gset
select test.expect_error(format($q$select api.decide_payment_details(%L, true)$q$, :'y2'), 'GIFT_SECOND_PERSON_REQUIRED');
reset role;
select test.ok((select count(*) from public.notifications where module = 'fundraising' and event_type = 'money' and (title || body) ~ '₹|Asha|Private') = 0, 'money notices name nobody and no amount');
select test.ok(not exists (select 1 from public.audit_log where module = 'fundraising' and event_type like 'money.%' and (reason is not null or details <> '{}'::jsonb)), 'the audit log carries no amounts');

-- ========================================== REMOVING AND GOING LIVE ==
select test.as_member('PK-FRH'); set role authenticated;
select api.erase_donor(:'d2', 'Synthetic Private') \gset x_
reset role;
select test.ok(not exists (select 1 from public.gifts where donor_id = :'d2') and not exists (select 1 from public.gift_receipts where gift_id = :'g2'), 'removing a practice donor removes their rehearsal money');
select set_config('request.jwt.claims', '', false);
select app.fundraising_go_live();
select test.ok((select count(*) from public.gifts) + (select count(*) from public.bank_entries) + (select count(*) from public.payment_details) + (select count(*) from public.gift_pledges) + (select count(*) from public.gift_receipts) = 0, 'going live clears all rehearsal money');
select test.as_member('PK-FRH'); set role authenticated;
select api.add_donor('Synthetic Real Donor', 'person', null, 'event') ->> 'donorId' as d3 \gset
select test.expect_error(format($q$select api.record_pledge(%L, 500, 'general')$q$, :'d3'), 'GIFT_PRACTICE_DONOR_ONLY');
reset role;
