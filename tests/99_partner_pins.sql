-- Partner pins (migration 20270207000100). SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1
insert into public.divisions (division_id, name) values ('pr_outreach', 'PR and Outreach'), ('people', 'People') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('pr_outreach', 'pr_outreach', 'PR and Outreach', 'active'), ('people', 'hr', 'Human Resources', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('b2b2b2b2-0000-0000-0000-00000000000' || n)::uuid, 'pin' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 4) n;
-- 1 the owner, 2 another PR member, 3 somebody outside the register, 4 the Council.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-PIN' || n, ('b2b2b2b2-0000-0000-0000-00000000000' || n)::uuid, 'Synthetic ' || n, 'pin' || n || '@example.org',
       case n when 4 then 'appointed_role' else 'regular_member' end, 'active', case when n < 4 then 'tier_2' end, case when n < 3 then 'pr_outreach' else 'hr' end from generate_series(1, 4) n;
insert into public.member_departments (member_id, department_id) values ('PK-PIN1', 'pr_outreach'), ('PK-PIN2', 'pr_outreach'), ('PK-PIN3', 'hr');
insert into public.role_assignments (member_id, role_code) select 'PK-PIN' || n, 'regular_member' from generate_series(1, 4) n;
insert into public.role_assignments (member_id, role_code) values ('PK-PIN4', 'executive_council');
create function test.pin_user(n int) returns void language sql as $$ select set_config('request.jwt.claims', format('{"sub":"b2b2b2b2-0000-0000-0000-00000000000%s"}', n), false) $$;
grant execute on function test.pin_user(int) to authenticated;

set role authenticated;
select test.pin_user(1);
select api.add_partner('Synthetic Hill School', 'school', 'Pune') ->> 'partnerId' as p \gset
select api.add_partner('Synthetic River Library', 'community', 'Pune') ->> 'partnerId' as q \gset
select test.ok((select count(*) from api.partner_pins()) = 0, 'partners without a pin are not listed');
select api.set_partner_pin(:'p', 18.53, 73.84);
select test.ok((select lat = 18.53 and lng = 73.84 and is_mine from api.partner_pins() where partner_id = :'p'), 'the owner sets a pin');
select test.ok((api.partner_detail(:'p') #>> '{partner,lat}')::numeric = 18.53, 'the record carries the pin');
select test.expect_error(format('select api.set_partner_pin(%L, 73.84, 18.53)', :'p'), 'PLACE_PIN_OUTSIDE_INDIA');
select test.expect_error(format('select api.set_partner_pin(%L, 18.53, null)', :'p'), 'PLACE_PIN_INVALID');
select test.pin_user(2);
select test.ok((select not is_mine from api.partner_pins() where partner_id = :'p'), 'a colleague in the register sees the pin');
select test.expect_error(format('select api.set_partner_pin(%L, 18.6, 73.8)', :'p'), 'PARTNER_NOT_FOUND');
select test.pin_user(3);
select test.ok((select count(*) from api.partner_pins()) = 0, 'someone outside the register sees no pins');
select test.expect_error(format('select api.set_partner_pin(%L, 18.6, 73.8)', :'p'), 'PARTNER_NOT_FOUND');
select test.pin_user(4);
select api.set_partner_pin(:'q', 18.6, 73.8);
select test.ok((select count(*) from api.partner_pins()) = 2, 'the Council sets and sees pins');
select test.pin_user(1);
select api.set_partner_pin(:'q', null, null);
select test.ok((select count(*) from api.partner_pins()) = 1, 'a pin can be removed');
select api.close_partner(:'p', 'went_quiet', null);
select test.ok((select count(*) from api.partner_pins()) = 0, 'a closed partner leaves the planner');
set role anon;
select test.expect_error('select * from api.partner_pins()', 'permission denied');
reset role;
select test.ok((select count(*) from public.partner_events where partner_id = :'p' and note = 'pin set') = 1, 'setting a pin is in the history');
