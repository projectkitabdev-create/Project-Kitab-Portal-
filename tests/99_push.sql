-- =============================================================================
-- Migrations 4000-4001: push subscriptions and the hand-off to the send-push Edge Function.
-- SYNTHETIC identities and endpoints only. Runs in its own fresh database (tests/run_local.sh).
-- pg_net and Vault are stood in for by a tiny net.http_post that records each call and a
-- vault.decrypted_secrets table, created below after the migrations ran.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values ('programmes', 'cd', 'Curriculum Development', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('99999999-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'p1@example.org'), (2, 'p2@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-P1', '99999999-0000-0000-0000-000000000001', 'Synthetic Push One', 'p1@example.org', 'regular_member', 'active', 'tier_2', 'cd'),
  ('PK-P2', '99999999-0000-0000-0000-000000000002', 'Synthetic Push Two', 'p2@example.org', 'regular_member', 'active', 'tier_2', 'cd');
insert into public.member_departments (member_id, department_id) values ('PK-P1', 'cd'), ('PK-P2', 'cd');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-P1', 'PK-P2']) m;

\set ep1 'https://fcm.googleapis.com/fcm/send/synthetic-device-one'
\set ep2 'https://updates.push.services.mozilla.com/wpush/v2/synthetic-device-two'
\set key 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM'
\set authk 'tBHItJI5svbpez7KI4CCXg'

-- Before Vault and pg_net exist, a notification is still saved (the trigger skips quietly).
select app.notify('PK-P1', 'profile', 'before_push', 'Before push', 'Saved without a device.', 'profile');
select test.ok((select count(*) from public.notifications where event_type = 'before_push') = 1, 'a notification is saved when nobody has push on');

-- ================================================================ SAVING ==
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.save_push_subscription(:'ep1', :'key', :'authk') ->> 'devices')::int = 1, 'a member turns push on for a device');
select test.ok((api.save_push_subscription(:'ep1', :'key', :'authk') ->> 'devices')::int = 1, 'saving the same device again keeps one row');
select test.ok((api.save_push_subscription(:'ep2', :'key', :'authk') ->> 'devices')::int = 2, 'a second device is added');
select test.ok((select count(*) from public.push_subscriptions) = 2, 'the member reads their own devices');
-- Only known push services; well-formed keys.
select test.expect_error($q$select api.save_push_subscription('https://evil.example.org/collect', 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', 'tBHItJI5svbpez7KI4CCXg')$q$, 'PUSH_ENDPOINT_INVALID');
select test.expect_error($q$select api.save_push_subscription('http://fcm.googleapis.com/fcm/send/x', 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', 'tBHItJI5svbpez7KI4CCXg')$q$, 'PUSH_ENDPOINT_INVALID');
select test.expect_error($q$select api.save_push_subscription('https://fcm.googleapis.com.evil.org/x', 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', 'tBHItJI5svbpez7KI4CCXg')$q$, 'PUSH_ENDPOINT_INVALID');
select test.expect_error($q$select api.save_push_subscription('https://fcm.googleapis.com/fcm/send/x', 'short', 'tBHItJI5svbpez7KI4CCXg')$q$, 'PUSH_KEYS_INVALID');
-- No direct writes.
select test.expect_error($q$insert into public.push_subscriptions (endpoint, member_id, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/z', 'PK-P1', 'x', 'y')$q$, 'permission denied');
select test.expect_error($q$delete from public.push_subscriptions$q$, 'permission denied');
reset role;

-- At most 10 devices per member: the oldest drops off.
insert into public.push_subscriptions (endpoint, member_id, p256dh, auth, created_at)
select 'https://fcm.googleapis.com/fcm/send/old-' || n, 'PK-P2', :'key', :'authk', now() - (n || ' days')::interval
from generate_series(1, 10) n;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) from public.push_subscriptions) = 10, 'the other member sees only their own 10 devices');
select test.ok((api.save_push_subscription('https://fcm.googleapis.com/fcm/send/new-one', :'key', :'authk') ->> 'devices')::int = 10, 'an 11th device keeps the count at 10');
select test.ok(not exists (select 1 from public.push_subscriptions where endpoint like '%/old-10'), 'the oldest device was dropped');
-- Removing someone else's device does nothing.
select test.ok((api.remove_push_subscription(:'ep1') ->> 'removed')::int = 0, 'a member cannot remove another member''s device');
-- A device that changes hands moves to the member who saved it last.
select api.save_push_subscription(:'ep2', :'key', :'authk');
reset role;
select test.ok((select member_id from public.push_subscriptions where endpoint = :'ep2') = 'PK-P2', 'a shared device moves to the member signed in now');
select test.ok((select count(*) from public.push_subscriptions where member_id = 'PK-P1') = 1, 'the first member keeps their other device');

-- Anonymous callers cannot use the functions.
set role anon;
select test.expect_error($q$select api.save_push_subscription('https://fcm.googleapis.com/fcm/send/anon', 'x', 'y')$q$, 'permission denied');
reset role;

-- ============================================================ HAND-OFF ==
-- Stand-ins for pg_net and Vault.
create schema net;
create table net.calls (url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint
language sql as $$ insert into net.calls values (url, body, headers); select 1::bigint $$;
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);

-- No secrets yet: nothing is sent, the notification is saved.
select app.notify('PK-P1', 'work', 'x', 'No secrets yet', 'Body.', 'work');
select test.ok((select count(*) from net.calls) = 0, 'without the Vault secrets no push is queued');

insert into vault.decrypted_secrets values ('push_function_url', 'https://example.invalid/functions/v1/send-push'),
                                           ('push_shared_secret', 'synthetic-test-secret');
select app.notify('PK-P1', 'work', 'x', 'Assigned', 'A synthetic body that names nobody.', 'work');
select test.ok((select count(*) from net.calls) = 1, 'a notification for a member with a device queues one push');
select test.ok((select body ->> 'notificationId' from net.calls) = (select notification_id from public.notifications where title = 'Assigned'),
  'the push request carries only the notification ID');
select test.ok((select body from net.calls) - 'notificationId' = '{}'::jsonb, 'no title or body goes in the request');
select test.ok((select headers ->> 'X-Push-Secret' from net.calls) = 'synthetic-test-secret', 'the request carries the shared secret from Vault');

delete from public.push_subscriptions where member_id = 'PK-P1';
select app.notify('PK-P1', 'work', 'x', 'No device', 'Body.', 'work');
select test.ok((select count(*) from net.calls) = 1, 'a member without devices costs no Edge Function call');

-- A broken pg_net never loses the notification.
insert into public.push_subscriptions (endpoint, member_id, p256dh, auth) values (:'ep1', 'PK-P1', :'key', :'authk');
drop function net.http_post(text, jsonb, jsonb, int);
select app.notify('PK-P1', 'work', 'x', 'Still saved', 'Body.', 'work');
select test.ok((select count(*) from public.notifications where title = 'Still saved') = 1, 'a push fault never blocks the notification');

-- ============================================================ TEST PUSH ==
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.send_test_push() ->> 'ok')::boolean, 'a member with a device sends a test push');
select test.ok((select count(*) from public.notifications where event_type = 'push_test') = 1, 'the test arrives as an inbox notification');
select test.expect_error($q$select api.send_test_push()$q$, 'PUSH_TEST_TOO_SOON');
select test.ok((api.remove_push_subscription('https://fcm.googleapis.com/fcm/send/synthetic-device-one') ->> 'removed')::int = 1, 'a member turns push off for their device');
reset role;
update public.notifications set created_at = now() - interval '2 minutes' where event_type = 'push_test';
set role authenticated;
select test.expect_error($q$select api.send_test_push()$q$, 'PUSH_NOT_SUBSCRIBED');
reset role;

-- The trigger function cannot be called by members.
select test.ok(not has_function_privilege('authenticated', 'app.push_on_notification()', 'execute'), 'members cannot call the push trigger function');
