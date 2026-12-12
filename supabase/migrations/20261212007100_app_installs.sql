-- =============================================================================
-- Phone setup (owner, 12 Dec 2026): a phone user who opens the portal in a browser sees
-- how to add it to the Home Screen first, until they have opened it from the Home Screen once.
--  - On iPhone the Home Screen app and Safari keep separate storage, so the browser cannot know
--    the app was installed. The app records it here instead, against the member.
--  - One row per member: when the portal was first and last opened as an installed app.
--    Members read only their own row; nobody else's install state is shown anywhere.
-- =============================================================================

create table public.app_installs (
  member_id  text primary key references public.members(member_id) on delete cascade,
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now()
);

alter table public.app_installs enable row level security;
create policy own_install on public.app_installs for select to authenticated
  using (member_id = app.current_member_id());
grant select on public.app_installs to authenticated;

-- Called each time the portal opens as an installed app. Safe to repeat; last_at moves at most
-- once an hour so a busy day writes little.
create or replace function api.mark_app_installed()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  insert into public.app_installs (member_id) values (v_me)
  on conflict (member_id) do update set last_at = now()
   where public.app_installs.last_at < now() - interval '1 hour';
  return jsonb_build_object('ok', true);
end $$;

revoke all on function api.mark_app_installed() from public, anon;
grant execute on function api.mark_app_installed() to authenticated;
