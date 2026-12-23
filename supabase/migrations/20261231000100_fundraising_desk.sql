-- =============================================================================
-- Fundraising, releases 1 and 2: the groundwork and the donor desk.
-- Spec: docs/departments/fundraising.md (F1 to F9 approved by the owner, 23 Dec 2026).
--
-- Donor tables are stricter than the rest of the portal: no member can read them directly, not even
-- through RLS. Every read and write is an api.* function that returns only what that person may see.
--
-- Who:
--   lead  the Executive Council, the Managing Trustee and the heads of the Fundraising department.
--   desk  Integrated Operations, Campaigns leadership and the HR Lead: see donors, log contact, and
--         open contact details (each opening is logged).
--   team  the heads of PR and Outreach, and people added by name in fundraising_people. They look
--         after donors, and open the contact details of their own donors only.
-- Belonging to a department gives nothing. These role groups are fundraising's own: they are not
-- is_org_lead() or has_role(), so a later change to those cannot open donor records.
--
-- Practice mode (gate A in the spec): until app.fundraising_go_live() is run by the owner, only
-- made-up contact details are accepted (example.org addresses, numbers starting 00000).
-- No gifts, receipts, PANs or payment details in this migration; they come in release 3.
-- =============================================================================

insert into public.role_groups (group_code, role_code) values
  ('fundraising_lead', 'executive_council'), ('fundraising_lead', 'managing_trustee'),
  ('fundraising_desk', 'integrated_operations'), ('fundraising_desk', 'integrated_operations_director'),
  ('fundraising_desk', 'campaigns_leadership'), ('fundraising_desk', 'hr_admin')
on conflict do nothing;

-- The department exists but is inactive until the owner opens it. A new project has no structure yet,
-- so this only runs where PR and Outreach exists; official_structure.sql adds it elsewhere.
insert into public.divisions (division_id, name, grouping_type, status, sort_order)
select 'fundraising', 'Fundraising', 'separate_division', 'active', 75
 where exists (select 1 from public.departments where department_id = 'pr_outreach')
on conflict (division_id) do nothing;
insert into public.departments (department_id, division_id, name, description, status, sort_order)
select 'fundraising', 'fundraising', 'Fundraising', 'An independent department. Not open yet.', 'inactive', 75
 where exists (select 1 from public.departments where department_id = 'pr_outreach')
on conflict (department_id) do nothing;

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages', 'press', 'kpis', 'meetings', 'fundraising'));

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.fundraising_config (
  only_row boolean primary key default true check (only_row),
  live     boolean not null default false,
  live_at  timestamptz
);
insert into public.fundraising_config default values;

create table public.fundraising_people (
  member_id     text not null references public.members(member_id) on delete cascade,
  department_id text not null check (department_id in ('fundraising', 'pr_outreach')),
  added_by_member_id text references public.members(member_id) on delete set null,
  added_at      timestamptz not null default now(),
  primary key (member_id, department_id)
);

create table public.donors (
  donor_id        text primary key default app.new_id('DNR-', 10),
  kind            text not null check (kind in ('person', 'household', 'organisation')),
  name            text not null check (length(name) between 2 and 160),
  name_key        text not null,
  city            text check (length(city) between 2 and 80),
  source          text not null default 'other'
                  check (source in ('event', 'referral', 'website', 'social', 'partner', 'approached', 'enquiry', 'other')),
  -- Hides the name and the log from everyone but the owner and the leads.
  name_private    boolean not null default false,
  partner_id      text references public.partners(partner_id) on delete set null,
  owner_member_id text references public.members(member_id) on delete set null,
  next_step       text check (length(next_step) between 4 and 200),
  next_step_due   date,
  last_contact_on date,
  merged_into     text references public.donors(donor_id),
  erased_at       timestamptz,
  is_practice     boolean not null,
  created_by_member_id text references public.members(member_id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((next_step is null) = (next_step_due is null)),
  check (merged_into is distinct from donor_id),
  check (partner_id is null or kind = 'organisation')
);
create index donors_name_key on public.donors (name_key);
create index donors_merged on public.donors (merged_into) where merged_into is not null;

-- Contact details, apart from the record, so no list can ever carry them by accident.
create table public.donor_private (
  donor_id   text primary key references public.donors(donor_id) on delete cascade,
  email      text check (length(email) <= 200),
  phone      text check (length(phone) <= 20),
  address    text check (length(address) <= 300),
  updated_at timestamptz not null default now()
);
create index donor_private_email on public.donor_private (email);

-- Whether they agreed to updates. Never edited: the newest row is the answer.
create table public.donor_consents (
  consent_id bigint generated always as identity primary key,
  donor_id   text not null references public.donors(donor_id) on delete cascade,
  agreed     boolean not null,
  how        text not null check (how in ('in_person', 'phone', 'email', 'message', 'form')),
  recorded_by_member_id text references public.members(member_id) on delete set null,
  recorded_at timestamptz not null default now()
);
create index donor_consents_donor on public.donor_consents (donor_id, consent_id desc);

create table public.donor_interactions (
  interaction_id text primary key default app.new_id('DNI-', 12),
  donor_id    text not null references public.donors(donor_id) on delete cascade,
  kind        text not null check (kind in ('call', 'meeting', 'email', 'message', 'visit', 'event', 'thank_you', 'note')),
  happened_on date not null,
  summary     text not null check (length(summary) between 4 and 500),
  member_id   text references public.members(member_id) on delete set null,
  created_at  timestamptz not null default now()
);
create index donor_interactions_donor on public.donor_interactions (donor_id, happened_on desc);

create table public.donor_events (
  event_id  bigint generated always as identity primary key,
  donor_id  text not null references public.donors(donor_id) on delete cascade,
  kind      text not null check (kind in ('added', 'edited', 'contact_saved', 'handover', 'merged', 'unmerged', 'erased')),
  note      text check (length(note) <= 300),
  actor_member_id text references public.members(member_id) on delete set null,
  at        timestamptz not null default now()
);
create index donor_events_donor on public.donor_events (donor_id, event_id desc);

create table public.donor_enquiries (
  enquiry_id  text primary key default app.new_id('ENQ-', 8),
  topic       text not null check (topic in ('question', 'company', 'books', 'receipt', 'details', 'other')),
  name        text not null check (length(name) between 2 and 160),
  message     text not null check (length(message) between 4 and 2000),
  email       text check (length(email) <= 200),
  phone       text check (length(phone) <= 20),
  owner_member_id text references public.members(member_id) on delete set null,
  due_on      date not null,
  status      text not null default 'open' check (status in ('open', 'answered', 'closed')),
  outcome     text check (length(outcome) between 4 and 500),
  donor_id    text references public.donors(donor_id) on delete set null,
  is_practice boolean not null,
  created_by_member_id text references public.members(member_id) on delete set null,
  created_at  timestamptz not null default now(),
  settled_at  timestamptz,
  check ((status = 'open') = (settled_at is null))
);
create index donor_enquiries_open on public.donor_enquiries (status, due_on);

-- Who opened whose contact details. Never edited or deleted, and it outlives the donor's record.
create table public.donor_access_log (
  log_id    bigint generated always as identity primary key,
  member_id text not null,
  subject   text not null,
  at        timestamptz not null default now()
);
create index donor_access_log_subject on public.donor_access_log (subject, log_id desc);
create trigger donor_access_log_no_update before update or delete on public.donor_access_log
  for each row execute function app.trg_audit_append_only();

-- Closed to everyone: RLS on, no policy, no grant.
do $$
declare t text;
begin
  foreach t in array array['fundraising_config', 'fundraising_people', 'donors', 'donor_private', 'donor_consents',
                           'donor_interactions', 'donor_events', 'donor_enquiries', 'donor_access_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
create or replace function app.fundraising_lead(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (app.member_in_group(p_member, 'fundraising_lead') or app.member_in_group(p_member, 'department_head', 'fundraising'))
$$;

create or replace function app.fundraising_desk(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and app.member_in_group(p_member, 'fundraising_desk')
$$;

-- A person added by name keeps access only while they belong to the department they were added for.
create or replace function app.fundraising_team(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (app.member_in_group(p_member, 'department_head', 'pr_outreach')
          or exists (select 1 from public.fundraising_people p
                       join public.member_departments md on md.member_id = p.member_id and md.department_id = p.department_id
                      where p.member_id = p_member))
$$;

create or replace function app.fundraising_level(p_member text)
returns text language sql stable security definer set search_path = '' as $$
  select case when app.fundraising_lead(p_member) then 'lead'
              when app.fundraising_desk(p_member) then 'desk'
              when app.fundraising_team(p_member) then 'team' end
$$;

-- Looks after donors: may add them and own them.
create or replace function app.fundraising_works(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.fundraising_lead(p_member) or app.fundraising_team(p_member)
$$;

-- Which people this member may add or remove by name.
create or replace function app.fundraising_manages(p_member text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_department in ('fundraising', 'pr_outreach')
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (app.member_in_group(p_member, 'fundraising_lead') or app.member_in_group(p_member, 'department_head', p_department))
$$;

create or replace function app.fundraising_require()
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.fundraising_level(v_actor) is not null, 'FUNDRAISING_NOT_AUTHORISED');
  return v_actor;
end $$;

-- A private donor opens only for the owner and the leads.
create or replace function app.donor_can_open(p_actor text, d public.donors)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.fundraising_level(p_actor) is not null
     and (not d.name_private or coalesce(d.owner_member_id = p_actor, false) or app.fundraising_lead(p_actor))
$$;

create or replace function app.donor_can_edit(p_actor text, d public.donors)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.fundraising_lead(p_actor) or (coalesce(d.owner_member_id = p_actor, false) and app.fundraising_works(p_actor))
$$;

create or replace function app.donor_can_reveal(p_actor text, d public.donors)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.donor_can_open(p_actor, d)
     and (app.fundraising_lead(p_actor) or app.fundraising_desk(p_actor) or app.donor_can_edit(p_actor, d))
$$;

-- -----------------------------------------------------------------------------
-- Small helpers
-- -----------------------------------------------------------------------------
create or replace function app.donor_text(p_value text, p_min int, p_max int, p_code text)
returns text language sql immutable set search_path = '' as $$
  select case when nullif(btrim(coalesce(p_value, '')), '') is null then null else app.clean_text(p_value, p_min, p_max, p_code) end
$$;

-- Letters and digits of any script; a name in Hindi keeps its key.
create or replace function app.donor_key(p_text text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(p_text, '')), '[[:space:][:punct:]]', '', 'g')
$$;

-- Checks an email and phone, and in practice mode refuses anything that could be a real person's.
create or replace function app.donor_contact_clean(p_email text, p_phone text, out email text, out phone text)
language plpgsql stable security definer set search_path = '' as $$
begin
  email := lower(nullif(btrim(coalesce(p_email, '')), ''));
  phone := nullif(btrim(coalesce(p_phone, '')), '');
  perform app.require(email is null or (length(email) <= 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'), 'DONOR_EMAIL_INVALID');
  perform app.require(phone is null or phone ~ '^[0-9+() -]{6,20}$', 'DONOR_PHONE_INVALID');
  if not (select c.live from public.fundraising_config c) then
    perform app.require((email is null or email ~ '@example\.(org|com|net)$')
                        and (phone is null or regexp_replace(phone, '[^0-9]', '', 'g') ~ '^(91)?00000'), 'FUNDRAISING_PRACTICE_ONLY');
  end if;
end $$;

-- History on the record. The audit log gets the donor's ID and the kind of change: no name, no note.
create or replace function app.donor_event(p_donor text, p_kind text, p_actor text, p_note text default null)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.donor_events (donor_id, kind, actor_member_id, note) values (p_donor, p_kind, p_actor, p_note);
  select app.audit('fundraising', 'donor.' || p_kind, null, p_donor, null, null);
$$;

create or replace function app.donor_lock(p_actor text, p_donor text, p_edit boolean default true)
returns public.donors language plpgsql volatile security definer set search_path = '' as $$
declare v public.donors;
begin
  select * into v from public.donors where donor_id = p_donor for update;
  perform app.require(found and v.merged_into is null and v.erased_at is null and app.donor_can_open(p_actor, v)
                      and (not p_edit or app.donor_can_edit(p_actor, v)), 'DONOR_NOT_FOUND');
  return v;
end $$;

create or replace function app.donor_step_check(p_step text, p_due date)
returns text language plpgsql stable set search_path = '' as $$
declare v text := app.donor_text(p_step, 4, 200, 'DONOR_NEXT_STEP_INVALID');
begin
  perform app.require((v is null) = (p_due is null), 'DONOR_NEXT_STEP_DATE_INVALID');
  perform app.require(p_due is null or p_due between app.ist_today() and app.ist_today() + 365, 'DONOR_NEXT_STEP_DATE_INVALID');
  return v;
end $$;

-- -----------------------------------------------------------------------------
-- api: what this member may do
-- -----------------------------------------------------------------------------
-- Never refuses a signed-in member: level null means the page is not theirs, so the menu can ask.
create or replace function api.fundraising_me()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_level text := app.fundraising_level(v_actor);
begin
  if v_level is null then return jsonb_build_object('level', null); end if;
  return jsonb_build_object('level', v_level, 'canAdd', app.fundraising_works(v_actor),
    'manages', (select coalesce(jsonb_agg(d), '[]') from unnest(array['fundraising', 'pr_outreach']) d where app.fundraising_manages(v_actor, d)),
    'live', (select c.live from public.fundraising_config c));
end $$;

-- -----------------------------------------------------------------------------
-- api: people added by name
-- -----------------------------------------------------------------------------
create or replace function api.fundraising_people()
returns table (member_id text, display_name text, reason text, department_id text, added_by text, added_at timestamptz, can_remove boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  return query
    select m.member_id, m.display_name, app.fundraising_level(m.member_id), null::text, null::text, null::timestamptz, false
      from public.members m
     where m.status = 'active' and (app.fundraising_lead(m.member_id) or app.fundraising_desk(m.member_id)
                                    or app.member_in_group(m.member_id, 'department_head', 'pr_outreach'))
    union all
    select m.member_id, m.display_name,
           case when exists (select 1 from public.member_departments md where md.member_id = p.member_id and md.department_id = p.department_id)
                then 'named' else 'left_department' end,
           p.department_id, a.display_name, p.added_at, app.fundraising_manages(v_actor, p.department_id)
      from public.fundraising_people p
      join public.members m on m.member_id = p.member_id and m.status = 'active'
      left join public.members a on a.member_id = p.added_by_member_id
    order by 3, 2;
end $$;

create or replace function api.fundraising_candidates(p_department text)
returns table (member_id text, display_name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  perform app.require(app.fundraising_manages(v_actor, p_department), 'FUNDRAISING_PEOPLE_NOT_AUTHORISED');
  return query
    select m.member_id, m.display_name from public.members m
      join public.member_departments md on md.member_id = m.member_id and md.department_id = p_department
     where m.status = 'active' and app.fundraising_level(m.member_id) is null
     order by m.display_name;
end $$;

create or replace function api.add_fundraising_person(p_member_id text, p_department text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.fundraising_manages(v_actor, p_department), 'FUNDRAISING_PEOPLE_NOT_AUTHORISED');
  perform app.require(exists (select 1 from public.members m join public.member_departments md on md.member_id = m.member_id
                               where m.member_id = p_member_id and m.status = 'active' and md.department_id = p_department),
                      'FUNDRAISING_PERSON_INVALID');
  insert into public.fundraising_people (member_id, department_id, added_by_member_id) values (p_member_id, p_department, v_actor)
  on conflict do nothing;
  if found then
    perform app.audit('fundraising', 'access.added', p_member_id, p_member_id, p_department, null);
    perform app.notify(p_member_id, 'fundraising', 'fundraising.access', 'You can now use Fundraising',
                       'Donor details are private. Open them only when you need them.', 'fundraising');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.remove_fundraising_person(p_member_id text, p_department text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.fundraising_manages(v_actor, p_department), 'FUNDRAISING_PEOPLE_NOT_AUTHORISED');
  delete from public.fundraising_people where member_id = p_member_id and department_id = p_department;
  perform app.require(found, 'FUNDRAISING_PERSON_INVALID');
  -- Their donors go back to having no owner, so somebody picks them up.
  if not app.fundraising_works(p_member_id) then
    update public.donors set owner_member_id = null, updated_at = now() where owner_member_id = p_member_id;
    update public.donor_enquiries set owner_member_id = null where owner_member_id = p_member_id and status = 'open';
  end if;
  perform app.audit('fundraising', 'access.removed', p_member_id, p_member_id, p_department, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.donor_owners()
returns table (member_id text, display_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.fundraising_require();
  return query select m.member_id, m.display_name from public.members m
                where m.status = 'active' and app.fundraising_works(m.member_id) order by m.display_name;
end $$;

-- -----------------------------------------------------------------------------
-- api: reading donors
-- -----------------------------------------------------------------------------
create or replace function api.donor_board()
returns table (donor_id text, name text, kind text, city text, source text, name_private boolean, can_open boolean,
               owner_member_id text, owner_name text, is_mine boolean, next_step text, next_step_due date, overdue boolean,
               last_contact_on date, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  return query
    select d.donor_id, case when o.can then d.name else 'Private donor' end, d.kind, case when o.can then d.city end,
           case when o.can then d.source end, d.name_private, o.can, d.owner_member_id, m.display_name,
           coalesce(d.owner_member_id = v_actor, false), case when o.can then d.next_step end, case when o.can then d.next_step_due end,
           o.can and coalesce(d.next_step_due < app.ist_today(), false), case when o.can then d.last_contact_on end, d.created_at
      from public.donors d
      cross join lateral (select app.donor_can_open(v_actor, d) as can) o
      left join public.members m on m.member_id = d.owner_member_id
     where d.merged_into is null and d.erased_at is null
     order by 2, d.created_at;
end $$;

create or replace function api.donor_detail(p_donor_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); d public.donors; v_ids text[];
begin
  select * into d from public.donors x where x.donor_id = p_donor_id and x.merged_into is null and x.erased_at is null;
  perform app.require(found and app.donor_can_open(v_actor, d), 'DONOR_NOT_FOUND');
  select array_agg(x.donor_id) into v_ids from public.donors x where x.donor_id = p_donor_id or x.merged_into = p_donor_id;
  return jsonb_build_object(
    'donor', to_jsonb(d) - 'name_key' - 'created_by_member_id' - 'merged_into' - 'erased_at'
             || jsonb_build_object(
                  'owner_name', (select m.display_name from public.members m where m.member_id = d.owner_member_id),
                  'partner_name', (select p.name from public.partners p where p.partner_id = d.partner_id),
                  'can_edit', app.donor_can_edit(v_actor, d), 'can_reveal', app.donor_can_reveal(v_actor, d),
                  'can_lead', app.fundraising_lead(v_actor)),
    -- What there is to open, never the details themselves.
    'has', (select jsonb_build_object('email', coalesce(bool_or(p.email is not null), false), 'phone', coalesce(bool_or(p.phone is not null), false),
                                      'address', coalesce(bool_or(p.address is not null), false))
              from public.donor_private p where p.donor_id = any (v_ids)),
    'updates', (select jsonb_build_object('agreed', c.agreed, 'how', c.how, 'at', c.recorded_at)
                  from public.donor_consents c where c.donor_id = any (v_ids) order by c.consent_id desc limit 1),
    'merged', coalesce((select jsonb_agg(jsonb_build_object('donor_id', x.donor_id, 'name', x.name) order by x.name)
                          from public.donors x where x.merged_into = p_donor_id), '[]'),
    'interactions', coalesce((select jsonb_agg(jsonb_build_object('interaction_id', i.interaction_id, 'kind', i.kind,
                                'happened_on', i.happened_on, 'summary', i.summary, 'by', m.display_name)
                                order by i.happened_on desc, i.created_at desc)
                                from public.donor_interactions i left join public.members m on m.member_id = i.member_id
                               where i.donor_id = any (v_ids)), '[]'),
    'enquiries', coalesce((select jsonb_agg(jsonb_build_object('enquiry_id', e.enquiry_id, 'topic', e.topic, 'message', e.message,
                             'status', e.status, 'outcome', e.outcome, 'created_at', e.created_at) order by e.created_at desc)
                             from public.donor_enquiries e where e.donor_id = any (v_ids)), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind,
                          -- Merges keep the other donor's ID, not the name, so removing that donor leaves no name here.
                          'note', case when e.kind in ('merged', 'unmerged') then (select case when app.donor_can_open(v_actor, x) then x.name else 'Private donor' end
                                                                                    from public.donors x where x.donor_id = e.note) else e.note end, 'by', m.display_name, 'at', e.at) order by e.event_id desc)
                          from public.donor_events e left join public.members m on m.member_id = e.actor_member_id
                         where e.donor_id = p_donor_id), '[]'),
    -- Leads see who opened the contact details.
    'opened', case when app.fundraising_lead(v_actor) then
                coalesce((select jsonb_agg(jsonb_build_object('by', m.display_name, 'at', l.at) order by l.log_id desc)
                            from (select * from public.donor_access_log x where x.subject = p_donor_id order by x.log_id desc limit 50) l
                            left join public.members m on m.member_id = l.member_id), '[]') end);
end $$;

-- Opens the contact details, and writes down who did. At most 60 a day per person.
create or replace function api.donor_contact(p_donor_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); d public.donors;
begin
  select * into d from public.donors x where x.donor_id = p_donor_id and x.merged_into is null and x.erased_at is null;
  perform app.require(found and app.donor_can_reveal(v_actor, d), 'DONOR_CONTACT_NOT_AUTHORISED');
  perform app.rate_limit('donor_contact', 60, interval '1 day');
  insert into public.donor_access_log (member_id, subject) values (v_actor, p_donor_id);
  return jsonb_build_object(
    'email', (select p.email from public.donor_private p where p.donor_id = p_donor_id),
    'phone', (select p.phone from public.donor_private p where p.donor_id = p_donor_id),
    'address', (select p.address from public.donor_private p where p.donor_id = p_donor_id),
    'others', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'email', p.email, 'phone', p.phone, 'address', p.address) order by x.name)
                          from public.donors x join public.donor_private p on p.donor_id = x.donor_id
                         where x.merged_into = p_donor_id), '[]'));
end $$;

-- Donors who may be the same. A private donor is shown as private, so nothing leaks by guessing.
create or replace function api.donor_duplicates(p_name text, p_email text default null, p_phone text default null)
returns table (donor_id text, name text, city text, owner_name text, matched text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor text := app.fundraising_require(); v_name text := app.donor_key(p_name);
  v_email text := lower(nullif(btrim(coalesce(p_email, '')), '')); v_phone text := right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 10);
begin
  perform app.require(app.fundraising_works(v_actor), 'FUNDRAISING_NOT_AUTHORISED');
  return query
    select coalesce(d.merged_into, d.donor_id), case when o.can then d.name else 'Private donor' end, case when o.can then d.city end, m.display_name,
           case when d.name_key = v_name then 'name' when p.email = v_email then 'email'
                when length(v_phone) = 10 and right(regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g'), 10) = v_phone then 'phone' else 'similar name' end
      from public.donors d
      cross join lateral (select app.donor_can_open(v_actor, d) as can) o
      left join public.donor_private p on p.donor_id = d.donor_id
      left join public.members m on m.member_id = d.owner_member_id
     where d.erased_at is null
       and (p.email = v_email
            or (length(v_phone) = 10 and right(regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g'), 10) = v_phone)
            -- A private donor never matches on a name: that would confirm who they are.
            or (o.can and length(v_name) >= 3 and (d.name_key = v_name
                or (length(v_name) >= 5 and length(d.name_key) >= 5 and (position(v_name in d.name_key) > 0 or position(d.name_key in v_name) > 0)))))
     order by 2 limit 10;
end $$;

-- -----------------------------------------------------------------------------
-- api: adding and changing donors
-- -----------------------------------------------------------------------------
create or replace function api.add_donor(p_name text, p_kind text, p_city text, p_source text, p_email text default null, p_phone text default null,
                                         p_address text default null, p_name_private boolean default false, p_owner_member_id text default null,
                                         p_confirm_new boolean default false, p_enquiry_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); v_name text; v_owner text := coalesce(p_owner_member_id, v_actor); v_id text; c record; v_address text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.fundraising_works(v_actor), 'FUNDRAISING_NOT_AUTHORISED');
  v_name := app.clean_text(p_name, 2, 160, 'DONOR_NAME_INVALID');
  perform app.require(p_kind in ('person', 'household', 'organisation'), 'DONOR_KIND_INVALID');
  perform app.require(p_source in ('event', 'referral', 'website', 'social', 'partner', 'approached', 'enquiry', 'other'), 'DONOR_SOURCE_INVALID');
  perform app.require(app.fundraising_works(v_owner) and (v_owner = v_actor or app.fundraising_lead(v_actor)), 'DONOR_OWNER_INVALID');
  select * into c from app.donor_contact_clean(p_email, p_phone);
  v_address := app.donor_text(p_address, 4, 300, 'DONOR_ADDRESS_INVALID');
  perform app.require(coalesce(p_confirm_new, false) or not exists (select 1 from api.donor_duplicates(v_name, c.email, c.phone)), 'DONOR_POSSIBLE_DUPLICATE');
  insert into public.donors (kind, name, name_key, city, source, name_private, owner_member_id, created_by_member_id, is_practice)
  values (p_kind, v_name, app.donor_key(v_name), app.donor_text(p_city, 2, 80, 'DONOR_CITY_INVALID'), p_source, coalesce(p_name_private, false),
          v_owner, v_actor, not (select f.live from public.fundraising_config f))
  returning donor_id into v_id;
  if c.email is not null or c.phone is not null or v_address is not null then
    insert into public.donor_private (donor_id, email, phone, address) values (v_id, c.email, c.phone, v_address);
  end if;
  if p_enquiry_id is not null then
    update public.donor_enquiries e set donor_id = v_id where e.enquiry_id = p_enquiry_id and e.donor_id is null;
    perform app.require(found, 'ENQUIRY_NOT_FOUND');
  end if;
  perform app.donor_event(v_id, 'added', v_actor);
  if v_owner <> v_actor then
    perform app.notify(v_owner, 'fundraising', 'donor.owner', 'A donor to look after', 'Open Fundraising to see who it is and the next step.', 'fundraising', v_id);
  end if;
  return jsonb_build_object('ok', true, 'donorId', v_id);
end $$;

create or replace function api.update_donor(p_donor_id text, p_name text, p_kind text, p_city text, p_source text, p_name_private boolean, p_partner_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); d public.donors; v_name text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  d := app.donor_lock(v_actor, p_donor_id);
  v_name := app.clean_text(p_name, 2, 160, 'DONOR_NAME_INVALID');
  perform app.require(p_kind in ('person', 'household', 'organisation'), 'DONOR_KIND_INVALID');
  perform app.require(p_source in ('event', 'referral', 'website', 'social', 'partner', 'approached', 'enquiry', 'other'), 'DONOR_SOURCE_INVALID');
  -- Only organisations link to the partner register, and only to a partner this member can already see.
  perform app.require(p_partner_id is null or (p_kind = 'organisation' and (p_partner_id = d.partner_id or app.partner_can_read(p_partner_id))), 'DONOR_PARTNER_INVALID');
  update public.donors set name = v_name, name_key = app.donor_key(v_name), kind = p_kind, city = app.donor_text(p_city, 2, 80, 'DONOR_CITY_INVALID'),
         source = p_source, name_private = coalesce(p_name_private, false), partner_id = p_partner_id, updated_at = now()
   where donor_id = p_donor_id;
  perform app.donor_event(p_donor_id, 'edited', v_actor);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.save_donor_contact(p_donor_id text, p_email text, p_phone text, p_address text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); c record;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.donor_lock(v_actor, p_donor_id);
  select * into c from app.donor_contact_clean(p_email, p_phone);
  insert into public.donor_private (donor_id, email, phone, address)
  values (p_donor_id, c.email, c.phone, app.donor_text(p_address, 4, 300, 'DONOR_ADDRESS_INVALID'))
  on conflict (donor_id) do update set email = excluded.email, phone = excluded.phone, address = excluded.address, updated_at = now();
  perform app.donor_event(p_donor_id, 'contact_saved', v_actor);
  return jsonb_build_object('ok', true);
end $$;

-- Both empty clears it: the step is done.
create or replace function api.set_donor_next_step(p_donor_id text, p_next_step text, p_due date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); v_step text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.donor_lock(v_actor, p_donor_id);
  v_step := app.donor_step_check(p_next_step, p_due);
  update public.donors set next_step = v_step, next_step_due = p_due, updated_at = now() where donor_id = p_donor_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.hand_over_donor(p_donor_id text, p_new_owner_member_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); d public.donors; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  d := app.donor_lock(v_actor, p_donor_id);
  perform app.require(coalesce(app.fundraising_works(p_new_owner_member_id), false) and p_new_owner_member_id is distinct from d.owner_member_id, 'DONOR_OWNER_INVALID');
  v_note := app.clean_text(p_note, 4, 300, 'DONOR_HANDOVER_NOTE_REQUIRED');
  update public.donors set owner_member_id = p_new_owner_member_id, updated_at = now() where donor_id = p_donor_id;
  perform app.donor_event(p_donor_id, 'handover', v_actor, v_note);
  if p_new_owner_member_id <> v_actor then
    perform app.notify(p_new_owner_member_id, 'fundraising', 'donor.owner', 'A donor to look after', 'Open Fundraising to see who it is and the next step.', 'fundraising', p_donor_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.set_donor_updates(p_donor_id text, p_agreed boolean, p_how text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.donor_lock(v_actor, p_donor_id);
  perform app.require(p_agreed is not null and coalesce(p_how in ('in_person', 'phone', 'email', 'message', 'form'), false), 'DONOR_CONSENT_INVALID');
  insert into public.donor_consents (donor_id, agreed, how, recorded_by_member_id) values (p_donor_id, p_agreed, p_how, v_actor);
  return jsonb_build_object('ok', true);
end $$;

-- Anyone who can open the donor may log a contact; only the owner and leads set the next step with it.
create or replace function api.log_donor_interaction(p_donor_id text, p_kind text, p_happened_on date, p_summary text,
                                                     p_next_step text default null, p_next_step_due date default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); d public.donors; v_step text; v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  d := app.donor_lock(v_actor, p_donor_id, false);
  perform app.require(coalesce(p_kind in ('call', 'meeting', 'email', 'message', 'visit', 'event', 'thank_you', 'note'), false), 'DONOR_INTERACTION_KIND_INVALID');
  perform app.require(coalesce(p_happened_on between app.ist_today() - 365 and app.ist_today(), false), 'DONOR_INTERACTION_DATE_INVALID');
  v_step := app.donor_step_check(p_next_step, p_next_step_due);
  perform app.require(v_step is null or app.donor_can_edit(v_actor, d), 'DONOR_NEXT_STEP_NOT_AUTHORISED');
  insert into public.donor_interactions (donor_id, kind, happened_on, summary, member_id)
  values (p_donor_id, p_kind, p_happened_on, app.clean_text(p_summary, 4, 500, 'DONOR_SUMMARY_REQUIRED'), v_actor)
  returning interaction_id into v_id;
  update public.donors set last_contact_on = case when p_kind = 'note' then last_contact_on else greatest(last_contact_on, p_happened_on) end,
         next_step = coalesce(v_step, next_step), next_step_due = case when v_step is not null then p_next_step_due else next_step_due end, updated_at = now()
   where donor_id = p_donor_id;
  return jsonb_build_object('ok', true, 'interactionId', v_id);
end $$;

-- -----------------------------------------------------------------------------
-- api: merging and removing (leads)
-- -----------------------------------------------------------------------------
-- Nothing is copied or deleted: the merged record points at the kept one, which shows both histories.
create or replace function api.merge_donors(p_keep_id text, p_merge_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); k public.donors; x public.donors;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.fundraising_lead(v_actor), 'DONOR_LEAD_ONLY');
  perform app.require(p_keep_id is distinct from p_merge_id, 'DONOR_MERGE_INVALID');
  -- Always lock in the same order, so two merges cannot block each other.
  perform 1 from public.donors where donor_id in (p_keep_id, p_merge_id) order by donor_id for update;
  k := app.donor_lock(v_actor, p_keep_id);
  x := app.donor_lock(v_actor, p_merge_id);
  update public.donors set merged_into = p_keep_id, updated_at = now() where donor_id = p_merge_id or merged_into = p_merge_id;
  update public.donors set last_contact_on = greatest(k.last_contact_on, x.last_contact_on),
         -- The stricter privacy choice wins.
         name_private = k.name_private or x.name_private,
         next_step = coalesce(k.next_step, x.next_step), next_step_due = case when k.next_step is null then x.next_step_due else k.next_step_due end,
         updated_at = now()
   where donor_id = p_keep_id;
  perform app.donor_event(p_keep_id, 'merged', v_actor, x.donor_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.unmerge_donor(p_donor_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); d public.donors;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.fundraising_lead(v_actor), 'DONOR_LEAD_ONLY');
  select * into d from public.donors where donor_id = p_donor_id for update;
  perform app.require(found and d.merged_into is not null and d.erased_at is null, 'DONOR_NOT_FOUND');
  update public.donors set merged_into = null, updated_at = now() where donor_id = p_donor_id;
  perform app.donor_event(d.merged_into, 'unmerged', v_actor, d.donor_id);
  return jsonb_build_object('ok', true);
end $$;

-- When a donor asks to be removed. The name must be typed, and it cannot be undone. The empty record
-- and the access log stay, so it can be shown that the removal happened.
create or replace function api.erase_donor(p_donor_id text, p_confirm_name text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); d public.donors; v_ids text[];
begin
  perform app.rate_limit('donor_erase', 20, interval '1 day');
  perform app.require(app.fundraising_lead(v_actor), 'DONOR_LEAD_ONLY');
  d := app.donor_lock(v_actor, p_donor_id);
  perform app.require(app.donor_key(p_confirm_name) = d.name_key, 'DONOR_ERASE_NAME_MISMATCH');
  select array_agg(x.donor_id) into v_ids from public.donors x where x.donor_id = p_donor_id or x.merged_into = p_donor_id;
  delete from public.donor_private where donor_id = any (v_ids);
  delete from public.donor_consents where donor_id = any (v_ids);
  delete from public.donor_interactions where donor_id = any (v_ids);
  delete from public.donor_enquiries where donor_id = any (v_ids);
  delete from public.donor_events where donor_id = any (v_ids);
  update public.donors set name = 'Removed donor', name_key = '', city = null, source = 'other', name_private = true, partner_id = null,
         owner_member_id = null, next_step = null, next_step_due = null, last_contact_on = null, erased_at = now(), updated_at = now()
   where donor_id = any (v_ids);
  perform app.donor_event(p_donor_id, 'erased', v_actor);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: enquiries
-- -----------------------------------------------------------------------------
create or replace function api.donor_enquiry_board()
returns table (enquiry_id text, topic text, name text, message text, has_email boolean, has_phone boolean, owner_member_id text, owner_name text,
               is_mine boolean, can_reveal boolean, due_on date, overdue boolean, status text, outcome text, donor_id text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); v_all boolean := app.fundraising_lead(v_actor) or app.fundraising_desk(v_actor);
begin
  return query
    select e.enquiry_id, e.topic, e.name, e.message, e.email is not null, e.phone is not null, e.owner_member_id, m.display_name,
           coalesce(e.owner_member_id = v_actor, false), v_all or coalesce(e.owner_member_id = v_actor, false),
           e.due_on, e.status = 'open' and e.due_on < app.ist_today(), e.status, e.outcome, e.donor_id, e.created_at
      from public.donor_enquiries e left join public.members m on m.member_id = e.owner_member_id
      left join public.donors d on d.donor_id = e.donor_id
      -- An enquiry from a private donor stays with the people who can open that donor.
     where e.donor_id is null or app.donor_can_open(v_actor, d)
     order by e.status <> 'open', e.due_on, e.created_at
     limit 300;
end $$;

create or replace function api.donor_enquiry_contact(p_enquiry_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); e public.donor_enquiries;
begin
  select * into e from public.donor_enquiries x where x.enquiry_id = p_enquiry_id;
  perform app.require(found and (app.fundraising_lead(v_actor) or app.fundraising_desk(v_actor) or coalesce(e.owner_member_id = v_actor, false))
                      and (e.donor_id is null or (select app.donor_can_open(v_actor, d) from public.donors d where d.donor_id = e.donor_id)),
                      'DONOR_CONTACT_NOT_AUTHORISED');
  perform app.rate_limit('donor_contact', 60, interval '1 day');
  insert into public.donor_access_log (member_id, subject) values (v_actor, p_enquiry_id);
  return jsonb_build_object('email', e.email, 'phone', e.phone);
end $$;

-- For now a member writes down an enquiry that came by phone or in person. The public page (release 4)
-- will have its own function.
create or replace function api.add_donor_enquiry(p_topic text, p_name text, p_message text, p_email text default null, p_phone text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); c record; v_id text; v_holidays date[] := '{}';
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(coalesce(p_topic in ('question', 'company', 'books', 'receipt', 'details', 'other'), false), 'ENQUIRY_TOPIC_INVALID');
  select * into c from app.donor_contact_clean(p_email, p_phone);
  perform app.require(c.email is not null or c.phone is not null, 'ENQUIRY_CONTACT_REQUIRED');
  insert into public.donor_enquiries (topic, name, message, email, phone, due_on, owner_member_id, created_by_member_id, is_practice)
  values (p_topic, app.clean_text(p_name, 2, 160, 'DONOR_NAME_INVALID'), app.clean_text(p_message, 4, 2000, 'ENQUIRY_MESSAGE_REQUIRED'), c.email, c.phone,
          (app.add_working_days(now(), 2, v_holidays) at time zone 'Asia/Kolkata')::date,
          case when app.fundraising_works(v_actor) then v_actor end, v_actor, not (select f.live from public.fundraising_config f))
  returning enquiry_id into v_id;
  perform app.audit('fundraising', 'enquiry.added', null, v_id, null, null);
  return jsonb_build_object('ok', true, 'enquiryId', v_id);
end $$;

-- Take a free enquiry yourself, or (a lead) give it to someone.
create or replace function api.assign_donor_enquiry(p_enquiry_id text, p_owner_member_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); e public.donor_enquiries;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into e from public.donor_enquiries where enquiry_id = p_enquiry_id for update;
  perform app.require(found and e.status = 'open', 'ENQUIRY_NOT_FOUND');
  perform app.require(coalesce(app.fundraising_works(p_owner_member_id), false), 'DONOR_OWNER_INVALID');
  perform app.require(app.fundraising_lead(v_actor) or (p_owner_member_id = v_actor and e.owner_member_id is null), 'ENQUIRY_NOT_AUTHORISED');
  update public.donor_enquiries set owner_member_id = p_owner_member_id where enquiry_id = p_enquiry_id;
  perform app.audit('fundraising', 'enquiry.assigned', p_owner_member_id, p_enquiry_id, null, null);
  if p_owner_member_id <> v_actor then
    perform app.notify(p_owner_member_id, 'fundraising', 'enquiry.owner', 'An enquiry needs a reply', 'Open Fundraising to read it.', 'fundraising', p_enquiry_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.settle_donor_enquiry(p_enquiry_id text, p_status text, p_outcome text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); e public.donor_enquiries;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into e from public.donor_enquiries where enquiry_id = p_enquiry_id for update;
  perform app.require(found and e.status = 'open', 'ENQUIRY_NOT_FOUND');
  perform app.require(app.fundraising_lead(v_actor) or coalesce(e.owner_member_id = v_actor, false), 'ENQUIRY_NOT_AUTHORISED');
  perform app.require(coalesce(p_status in ('answered', 'closed'), false), 'ENQUIRY_STATUS_INVALID');
  update public.donor_enquiries set status = p_status, outcome = app.clean_text(p_outcome, 4, 500, 'ENQUIRY_OUTCOME_REQUIRED'), settled_at = now()
   where enquiry_id = p_enquiry_id;
  perform app.audit('fundraising', 'enquiry.' || p_status, null, p_enquiry_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Practice donors, and going live
-- -----------------------------------------------------------------------------
create or replace function api.load_sample_donors()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); v text; t date := app.ist_today(); v_holidays date[] := '{}';
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.fundraising_lead(v_actor), 'DONOR_LEAD_ONLY');
  perform pg_advisory_xact_lock(hashtext('fundraising_samples'));
  perform app.require(not (select f.live from public.fundraising_config f) and not exists (select 1 from public.donors), 'FUNDRAISING_SAMPLES_NOT_AVAILABLE');
  insert into public.donors (kind, name, name_key, city, source, owner_member_id, next_step, next_step_due, last_contact_on, created_by_member_id, is_practice)
  values ('person', 'Sample Person One', app.donor_key('Sample Person One'), 'Sampletown', 'event', v_actor, 'Call to say thank you', t, t - 9, v_actor, true)
  returning donor_id into v;
  insert into public.donor_private (donor_id, email, phone) values (v, 'one@example.org', '00000 00001');
  insert into public.donor_interactions (donor_id, kind, happened_on, summary, member_id) values
    (v, 'event', t - 20, 'Met at the made-up reading day and asked how to help.', v_actor), (v, 'call', t - 9, 'Talked about the library corner. Wants to visit.', v_actor);
  perform app.donor_event(v, 'added', v_actor);
  insert into public.donors (kind, name, name_key, city, source, next_step, next_step_due, created_by_member_id, is_practice)
  values ('organisation', 'Sample Books Company', app.donor_key('Sample Books Company'), 'Sampletown', 'approached', 'Send the one-page introduction', t + 5, v_actor, true)
  returning donor_id into v;
  insert into public.donor_private (donor_id, email) values (v, 'office@example.com');
  perform app.donor_event(v, 'added', v_actor);
  insert into public.donors (kind, name, name_key, source, name_private, owner_member_id, created_by_member_id, is_practice)
  values ('household', 'Sample Family', app.donor_key('Sample Family'), 'referral', true, v_actor, v_actor, true) returning donor_id into v;
  perform app.donor_event(v, 'added', v_actor);
  insert into public.donor_enquiries (topic, name, message, email, due_on, created_by_member_id, is_practice)
  values ('books', 'Sample Visitor', 'I have a box of picture books in good condition. Where can I bring them?', 'visitor@example.org',
          (app.add_working_days(now(), 2, v_holidays) at time zone 'Asia/Kolkata')::date, v_actor, true);
  return jsonb_build_object('ok', true);
end $$;

-- Gate A. Run once by the owner in the SQL editor, after the backup has moved and the privacy notice is
-- approved: it deletes every practice record, then lets real details in. Members cannot call it.
create or replace function app.fundraising_go_live()
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require(not (select live from public.fundraising_config for update), 'FUNDRAISING_ALREADY_LIVE');
  delete from public.donor_enquiries where is_practice;
  update public.donors set merged_into = null where is_practice;
  delete from public.donors where is_practice;
  update public.fundraising_config set live = true, live_at = now();
  perform app.audit('fundraising', 'fundraising.live', null, null, null, null);
end $$;

-- -----------------------------------------------------------------------------
-- Grants. New functions are open to everyone by default, so close them all, then open api.* to members.
-- -----------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, n.nspname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'app' and (p.proname like 'fundraising\_%' or p.proname like 'donor\_%'))
        or (n.nspname = 'api' and (p.proname like '%fundraising%' or p.proname like '%donor%'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'api' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
