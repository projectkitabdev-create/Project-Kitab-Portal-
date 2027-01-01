-- =============================================================================
-- Applicant tracker and interview booking (owner, 1 Jan 2027: build as recommended).
-- Spec: docs/departments/human-resources.md, "Applicant tracker and interview booking".
--  - An applicant is NOT a member. They sign in with Google (a verified address, one application per
--    round, the same guard as volunteer sign-up) and reach only the api.*application* functions.
--  - Nobody reads these tables directly. HR Lead and Council: every application. Department HR: their
--    departments'. An interviewer: only the people booked with them, without contact details.
--  - Under 18: a parent must agree by email first. Until then HR sees only how many are waiting.
--  - People who did not join are deleted 6 months after their round closes.
--  - Emails go out with the hourly mailer (integrations/invite-emails), at most 300 a day.
-- Nothing is public until HR opens a round.
-- =============================================================================

create table public.recruitment_rounds (
  round_id       text primary key default app.new_id('RND-', 10),
  name           text not null check (length(name) between 3 and 80),
  department_ids text[] not null check (cardinality(department_ids) between 1 and 30),
  opens_on       date not null,
  closes_on      date not null,
  closed_early_at timestamptz,
  created_by_member_id text references public.members(member_id),
  created_at     timestamptz not null default now(),
  check (closes_on >= opens_on)
);

create table public.recruitment_interviewers (
  round_id      text not null references public.recruitment_rounds(round_id) on delete cascade,
  department_id text not null references public.departments(department_id),
  member_id     text not null references public.members(member_id),
  primary key (round_id, department_id, member_id)
);

create table public.applications (
  application_id text primary key default app.new_id('APP-', 12),
  round_id       text not null references public.recruitment_rounds(round_id),
  department_id  text not null references public.departments(department_id),
  display_name   text not null check (length(display_name) between 2 and 80),
  email_lower    text not null check (email_lower = lower(email_lower)),
  city           text not null check (length(city) between 2 and 60),
  age_band       text not null check (age_band in ('under_18', '18_24', '25_34', '35_plus')),
  why            text not null check (length(why) between 30 and 1500),
  work_link      text check (length(work_link) <= 1000),
  consent_status text not null check (consent_status in ('not_needed', 'waiting', 'agreed')),
  parent_email   text check (parent_email = lower(parent_email) and parent_email <> email_lower),
  parent_email_changes int not null default 0,
  status         text not null default 'new' check (status in ('new', 'shortlisted', 'closed')),
  outcome        text check (outcome in ('accepted', 'rejected')),
  decided_by_member_id text references public.members(member_id),
  decided_at     timestamptz,
  created_at     timestamptz not null default now(),
  unique (round_id, email_lower),
  check ((status = 'closed') = (outcome is not null)),
  check ((age_band = 'under_18') = (consent_status <> 'not_needed'))
);
create index applications_by_email on public.applications (email_lower, created_at desc);
comment on table public.applications is 'People applying to join. Not members. Read only through api.recruitment*; deleted 6 months after the round closes unless they joined.';

create table public.application_consent_links (
  code_hash      bytea primary key,
  application_id text not null references public.applications(application_id) on delete cascade,
  parent_email   text not null,
  wording        text not null default '2027-01',
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null default now() + interval '30 days',
  answered_at    timestamptz,
  parent_name    text check (length(parent_name) between 2 and 80)
);

create table public.interview_slots (
  slot_id        text primary key default app.new_id('SLT-', 12),
  round_id       text not null references public.recruitment_rounds(round_id) on delete cascade,
  department_id  text not null references public.departments(department_id),
  member_id      text not null references public.members(member_id),
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  link           text not null check (link ~* '^https://[^[:space:]]+$' and length(link) <= 1000),
  application_id text unique references public.applications(application_id) on delete set null,
  check (ends_at > starts_at)
);
create index interview_slots_by_member on public.interview_slots (member_id, starts_at);

create table public.application_scores (
  application_id text not null references public.applications(application_id) on delete cascade,
  member_id      text not null references public.members(member_id),
  motivation     int not null check (motivation between 1 and 5),
  skills         int not null check (skills between 1 and 5),
  communication  int not null check (communication between 1 and 5),
  reliability    int not null check (reliability between 1 and 5),
  recommend      text not null check (recommend in ('yes', 'maybe', 'no')),
  note           text check (length(note) <= 1000),
  updated_at     timestamptz not null default now(),
  primary key (application_id, member_id)
);

-- One row per email to send. The mailer fills in the words; only a rejection carries HR's own text.
create table public.application_emails (
  email_id       text primary key default app.new_id('AEM-', 16),
  application_id text not null references public.applications(application_id) on delete cascade,
  kind           text not null check (kind in ('received', 'parent', 'parent_reminder', 'choose_time', 'choose_again', 'booked', 'rejected')),
  body           text check (length(body) <= 1500),
  created_at     timestamptz not null default now(),
  sent_at        timestamptz,
  failed_at      timestamptz,
  failures       int not null default 0,
  error_code     text check (length(error_code) <= 60)
);
create index application_emails_unsent on public.application_emails (created_at) where sent_at is null;
create index application_emails_by_application on public.application_emails (application_id);

do $$ declare t text; begin
  foreach t in array array['recruitment_rounds', 'recruitment_interviewers', 'applications', 'application_consent_links', 'interview_slots', 'application_scores', 'application_emails'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- An Inbox notice may lead to the applicants page: the list from 20270202000100 with 'recruitment' added.
alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('volunteers', 'home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages', 'press', 'kpis', 'meetings', 'fundraising', 'handbook', 'blog', 'pulse', 'recruitment'));

-- ---------------------------------------------------------------------------
-- Who may do what, and small helpers
-- ---------------------------------------------------------------------------
-- The roles by name: the Managing Trustee also holds hr.members.manage, and was not in the approved table.
create or replace function app.recruits_everywhere()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role('hr_admin') or app.has_role('executive_council')
$$;

-- HR Lead and Council (every department), or Department HR for this one.
create or replace function app.recruits_for(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.recruits_everywhere() or app.has_department_capability('hr.department.members', p_department)
$$;

create or replace function app.round_open(r public.recruitment_rounds)
returns boolean language sql stable set search_path = '' as $$
  select r.closed_early_at is null and (now() at time zone 'Asia/Kolkata')::date between r.opens_on and r.closes_on
$$;

create or replace function app.round_closed_on(r public.recruitment_rounds)
returns date language sql stable set search_path = '' as $$
  select least(r.closes_on, (r.closed_early_at at time zone 'Asia/Kolkata')::date)
$$;

-- new, shortlisted (waiting for a time), interview (booked), decision (the interview is over), closed.
create or replace function app.application_stage(a public.applications)
returns text language sql stable security definer set search_path = '' as $$
  select case when a.status <> 'shortlisted' then a.status
              else coalesce((select case when s.ends_at > now() then 'interview' else 'decision' end
                               from public.interview_slots s where s.application_id = a.application_id), 'shortlisted') end
$$;

-- 'manage', 'interview' (booked with the signed-in member) or null. An application waiting for a
-- parent is nobody's to open.
create or replace function app.application_access(a public.applications)
returns text language sql stable security definer set search_path = '' as $$
  select case when a.application_id is null or a.consent_status = 'waiting' then null
              when app.recruits_for(a.department_id) then 'manage'
              when exists (select 1 from public.interview_slots s where s.application_id = a.application_id and s.member_id = app.current_member_id()) then 'interview' end
$$;

create or replace function app.application_joined(a public.applications)
returns boolean language sql stable security definer set search_path = '' as $$
  select a.outcome = 'accepted' and exists (select 1 from public.members m where m.email_lower = a.email_lower and m.auth_user_id is not null)
$$;

-- HR Leads, and Department HR for this department. One unread notice of a kind at a time.
create or replace function app.tell_recruiters(p_department text, p_event text, p_title text, p_body text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify(r.member_id, 'hr', p_event, p_title, p_body, 'recruitment')
    from (select distinct ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
           where ra.revoked_at is null and (ra.role_code = 'hr_admin' or (ra.role_code = 'department_hr' and ra.department_id = p_department))) r
   where not exists (select 1 from public.notifications n where n.recipient_member_id = r.member_id and n.event_type = p_event and not n.is_read)
$$;

create or replace function app.queue_application_email(p_application_id text, p_kind text, p_body text default null)
returns void language sql volatile security definer set search_path = '' as $$
  -- A newer email of the same kind replaces one that has not gone yet.
  delete from public.application_emails where application_id = p_application_id and sent_at is null
     and (kind = p_kind or (kind in ('choose_time', 'choose_again', 'booked') and p_kind in ('choose_time', 'choose_again', 'booked', 'rejected')));
  insert into public.application_emails (application_id, kind, body) values (p_application_id, p_kind, p_body);
$$;

create or replace function app.slot_line(p_starts_at timestamptz)
returns text language sql stable set search_path = '' as $$
  select to_char(p_starts_at at time zone 'Asia/Kolkata', 'FMDy FMDD Mon, FMHH12:MI am')
$$;

-- Deletes an application and everything under it, frees its interview time, and removes the sign-in
-- when it belongs to nobody else (a member, a volunteer, or another application).
create or replace function app.delete_application(p_application_id text, p_why text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare a public.applications; s record;
begin
  select * into a from public.applications where application_id = p_application_id for update;
  if not found then return; end if;
  for s in select * from public.interview_slots where application_id = a.application_id and ends_at > now() loop
    perform app.notify(s.member_id, 'hr', 'hr.interview_freed', 'An interview is off', 'The applicant is no longer applying. Your time on ' || app.slot_line(s.starts_at) || ' is free again.', 'recruitment');
  end loop;
  delete from public.applications where application_id = a.application_id;
  perform app.audit('hr', 'hr.application_deleted', null, a.application_id, a.department_id, null, jsonb_build_object('why', p_why));
  delete from auth.users u where lower(u.email) = a.email_lower
     and not exists (select 1 from public.members m where m.auth_user_id = u.id or m.email_lower = a.email_lower)
     and not exists (select 1 from public.volunteers v where v.auth_user_id = u.id)
     and not exists (select 1 from public.applications x where x.email_lower = a.email_lower);
end $$;

-- ---------------------------------------------------------------------------
-- The applicant's side
-- ---------------------------------------------------------------------------
-- Anyone: is a round open, and for which departments? Names and dates only.
create or replace function api.recruitment_open()
returns jsonb language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('name', r.name, 'closesOn', r.closes_on,
            'departments', (select jsonb_agg(jsonb_build_object('id', d.department_id, 'name', d.name) order by d.name)
                              from public.departments d where d.department_id = any (r.department_ids) and d.status = 'active'))
            from public.recruitment_rounds r where app.round_open(r) order by r.opens_on desc limit 1)
$$;

-- The signed-in person's Google address, which Google has verified.
create or replace function app.applicant_email()
returns text language plpgsql stable security definer set search_path = '' as $$
declare u record;
begin
  perform app.require(auth.uid() is not null, 'NOT_SIGNED_IN');
  select lower(x.email) as email, x.email_confirmed_at, coalesce(x.raw_app_meta_data ->> 'provider', '') as provider into u from auth.users x where x.id = auth.uid();
  perform app.require(u.email_confirmed_at is not null and u.provider = 'google', 'GOOGLE_VERIFIED_EMAIL_REQUIRED');
  return u.email;
end $$;

create or replace function api.my_application()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text := app.applicant_email(); a public.applications; s public.interview_slots; v_stage text; v_round text;
begin
  -- The one in the open round, else the latest.
  select x.* into a from public.applications x join public.recruitment_rounds r using (round_id)
   where x.email_lower = v_email order by app.round_open(r) desc, x.created_at desc limit 1;
  if a.application_id is not null then
    v_stage := app.application_stage(a);
    select * into s from public.interview_slots where application_id = a.application_id;
    select name into v_round from public.recruitment_rounds where round_id = a.round_id;
  end if;
  return jsonb_build_object('email', v_email,
    'isMember', exists (select 1 from public.members m where m.email_lower = v_email and m.status in ('active', 'suspended')),
    'canApply', exists (select 1 from public.recruitment_rounds r where app.round_open(r) and not exists (select 1 from public.applications x where x.round_id = r.round_id and x.email_lower = v_email)),
    'application', case when a.application_id is not null then jsonb_build_object(
      'name', a.display_name, 'round', v_round, 'department', (select d.name from public.departments d where d.department_id = a.department_id),
      'appliedAt', a.created_at, 'consent', a.consent_status, 'parentEmail', a.parent_email,
      'stage', case when v_stage = 'closed' then a.outcome else v_stage end,
      'interview', case when s.slot_id is not null and v_stage in ('interview', 'decision') then jsonb_build_object('slotId', s.slot_id, 'startsAt', s.starts_at, 'endsAt', s.ends_at, 'link', s.link,
          'canChange', s.starts_at > now() + interval '12 hours') end,
      -- Times only: never whose they are or who else applied.
      'times', case when v_stage in ('shortlisted', 'interview') then (select coalesce(jsonb_agg(jsonb_build_object('slotId', f.slot_id, 'startsAt', f.starts_at, 'endsAt', f.ends_at) order by f.starts_at), '[]'::jsonb)
          from public.interview_slots f where f.round_id = a.round_id and f.department_id = a.department_id and f.application_id is null and f.starts_at > now() + interval '12 hours') end) end);
end $$;

create or replace function api.apply_to_join(p_department_id text, p_name text, p_city text, p_age_band text, p_why text, p_work_link text, p_parent_email text, p_agree boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_email text := app.applicant_email(); r public.recruitment_rounds; v_parent text := lower(btrim(coalesce(p_parent_email, ''))); v_id text; v_minor boolean := p_age_band = 'under_18';
begin
  select * into r from public.recruitment_rounds x where app.round_open(x) order by x.opens_on desc limit 1 for share;
  perform app.require(r.round_id is not null, 'APPLY_CLOSED');
  perform app.require(not exists (select 1 from public.members m where (m.auth_user_id = auth.uid() or m.email_lower = v_email) and m.status <> 'inactive'), 'APPLY_IS_MEMBER');
  perform app.require(p_department_id = any (r.department_ids), 'APPLY_DEPARTMENT_REQUIRED');
  perform app.require(p_age_band in ('under_18', '18_24', '25_34', '35_plus'), 'APPLY_AGE_REQUIRED');
  perform app.require(p_agree, 'APPLY_AGREE_REQUIRED');
  perform app.require((select count(*) from public.applications where round_id = r.round_id) < 1000, 'APPLY_CLOSED');
  if v_minor then
    perform app.require(length(v_parent) <= 254 and v_parent ~ '^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$', 'VOLUNTEER_PARENT_EMAIL_INVALID');
    perform app.require(v_parent <> v_email, 'VOLUNTEER_PARENT_EMAIL_OWN');
  end if;
  insert into public.applications (round_id, department_id, display_name, email_lower, city, age_band, why, work_link, consent_status, parent_email)
  values (r.round_id, p_department_id, app.clean_text(p_name, 2, 80, 'APPLY_NAME_REQUIRED'), v_email, app.clean_text(p_city, 2, 60, 'APPLY_CITY_REQUIRED'), p_age_band,
          app.clean_text(p_why, 30, 1500, 'APPLY_WHY_REQUIRED'), app.https_url_or_null(p_work_link, 'APPLY_LINK_INVALID'),
          case when v_minor then 'waiting' else 'not_needed' end, case when v_minor then v_parent end)
  on conflict (round_id, email_lower) do nothing returning application_id into v_id;
  perform app.require(v_id is not null, 'APPLY_ALREADY');
  perform app.queue_application_email(v_id, case when v_minor then 'parent' else 'received' end);
  if not v_minor then perform app.tell_recruiters(p_department_id, 'hr.application_new', 'Someone applied to join', 'New applications are waiting on the Applicants page.'); end if;
  perform app.audit('hr', 'hr.application_received', null, v_id, p_department_id, null, jsonb_build_object('under18', v_minor));
  return api.my_application();
end $$;

-- The signed-in applicant's application that is still going, locked.
create or replace function app.my_live_application()
returns public.applications language plpgsql volatile security definer set search_path = '' as $$
declare v_email text := app.applicant_email(); a public.applications;
begin
  select x.* into a from public.applications x join public.recruitment_rounds r using (round_id)
   where x.email_lower = v_email order by app.round_open(r) desc, x.created_at desc limit 1 for update of x;
  perform app.require(a.application_id is not null and a.status <> 'closed', 'APPLICATION_NOT_OPEN');
  return a;
end $$;

create or replace function api.application_set_parent_email(p_email text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.applications := app.my_live_application(); v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform app.require(a.consent_status = 'waiting', 'VOLUNTEER_CONSENT_NOT_OPEN');
  perform app.require(length(v_email) <= 254 and v_email ~ '^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$', 'VOLUNTEER_PARENT_EMAIL_INVALID');
  perform app.require(v_email <> a.email_lower, 'VOLUNTEER_PARENT_EMAIL_OWN');
  if v_email <> a.parent_email then
    perform app.require(a.parent_email_changes < 3, 'VOLUNTEER_PARENT_EMAIL_LIMIT');
    update public.applications set parent_email = v_email, parent_email_changes = parent_email_changes + 1 where application_id = a.application_id;
    delete from public.application_emails where application_id = a.application_id and kind = 'parent_reminder' and sent_at is null;
    perform app.queue_application_email(a.application_id, 'parent');
  end if;
  return api.my_application();
end $$;

-- Choose a time, or change it up to 12 hours before.
create or replace function api.application_book(p_slot_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.applications := app.my_live_application(); v_old public.interview_slots; s public.interview_slots;
begin
  perform app.require(a.status = 'shortlisted' and a.consent_status <> 'waiting', 'APPLICATION_NOT_OPEN');
  select * into v_old from public.interview_slots where application_id = a.application_id for update;
  perform app.require(v_old.slot_id is null or v_old.starts_at > now() + interval '12 hours', 'INTERVIEW_TOO_LATE_TO_CHANGE');
  select * into s from public.interview_slots where slot_id = p_slot_id for update;
  perform app.require(s.slot_id is not null and s.application_id is null and s.round_id = a.round_id and s.department_id = a.department_id
                      and s.starts_at > now() + interval '12 hours', 'INTERVIEW_TIME_GONE');
  if v_old.slot_id is not null then
    update public.interview_slots set application_id = null where slot_id = v_old.slot_id;
    if v_old.member_id <> s.member_id then
      perform app.notify(v_old.member_id, 'hr', 'hr.interview_freed', 'An interview moved', 'The applicant chose another time. Yours on ' || app.slot_line(v_old.starts_at) || ' is free again.', 'recruitment');
    end if;
  end if;
  update public.interview_slots set application_id = a.application_id where slot_id = s.slot_id;
  perform app.queue_application_email(a.application_id, 'booked');
  perform app.notify(s.member_id, 'hr', 'hr.interview_booked', 'Interview booked', 'An applicant chose your time on ' || app.slot_line(s.starts_at) || '. Read their application first.', 'recruitment', a.application_id);
  perform app.audit('hr', 'hr.interview_booked', null, a.application_id, a.department_id, null, jsonb_build_object('slotId', s.slot_id));
  return api.my_application();
end $$;

-- The applicant changes their mind: everything about them goes at once.
create or replace function api.application_withdraw()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.applications := app.my_live_application();
begin
  perform app.delete_application(a.application_id, 'withdrawn');
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- A parent's consent (the same steps as the Volunteer Portal, 20270105000500)
-- ---------------------------------------------------------------------------
create or replace function api.application_consent_view(p_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l public.application_consent_links; a public.applications; v_state text;
begin
  select * into l from public.application_consent_links where code_hash = sha256(convert_to(coalesce(p_code, ''), 'UTF8'));
  select * into a from public.applications where application_id = l.application_id;
  v_state := case when a.application_id is null or l.parent_email is distinct from a.parent_email then 'gone'
                  when a.consent_status = 'agreed' then 'agreed' when l.expires_at < now() then 'expired' else 'ask' end;
  return jsonb_build_object('state', v_state) || case when v_state in ('ask', 'agreed') then
    jsonb_build_object('name', app.first_name(a.display_name), 'department', (select name from public.departments where department_id = a.department_id)) else '{}'::jsonb end;
end $$;

-- Agree, say no, or withdraw later with the same link. A no deletes the application at once.
create or replace function api.application_consent_answer(p_code text, p_agree boolean, p_name text default null, p_guardian boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_hash bytea := sha256(convert_to(coalesce(p_code, ''), 'UTF8')); v_id text; a public.applications; v_state text; v_name text; v_member text;
begin
  select application_id into v_id from public.application_consent_links where code_hash = v_hash;
  select * into a from public.applications where application_id = v_id for update;
  v_state := api.application_consent_view(p_code) ->> 'state';
  perform app.require(p_agree is not null and (v_state = 'ask' or (v_state = 'agreed' and not p_agree)), 'CONSENT_LINK_GONE');
  if p_agree then
    perform app.require(p_guardian is true, 'CONSENT_GUARDIAN_REQUIRED');
    v_name := app.clean_text(p_name, 2, 80, 'CONSENT_NAME_REQUIRED');
    update public.application_consent_links set answered_at = now(), parent_name = v_name where code_hash = v_hash;
    update public.applications set consent_status = 'agreed' where application_id = a.application_id;
    delete from public.application_emails where application_id = a.application_id and kind in ('parent', 'parent_reminder') and sent_at is null;
    perform app.queue_application_email(a.application_id, 'received');
    perform app.tell_recruiters(a.department_id, 'hr.application_new', 'Someone applied to join', 'New applications are waiting on the Applicants page.');
    perform app.audit('hr', 'hr.application_parent_agreed', null, a.application_id, a.department_id, null);
    return jsonb_build_object('state', 'agreed', 'name', app.first_name(a.display_name));
  end if;
  select member_id into v_member from public.members where email_lower = a.email_lower and status in ('invited', 'active');
  if v_member is not null then
    perform app.tell_recruiters(a.department_id, 'hr.application_consent_withdrawn', 'A parent withdrew consent', 'For someone under 18 who was accepted. Their application is deleted, but their invitation or account is not. Check Members: ' || v_member || '.');
  end if;
  perform app.delete_application(a.application_id, 'parent said no');
  return jsonb_build_object('state', 'refused', 'name', app.first_name(a.display_name));
end $$;

-- ---------------------------------------------------------------------------
-- HR's side
-- ---------------------------------------------------------------------------
-- Everything the Applicants page needs. Contact details and answers come one person at a time.
create or replace function api.recruitment()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_all boolean := app.recruits_everywhere(); v_depts text[];
begin
  select coalesce(array_agg(d.department_id), '{}') into v_depts from public.departments d where app.recruits_for(d.department_id);
  perform app.require(v_all or cardinality(v_depts) > 0 or exists (select 1 from public.recruitment_interviewers i where i.member_id = v_me)
                      or exists (select 1 from public.interview_slots s where s.member_id = v_me), 'RECRUITMENT_NOT_AUTHORISED');
  return jsonb_build_object('canManageRounds', v_all, 'departments', to_jsonb(v_depts),
    'people', case when cardinality(v_depts) > 0 then (select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name) order by m.display_name) from public.members m where m.status = 'active') else '[]'::jsonb end,
    'rounds', coalesce((select jsonb_agg(jsonb_build_object('roundId', r.round_id, 'name', r.name, 'departmentIds', to_jsonb(r.department_ids), 'opensOn', r.opens_on, 'closesOn', r.closes_on,
        'open', app.round_open(r), 'closedEarly', r.closed_early_at is not null, 'deleteOn', (app.round_closed_on(r) + interval '6 months')::date,
        'waitingForParent', (select count(*) from public.applications a where a.round_id = r.round_id and a.consent_status = 'waiting' and a.department_id = any (v_depts)),
        'interviewers', (select coalesce(jsonb_agg(jsonb_build_object('memberId', i.member_id, 'name', m.display_name, 'departmentId', i.department_id) order by m.display_name), '[]'::jsonb)
                           from public.recruitment_interviewers i join public.members m using (member_id) where i.round_id = r.round_id and (i.member_id = v_me or i.department_id = any (v_depts))),
        'slots', (select coalesce(jsonb_agg(jsonb_build_object('slotId', s.slot_id, 'departmentId', s.department_id, 'memberId', s.member_id, 'name', m.display_name, 'startsAt', s.starts_at, 'endsAt', s.ends_at, 'link', s.link, 'applicationId', s.application_id) order by s.starts_at), '[]'::jsonb)
                    from public.interview_slots s join public.members m using (member_id) where s.round_id = r.round_id and (s.application_id is not null or s.starts_at > now()) and (s.member_id = v_me or s.department_id = any (v_depts))),
        'applications', (select coalesce(jsonb_agg(jsonb_build_object('applicationId', a.application_id, 'name', a.display_name, 'city', a.city, 'departmentId', a.department_id, 'under18', a.age_band = 'under_18',
              'appliedAt', a.created_at, 'stage', app.application_stage(a), 'outcome', a.outcome, 'decidedAt', a.decided_at, 'interviewAt', s.starts_at, 'interviewer', m.display_name,
              'decideBy', case when app.application_stage(a) = 'decision' then s.ends_at + interval '5 days' end,
              'scorecards', (select count(*) from public.application_scores x where x.application_id = a.application_id),
              'scoredByMe', exists (select 1 from public.application_scores x where x.application_id = a.application_id and x.member_id = v_me),
              'joined', app.application_joined(a),
              'invited', exists (select 1 from public.members k where k.email_lower = a.email_lower and k.status = 'invited')) order by a.created_at), '[]'::jsonb)
            from public.applications a left join public.interview_slots s on s.application_id = a.application_id left join public.members m on m.member_id = s.member_id
           where a.round_id = r.round_id and app.application_access(a) is not null)) order by r.opens_on desc, r.created_at desc)
      from public.recruitment_rounds r
     where r.department_ids && v_depts or v_all
        or exists (select 1 from public.recruitment_interviewers i where i.round_id = r.round_id and i.member_id = v_me)
        or exists (select 1 from public.interview_slots s where s.round_id = r.round_id and s.member_id = v_me)), '[]'::jsonb));
end $$;

-- One application, recorded in the audit log. An interviewer gets no email address. Scorecards: your
-- own always; the others' once you have filled in yours or, for HR and the Council, once two are in.
create or replace function api.recruitment_application(p_application_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); a public.applications; v_access text; v_count int; v_mine boolean; v_see boolean;
begin
  perform app.rate_limit('application_open', 200, interval '1 hour');
  select * into a from public.applications where application_id = p_application_id;
  v_access := app.application_access(a);
  perform app.require(v_access is not null, 'APPLICATION_NOT_FOUND');
  select count(*), coalesce(bool_or(member_id = v_me), false) into v_count, v_mine from public.application_scores where application_id = a.application_id;
  v_see := v_access = 'manage' and (v_mine or v_count >= 2);
  perform app.audit('hr', 'hr.application_opened', null, a.application_id, a.department_id, null);
  return jsonb_build_object('applicationId', a.application_id, 'access', v_access, 'name', a.display_name, 'city', a.city, 'ageBand', a.age_band, 'why', a.why, 'workLink', a.work_link,
      'consent', a.consent_status, 'othersHidden', not v_see and v_count > v_mine::int, 
      'scores', (select coalesce(jsonb_agg(jsonb_build_object('name', m.display_name, 'mine', x.member_id = v_me, 'motivation', x.motivation, 'skills', x.skills, 'communication', x.communication,
                   'reliability', x.reliability, 'recommend', x.recommend, 'note', x.note) order by x.member_id <> v_me, m.display_name), '[]'::jsonb)
                   from public.application_scores x join public.members m using (member_id) where x.application_id = a.application_id and (v_see or x.member_id = v_me)))
    || case when v_access = 'manage' then jsonb_build_object('email', a.email_lower,
      'emails', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'sentAt', e.sent_at, 'failed', e.sent_at is null and e.failures > 0) order by e.created_at), '[]'::jsonb) from public.application_emails e where e.application_id = a.application_id)) else '{}'::jsonb end;
end $$;

-- Open a round, or change its name, departments and dates. One round is open at a time.
create or replace function api.recruitment_save_round(p_round_id text, p_name text, p_department_ids text[], p_opens_on date, p_closes_on date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_id text := p_round_id; v_name text; v_depts text[] := array(select distinct unnest(p_department_ids)); v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform app.require(app.recruits_everywhere(), 'RECRUITMENT_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform pg_advisory_xact_lock(hashtext('recruitment_rounds'));
  v_name := app.clean_text(p_name, 3, 80, 'ROUND_NAME_REQUIRED');
  perform app.require(cardinality(v_depts) between 1 and 30 and (select count(*) from public.departments where department_id = any (v_depts) and status = 'active') = cardinality(v_depts), 'ROUND_DEPARTMENTS_REQUIRED');
  perform app.require(p_opens_on is not null and p_closes_on >= p_opens_on and p_closes_on >= v_today and p_closes_on <= p_opens_on + 90, 'ROUND_DATES_INVALID');
  perform app.require(not exists (select 1 from public.recruitment_rounds r where r.round_id is distinct from p_round_id and r.closed_early_at is null
                                    and daterange(r.opens_on, r.closes_on, '[]') && daterange(p_opens_on, p_closes_on, '[]')), 'ROUND_OVERLAPS');
  if v_id is null then
    insert into public.recruitment_rounds (name, department_ids, opens_on, closes_on, created_by_member_id) values (v_name, v_depts, p_opens_on, p_closes_on, v_me) returning round_id into v_id;
  else
    perform app.require(not exists (select 1 from public.applications a where a.round_id = v_id and not (a.department_id = any (v_depts))), 'ROUND_DEPARTMENT_IN_USE');
    -- A closed round stays closed: its deletion date has been promised.
    update public.recruitment_rounds r set name = v_name, department_ids = v_depts, opens_on = p_opens_on, closes_on = p_closes_on
     where round_id = v_id and closed_early_at is null and closes_on >= v_today;
    perform app.require(found, 'ROUND_CLOSED');
  end if;
  perform app.audit('hr', case when p_round_id is null then 'hr.recruitment_round_opened' else 'hr.recruitment_round_changed' end, null, v_id, null, null,
                    jsonb_build_object('departmentIds', v_depts, 'opensOn', p_opens_on, 'closesOn', p_closes_on));
  return jsonb_build_object('ok', true, 'roundId', v_id);
end $$;

-- Stop taking applications now. The people already in it carry on.
create or replace function api.recruitment_close_round(p_round_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.recruits_everywhere(), 'RECRUITMENT_NOT_AUTHORISED');
  update public.recruitment_rounds set closed_early_at = now() where round_id = p_round_id and closed_early_at is null and closes_on >= (now() at time zone 'Asia/Kolkata')::date;
  perform app.require(found, 'ROUND_CLOSED');
  perform app.audit('hr', 'hr.recruitment_round_closed', null, p_round_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.recruitment_set_interviewer(p_round_id text, p_department_id text, p_member_id text, p_on boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); r public.recruitment_rounds;
begin
  perform app.require(app.recruits_for(p_department_id), 'RECRUITMENT_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into r from public.recruitment_rounds where round_id = p_round_id;
  perform app.require(p_department_id = any (r.department_ids), 'ROUND_DEPARTMENTS_REQUIRED');
  if p_on then
    perform app.require(exists (select 1 from public.members where member_id = p_member_id and status = 'active'), 'INTERVIEWER_NOT_ACTIVE');
    insert into public.recruitment_interviewers values (p_round_id, p_department_id, p_member_id) on conflict do nothing;
    if found and p_member_id <> v_me then
      perform app.notify(p_member_id, 'hr', 'hr.interviewer_added', 'You’re an interviewer', 'For ' || r.name || '. Open Applicants and add the times you are free.', 'recruitment', p_round_id);
    end if;
  else
    -- Booked interviews stay theirs; free times go.
    delete from public.recruitment_interviewers where round_id = p_round_id and department_id = p_department_id and member_id = p_member_id;
    delete from public.interview_slots where round_id = p_round_id and department_id = p_department_id and member_id = p_member_id and application_id is null;
  end if;
  perform app.audit('hr', 'hr.interviewer_changed', p_member_id, p_round_id, p_department_id, null, jsonb_build_object('on', p_on));
  return jsonb_build_object('ok', true);
end $$;

-- An interviewer's own free times. Times that overlap one they already have are refused.
create or replace function api.recruitment_add_times(p_round_id text, p_department_id text, p_starts timestamptz[], p_minutes int, p_link text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_link text; t timestamptz; v_end timestamptz;
begin
  perform app.require(exists (select 1 from public.recruitment_interviewers where round_id = p_round_id and department_id = p_department_id and member_id = v_me), 'INTERVIEWER_ONLY');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(cardinality(p_starts) between 1 and 40 and p_minutes in (15, 20, 30, 45, 60), 'INTERVIEW_TIMES_INVALID');
  v_link := app.https_url_or_null(p_link, 'INTERVIEW_LINK_REQUIRED');
  perform app.require(v_link is not null, 'INTERVIEW_LINK_REQUIRED');
  perform pg_advisory_xact_lock(hashtext('interview:' || v_me));
  foreach t in array p_starts loop
    v_end := t + make_interval(mins => p_minutes);
    perform app.require(t > now() + interval '12 hours' and t < now() + interval '90 days', 'INTERVIEW_TIMES_INVALID');
    perform app.require(not exists (select 1 from public.interview_slots s where s.member_id = v_me and s.starts_at < v_end and s.ends_at > t), 'INTERVIEW_TIMES_OVERLAP');
    insert into public.interview_slots (round_id, department_id, member_id, starts_at, ends_at, link) values (p_round_id, p_department_id, v_me, t, v_end, v_link);
  end loop;
  return jsonb_build_object('ok', true, 'added', cardinality(p_starts));
end $$;

-- Take a time away. If someone had chosen it, they are asked to choose again.
create or replace function api.recruitment_remove_time(p_slot_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_app text; s public.interview_slots;
begin
  select application_id into v_app from public.interview_slots where slot_id = p_slot_id;
  perform 1 from public.applications where application_id = v_app for update;
  select * into s from public.interview_slots where slot_id = p_slot_id for update;
  perform app.require(s.slot_id is not null and (s.member_id = v_me or app.recruits_for(s.department_id)), 'INTERVIEW_TIME_GONE');
  perform app.require(s.application_id is not distinct from v_app and (s.application_id is null or s.starts_at > now()), 'INTERVIEW_TIME_GONE');
  delete from public.interview_slots where slot_id = s.slot_id;
  if v_app is not null then
    perform app.queue_application_email(v_app, 'choose_again');
    if s.member_id <> v_me then
      perform app.notify(s.member_id, 'hr', 'hr.interview_freed', 'An interview is off', 'HR cancelled your interview on ' || app.slot_line(s.starts_at) || '.', 'recruitment');
    end if;
  end if;
  perform app.audit('hr', 'hr.interview_time_removed', null, coalesce(v_app, s.slot_id), s.department_id, null, jsonb_build_object('booked', v_app is not null));
  return jsonb_build_object('ok', true);
end $$;

-- shortlist, missed (did not come: offer another time), accept, reject (with the message they get).
create or replace function api.recruitment_decide(p_application_id text, p_decision text, p_message text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); a public.applications; v_stage text; v_body text; s public.interview_slots;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into a from public.applications where application_id = p_application_id for update;
  perform app.require(coalesce(app.application_access(a), '') = 'manage', 'APPLICATION_NOT_FOUND');
  v_stage := app.application_stage(a);
  if p_decision = 'shortlist' and v_stage = 'new' then
    update public.applications set status = 'shortlisted' where application_id = a.application_id;
    perform app.queue_application_email(a.application_id, 'choose_time');
  elsif p_decision = 'missed' and v_stage = 'decision' then
    update public.interview_slots set application_id = null where application_id = a.application_id;
    perform app.queue_application_email(a.application_id, 'choose_again');
  elsif p_decision = 'accept' and v_stage = 'decision' then
    perform app.require((select count(*) from public.application_scores where application_id = a.application_id) >= 2, 'TWO_SCORECARDS_REQUIRED');
    update public.applications set status = 'closed', outcome = 'accepted', decided_by_member_id = v_me, decided_at = now() where application_id = a.application_id;
    if not app.recruits_everywhere() then
      perform app.tell_recruiters(a.department_id, 'hr.application_accepted', 'An applicant was accepted', 'Open Applicants to invite them as a member.');
    end if;
  elsif p_decision = 'reject' and v_stage in ('new', 'shortlisted', 'interview', 'decision') then
    v_body := btrim(regexp_replace(coalesce(p_message, ''), '[\x00-\x09\x0b-\x1f\x7f]', '', 'g'));   -- line breaks stay
    perform app.require(length(v_body) between 30 and 1500, 'REJECTION_MESSAGE_REQUIRED');
    for s in select * from public.interview_slots where application_id = a.application_id and starts_at > now() for update loop
      update public.interview_slots set application_id = null where slot_id = s.slot_id;
      perform app.notify(s.member_id, 'hr', 'hr.interview_freed', 'An interview is off', 'HR closed the application. Your time on ' || app.slot_line(s.starts_at) || ' is free again.', 'recruitment');
    end loop;
    update public.applications set status = 'closed', outcome = 'rejected', decided_by_member_id = v_me, decided_at = now() where application_id = a.application_id;
    perform app.queue_application_email(a.application_id, 'rejected', v_body);
  else
    perform app.require(false, 'APPLICATION_MOVED_ON');
  end if;
  perform app.audit('hr', 'hr.application_' || p_decision, null, a.application_id, a.department_id, null, jsonb_build_object('from', v_stage));
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.recruitment_score(p_application_id text, p_motivation int, p_skills int, p_communication int, p_reliability int, p_recommend text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); a public.applications;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into a from public.applications where application_id = p_application_id for update;
  perform app.require(app.application_access(a) is not null, 'APPLICATION_NOT_FOUND');
  perform app.require(a.status <> 'closed', 'APPLICATION_MOVED_ON');
  perform app.require(coalesce(p_motivation between 1 and 5 and p_skills between 1 and 5 and p_communication between 1 and 5 and p_reliability between 1 and 5 and p_recommend in ('yes', 'maybe', 'no'), false), 'SCORECARD_INCOMPLETE');
  insert into public.application_scores (application_id, member_id, motivation, skills, communication, reliability, recommend, note)
  values (a.application_id, v_me, p_motivation, p_skills, p_communication, p_reliability, p_recommend, nullif(app.clean_text(p_note, 0, 1000, 'SCORECARD_NOTE_LONG'), ''))
  on conflict (application_id, member_id) do update set motivation = excluded.motivation, skills = excluded.skills, communication = excluded.communication,
    reliability = excluded.reliability, recommend = excluded.recommend, note = excluded.note, updated_at = now();
  perform app.audit('hr', 'hr.application_scored', null, a.application_id, a.department_id, null);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- For the mailer only
-- ---------------------------------------------------------------------------
create or replace function app.application_emails_due(p_limit int default 20)
returns table (email_id text, kind text, email text, first_name text, round_name text, department_name text, closes_on date, starts_at timestamptz, minutes int, link text, body text)
language sql stable security definer set search_path = '' as $$
  select e.email_id, e.kind, case when e.kind like 'parent%' then a.parent_email else a.email_lower end, app.first_name(a.display_name), r.name, d.name, r.closes_on,
         s.starts_at, (extract(epoch from s.ends_at - s.starts_at) / 60)::int, s.link, e.body
    from public.application_emails e join public.applications a using (application_id) join public.recruitment_rounds r using (round_id) join public.departments d on d.department_id = a.department_id
    left join public.interview_slots s on s.application_id = a.application_id
   where e.sent_at is null and e.failures < 5 and (e.failed_at is null or e.failed_at < now() - interval '6 hours')
     and case when e.kind like 'parent%' then a.consent_status = 'waiting'
              when e.kind = 'booked' then s.starts_at > now()
              -- Nothing to choose from yet: it waits until an interviewer adds a time.
              when e.kind like 'choose%' then a.status = 'shortlisted' and s.slot_id is null and exists (select 1 from public.interview_slots f
                     where f.round_id = a.round_id and f.department_id = a.department_id and f.application_id is null and f.starts_at > now() + interval '12 hours')
              else true end
   order by e.kind not in ('parent', 'choose_time', 'choose_again', 'booked'), e.created_at
   -- Gmail allows about 500 a day for everything the portal sends.
   limit greatest(0, least(p_limit, 50, 300 - (select count(*) from public.application_emails x where x.sent_at > now() - interval '24 hours')))
$$;

-- Makes the code for one email to a parent. It is returned once and never stored.
create or replace function app.application_consent_start(p_email_id text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_code text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.application_consent_links (code_hash, application_id, parent_email)
  select sha256(convert_to(v_code, 'UTF8')), a.application_id, a.parent_email from public.application_emails e join public.applications a using (application_id)
   where e.email_id = p_email_id and e.kind like 'parent%' and a.parent_email is not null;
  perform app.require(found, 'APPLICATION_NOT_FOUND');
  return v_code;
end $$;

create or replace function app.application_email_done(p_email_id text, p_ok boolean, p_error text default null)
returns void language sql volatile security definer set search_path = '' as $$
  update public.application_emails set sent_at = case when p_ok then now() end, failed_at = case when p_ok then failed_at else now() end,
         failures = failures + (not p_ok)::int, error_code = case when p_ok then null else left(coalesce(p_error, 'unknown'), 60) end
   where email_id = p_email_id
$$;

-- ---------------------------------------------------------------------------
-- The clock: one reminder to a parent after 3 days, and deletion
-- ---------------------------------------------------------------------------
create or replace function app.recruitment_tick()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r record; v_deleted int := 0; v_failed int := 0;
begin
  for r in select a.application_id from public.applications a
            where a.consent_status = 'waiting'
              and (select max(e.sent_at) from public.application_emails e where e.application_id = a.application_id and e.kind = 'parent') < now() - interval '3 days'
              and not exists (select 1 from public.application_emails e where e.application_id = a.application_id and (e.kind = 'parent_reminder' or e.sent_at is null)) loop
    perform app.queue_application_email(r.application_id, 'parent_reminder');
  end loop;
  -- No answer from a parent in 30 days, or 6 months after the round closed and they did not join.
  for r in select a.application_id, a.consent_status from public.applications a join public.recruitment_rounds x using (round_id)
            where (a.consent_status = 'waiting' and a.created_at < now() - interval '30 days')
               or ((app.round_closed_on(x) + interval '6 months')::date <= (now() at time zone 'Asia/Kolkata')::date and not app.application_joined(a))
            order by a.created_at limit 500 loop
    begin
      perform app.delete_application(r.application_id, case when r.consent_status = 'waiting' then 'no consent' else '6 months after the round' end);
      v_deleted := v_deleted + 1;
    exception when others then v_failed := v_failed + 1; raise warning 'deletion failed for %: %', r.application_id, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('deleted', v_deleted, 'failed', v_failed);
end $$;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('kitab-recruitment-tick', '25 * * * *', 'select app.recruitment_tick()');
  end if;
end $do$;

-- ---------------------------------------------------------------------------
-- Needs you: late answers, added to api.my_needs in place (the pattern of 20261215009000), because
-- other migrations have patched it too. It fails if the last line is no longer there.
-- ---------------------------------------------------------------------------
do $do$
declare v_def text := replace(pg_get_functiondef('api.my_needs()'::regprocedure), E'\r', ''); v_new text;
begin
  v_new := regexp_replace(v_def, '\n  return v_out;\s+end', $new$
  -- Applicants whose interview was more than 5 days ago and who have no answer (api.recruitment_decide).
  select count(*), min(s.ends_at + interval '5 days') into v_n, v_oldest
    from public.applications a join public.interview_slots s using (application_id)
   where a.status = 'shortlisted' and s.ends_at < now() - interval '5 days' and app.recruits_for(a.department_id);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'recruitment', 'count', v_n, 'oldestAt', v_oldest); end if;

  return v_out;
end$new$);
  if v_new = v_def then raise exception 'api.my_needs has changed: late answers were not added'; end if;
  execute v_new;
end $do$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname in ('recruits_everywhere', 'recruits_for', 'round_open', 'round_closed_on', 'application_stage', 'application_access', 'application_joined', 'tell_recruiters',
                     'queue_application_email', 'slot_line', 'delete_application', 'applicant_email', 'my_live_application', 'application_emails_due', 'application_consent_start',
                     'application_email_done', 'recruitment_tick'))
               or (n.nspname = 'api' and (p.proname like 'recruitment%' or p.proname like 'application%' or p.proname in ('apply_to_join', 'my_application'))) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'api' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
-- The only ones without a sign-in: is a round open, and a parent's private link.
grant execute on function api.recruitment_open(), api.application_consent_view(text), api.application_consent_answer(text, boolean, text, boolean) to anon;
