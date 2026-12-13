-- =============================================================================
-- Migration 7300: invite emails and reminders.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('iem_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('iem_div', 'iem_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('73007300-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'e' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 2) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-IE-HR',  '73007300-0000-0000-0000-000000000001', 'Synthetic HR', 'e1@example.org', 'appointed_role', 'active', null, 'iem_a'),
  ('PK-IE-VOL', '73007300-0000-0000-0000-000000000002', 'Synthetic Volunteer', 'e2@example.org', 'regular_member', 'active', 'tier_1', 'iem_a'),
  ('PK-IE-N1', null, 'Synthetic New One', 'n1@example.org', 'regular_member', 'invited', 'tier_1', 'iem_a'),
  ('PK-IE-N2', null, 'Synthetic New Two', 'n2@example.org', 'regular_member', 'invited', 'tier_1', 'iem_a'),
  ('PK-IE-N3', null, 'Synthetic New Three', 'n3@example.org', 'regular_member', 'invited', 'tier_1', 'iem_a');
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-IE-HR', 'hr_admin', null), ('PK-IE-VOL', 'regular_member', null);
insert into public.member_invitations (invitation_id, member_id, email_lower, display_name, tier, department_ids, primary_department_id, reason, expires_at, created_by_member_id)
select 'INV-IE-' || n, 'PK-IE-N' || n, 'n' || n || '@example.org', 'Synthetic New', 'tier_1', '{iem_a}', 'iem_a',
       'Synthetic invitation for tests', now() + interval '30 days', 'PK-IE-HR'
from generate_series(1, 3) n;

-- Every new invite is due its first email.
select test.ok((select count(*) = 3 from app.invite_emails_due() where kind = 'invite'), 'each new invite is due its first email');

-- Sent: not due again straight away.
select app.record_invite_email('INV-IE-1', 'invite', true);
select test.ok(not exists (select 1 from app.invite_emails_due() where invitation_id = 'INV-IE-1'), 'a sent invite is not emailed again at once');

-- Two days on, the first reminder is due.
update public.member_invitations set created_at = now() - interval '3 days' where invitation_id = 'INV-IE-1';
update public.invitation_emails set sent_at = now() - interval '3 days' where invitation_id = 'INV-IE-1';
select test.ok((select kind = 'reminder' from app.invite_emails_due() where invitation_id = 'INV-IE-1'), 'a reminder is due after two days');

-- Four emails at most.
select app.record_invite_email('INV-IE-1', 'reminder', true);
update public.invitation_emails set sent_at = now() - interval '40 days' where invitation_id = 'INV-IE-1';
insert into public.invitation_emails (invitation_id, kind, sent_at) values ('INV-IE-1', 'reminder', now() - interval '39 days'), ('INV-IE-1', 'reminder', now() - interval '38 days');
update public.member_invitations set created_at = now() - interval '40 days', expires_at = now() + interval '1 day' where invitation_id = 'INV-IE-1';
select test.ok(not exists (select 1 from app.invite_emails_due() where invitation_id = 'INV-IE-1'), 'no more than one invite and three reminders');

-- A failure waits six hours before the next try.
select app.record_invite_email('INV-IE-2', 'invite', false, 'EAUTH');
select test.ok(not exists (select 1 from app.invite_emails_due() where invitation_id = 'INV-IE-2'), 'a failed email waits before trying again');

-- Cancelled or claimed invites get nothing.
update public.member_invitations set status = 'cancelled' where invitation_id = 'INV-IE-3';
select test.ok(not exists (select 1 from app.invite_emails_due() where invitation_id = 'INV-IE-3'), 'a cancelled invite is not emailed');

-- Members cannot reach the mailer functions or write the log.
select set_config('request.jwt.claims', '{"sub":"73007300-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select * from app.invite_emails_due()$q$, 'permission denied');
select test.expect_error($q$select app.record_invite_email('INV-IE-2', 'invite', true)$q$, 'permission denied');
select test.expect_error($q$select api.email_invite_again('PK-IE-N2')$q$, 'ADMIN_NOT_AUTHORISED');
select test.expect_error($q$select api.set_invite_emails_paused('PK-IE-N2', true)$q$, 'ADMIN_NOT_AUTHORISED');
select test.ok((select count(*) = 0 from public.invitation_emails), 'a volunteer cannot read the email log');
reset role;

-- HR pauses, then asks for one more email.
select set_config('request.jwt.claims', '{"sub":"73007300-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.set_invite_emails_paused('PK-IE-N2', true);
select test.ok((select count(*) >= 1 from public.invitation_emails), 'HR reads the email log');
reset role;
update public.invitation_emails set failed_at = now() - interval '7 hours' where invitation_id = 'INV-IE-2';
select test.ok(not exists (select 1 from app.invite_emails_due() where invitation_id = 'INV-IE-2'), 'paused invites get no email');
set role authenticated;
select api.email_invite_again('PK-IE-N2');
select test.expect_error($q$select api.email_invite_again('PK-IE-N3')$q$, 'ADMIN_INVITATION_NOT_ACTIVE');
reset role;
select test.ok((select kind = 'invite' from app.invite_emails_due() where invitation_id = 'INV-IE-2'), 'Email again sends the invite at the next run');
select app.record_invite_email('INV-IE-2', 'invite', true);
select test.ok((select email_requested_at is null from public.member_invitations where invitation_id = 'INV-IE-2'), 'a sent email clears the request');
select test.ok(exists (select 1 from public.audit_log where event_type = 'admin.invite_email_requested'), 'asking again is audited');
