-- =============================================================================
-- Migration 4001: push notifications, part 2: hand every new notification to the
-- send-push Edge Function, and let the Inbox update live.
--
--  - Every notification is created by app.notify() (migration 0200), so one AFTER INSERT
--    trigger on public.notifications covers every event in the portal.
--  - The trigger only fires a request when the recipient has at least one device, and it
--    sends only the notification ID. The Edge Function reads the notification itself with
--    the service role, so a leaked secret could at most repeat an existing notification.
--  - pg_net queues the HTTP request and sends it after the transaction commits, so a push
--    never slows down or rolls back the action that caused it. Any fault here is swallowed:
--    a notification must always be saved, push or no push.
--  - The function's URL and the shared secret live in Supabase Vault under the names
--    'push_function_url' and 'push_shared_secret'. They are never written in a migration;
--    the owner adds them once (see README, "Push notifications"). Until both exist the
--    trigger does nothing.
--  - Realtime: public.notifications joins the supabase_realtime publication, so the Inbox
--    and the unread badge update live. Realtime applies the same RLS (own inbox only).
--  - On plain PostgreSQL (the local tests) pg_net, Vault and the publication do not exist;
--    each step checks first and is skipped.
-- =============================================================================

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create or replace function app.push_on_notification()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from public.push_subscriptions s where s.member_id = new.recipient_member_id) then
    return new;
  end if;
  if to_regnamespace('net') is null or to_regclass('vault.decrypted_secrets') is null then
    return new;
  end if;
  begin
    execute $q$select max(decrypted_secret) filter (where name = 'push_function_url'),
                      max(decrypted_secret) filter (where name = 'push_shared_secret')
                 from vault.decrypted_secrets
                where name in ('push_function_url', 'push_shared_secret')$q$
      into v_url, v_secret;
    if v_url is null or v_secret is null or v_url !~ '^https://' then
      return new;
    end if;
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
      using v_url,
            jsonb_build_object('notificationId', new.notification_id),
            jsonb_build_object('Content-Type', 'application/json', 'X-Push-Secret', v_secret);
  exception when others then
    raise warning 'push not queued for %: %', new.notification_id, sqlerrm;
  end;
  return new;
end $$;
revoke all on function app.push_on_notification() from public, anon, authenticated;

create trigger notifications_push
  after insert on public.notifications
  for each row execute function app.push_on_notification();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
