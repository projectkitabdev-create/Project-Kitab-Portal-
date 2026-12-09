-- =============================================================================
-- Migration 4900: the 3-day welcome for new volunteers (spec: the "Welcoming new volunteers"
-- section of docs/departments/volunteer-management.md, 9 Dec 2026).
--
-- From the volunteer journey: a new volunteer is added and welcomed within 3 days, never later
-- than 5. The portal knows when a volunteer was added (their invitation); this records the
-- welcome and shows who is still waiting for one.
--
-- What this adds:
--   * volunteer_welcome_config: when the timer started. Only volunteers added after it count,
--     so nobody added before the feature is dug up as "overdue".
--   * volunteer_welcomes: who welcomed a new volunteer, when, and how.
--   * api.new_volunteers(): the list, with each volunteer's state (due, late, overdue, welcomed).
--   * api.record_volunteer_welcome / api.clear_volunteer_welcome.
--   * A notice to the Volunteer Management team when a volunteer is added.
--
-- Who (owner's sign-off, 9 Dec 2026): members and heads of Volunteer Management, the board, and
-- members with hr.members.read see the list: each new volunteer's name, department, date added,
-- whether they have signed in, and the welcome. Not their email. This is the one place VM
-- members see members outside their own department.
-- =============================================================================

create or replace function app.welcome_department()
returns text language sql immutable set search_path = '' as $$
  select 'volunteer_management'::text
$$;

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome'));

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.volunteer_welcome_config (
  singleton  boolean primary key default true check (singleton),
  started_at timestamptz not null default now()
);
insert into public.volunteer_welcome_config default values;

create table public.volunteer_welcomes (
  member_id             text primary key references public.members(member_id) on delete cascade,
  welcomed_by_member_id text not null references public.members(member_id),
  welcomed_at           timestamptz not null default now(),
  how                   text not null check (how in ('call', 'message', 'in_person', 'at_drive')),
  note                  text not null default '' check (length(note) <= 300)
);

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
-- Sees the list and records welcomes.
create or replace function app.welcome_reader()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.current_member_id() is not null
     and (app.is_department_member(app.current_member_id(), app.welcome_department())
          or app.member_in_group(app.current_member_id(), 'department_head', app.welcome_department())
          or app.member_in_group(app.current_member_id(), 'board')
          or app.has_capability('hr.members.read'))
$$;

-- Also clears a welcome someone else recorded.
create or replace function app.welcome_lead()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.current_member_id() is not null
     and (app.member_in_group(app.current_member_id(), 'department_head', app.welcome_department())
          or app.member_in_group(app.current_member_id(), 'board')
          or app.has_capability('hr.members.manage'))
$$;

-- A volunteer the timer covers: a regular member, invited or active, added since the timer
-- started and in the last 60 days.
create or replace function app.is_new_volunteer(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m
                  where m.member_id = p_member and m.member_type = 'regular_member'
                    and m.status in ('invited', 'active')
                    and m.created_at >= (select c.started_at from public.volunteer_welcome_config c)
                    and m.created_at >= now() - interval '60 days')
$$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.volunteer_welcome_config enable row level security;
alter table public.volunteer_welcomes enable row level security;
create policy welcome_readers on public.volunteer_welcomes for select to authenticated
  using (app.welcome_reader());
revoke all on public.volunteer_welcome_config, public.volunteer_welcomes from anon, authenticated;
grant select on public.volunteer_welcomes to authenticated;

-- -----------------------------------------------------------------------------
-- API
-- -----------------------------------------------------------------------------
-- The list, oldest first. State: due (within 3 days), late (3 to 5 days), overdue (over 5), welcomed.
create or replace function api.new_volunteers()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.welcome_reader(), 'WELCOME_NOT_AUTHORISED');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'memberId', m.member_id, 'name', m.display_name, 'departmentId', m.primary_department_id,
             'addedAt', m.created_at, 'signedIn', m.status = 'active',
             'state', case when w.member_id is not null then 'welcomed'
                           when now() > m.created_at + interval '5 days' then 'overdue'
                           when now() > m.created_at + interval '3 days' then 'late'
                           else 'due' end,
             'welcomedAt', w.welcomed_at, 'welcomedBy', w.welcomed_by_member_id, 'welcomedByName', b.display_name,
             'how', w.how, 'note', w.note)
           order by m.created_at)
      from public.members m
      left join public.volunteer_welcomes w on w.member_id = m.member_id
      left join public.members b on b.member_id = w.welcomed_by_member_id
     where app.is_new_volunteer(m.member_id)), '[]'::jsonb);
end $$;

create or replace function api.record_volunteer_welcome(p_member_id text, p_how text, p_note text default '')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.welcome_reader(), 'WELCOME_NOT_AUTHORISED');
  perform app.require(p_how in ('call', 'message', 'in_person', 'at_drive'), 'WELCOME_HOW_INVALID');
  v_note := app.clean_text(p_note, 0, 300, 'WELCOME_NOTE_TOO_LONG');
  perform app.require(p_member_id is distinct from v_actor, 'WELCOME_SELF');
  perform app.require(app.is_new_volunteer(p_member_id), 'WELCOME_MEMBER_NOT_FOUND');
  perform 1 from public.members where member_id = p_member_id for update;
  perform app.require(not exists (select 1 from public.volunteer_welcomes where member_id = p_member_id), 'WELCOME_ALREADY_RECORDED');

  insert into public.volunteer_welcomes (member_id, welcomed_by_member_id, how, note)
  values (p_member_id, v_actor, p_how, v_note);
  perform app.audit('volunteers', 'welcome.recorded', p_member_id, p_member_id, null, null, jsonb_build_object('how', p_how));
  return jsonb_build_object('ok', true, 'memberId', p_member_id);
end $$;

-- Undo a welcome recorded by mistake: whoever recorded it, or a VM head, the board or HR.
create or replace function api.clear_volunteer_welcome(p_member_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_w public.volunteer_welcomes;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.welcome_reader(), 'WELCOME_NOT_AUTHORISED');
  select * into v_w from public.volunteer_welcomes where member_id = p_member_id for update;
  perform app.require(found, 'WELCOME_NOT_RECORDED');
  perform app.require(v_w.welcomed_by_member_id = v_actor or app.welcome_lead(), 'WELCOME_NOT_AUTHORISED');

  delete from public.volunteer_welcomes where member_id = p_member_id;
  perform app.audit('volunteers', 'welcome.cleared', p_member_id, p_member_id, null, null,
                    jsonb_build_object('how', v_w.how, 'welcomedBy', v_w.welcomed_by_member_id, 'welcomedAt', v_w.welcomed_at));
  return jsonb_build_object('ok', true, 'memberId', p_member_id);
end $$;

-- -----------------------------------------------------------------------------
-- Tell the VM team when a volunteer is added
-- -----------------------------------------------------------------------------
create or replace function app.new_volunteer_added()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if new.member_type <> 'regular_member' or new.status not in ('invited', 'active')
     or new.created_at < (select c.started_at from public.volunteer_welcome_config c) then
    return new;
  end if;
  for r in
    select distinct m.member_id
      from public.members m
     where m.status = 'active' and m.member_id <> new.member_id
       and m.member_id is distinct from new.created_by_member_id
       and (exists (select 1 from public.member_departments md
                     where md.member_id = m.member_id and md.department_id = app.welcome_department())
            or app.member_in_group(m.member_id, 'department_head', app.welcome_department()))
  loop
    perform app.notify(r.member_id, 'volunteers', 'welcome.new_volunteer',
      'New volunteer to welcome: ' || new.display_name,
      'Welcome them by ' || to_char((new.created_at + interval '3 days') at time zone 'Asia/Kolkata', 'FMDD Mon')
        || ', and no later than ' || to_char((new.created_at + interval '5 days') at time zone 'Asia/Kolkata', 'FMDD Mon') || '.',
      'welcome', new.member_id);
  end loop;
  return new;
end $$;

create trigger new_volunteer_added after insert on public.members
  for each row execute function app.new_volunteer_added();

-- app.welcome_reader() stays callable: the RLS policy runs it as the signed-in member.
revoke execute on function app.welcome_lead(),
  app.is_new_volunteer(text), app.new_volunteer_added() from public, anon, authenticated;
revoke execute on function api.new_volunteers(), api.record_volunteer_welcome(text, text, text),
  api.clear_volunteer_welcome(text) from public, anon;
grant execute on function api.new_volunteers(), api.record_volunteer_welcome(text, text, text),
  api.clear_volunteer_welcome(text) to authenticated;
