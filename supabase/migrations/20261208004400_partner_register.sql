-- =============================================================================
-- Migration 4400: Feature D, the partner register (spec: docs/departments/partner-register.md,
-- signed off by the owner on 8 Dec 2026, every proposal accepted).
--
-- What this adds:
--   * partners: one record per school, NGO, college, company, community group, media outlet or
--     government body, with one owner, a stage (1 Identify ... 9 Review, or closed), a next step
--     with a date, what we do together, the capacity check, the agreement and the MoU.
--   * partner_contacts: the people at the partner. Outside people's details, so fewer members
--     see them (decision 2).
--   * partner_interactions: the log of calls, meetings, emails, visits and messages.
--   * partner_events: stage moves, handovers, closing and reopening, kept for good.
--   * partner_id on department_requests, drives and issues, so they can name their partner.
--   * Two counted KPI numbers for PR (feature F) and two tracked ones.
--
-- Who (decisions 1 and 2; the lists live in role groups and app.partner_divisions()):
--   * The register: members of the PR and Outreach, Integrated Operations and Expansions
--     divisions, and the Integrated Operations roles. They see every partner, without contacts.
--   * Heads: department heads in those divisions, the IO Director and the board. They edit any
--     partner, reassign owners and see contacts.
--   * Capacity (Volunteer Management heads): partners from stage 5, and those linked to their
--     requests; contacts from stage 7.
--   * HR and the board read everything.
--
-- The capacity rule blocks stage 6 (decision 3); MoU files stay in the shared drive and the
-- portal keeps links (decision 4). Not in this version: press releases and the coverage log
-- (decision 5), spreadsheet import (decision 6), a scheduled reminder before an MoU ends (the
-- portal has no scheduler; the register flags MoUs ending within 30 days instead), and maps.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Role groups and the divisions that run the register
-- -----------------------------------------------------------------------------
insert into public.role_groups (group_code, role_code)
select g, r from (values
  -- Organisation-wide roles that work in the register (they belong to no department).
  ('partner_register', array['integrated_operations', 'integrated_operations_director']),
  -- Organisation-wide roles that lead the register beside the department heads of its divisions.
  ('partner_head', array['integrated_operations_director']),
  -- Who reads every partner and every contact.
  ('partner_reader', array['hr_admin', 'executive_council', 'managing_trustee'])
) as v(g, rs), unnest(rs) as r;

-- The divisions whose members work in the register, and the departments that confirm capacity.
-- Department ids are data (supabase/content/official_structure.sql), so these are the only names here.
create or replace function app.partner_divisions()
returns text[] language sql immutable set search_path = '' as $$
  select array['pr_outreach', 'integrated_operations', 'expansions']
$$;
create or replace function app.partner_capacity_departments()
returns text[] language sql immutable set search_path = '' as $$
  select array['volunteer_management']
$$;

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners'));

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.partners (
  partner_id        text primary key default app.new_id('PTR-', 12),
  name              text not null check (length(name) between 2 and 160),
  name_key          text not null,           -- lower case letters and digits only, for the duplicate check
  kind              text not null check (kind in ('school', 'ngo', 'college', 'company', 'community', 'media', 'government', 'other')),
  city              text not null check (length(city) between 2 and 80),
  city_key          text not null,
  why               text check (why is null or length(why) <= 500),
  owner_member_id   text references public.members(member_id),
  stage             int  not null default 1 check (stage between 1 and 9),
  closed_at         timestamptz,
  closed_reason     text check (closed_reason in ('not_interested', 'no_capacity', 'went_quiet', 'ended_by_us', 'ended_by_them')),
  closed_note       text check (closed_note is null or length(closed_note) <= 300),
  next_step         text check (next_step is null or length(next_step) between 4 and 200),
  next_step_due     date,
  -- What we do together. Never a child's name or details.
  age_groups        text check (age_groups is null or length(age_groups) <= 120),
  children_count    int  check (children_count is null or children_count between 0 and 100000),
  volunteers_needed int  check (volunteers_needed is null or volunteers_needed between 0 and 10000),
  preferred_days    text check (preferred_days is null or length(preferred_days) <= 120),
  -- Capacity check (decision 3): a volunteers request accepted by Volunteer Management.
  capacity_request_id   text references public.department_requests(request_id),
  capacity_volunteers   int,
  capacity_confirmed_by text references public.members(member_id),
  capacity_confirmed_at timestamptz,
  -- Agreement: written confirmation (a link) or an MoU approved by the board (decision 4: links only).
  agreement_kind    text check (agreement_kind in ('written', 'mou')),
  agreement_link    text check (agreement_link is null or agreement_link ~* '^https://[^\s]+$'),
  mou_decision_id   text references public.council_decisions(decision_id),
  mou_signed_link   text check (mou_signed_link is null or mou_signed_link ~* '^https://[^\s]+$'),
  mou_ends_on       date,
  -- Launch checklist: each item 'done' or 'not_needed'.
  launch            jsonb not null default '{}'::jsonb,
  last_contact_on   date,
  last_checkin_on   date,
  created_by_member_id text not null references public.members(member_id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint partners_closed_complete check ((closed_at is null) = (closed_reason is null)),
  constraint partners_next_step_pair check ((next_step is null) = (next_step_due is null)),
  constraint partners_owner_from_research check (stage = 1 or owner_member_id is not null),
  constraint partners_capacity_complete check ((capacity_confirmed_at is null) = (capacity_request_id is null))
);
create index partners_owner_idx on public.partners (owner_member_id);
create index partners_key_idx on public.partners (city_key, name_key);
create index partners_stage_idx on public.partners (stage) where closed_at is null;

create table public.partner_contacts (
  contact_id   text primary key default app.new_id('PTC-', 12),
  partner_id   text not null references public.partners(partner_id) on delete cascade,
  name         text not null check (length(name) between 2 and 120),
  role         text check (role is null or length(role) <= 120),
  phone        text check (phone is null or phone ~ '^[0-9+() -]{6,20}$'),
  email        text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  is_site_coordinator boolean not null default false,
  added_by_member_id text not null references public.members(member_id),
  created_at   timestamptz not null default now()
);
create index partner_contacts_partner_idx on public.partner_contacts (partner_id);

create table public.partner_interactions (
  interaction_id text primary key default app.new_id('PTI-', 12),
  partner_id     text not null references public.partners(partner_id) on delete cascade,
  kind           text not null check (kind in ('call', 'meeting', 'email', 'visit', 'message')),
  happened_on    date not null,
  member_id      text not null references public.members(member_id),
  summary        text not null check (length(summary) between 4 and 500),
  next_step      text check (next_step is null or length(next_step) between 4 and 200),
  next_step_due  date,
  is_checkin     boolean not null default false,
  logged_late    boolean not null default false,  -- logged more than a day after it happened
  created_at     timestamptz not null default now()
);
create index partner_interactions_partner_idx on public.partner_interactions (partner_id, happened_on desc);
create index partner_interactions_created_idx on public.partner_interactions (created_at);

create table public.partner_events (
  event_id     bigint generated always as identity primary key,
  partner_id   text not null references public.partners(partner_id) on delete cascade,
  kind         text not null check (kind in ('added', 'stage', 'handover', 'closed', 'reopened', 'capacity', 'agreement',
                                             'mou_sent', 'mou_signed', 'launch', 'linked', 'edited')),
  from_stage   int,
  to_stage     int,
  actor_member_id text not null references public.members(member_id),
  note         text,
  created_at   timestamptz not null default now()
);
create index partner_events_partner_idx on public.partner_events (partner_id, created_at);

alter table public.department_requests add column partner_id text references public.partners(partner_id);
alter table public.drives add column partner_id text references public.partners(partner_id);
alter table public.issues add column partner_id text references public.partners(partner_id);
create index department_requests_partner_idx on public.department_requests (partner_id) where partner_id is not null;
create index drives_partner_idx on public.drives (partner_id) where partner_id is not null;
create index issues_partner_idx on public.issues (partner_id) where partner_id is not null;

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
create or replace function app.partner_key(p_text text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9]', '', 'g')
$$;

-- Works in the register: a member of one of its divisions' departments, or an IO role.
create or replace function app.partner_register_member(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (exists (select 1 from public.member_departments md join public.departments d on d.department_id = md.department_id
                   where md.member_id = p_member and d.division_id = any (app.partner_divisions()))
          or app.member_in_group(p_member, 'partner_register'))
$$;

create or replace function app.partner_head(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and (
    app.member_in_group(p_member, 'board') or app.member_in_group(p_member, 'partner_head')
    or exists (select 1 from public.role_assignments ra
                 join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'department_head'
                 join public.departments d on d.department_id = ra.department_id
                where ra.member_id = p_member and ra.revoked_at is null and d.division_id = any (app.partner_divisions())))
$$;

create or replace function app.partner_capacity_head(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and exists (
    select 1 from unnest(app.partner_capacity_departments()) c where app.member_in_group(p_member, 'department_head', c))
$$;

create or replace function app.partner_can_edit(p_actor text, p_partner text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_actor is not null and exists (select 1 from public.partners p where p.partner_id = p_partner
           and ((p.owner_member_id = p_actor and app.partner_register_member(p_actor)) or app.partner_head(p_actor)))
$$;

create or replace function app.partner_can_read(p_partner text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partners p where p.partner_id = p_partner and (
           app.partner_register_member(app.current_member_id()) or app.partner_head(app.current_member_id())
        or app.has_role_group('partner_reader')
        or (app.partner_capacity_head(app.current_member_id())
            and (p.stage >= 5 or exists (select 1 from public.department_requests r
                                          where r.partner_id = p.partner_id
                                            and r.to_department_id = any (app.partner_capacity_departments()))))))
$$;

create or replace function app.partner_can_read_contacts(p_partner text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partners p where p.partner_id = p_partner and (
           p.owner_member_id = app.current_member_id() or app.partner_head(app.current_member_id())
        or app.has_role_group('partner_reader')
        or (app.partner_capacity_head(app.current_member_id()) and p.stage >= 7 and p.closed_at is null)))
$$;

-- -----------------------------------------------------------------------------
-- RLS: select only; every write is an api.* function.
-- -----------------------------------------------------------------------------
alter table public.partners enable row level security;
alter table public.partner_contacts enable row level security;
alter table public.partner_interactions enable row level security;
alter table public.partner_events enable row level security;
create policy partners_read on public.partners for select to authenticated using (app.partner_can_read(partner_id));
create policy partner_contacts_read on public.partner_contacts for select to authenticated using (app.partner_can_read_contacts(partner_id));
create policy partner_interactions_read on public.partner_interactions for select to authenticated using (app.partner_can_read(partner_id));
create policy partner_events_read on public.partner_events for select to authenticated using (app.partner_can_read(partner_id));
revoke all on public.partners, public.partner_contacts, public.partner_interactions, public.partner_events from anon, authenticated;
grant select on public.partners, public.partner_contacts, public.partner_interactions, public.partner_events to authenticated;

-- -----------------------------------------------------------------------------
-- Small helpers for the api
-- -----------------------------------------------------------------------------
create or replace function app.partner_event(p_partner text, p_kind text, p_actor text, p_note text,
                                             p_from int default null, p_to int default null)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.partner_events (partner_id, kind, from_stage, to_stage, actor_member_id, note)
  values (p_partner, p_kind, p_from, p_to, p_actor, p_note);
  select app.audit('partners', 'partner.' || p_kind, null, p_partner, null, p_note,
                   jsonb_build_object('from', p_from, 'to', p_to));
$$;

create or replace function app.partner_lock(p_actor text, p_partner text)
returns public.partners language plpgsql volatile security definer set search_path = '' as $$
declare v public.partners;
begin
  select * into v from public.partners where partner_id = p_partner for update;
  perform app.require(found and app.partner_can_edit(p_actor, p_partner), 'PARTNER_NOT_FOUND');
  return v;
end $$;

create or replace function app.partner_optional_text(p_value text, p_min int, p_max int, p_code text)
returns text language sql immutable set search_path = '' as $$
  select case when nullif(btrim(coalesce(p_value, '')), '') is null then null else app.clean_text(p_value, p_min, p_max, p_code) end
$$;

-- What a move up to p_to still needs; null when it may go ahead.
create or replace function app.partner_stage_block(p public.partners, p_to int)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if p_to >= 2 and p.owner_member_id is null then return 'PARTNER_OWNER_REQUIRED'; end if;
  if p_to >= 4 and not exists (select 1 from public.partner_interactions i where i.partner_id = p.partner_id) then
    return 'PARTNER_CONTACT_REQUIRED'; end if;
  if p_to >= 6 and coalesce(p.volunteers_needed, 0) > 0 and p.capacity_confirmed_at is null then
    return 'PARTNER_CAPACITY_REQUIRED'; end if;
  if p_to >= 7 and not (p.agreement_kind = 'written' and p.agreement_link is not null
                        or p.agreement_kind = 'mou' and p.mou_signed_link is not null) then
    return 'PARTNER_AGREEMENT_REQUIRED'; end if;
  if p_to >= 8 and not (p.launch ? 'volunteers' and p.launch ? 'curriculum' and p.launch ? 'expansions' and p.launch ? 'social') then
    return 'PARTNER_LAUNCH_INCOMPLETE'; end if;
  return null;
end $$;

-- -----------------------------------------------------------------------------
-- api: adding, the duplicate check, editing
-- -----------------------------------------------------------------------------
-- Partners already in the register with the same or a very similar name in the same city. Shown
-- before adding; names, stages and owners only.
create or replace function api.partner_duplicates(p_name text, p_city text)
returns table (partner_id text, name text, city text, stage int, closed boolean, owner_name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_name text := app.partner_key(p_name); v_city text := app.partner_key(p_city);
begin
  perform app.require(app.partner_register_member(v_actor) or app.partner_head(v_actor), 'PARTNER_NOT_AUTHORISED');
  return query
    select p.partner_id, p.name, p.city, p.stage, p.closed_at is not null, o.display_name
      from public.partners p left join public.members o on o.member_id = p.owner_member_id
     where length(v_name) >= 3
       and (p.city_key = v_city or v_city = '')
       and (p.name_key = v_name
            or (length(v_name) >= 4 and (p.name_key like '%' || v_name || '%' or v_name like '%' || p.name_key || '%')))
     order by p.name
     limit 10;
end $$;

create or replace function api.add_partner(p_name text, p_kind text, p_city text, p_why text default null,
                                           p_owner_member_id text default null, p_confirm_new boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_name text; v_city text; v_owner text; v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.partner_register_member(v_actor) or app.partner_head(v_actor), 'PARTNER_NOT_AUTHORISED');
  v_name := app.clean_text(p_name, 2, 160, 'PARTNER_NAME_INVALID');
  v_city := app.clean_text(p_city, 2, 80, 'PARTNER_CITY_INVALID');
  perform app.require(p_kind in ('school', 'ngo', 'college', 'company', 'community', 'media', 'government', 'other'), 'PARTNER_KIND_INVALID');
  perform app.require(coalesce(p_confirm_new, false) or not exists (select 1 from api.partner_duplicates(v_name, v_city)),
                      'PARTNER_POSSIBLE_DUPLICATE');
  -- The owner: the one named (only a head may name someone else), else the adder when they work in the register.
  v_owner := coalesce(p_owner_member_id, case when app.partner_register_member(v_actor) then v_actor end);
  perform app.require(v_owner is null or (app.partner_register_member(v_owner) and (v_owner = v_actor or app.partner_head(v_actor))),
                      'PARTNER_OWNER_INVALID');
  insert into public.partners (name, name_key, kind, city, city_key, why, owner_member_id, created_by_member_id)
  values (v_name, app.partner_key(v_name), p_kind, v_city, app.partner_key(v_city),
          app.partner_optional_text(p_why, 4, 500, 'PARTNER_WHY_INVALID'), v_owner, v_actor)
  returning partner_id into v_id;
  perform app.partner_event(v_id, 'added', v_actor, null, null, 1);
  if v_owner is not null and v_owner <> v_actor then
    perform app.notify(v_owner, 'partners', 'partner.owner', 'You own a partner',
                       'A partner was added with you as its owner: ' || left(v_name, 100) || '.', 'partners', v_id);
  end if;
  return jsonb_build_object('ok', true, 'partnerId', v_id);
end $$;

create or replace function api.update_partner(p_partner_id text, p_name text, p_kind text, p_city text, p_why text,
                                              p_age_groups text, p_children_count int, p_volunteers_needed int, p_preferred_days text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_name text; v_city text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  v_name := app.clean_text(p_name, 2, 160, 'PARTNER_NAME_INVALID');
  v_city := app.clean_text(p_city, 2, 80, 'PARTNER_CITY_INVALID');
  perform app.require(p_kind in ('school', 'ngo', 'college', 'company', 'community', 'media', 'government', 'other'), 'PARTNER_KIND_INVALID');
  perform app.require(p_children_count is null or p_children_count between 0 and 100000, 'PARTNER_NUMBER_INVALID');
  perform app.require(p_volunteers_needed is null or p_volunteers_needed between 0 and 10000, 'PARTNER_NUMBER_INVALID');
  -- Once capacity is confirmed, needing more volunteers than were confirmed for undoes it.
  update public.partners
     set name = v_name, name_key = app.partner_key(v_name), kind = p_kind, city = v_city, city_key = app.partner_key(v_city),
         why = app.partner_optional_text(p_why, 4, 500, 'PARTNER_WHY_INVALID'),
         age_groups = app.partner_optional_text(p_age_groups, 1, 120, 'PARTNER_TEXT_INVALID'),
         children_count = p_children_count, volunteers_needed = p_volunteers_needed,
         preferred_days = app.partner_optional_text(p_preferred_days, 1, 120, 'PARTNER_TEXT_INVALID'),
         capacity_request_id = case when capacity_volunteers < ceil(1.5 * coalesce(p_volunteers_needed, 0)) then null else capacity_request_id end,
         capacity_volunteers = case when capacity_volunteers < ceil(1.5 * coalesce(p_volunteers_needed, 0)) then null else capacity_volunteers end,
         capacity_confirmed_by = case when capacity_volunteers < ceil(1.5 * coalesce(p_volunteers_needed, 0)) then null else capacity_confirmed_by end,
         capacity_confirmed_at = case when capacity_volunteers < ceil(1.5 * coalesce(p_volunteers_needed, 0)) then null else capacity_confirmed_at end,
         updated_at = now()
   where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'edited', v_actor, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.set_partner_next_step(p_partner_id text, p_next_step text, p_due date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(v.closed_at is null, 'PARTNER_CLOSED');
  perform app.require(p_due is not null and p_due >= app.ist_today() and p_due <= app.ist_today() + 180, 'PARTNER_NEXT_STEP_DATE_INVALID');
  update public.partners set next_step = app.clean_text(p_next_step, 4, 200, 'PARTNER_NEXT_STEP_REQUIRED'), next_step_due = p_due,
                             updated_at = now()
   where partner_id = p_partner_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.hand_over_partner(p_partner_id text, p_new_owner_member_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(app.partner_register_member(p_new_owner_member_id)
                      and p_new_owner_member_id is distinct from v.owner_member_id, 'PARTNER_OWNER_INVALID');
  v_note := app.clean_text(p_note, 4, 300, 'PARTNER_HANDOVER_NOTE_REQUIRED');
  update public.partners set owner_member_id = p_new_owner_member_id, updated_at = now() where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'handover', v_actor, v_note);
  perform app.notify(p_new_owner_member_id, 'partners', 'partner.owner', 'You own a partner',
                     left(v.name, 100) || ' was handed over to you: ' || left(v_note, 150), 'partners', p_partner_id);
  if v.owner_member_id is not null and v.owner_member_id <> v_actor then
    perform app.notify(v.owner_member_id, 'partners', 'partner.handover', 'Partner handed over',
                       left(v.name, 100) || ' now has a new owner.', 'partners', p_partner_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: stages, closing and reopening
-- -----------------------------------------------------------------------------
-- One step forward when the rules allow it, or one step back with a note.
create or replace function api.move_partner_stage(p_partner_id text, p_to_stage int, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_block text; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(v.closed_at is null, 'PARTNER_CLOSED');
  perform app.require(p_to_stage in (v.stage + 1, v.stage - 1) and p_to_stage between 1 and 9, 'PARTNER_STAGE_INVALID');
  if p_to_stage > v.stage then
    v_block := app.partner_stage_block(v, p_to_stage);
    perform app.require(v_block is null, coalesce(v_block, 'PARTNER_STAGE_INVALID'));
    v_note := app.partner_optional_text(p_note, 1, 300, 'PARTNER_NOTE_INVALID');
  else
    v_note := app.clean_text(p_note, 4, 300, 'PARTNER_BACK_NOTE_REQUIRED');
  end if;
  update public.partners
     set stage = p_to_stage, updated_at = now(),
         -- Becoming active starts the monthly check-in clock.
         last_checkin_on = case when p_to_stage = 8 and v.stage = 7 then app.ist_today() else last_checkin_on end
   where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'stage', v_actor, v_note, v.stage, p_to_stage);
  return jsonb_build_object('ok', true, 'stage', p_to_stage);
end $$;

create or replace function api.close_partner(p_partner_id text, p_reason text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(v.closed_at is null, 'PARTNER_CLOSED');
  perform app.require(p_reason in ('not_interested', 'no_capacity', 'went_quiet', 'ended_by_us', 'ended_by_them'), 'PARTNER_CLOSE_REASON_INVALID');
  v_note := app.partner_optional_text(p_note, 1, 300, 'PARTNER_NOTE_INVALID');
  update public.partners set closed_at = now(), closed_reason = p_reason, closed_note = v_note,
                             next_step = null, next_step_due = null, updated_at = now()
   where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'closed', v_actor, p_reason || coalesce(': ' || v_note, ''), v.stage, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.reopen_partner(p_partner_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(v.closed_at is not null, 'PARTNER_NOT_CLOSED');
  v_note := app.clean_text(p_note, 4, 300, 'PARTNER_REOPEN_NOTE_REQUIRED');
  update public.partners set closed_at = null, closed_reason = null, closed_note = null, updated_at = now()
   where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'reopened', v_actor, v_note, null, v.stage);
  return jsonb_build_object('ok', true, 'stage', v.stage);
end $$;

-- -----------------------------------------------------------------------------
-- api: the interaction log
-- -----------------------------------------------------------------------------
create or replace function api.log_partner_interaction(p_partner_id text, p_kind text, p_happened_on date, p_summary text,
                                                       p_next_step text default null, p_next_step_due date default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v public.partners; v_next text; v_late boolean; v_checkin boolean; v_id text;
  v_holidays date[] := '{}';
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(v.closed_at is null, 'PARTNER_CLOSED');
  perform app.require(p_kind in ('call', 'meeting', 'email', 'visit', 'message'), 'PARTNER_INTERACTION_KIND_INVALID');
  perform app.require(p_happened_on is not null and p_happened_on <= app.ist_today() and p_happened_on >= app.ist_today() - 90,
                      'PARTNER_INTERACTION_DATE_INVALID');
  v_next := app.partner_optional_text(p_next_step, 4, 200, 'PARTNER_NEXT_STEP_INVALID');
  perform app.require((v_next is null) = (p_next_step_due is null), 'PARTNER_NEXT_STEP_DATE_INVALID');
  perform app.require(p_next_step_due is null or (p_next_step_due >= p_happened_on and p_next_step_due <= app.ist_today() + 180),
                      'PARTNER_NEXT_STEP_DATE_INVALID');
  -- After a meeting the follow-up is due within 3 working days (PR rule).
  if p_kind = 'meeting' then
    perform app.require(v_next is not null, 'PARTNER_MEETING_FOLLOW_UP_REQUIRED');
    perform app.require(p_next_step_due <= (app.add_working_days((p_happened_on::timestamp at time zone 'Asia/Kolkata'), 3, v_holidays)
                                            at time zone 'Asia/Kolkata')::date, 'PARTNER_MEETING_FOLLOW_UP_LATE');
  end if;
  -- An open partner below Active always has a next step.
  perform app.require(v_next is not null or v.stage >= 8 or v.next_step is not null, 'PARTNER_NEXT_STEP_REQUIRED');
  v_late := p_happened_on < app.ist_today() - 1;
  v_checkin := v.stage >= 8;
  insert into public.partner_interactions (partner_id, kind, happened_on, member_id, summary, next_step, next_step_due, is_checkin, logged_late)
  values (p_partner_id, p_kind, p_happened_on, v_actor, app.clean_text(p_summary, 4, 500, 'PARTNER_SUMMARY_REQUIRED'),
          v_next, p_next_step_due, v_checkin, v_late)
  returning interaction_id into v_id;
  update public.partners
     set last_contact_on = greatest(coalesce(last_contact_on, p_happened_on), p_happened_on),
         last_checkin_on = case when v_checkin then greatest(coalesce(last_checkin_on, p_happened_on), p_happened_on) else last_checkin_on end,
         next_step = coalesce(v_next, next_step), next_step_due = case when v_next is not null then p_next_step_due else next_step_due end,
         updated_at = now()
   where partner_id = p_partner_id;
  return jsonb_build_object('ok', true, 'interactionId', v_id, 'loggedLate', v_late);
end $$;

-- -----------------------------------------------------------------------------
-- api: contacts at the partner
-- -----------------------------------------------------------------------------
create or replace function api.save_partner_contact(p_partner_id text, p_contact_id text, p_name text, p_role text,
                                                    p_phone text, p_email text, p_is_site_coordinator boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_phone text; v_email text; v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  v_phone := nullif(btrim(coalesce(p_phone, '')), '');
  v_email := lower(nullif(btrim(coalesce(p_email, '')), ''));
  perform app.require(v_phone is null or v_phone ~ '^[0-9+() -]{6,20}$', 'PARTNER_PHONE_INVALID');
  perform app.require(v_email is null or (length(v_email) <= 200 and v_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'), 'PARTNER_EMAIL_INVALID');
  if p_contact_id is null then
    insert into public.partner_contacts (partner_id, name, role, phone, email, is_site_coordinator, added_by_member_id)
    values (p_partner_id, app.clean_text(p_name, 2, 120, 'PARTNER_CONTACT_NAME_INVALID'),
            app.partner_optional_text(p_role, 1, 120, 'PARTNER_TEXT_INVALID'), v_phone, v_email, coalesce(p_is_site_coordinator, false), v_actor)
    returning contact_id into v_id;
  else
    update public.partner_contacts
       set name = app.clean_text(p_name, 2, 120, 'PARTNER_CONTACT_NAME_INVALID'),
           role = app.partner_optional_text(p_role, 1, 120, 'PARTNER_TEXT_INVALID'), phone = v_phone, email = v_email,
           is_site_coordinator = coalesce(p_is_site_coordinator, false)
     where contact_id = p_contact_id and partner_id = p_partner_id
    returning contact_id into v_id;
    perform app.require(v_id is not null, 'PARTNER_CONTACT_NOT_FOUND');
  end if;
  -- The audit keeps that a contact changed, never the details.
  perform app.audit('partners', 'partner.contact_saved', null, p_partner_id, null, null, jsonb_build_object('contactId', v_id));
  return jsonb_build_object('ok', true, 'contactId', v_id);
end $$;

create or replace function api.remove_partner_contact(p_contact_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_partner text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select partner_id into v_partner from public.partner_contacts where contact_id = p_contact_id;
  perform app.require(v_partner is not null and app.partner_can_edit(v_actor, v_partner), 'PARTNER_CONTACT_NOT_FOUND');
  delete from public.partner_contacts where contact_id = p_contact_id;
  perform app.audit('partners', 'partner.contact_removed', null, v_partner, null, null, jsonb_build_object('contactId', p_contact_id));
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: links from requests, drives and issues
-- -----------------------------------------------------------------------------
-- p_partner_id null removes the link. Who may: someone who can edit the partner (or, to remove,
-- could have linked it), and who is on the request (requester, owner or a head of either
-- department), runs the drive (a head of its department) or raised or handles the issue.
create or replace function api.link_partner(p_kind text, p_ref_id text, p_partner_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_ok boolean; v_old text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_kind in ('request', 'drive', 'issue'), 'PARTNER_LINK_KIND_INVALID');
  if p_kind = 'request' then
    select r.partner_id, (r.requested_by_member_id = v_actor or r.owner_member_id = v_actor
                          or app.is_department_head(r.from_department_id) or app.is_department_head(r.to_department_id))
      into v_old, v_ok from public.department_requests r where r.request_id = p_ref_id for update;
  elsif p_kind = 'drive' then
    select d.partner_id, app.is_department_head(d.department_id) into v_old, v_ok
      from public.drives d where d.drive_id = p_ref_id for update;
  else
    select i.partner_id, (i.raised_by_member_id = v_actor or app.can_see_issue(i.issue_id)) into v_old, v_ok
      from public.issues i where i.issue_id = p_ref_id for update;
  end if;
  perform app.require(coalesce(v_ok, false) or app.partner_head(v_actor), 'PARTNER_LINK_NOT_AUTHORISED');
  perform app.require(p_partner_id is null or app.partner_can_edit(v_actor, p_partner_id)
                      or (p_kind = 'request' and app.partner_register_member(v_actor)
                          and exists (select 1 from public.partners where partner_id = p_partner_id)), 'PARTNER_NOT_FOUND');
  perform app.require(v_old is null or app.partner_can_edit(v_actor, v_old) or coalesce(v_ok, false), 'PARTNER_LINK_NOT_AUTHORISED');
  if p_kind = 'request' then
    update public.department_requests set partner_id = p_partner_id, updated_at = now() where request_id = p_ref_id;
  elsif p_kind = 'drive' then
    update public.drives set partner_id = p_partner_id where drive_id = p_ref_id;
  else
    update public.issues set partner_id = p_partner_id where issue_id = p_ref_id;
  end if;
  perform app.partner_event(coalesce(p_partner_id, v_old), 'linked', v_actor,
                            p_kind || ' ' || p_ref_id || case when p_partner_id is null then ' unlinked' else ' linked' end)
    where coalesce(p_partner_id, v_old) is not null;
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: capacity (decision 3), agreement, MoU (decision 4) and launch
-- -----------------------------------------------------------------------------
-- A Volunteer Management head confirms, against a volunteers request linked to the partner and
-- accepted by their department, that they can staff at least 1.5x the volunteers needed.
create or replace function api.confirm_partner_capacity(p_partner_id text, p_request_id text, p_volunteers int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; r public.department_requests;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.partners where partner_id = p_partner_id for update;
  perform app.require(found, 'PARTNER_NOT_FOUND');
  select * into r from public.department_requests where request_id = p_request_id;
  perform app.require(found and r.partner_id = p_partner_id and r.kind = 'volunteers'
                      and r.to_department_id = any (app.partner_capacity_departments()), 'PARTNER_CAPACITY_REQUEST_INVALID');
  perform app.require(app.member_in_group(v_actor, 'department_head', r.to_department_id) or r.owner_member_id = v_actor,
                      'PARTNER_CAPACITY_NOT_AUTHORISED');
  perform app.require(r.status in ('accepted', 'delivered'), 'PARTNER_CAPACITY_REQUEST_NOT_ACCEPTED');
  perform app.require(v.closed_at is null and v.stage >= 5, 'PARTNER_STAGE_INVALID');
  perform app.require(coalesce(v.volunteers_needed, 0) > 0, 'PARTNER_VOLUNTEERS_NEEDED_MISSING');
  perform app.require(p_volunteers is not null and p_volunteers >= ceil(1.5 * v.volunteers_needed) and p_volunteers <= 10000,
                      'PARTNER_CAPACITY_TOO_LOW');
  update public.partners set capacity_request_id = p_request_id, capacity_volunteers = p_volunteers,
                             capacity_confirmed_by = v_actor, capacity_confirmed_at = now(), updated_at = now()
   where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'capacity', v_actor, p_volunteers || ' volunteers for ' || v.volunteers_needed || ' needed');
  if v.owner_member_id is not null and v.owner_member_id <> v_actor then
    perform app.notify(v.owner_member_id, 'partners', 'partner.capacity', 'Capacity confirmed',
                       'Volunteer Management confirmed volunteers for ' || left(v.name, 100) || '.', 'partners', p_partner_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.record_partner_agreement(p_partner_id text, p_link text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_link text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(v.closed_at is null and v.stage = 6, 'PARTNER_STAGE_INVALID');
  perform app.require(v.mou_decision_id is null, 'PARTNER_MOU_IN_PROGRESS');
  v_link := app.https_url_or_null(p_link, 'PARTNER_LINK_INVALID');
  perform app.require(v_link is not null, 'PARTNER_LINK_INVALID');
  update public.partners set agreement_kind = 'written', agreement_link = v_link, updated_at = now() where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'agreement', v_actor, 'written confirmation');
  return jsonb_build_object('ok', true);
end $$;

-- Opens a Council decision (category partnership) through the Council's own rules. The owner
-- raises it; the Council votes and resolves it on the Council page as usual.
create or replace function api.send_partner_mou(p_partner_id text, p_draft_link text, p_summary text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_link text; v_policy public.governance_policies; v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(v.closed_at is null and v.stage = 6, 'PARTNER_STAGE_INVALID');
  perform app.require(v.mou_decision_id is null
                      or exists (select 1 from public.council_decisions where decision_id = v.mou_decision_id
                                    and status in ('not_approved', 'withdrawn')), 'PARTNER_MOU_IN_PROGRESS');
  v_link := app.https_url_or_null(p_draft_link, 'PARTNER_LINK_INVALID');
  perform app.require(v_link is not null, 'PARTNER_LINK_INVALID');
  v_policy := app.current_policy();
  perform app.require(v_policy.version is not null, 'EXEC_POLICY_NOT_CONFIGURED');
  insert into public.council_decisions (title, summary, category, is_major, policy_version, quorum_percent, approval_percent,
         founder_signoff_required, earliest_resolution_at, requested_by_member_id)
  values (left('MoU: ' || v.name, 180),
          app.clean_text(p_summary, 20, 2500, 'PARTNER_MOU_SUMMARY_INVALID') || E'\n\nDraft: ' || v_link || E'\nPartner: ' || p_partner_id,
          'partnership', false, v_policy.version, v_policy.decision_quorum_percent, v_policy.decision_approval_percent, false,
          now() + make_interval(days => v_policy.minimum_voting_days), v_actor)
  returning decision_id into v_id;
  update public.partners set agreement_kind = 'mou', agreement_link = v_link, mou_decision_id = v_id,
                             mou_signed_link = null, mou_ends_on = null, updated_at = now()
   where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'mou_sent', v_actor, v_id);
  perform app.audit('executive_council', 'executive.resolution_created', null, v_id, null, 'MoU: ' || v.name);
  perform app.notify(c, 'executive', 'executive.resolution_opened', 'An MoU needs the Council',
                     'An MoU with a partner is open for Council review and voting.', 'executive', v_id, 'high')
    from app.council_member_ids() c where c <> v_actor;
  return jsonb_build_object('ok', true, 'decisionId', v_id);
end $$;

create or replace function api.record_partner_mou_signed(p_partner_id text, p_signed_link text, p_ends_on date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_link text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(v.closed_at is null and v.stage between 6 and 9, 'PARTNER_STAGE_INVALID');
  perform app.require(exists (select 1 from public.council_decisions where decision_id = v.mou_decision_id and status = 'approved'),
                      'PARTNER_MOU_NOT_APPROVED');
  v_link := app.https_url_or_null(p_signed_link, 'PARTNER_LINK_INVALID');
  perform app.require(v_link is not null, 'PARTNER_LINK_INVALID');
  perform app.require(p_ends_on is null or p_ends_on > app.ist_today(), 'PARTNER_MOU_END_INVALID');
  update public.partners set mou_signed_link = v_link, mou_ends_on = p_ends_on, updated_at = now() where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'mou_signed', v_actor, coalesce('runs until ' || p_ends_on::text, 'no end date'));
  return jsonb_build_object('ok', true);
end $$;

-- Launch checklist items: volunteers, curriculum, expansions (a new city), social (announcement,
-- only with the partner's consent). Each is 'done' or 'not_needed'; null clears it.
create or replace function api.set_partner_launch(p_partner_id text, p_item text, p_value text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.partner_lock(v_actor, p_partner_id);
  perform app.require(v.closed_at is null and v.stage = 7, 'PARTNER_STAGE_INVALID');
  perform app.require(p_item in ('volunteers', 'curriculum', 'expansions', 'social'), 'PARTNER_LAUNCH_ITEM_INVALID');
  perform app.require(p_value is null or p_value in ('done', 'not_needed'), 'PARTNER_LAUNCH_ITEM_INVALID');
  perform app.require(p_value is distinct from 'not_needed' or p_item in ('expansions', 'social'), 'PARTNER_LAUNCH_ITEM_REQUIRED');
  update public.partners
     set launch = case when p_value is null then launch - p_item else launch || jsonb_build_object(p_item, p_value) end, updated_at = now()
   where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'launch', v_actor, p_item || ': ' || coalesce(p_value, 'cleared'));
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: reading. Names come only through here (members' names are not readable through RLS).
-- -----------------------------------------------------------------------------
create or replace function api.partner_board()
returns table (partner_id text, name text, kind text, city text, stage int, closed boolean, closed_reason text,
               owner_member_id text, owner_name text, next_step text, next_step_due date, last_contact_on date,
               last_checkin_on date, volunteers_needed int, capacity_volunteers int, agreement_kind text, mou_status text,
               mou_ends_on date, overdue boolean, checkin_due boolean, mou_ending boolean, is_mine boolean, can_edit boolean,
               updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_today date := app.ist_today();
begin
  perform app.require(app.partner_register_member(v_actor) or app.partner_head(v_actor) or app.has_role_group('partner_reader')
                      or app.partner_capacity_head(v_actor), 'PARTNER_NOT_AUTHORISED');
  return query
    select p.partner_id, p.name, p.kind, p.city, p.stage, p.closed_at is not null, p.closed_reason, p.owner_member_id, o.display_name,
           p.next_step, p.next_step_due, p.last_contact_on, p.last_checkin_on, p.volunteers_needed, p.capacity_volunteers,
           p.agreement_kind, cd.status, p.mou_ends_on,
           p.closed_at is null and p.next_step_due < v_today,
           p.closed_at is null and p.stage >= 8 and coalesce(p.last_checkin_on, p.updated_at::date) < v_today - 31,
           p.closed_at is null and p.mou_ends_on is not null and p.mou_ends_on <= v_today + 30,
           p.owner_member_id = v_actor, app.partner_can_edit(v_actor, p.partner_id), p.updated_at
      from public.partners p
      left join public.members o on o.member_id = p.owner_member_id
      left join public.council_decisions cd on cd.decision_id = p.mou_decision_id
     where app.partner_can_read(p.partner_id)
     order by p.closed_at is not null, p.stage, p.name;
end $$;

create or replace function api.partner_detail(p_partner_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v jsonb;
begin
  perform app.require(app.partner_can_read(p_partner_id), 'PARTNER_NOT_FOUND');
  select jsonb_build_object(
    'partner', to_jsonb(p) - 'name_key' - 'city_key'
               || jsonb_build_object('owner_name', o.display_name, 'mou_status', cd.status,
                                     'capacity_confirmed_name', cc.display_name,
                                     'can_edit', app.partner_can_edit(v_actor, p.partner_id),
                                     'can_see_contacts', app.partner_can_read_contacts(p.partner_id),
                                     'next_block', case when p.stage < 9 then app.partner_stage_block(p, p.stage + 1) end),
    'contacts', case when app.partner_can_read_contacts(p.partner_id) then
                  coalesce((select jsonb_agg(to_jsonb(c) - 'added_by_member_id' order by c.is_site_coordinator desc, c.name)
                              from public.partner_contacts c where c.partner_id = p.partner_id), '[]') end,
    'interactions', coalesce((select jsonb_agg(jsonb_build_object('interaction_id', i.interaction_id, 'kind', i.kind,
                                'happened_on', i.happened_on, 'by', m.display_name, 'summary', i.summary, 'next_step', i.next_step,
                                'next_step_due', i.next_step_due, 'is_checkin', i.is_checkin, 'logged_late', i.logged_late)
                                order by i.happened_on desc, i.created_at desc)
                                from public.partner_interactions i join public.members m on m.member_id = i.member_id
                               where i.partner_id = p.partner_id), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'from_stage', e.from_stage, 'to_stage', e.to_stage,
                          'by', m.display_name, 'note', e.note, 'at', e.created_at) order by e.created_at desc)
                          from public.partner_events e join public.members m on m.member_id = e.actor_member_id
                         where e.partner_id = p.partner_id), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('request_id', r.request_id, 'kind', r.kind, 'title', r.title,
                            'status', r.status, 'to_department_id', r.to_department_id, 'needed_by', r.needed_by,
                            'owner_member_id', r.owner_member_id) order by r.sent_at desc)
                            from public.department_requests r where r.partner_id = p.partner_id), '[]'),
    'drives', coalesce((select jsonb_agg(jsonb_build_object('drive_id', d.drive_id, 'title', d.title, 'starts_at', d.starts_at,
                          'status', d.status) order by d.starts_at desc)
                          from public.drives d where d.partner_id = p.partner_id), '[]'),
    'issues', coalesce((select jsonb_agg(jsonb_build_object('issue_id', i.issue_id, 'title', i.title, 'status', i.status,
                          'level', i.level) order by i.raised_at desc)
                          from public.issues i where i.partner_id = p.partner_id and app.can_see_issue(i.issue_id)), '[]'))
    into v
    from public.partners p
    left join public.members o on o.member_id = p.owner_member_id
    left join public.members cc on cc.member_id = p.capacity_confirmed_by
    left join public.council_decisions cd on cd.decision_id = p.mou_decision_id
   where p.partner_id = p_partner_id;
  return v;
end $$;

-- Members who may own a partner (for the add and hand-over forms). Register members and heads only.
create or replace function api.partner_owners()
returns table (member_id text, display_name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.partner_register_member(v_actor) or app.partner_head(v_actor), 'PARTNER_NOT_AUTHORISED');
  return query select m.member_id, m.display_name from public.members m
                where m.status = 'active' and app.partner_register_member(m.member_id) order by m.display_name;
end $$;

-- Requests and drives the member could link to a partner (theirs, or their departments').
create or replace function api.partner_linkable()
returns table (kind text, ref_id text, title text, partner_id text, detail text)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return query
    select 'request'::text, r.request_id, r.title, r.partner_id, r.kind || ' · ' || r.status
      from public.department_requests r
     where r.status not in ('withdrawn') and r.sent_at > now() - interval '180 days'
       and (r.requested_by_member_id = v_actor or r.owner_member_id = v_actor
            or app.is_department_head(r.from_department_id) or app.is_department_head(r.to_department_id) or app.partner_head(v_actor))
    union all
    select 'drive'::text, d.drive_id, d.title, d.partner_id, to_char(d.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY')
      from public.drives d
     where d.status <> 'cancelled' and d.starts_at > now() - interval '90 days'
       and (app.is_department_head(d.department_id) or app.partner_head(v_actor))
    order by 1, 3
    limit 200;
end $$;

-- -----------------------------------------------------------------------------
-- KPI numbers for PR (feature F). The existing function keeps every number it had; partner
-- numbers are answered first. p_department: partners owned by members of that department.
-- -----------------------------------------------------------------------------
alter function app.kpi_metric(text, text, date) rename to kpi_metric_core;
revoke all on function app.kpi_metric_core(text, text, date) from public, anon, authenticated;

create or replace function app.kpi_metric_codes()
returns text[] language sql immutable set search_path = '' as $$
  select array['tasks_assigned', 'tasks_approved', 'tasks_overdue', 'tasks_with_deadline_pct', 'reviews_48h_pct',
               'hours_approved', 'hours_reviewed_on_time_pct', 'issues_raised', 'issues_first_response_24h_pct',
               'issues_settled_48h_pct', 'unauthorised_escalations', 'issues_open', 'requests_answered_1wd_pct',
               'drives_held', 'members_active', 'joiners',
               'partner_contacts_same_day_pct', 'partners_checked_in_pct', 'partners_new', 'partners_active']
$$;

create or replace function app.kpi_metric(p_code text, p_department text, p_period date)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := (p_period::timestamp at time zone 'Asia/Kolkata');
  v_to   timestamptz := ((p_period + interval '1 month')::timestamp at time zone 'Asia/Kolkata');
  v_end  date := (p_period + interval '1 month')::date;
  v numeric;
begin
  case p_code
  when 'partner_contacts_same_day_pct' then
    select round(100.0 * count(*) filter (where not i.logged_late) / nullif(count(*), 0), 1) into v
      from public.partner_interactions i
     where i.created_at >= v_from and i.created_at < v_to
       and (p_department is null or app.is_department_member(i.member_id, p_department));
  when 'partners_checked_in_pct' then
    -- Partners active during the month with a logged check-in that month.
    select round(100.0 * count(*) filter (where exists (select 1 from public.partner_interactions i
                                                         where i.partner_id = p.partner_id and i.is_checkin
                                                           and i.happened_on >= p_period and i.happened_on < v_end))
                 / nullif(count(*), 0), 1) into v
      from public.partners p
     where p.stage >= 8 and (p.closed_at is null or p.closed_at >= v_to) and p.created_at < v_from
       and (p_department is null or app.is_department_member(p.owner_member_id, p_department));
  when 'partners_new' then
    select count(*) into v from public.partners p
     where p.created_at >= v_from and p.created_at < v_to
       and (p_department is null or app.is_department_member(p.owner_member_id, p_department));
  when 'partners_active' then
    select count(*) into v from public.partners p
     where p.stage >= 8 and p.closed_at is null
       and (p_department is null or app.is_department_member(p.owner_member_id, p_department));
  else
    v := app.kpi_metric_core(p_code, p_department, p_period);
  end case;
  return v;
end $$;
revoke all on function app.kpi_metric(text, text, date) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function app.partner_event(text, text, text, text, int, int) from public, anon, authenticated;
revoke all on function app.partner_lock(text, text) from public, anon, authenticated;
revoke all on function app.partner_stage_block(public.partners, int) from public, anon, authenticated;
revoke all on function app.partner_register_member(text) from public, anon;
revoke all on function app.partner_head(text) from public, anon;
revoke all on function app.partner_capacity_head(text) from public, anon;
revoke all on function app.partner_can_edit(text, text) from public, anon;
revoke all on function app.partner_can_read(text) from public, anon;
revoke all on function app.partner_can_read_contacts(text) from public, anon;
grant execute on function app.partner_register_member(text), app.partner_head(text), app.partner_capacity_head(text),
  app.partner_can_edit(text, text), app.partner_can_read(text), app.partner_can_read_contacts(text) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'api.partner_duplicates(text, text)',
    'api.add_partner(text, text, text, text, text, boolean)',
    'api.update_partner(text, text, text, text, text, text, int, int, text)',
    'api.set_partner_next_step(text, text, date)',
    'api.hand_over_partner(text, text, text)',
    'api.move_partner_stage(text, int, text)',
    'api.close_partner(text, text, text)',
    'api.reopen_partner(text, text)',
    'api.log_partner_interaction(text, text, date, text, text, date)',
    'api.save_partner_contact(text, text, text, text, text, text, boolean)',
    'api.remove_partner_contact(text)',
    'api.link_partner(text, text, text)',
    'api.confirm_partner_capacity(text, text, int)',
    'api.record_partner_agreement(text, text)',
    'api.send_partner_mou(text, text, text)',
    'api.record_partner_mou_signed(text, text, date)',
    'api.set_partner_launch(text, text, text)',
    'api.partner_board()',
    'api.partner_detail(text)',
    'api.partner_owners()',
    'api.partner_linkable()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
