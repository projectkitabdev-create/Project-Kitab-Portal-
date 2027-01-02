-- Volunteer accounts, sign-up and the approval list. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('integrated_operations', 'Integrated Operations'), ('va_other', 'Synthetic division')
  on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('integrated_operations', 'volunteer_management', 'Volunteer Management', 'active'), ('va_other', 'va_x', 'Department X', 'active')
  on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97059705-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'va' || n || '@example.org', now(),
       jsonb_build_object('provider', case when n = 25 then 'email' else 'google' end)
from generate_series(1, 30) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-VA-' || r, ('97059705-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'va' || n || '@example.org',
       case when r in ('PLAIN', 'VMVOL') then 'regular_member' else 'appointed_role' end, 'active',
       case when r in ('PLAIN', 'VMVOL') then 'tier_1' end, d
from (values (1, 'HR', 'va_x'), (2, 'VMHEAD', 'volunteer_management'), (3, 'IO', 'va_x'), (4, 'COUNCIL', 'va_x'), (5, 'CAMP', 'va_x'),
             (6, 'XHEAD', 'va_x'), (7, 'PLAIN', 'va_x'), (8, 'VMVOL', 'volunteer_management')) v(n, r, d);
insert into public.members (member_id, display_name, email_lower, member_type, status, tier) values
  ('PK-VA-INVITED', 'Synthetic invited', 'va26@example.org', 'regular_member', 'invited', 'tier_1');
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-VA-%' and primary_department_id is not null;
insert into public.role_assignments (member_id, role_code) select member_id, 'regular_member' from public.members where member_id like 'PK-VA-%' and status = 'active';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-VA-HR', 'hr_admin', null), ('PK-VA-VMHEAD', 'department_manager', 'volunteer_management'), ('PK-VA-IO', 'integrated_operations', null),
  ('PK-VA-COUNCIL', 'executive_council', null), ('PK-VA-CAMP', 'campaigns_leadership', null), ('PK-VA-XHEAD', 'department_manager', 'va_x');

create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97059705-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
grant execute on function test.as_user(int) to authenticated;
set role authenticated;

-- Sign-up is off for everyone until it is switched on.
select test.as_user(20);
select test.ok((api.my_volunteer() ->> 'signupOpen')::boolean = false and api.my_volunteer() -> 'volunteer' = 'null'::jsonb, 'sign-up starts switched off');
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Adult', true, '9876543210', 'Pune', 'Kothrud', 'friend', true)$q$, 'VOLUNTEER_SIGNUP_CLOSED');
select test.expect_error($q$update public.volunteer_settings set signup_open = true$q$, 'permission denied');
reset role;
update public.volunteer_settings set signup_open = true;
set role authenticated;

-- What the form refuses.
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Adult', null, '9876543210', 'Pune', 'Kothrud', 'friend', true)$q$, 'VOLUNTEER_AGE_REQUIRED');
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Adult', true, '12345', 'Pune', 'Kothrud', 'friend', true)$q$, 'VOLUNTEER_PHONE_INVALID');
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Adult', true, null, 'Pune', 'Kothrud', 'friend', true)$q$, 'VOLUNTEER_PHONE_INVALID');
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Adult', true, '9876543210', 'Pune', 'Kothrud', 'friend', false)$q$, 'VOLUNTEER_PROMISE_REQUIRED');
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Adult', true, '9876543210', 'Pune', 'Kothrud', null, true)$q$, 'VOLUNTEER_HEARD_REQUIRED');
select test.expect_error($q$select api.volunteer_sign_up(' ', true, '9876543210', 'Pune', 'Kothrud', 'friend', true)$q$, 'VOLUNTEER_NAME_INVALID');
select test.expect_error($q$select api.volunteer_set_parent_email('parent@example.org')$q$, 'NOT_A_VOLUNTEER');
-- A member, someone with an open invitation, and an account that is not a verified Google one.
select test.as_user(7);
select test.ok((api.my_volunteer() ->> 'signupOpen')::boolean = false, 'a member is not offered volunteer sign-up');
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Member', true, '9876543210', 'Pune', 'Kothrud', 'friend', true)$q$, 'VOLUNTEER_IS_MEMBER');
select test.as_user(26);
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Invited', true, '9876543210', 'Pune', 'Kothrud', 'friend', true)$q$, 'VOLUNTEER_IS_MEMBER');
select test.as_user(25);
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Other', true, '9876543210', 'Pune', 'Kothrud', 'friend', true)$q$, 'GOOGLE_VERIFIED_EMAIL_REQUIRED');

-- An adult and an under-18 sign up.
select test.as_user(20);
select api.volunteer_sign_up('  Synthetic Adult ', true, '+91 98765-43210', 'Pune', 'Kothrud', 'friend', true) -> 'volunteer' ->> 'volunteerId' as adult \gset
select test.ok(:'adult' like 'VOL-%' and api.my_volunteer() #>> '{volunteer,status}' = 'waiting' and api.my_volunteer() #>> '{volunteer,consent}' = 'not_needed',
  'an adult signs up and waits');
select test.expect_error($q$select api.volunteer_sign_up('Synthetic Adult', true, '9876543210', 'Pune', 'Kothrud', 'friend', true)$q$, 'VOLUNTEER_ALREADY_ASKED');
select test.expect_error($q$select api.volunteer_set_parent_email('parent@example.org')$q$, 'VOLUNTEER_CONSENT_NOT_OPEN');
select test.as_user(21);
select api.volunteer_sign_up('Synthetic Teen', false, '9876543211', 'Pune', 'Aundh', 'college', true) -> 'volunteer' ->> 'volunteerId' as teen \gset
select test.ok(api.my_volunteer() #>> '{volunteer,consent}' = 'needed', 'an under-18 signs up and needs a parent');
select test.expect_error($q$select api.volunteer_set_parent_email('VA21@example.org ')$q$, 'VOLUNTEER_PARENT_EMAIL_OWN');
select test.expect_error($q$select api.volunteer_set_parent_email('not an email')$q$, 'VOLUNTEER_PARENT_EMAIL_INVALID');
select test.ok(api.volunteer_set_parent_email(' Parent@Example.org') #>> '{volunteer,consent}' = 'email_given', 'a parent''s email is accepted');
select test.ok(api.my_volunteer() #>> '{volunteer,parentEmail}' = 'parent@example.org', 'an under-18 adds a parent''s email');
reset role;
select test.ok((select phone = '+919876543210' from public.volunteer_private where volunteer_id = :'adult')
  and (select phone is null from public.volunteer_private where volunteer_id = :'teen'), 'no phone number is kept for an under-18');
select test.ok(not exists (select 1 from public.audit_log where module = 'volunteers' and (details::text || coalesce(reason, '')) ~* 'example.org|98765|Synthetic'),
  'the audit log holds no contact details');

-- A volunteer reaches nothing made for members: every api function refuses, except these, which return only their own or empty answers.
create temp table probe (sig text, result text);
grant all on probe to authenticated;
set role authenticated;
do $$ declare f record; v text; begin
  for f in select p.oid::regprocedure::text as sig, p.proname,
                  (select string_agg('null::' || format_type(t, null), ',' order by o) from unnest(p.proargtypes) with ordinality u(t, o)) as args
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'api' and has_function_privilege('authenticated', p.oid, 'execute') loop
    begin execute format('select (api.%I(%s))::text', f.proname, coalesce(f.args, '')) into v; v := 'ANSWERED ' || coalesce(v, 'null');
    exception when others then v := sqlerrm; end;
    insert into probe values (f.sig, v);
  end loop;
end $$;
reset role;
select test.ok((select count(*) from probe where result = 'NOT_AN_ACTIVE_MEMBER') > 350, 'the member functions refuse a volunteer');
select test.ok(not exists (select 1 from probe where result <> 'NOT_AN_ACTIVE_MEMBER' and (sig, result) not in (values
    ('api.my_skills()', 'ANSWERED {"days": [], "skills": ""}'),
    ('api.my_profile()', 'ANSWERED {"ok": false, "code": "NOT_PROVISIONED"}'),
    ('api.claim_invitation()', 'ANSWERED {"ok": false, "code": "NOT_PROVISIONED"}'),
    ('api.my_alert_prefs()', 'ANSWERED {"to": null, "from": null, "muted": []}'),
    ('api.member_kpi_access()', 'ANSWERED false'), ('api.press_access()', 'ANSWERED false'), ('api.blog_access()', 'ANSWERED false'), ('api.can_set_drive_cover()', 'ANSWERED false'), ('api.complaint_people()', 'ANSWERED null'))
    and sig not in ('api.my_volunteer()', 'api.volunteer_sign_up(text,boolean,text,text,text,text,boolean,text)', 'api.link_opened(text)', 'api.volunteer_set_parent_email(text)',
      'api.volunteer_drives()', 'api.volunteer_join_drive(text)', 'api.volunteer_leave_drive(text)', 'api.volunteer_confirm_drive(text)', 'api.volunteer_read_briefing(text)',
      'api.volunteer_running_late(text,integer)', 'api.volunteer_send_feedback(text,integer,text,text,text,text)', 'api.learn()', 'api.learn_read(text)',
      'api.volunteer_report_hours(text,text)', 'api.volunteer_notices()', 'api.volunteer_notices_read()', 'api.volunteer_save_push(text,text,text)', 'api.volunteer_remove_push(text)',
      'api.volunteer_set_reminders(boolean)', 'api.volunteer_set_phone(text)', 'api.volunteer_coming_soon()', 'api.drive_preview(text)', 'api.team_for_volunteers()', 'api.team_for_website()', 'api.kipo()', 'api.kipo_send_question(text)', 'api.kipo_vote(text,boolean)', 'api.consent_view(text)', 'api.consent_answer(text,boolean,text,boolean)', 'api.give_public()', 'api.blog_list()', 'api.blog_page(text)',
      -- A volunteer may apply to join as a member, like anyone else (migration 20270203000100): only ever their own application.
      'api.recruitment_open()', 'api.my_application()', 'api.apply_to_join(text,text,text,text,text,text,text,boolean,text)', 'api.application_set_parent_email(text)', 'api.application_book(text)', 'api.application_withdraw()',
      'api.application_consent_view(text)', 'api.application_consent_answer(text,boolean,text,boolean)')),
  'no other function answers a volunteer: ' || coalesce((select string_agg(sig, ', ') from probe where result like 'ANSWERED%'), ''));
-- And reads no row of any table.
truncate probe;
set role authenticated;
do $$ declare t record; n bigint; begin
  for t in select c.oid::regclass::text as name from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where s.nspname in ('public', 'storage') and c.relkind in ('r', 'v', 'p') loop
    begin execute format('select count(*) from %s', t.name) into n; if n > 0 then insert into probe values (t.name, n::text); end if;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;
reset role;
select test.ok(not exists (select 1 from probe), 'a volunteer reads no table row' || coalesce((select ': ' || string_agg(sig, ', ') from probe), ''));
set role authenticated;

-- Who sees the list, and what is in it.
select test.as_user(7);
select test.expect_error($q$select api.volunteer_directory()$q$, 'VOLUNTEERS_NOT_AUTHORISED');
select test.expect_error(format($q$select api.volunteer_contact(%L)$q$, :'adult'), 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(6);
select test.expect_error($q$select api.volunteer_directory()$q$, 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(8);
select test.expect_error($q$select api.volunteer_directory()$q$, 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(2);
select test.ok(api.volunteer_directory() ->> 'access' = 'manage', 'a Volunteer Management head manages the list');
select test.ok(jsonb_array_length(api.volunteer_directory() -> 'volunteers') = 2 and (api.volunteer_directory())::text !~ 'example.org|98765',
  'the list shows both people and no contact details');
select test.ok(api.volunteer_contact(:'teen') ->> 'parentEmail' = 'parent@example.org', 'managers open a parent''s email');
select test.as_user(3);
select test.ok(api.volunteer_directory() ->> 'access' = 'read' and api.volunteer_contact(:'adult') ->> 'phone' = '+919876543210'
  and not api.volunteer_contact(:'teen') ? 'parentEmail', 'Integrated Operations reads contact details but not a parent''s email');
select test.expect_error(format($q$select api.volunteer_decide(%L, 'approve')$q$, :'adult'), 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(5);
select test.ok(api.volunteer_directory() ->> 'access' = 'read', 'Campaigns leadership reads the list');
select test.as_user(4);
select test.ok(api.volunteer_directory() ->> 'access' = 'read', 'the Executive Council reads the list');
select test.expect_error($q$select api.volunteer_contact('VOL-NOBODY')$q$, 'VOLUNTEER_NOT_FOUND');
reset role;
select test.ok((select count(*) from public.audit_log where event_type = 'volunteers.contact_opened') = 3, 'every look at contact details is recorded');
select test.ok(not app.volunteer_can_join(:'adult', current_date) and not app.volunteer_can_join(:'teen', current_date), 'nobody joins a drive before approval');

-- Deciding.
set role authenticated;
select test.as_user(1);
select test.expect_error(format($q$select api.volunteer_decide(%L, 'decline', 'no')$q$, :'adult'), 'VOLUNTEER_REASON_REQUIRED');
select api.volunteer_decide(:'adult', 'decline', 'Synthetic reason');
select test.expect_error(format($q$select api.volunteer_decide(%L, 'pause', 'Synthetic reason')$q$, :'adult'), 'VOLUNTEER_DECISION_STALE');
select api.volunteer_decide(:'adult', 'approve');
select test.expect_error(format($q$select api.volunteer_decide(%L, 'approve')$q$, :'adult'), 'VOLUNTEER_DECISION_STALE');
select api.volunteer_decide(:'teen', 'approve');
reset role;
\set today '(now() at time zone ''Asia/Kolkata'')::date'
select test.ok(app.volunteer_can_join(:'adult', :today + 60), 'an approved adult can join a drive');
select test.ok((select consent_due_on = :today + 7 from public.volunteers where volunteer_id = :'teen'), 'an under-18 gets 7 days from approval');
select test.ok(app.volunteer_can_join(:'teen', :today + 7) and not app.volunteer_can_join(:'teen', :today + 8), 'only drives inside the 7 days are open without consent');
update public.volunteers set consent_due_on = :today - 1 where volunteer_id = :'teen';
select test.ok(not app.volunteer_can_join(:'teen', :today - 1) and not app.volunteer_can_join(:'teen', :today), 'drives lock after the 7 days');
set role authenticated;
select api.volunteer_decide(:'teen', 'pause', 'Synthetic reason');
select api.volunteer_decide(:'teen', 'resume');
reset role;
select test.ok((select consent_due_on = :today - 1 from public.volunteers where volunteer_id = :'teen'), 'pausing does not restart the 7 days');
update public.volunteers set consent_status = 'agreed' where volunteer_id = :'teen';
select test.ok(app.volunteer_can_join(:'teen', :today + 60), 'drives open once a parent agrees');
update public.volunteers set consent_status = 'refused' where volunteer_id = :'teen';
select test.ok(not app.volunteer_can_join(:'teen', :today), 'a parent''s no closes drives');
set role authenticated;
select api.volunteer_decide(:'teen', 'pause', 'Synthetic reason');
select test.expect_error(format($q$select api.volunteer_decide(%L, 'resume')$q$, :'teen'), 'VOLUNTEER_PARENT_REFUSED');
select test.as_user(20);
select test.ok(api.my_volunteer() #>> '{volunteer,status}' = 'approved' and not (api.my_volunteer() -> 'volunteer') ? 'reason', 'a volunteer sees their status, never the team''s note');
reset role;
