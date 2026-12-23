-- =============================================================================
-- Phone alert choices and quiet hours (owner, 23 Dec 2026). The Inbox is unchanged: only the push
-- is skipped. High-priority notifications always go.
-- =============================================================================
create table public.alert_prefs (
  member_id  text primary key references public.members(member_id) on delete cascade,
  muted      text[] not null default '{}' check (cardinality(muted) <= 20),
  quiet_from time,
  quiet_to   time,
  check ((quiet_from is null) = (quiet_to is null))
);
alter table public.alert_prefs enable row level security;
revoke all on public.alert_prefs from anon, authenticated;

create or replace function app.alert_held(p_member text, p_module text, p_priority text, p_at time default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p_priority <> 'high' and (p_module = any (p.muted)
           or p.quiet_from is not null and case when p.quiet_from <= p.quiet_to then t.now >= p.quiet_from and t.now < p.quiet_to
                                                else t.now >= p.quiet_from or t.now < p.quiet_to end)
      from public.alert_prefs p, (select coalesce(p_at, (now() at time zone 'Asia/Kolkata')::time) as now) t
     where p.member_id = p_member), false)
$$;

create or replace function api.my_alert_prefs()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('muted', muted, 'from', quiet_from, 'to', quiet_to) from public.alert_prefs
                    where member_id = app.current_member_id()), jsonb_build_object('muted', '[]'::jsonb, 'from', null, 'to', null))
$$;

create or replace function api.set_my_alert_prefs(p_muted text[], p_from time, p_to time)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(cardinality(coalesce(p_muted, '{}')) <= 20 and (p_from is null) = (p_to is null), 'ALERT_PREFS_INVALID');
  insert into public.alert_prefs (member_id, muted, quiet_from, quiet_to) values (v_me, coalesce(p_muted, '{}'), p_from, p_to)
  on conflict (member_id) do update set muted = excluded.muted, quiet_from = excluded.quiet_from, quiet_to = excluded.quiet_to;
  return jsonb_build_object('ok', true);
end $$;

create or replace function app.push_on_notification()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from public.push_subscriptions s where s.member_id = new.recipient_member_id) then
    return new;
  end if;
  if app.alert_held(new.recipient_member_id, new.module, new.priority) then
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

revoke all on function app.alert_held(text, text, text, time) from public, anon, authenticated;
revoke all on function api.my_alert_prefs(), api.set_my_alert_prefs(text[], time, time) from public, anon;
grant execute on function api.my_alert_prefs(), api.set_my_alert_prefs(text[], time, time) to authenticated;
