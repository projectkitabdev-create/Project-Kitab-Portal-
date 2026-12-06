-- =============================================================================
-- Migration 4000: push notifications, part 1: the devices each member turned push on for.
--
--  - One row per browser push subscription. The endpoint is the address the browser's push
--    service gave us; p256dh and auth are the browser's public keys for encrypting the
--    message. None of them is a secret that would let anyone read the member's data.
--  - Endpoints must belong to a known browser push service (Google, Mozilla, Microsoft,
--    Apple). The Edge Function sends to these addresses, so an arbitrary URL here would let
--    a member make our server call any site.
--  - A browser that is signed in by someone else re-subscribes to the same endpoint, so the
--    endpoint moves to whoever saved it last: pushes follow the person using the device.
--  - At most 10 devices per member; the oldest drops off.
--  - api.send_test_push() puts a normal inbox notification for the member, so the test goes
--    through exactly the same path as a real event (migration 4001's trigger). Once a minute.
--  - Members read only their own rows. All writes go through api.*; the Edge Function uses
--    the service role to record success and delete dead subscriptions.
-- =============================================================================

create table public.push_subscriptions (
  endpoint        text primary key
                  check (length(endpoint) <= 1000
                         and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)/'),
  member_id       text not null references public.members(member_id) on delete cascade,
  p256dh          text not null check (p256dh ~ '^[A-Za-z0-9_-]{40,200}={0,2}$'),
  auth            text not null check (auth ~ '^[A-Za-z0-9_-]{10,100}={0,2}$'),
  created_at      timestamptz not null default now(),
  last_success_at timestamptz
);
create index push_subscriptions_member_idx on public.push_subscriptions (member_id, created_at desc);

alter table public.push_subscriptions enable row level security;
create policy own_push_subscriptions on public.push_subscriptions for select to authenticated
  using (member_id = app.current_member_id());
revoke all on public.push_subscriptions from anon, authenticated;
grant select on public.push_subscriptions to authenticated;

-- Saves (or moves to this member) one device's subscription.
create or replace function api.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(p_endpoint is not null and length(p_endpoint) <= 1000
    and p_endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)/',
    'PUSH_ENDPOINT_INVALID');
  perform app.require(p_p256dh ~ '^[A-Za-z0-9_-]{40,200}={0,2}$' and p_auth ~ '^[A-Za-z0-9_-]{10,100}={0,2}$', 'PUSH_KEYS_INVALID');

  insert into public.push_subscriptions (endpoint, member_id, p256dh, auth)
  values (p_endpoint, v_me, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth,
        created_at = case when public.push_subscriptions.member_id = excluded.member_id
                          then public.push_subscriptions.created_at else now() end;

  -- Keep the newest 10 devices.
  delete from public.push_subscriptions s
   where s.member_id = v_me
     and s.endpoint in (select x.endpoint from public.push_subscriptions x where x.member_id = v_me
                        order by x.created_at desc, x.endpoint offset 10);

  return jsonb_build_object('ok', true,
    'devices', (select count(*) from public.push_subscriptions s where s.member_id = v_me));
end $$;

-- Turns push off for one device. Only the member's own subscription can be removed.
create or replace function api.remove_push_subscription(p_endpoint text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_count int;
begin
  delete from public.push_subscriptions where endpoint = p_endpoint and member_id = v_me;
  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'removed', v_count);
end $$;

-- A test notification for the member's own devices.
create or replace function api.send_test_push()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(exists (select 1 from public.push_subscriptions s where s.member_id = v_me), 'PUSH_NOT_SUBSCRIBED');
  perform app.require(not exists (select 1 from public.notifications n
                                   where n.recipient_member_id = v_me and n.event_type = 'push_test'
                                     and n.created_at > now() - interval '1 minute'), 'PUSH_TEST_TOO_SOON');
  perform app.notify(v_me, 'profile', 'push_test', 'Test notification',
    'Notifications are on for this device. You can turn them off on your Profile.', 'profile');
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ grants --
do $$
declare f text;
begin
  foreach f in array array[
    'api.save_push_subscription(text, text, text)', 'api.remove_push_subscription(text)', 'api.send_test_push()']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
