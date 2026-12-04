-- =============================================================================
-- Migration 3500: joint onboarding ("Lights come on", prototype A, chosen 5 Dec 2026).
--
-- Integrated Operations and every role above it (Integrated Operations Director,
-- HR, the Executive Council and the Managing Trustee) can open a joint session.
-- It has one link. Members who open the link sign in and wait together in a lobby,
-- where everyone sees who else is waiting. When the host presses Start together,
-- every screen counts down to the same moment (starts_at) and everyone enters the
-- portal together; from there each member does the intro at their own pace.
--
-- * A host has at most one open session. Sessions close after 24 hours.
-- * Joining needs an active member account; the lobby shows each person's name and
--   primary department only, and only to the host and people in the same session.
-- * Late joiners: a member who opens the link up to 10 minutes after the start goes
--   straight in. After that the session is closed to them.
-- =============================================================================

create table public.joint_sessions (
  session_id      text primary key default app.new_id('JNT-', 10),
  host_member_id  text not null references public.members(member_id),
  status          text not null default 'open' check (status in ('open', 'started', 'ended')),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '24 hours',
  starts_at       timestamptz,
  ended_at        timestamptz,
  constraint joint_sessions_started check (status = 'open' or status = 'ended' or starts_at is not null)
);
create unique index joint_sessions_one_open_uq on public.joint_sessions (host_member_id) where status = 'open';

create table public.joint_session_members (
  session_id  text not null references public.joint_sessions(session_id) on delete cascade,
  member_id   text not null references public.members(member_id) on delete cascade,
  joined_at   timestamptz not null default now(),
  primary key (session_id, member_id)
);
create index joint_session_members_member_idx on public.joint_session_members (member_id, joined_at desc);

-- Who may host: Integrated Operations and above.
create or replace function app.can_host_joint_onboarding()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments ra
      join public.members m on m.member_id = ra.member_id and m.status = 'active'
     where ra.member_id = app.current_member_id() and ra.revoked_at is null
       and ra.role_code in ('integrated_operations', 'integrated_operations_director', 'hr_admin',
                            'executive_council', 'managing_trustee'))
$$;
revoke all on function app.can_host_joint_onboarding() from public, anon;
grant execute on function app.can_host_joint_onboarding() to authenticated;

-- Is the current member the host of, or waiting in, this session?
create or replace function app.in_joint_session(p_session_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.joint_sessions s where s.session_id = p_session_id and s.host_member_id = app.current_member_id())
      or exists (select 1 from public.joint_session_members j where j.session_id = p_session_id and j.member_id = app.current_member_id())
$$;
revoke all on function app.in_joint_session(text) from public, anon;
grant execute on function app.in_joint_session(text) to authenticated;

alter table public.joint_sessions enable row level security;
alter table public.joint_session_members enable row level security;
create policy joint_session_read on public.joint_sessions for select to authenticated
  using (app.in_joint_session(session_id));
create policy joint_member_read on public.joint_session_members for select to authenticated
  using (app.in_joint_session(session_id));
grant select on public.joint_sessions, public.joint_session_members to authenticated;

-- The lobby as one snapshot: the session, the host and everyone waiting.
-- serverNow lets every screen count down to the same moment whatever its clock says.
create or replace function app.joint_session_snapshot(p_session_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'sessionId', s.session_id,
    'status', case when s.status = 'open' and s.expires_at <= now() then 'ended' else s.status end,
    'startsAt', s.starts_at,
    'serverNow', now(),
    'isHost', s.host_member_id = app.current_member_id(),
    'host', jsonb_build_object('memberId', h.member_id, 'name', h.display_name),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
               'memberId', m.member_id, 'name', m.display_name,
               'department', coalesce(d.name, ''), 'you', m.member_id = app.current_member_id())
             order by j.joined_at, m.member_id)
        from public.joint_session_members j
        join public.members m on m.member_id = j.member_id
        left join public.departments d on d.department_id = m.primary_department_id
       where j.session_id = s.session_id), '[]'::jsonb))
  from public.joint_sessions s join public.members h on h.member_id = s.host_member_id
  where s.session_id = p_session_id
$$;
revoke all on function app.joint_session_snapshot(text) from public, anon;

-- Open a session (or return the host's open one).
create or replace function api.joint_session_open()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text;
begin
  perform app.require(app.can_host_joint_onboarding(), 'JOINT_NOT_AUTHORISED');
  -- An open session past its 24 hours is closed first, so a fresh one can open.
  update public.joint_sessions set status = 'ended', ended_at = now()
   where host_member_id = v_actor and status = 'open' and expires_at <= now();
  select session_id into v_id from public.joint_sessions where host_member_id = v_actor and status = 'open';
  if v_id is null then
    insert into public.joint_sessions (host_member_id) values (v_actor) returning session_id into v_id;
    perform app.audit('onboarding', 'onboarding.joint_session_opened', null, v_id, null, null);
  end if;
  return app.joint_session_snapshot(v_id);
end $$;

-- Join from the link. Repeating it is harmless.
create or replace function api.joint_session_join(p_session_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_s public.joint_sessions;
begin
  select * into v_s from public.joint_sessions where session_id = upper(trim(coalesce(p_session_id, '')));
  perform app.require(found, 'JOINT_SESSION_NOT_FOUND');
  if v_s.host_member_id = v_actor then return app.joint_session_snapshot(v_s.session_id); end if;
  perform app.require(
    (v_s.status = 'open' and v_s.expires_at > now())
    or (v_s.status = 'started' and v_s.starts_at > now() - interval '10 minutes'), 'JOINT_SESSION_CLOSED');
  insert into public.joint_session_members (session_id, member_id) values (v_s.session_id, v_actor)
  on conflict do nothing;
  return app.joint_session_snapshot(v_s.session_id);
end $$;

-- The lobby, for the host and the people in it.
create or replace function api.joint_session_state(p_session_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.in_joint_session(p_session_id), 'JOINT_SESSION_NOT_FOUND');
  return app.joint_session_snapshot(p_session_id);
end $$;

-- The session the member is waiting in, if any (so a reload returns to the lobby).
-- Includes one that started in the last 10 minutes, so a member who reloads during
-- the countdown still goes in with everyone.
create or replace function api.joint_session_current()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text;
begin
  select s.session_id into v_id
    from public.joint_session_members j join public.joint_sessions s on s.session_id = j.session_id
   where j.member_id = v_actor
     and ((s.status = 'open' and s.expires_at > now()) or (s.status = 'started' and s.starts_at > now() - interval '10 minutes'))
   order by j.joined_at desc limit 1;
  return case when v_id is null then null else app.joint_session_snapshot(v_id) end;
end $$;

-- Start together: everyone enters at starts_at, a few seconds from now.
create or replace function api.joint_session_start(p_session_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_s public.joint_sessions; v_n int;
begin
  select * into v_s from public.joint_sessions where session_id = p_session_id for update;
  perform app.require(found and v_s.host_member_id = v_actor, 'JOINT_SESSION_NOT_FOUND');
  perform app.require(v_s.status = 'open' and v_s.expires_at > now(), 'JOINT_SESSION_CLOSED');
  select count(*) into v_n from public.joint_session_members where session_id = p_session_id;
  perform app.require(v_n > 0, 'JOINT_SESSION_EMPTY');
  update public.joint_sessions set status = 'started', starts_at = now() + interval '4 seconds' where session_id = p_session_id;
  perform app.audit('onboarding', 'onboarding.joint_session_started', null, p_session_id, null, null, jsonb_build_object('people', v_n));
  return app.joint_session_snapshot(p_session_id);
end $$;

-- End a session without starting it.
create or replace function api.joint_session_end(p_session_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_s public.joint_sessions;
begin
  select * into v_s from public.joint_sessions where session_id = p_session_id for update;
  perform app.require(found and v_s.host_member_id = v_actor, 'JOINT_SESSION_NOT_FOUND');
  perform app.require(v_s.status = 'open', 'JOINT_SESSION_CLOSED');
  update public.joint_sessions set status = 'ended', ended_at = now() where session_id = p_session_id;
  perform app.audit('onboarding', 'onboarding.joint_session_ended', null, p_session_id, null, null);
  return app.joint_session_snapshot(p_session_id);
end $$;

revoke all on function api.joint_session_open(), api.joint_session_join(text), api.joint_session_state(text),
  api.joint_session_current(), api.joint_session_start(text), api.joint_session_end(text) from public, anon;
grant execute on function api.joint_session_open(), api.joint_session_join(text), api.joint_session_state(text),
  api.joint_session_current(), api.joint_session_start(text), api.joint_session_end(text) to authenticated;
