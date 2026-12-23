-- =============================================================================
-- Volunteer Portal, step 1: volunteer accounts, sign-up and the approval list (owner, 23 Dec 2026).
-- Spec: docs/VOLUNTEER-PORTAL.md.
--  - A volunteer is NOT a member: no row in public.members, so app.current_member_id() stays null
--    and every rule and function made for members keeps refusing them.
--  - Nobody reads these tables directly. Every read and write is one of the api.* functions below.
--  - Sign-up is off (volunteer_settings.signup_open) until a lawyer has checked the consent steps
--    and the consent email exists. It is one setting, so it can be switched without a deploy.
--  - A parent's answer cannot be recorded yet: that comes with the consent email.
-- =============================================================================

-- Volunteer accounts can sign in, so this list is now for active members only.
alter policy role_groups_read on public.role_groups using (app.is_active_member());

create table public.volunteer_settings (
  only_row           boolean primary key default true check (only_row),
  signup_open        boolean not null default false,
  guidelines_version text not null default '2026-12' check (length(guidelines_version) between 1 and 20),
  consent_days       int not null default 7 check (consent_days between 1 and 30)
);
insert into public.volunteer_settings default values;

create table public.volunteers (
  volunteer_id         text primary key default app.new_id('VOL-', 10),
  auth_user_id         uuid not null unique references auth.users(id),
  display_name         text not null check (length(display_name) between 2 and 80),
  city                 text not null check (length(city) between 2 and 60),
  area                 text not null check (length(area) between 2 and 80),
  heard_from           text not null check (heard_from in ('friend', 'social', 'college', 'drive', 'other')),
  is_minor             boolean not null,
  status               text not null default 'waiting' check (status in ('waiting', 'approved', 'declined', 'paused')),
  -- email_given: the parent's address is saved, and no answer is in yet.
  consent_status       text not null check (consent_status in ('not_needed', 'needed', 'email_given', 'agreed', 'refused')),
  -- The last day an under-18 may join drives without an answer. Set when they are approved.
  consent_due_on       date,
  guidelines_version   text not null,
  guidelines_agreed_at timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  decided_by_member_id text references public.members(member_id),
  decided_at           timestamptz,
  decision_reason      text check (length(decision_reason) <= 500),
  check (is_minor = (consent_status <> 'not_needed'))
);
create index volunteers_by_status on public.volunteers (status, created_at);
comment on table public.volunteers is 'On-field volunteers who signed up themselves. Separate from public.members. Contact details are in volunteer_private.';

create table public.volunteer_private (
  volunteer_id         text primary key references public.volunteers(volunteer_id) on delete cascade,
  email_lower          text not null unique check (email_lower = lower(email_lower)),
  phone                text check (phone ~ '^\+91[6-9][0-9]{9}$'),
  parent_email         text check (parent_email = lower(parent_email) and parent_email <> email_lower),
  parent_email_changes int not null default 0
);
comment on table public.volunteer_private is 'Volunteers'' contact details. Staff open them one person at a time with api.volunteer_contact, which records who looked.';

alter table public.volunteer_settings enable row level security;
alter table public.volunteers enable row level security;
alter table public.volunteer_private enable row level security;
revoke all on public.volunteer_settings, public.volunteers, public.volunteer_private from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Who may do what
-- ---------------------------------------------------------------------------
-- manage: HR and the heads of Volunteer Management. They approve, and they see a parent's email.
-- read:   Integrated Operations, Campaigns leadership (app.has_role answers for both), the
--         Executive Council and the Managing Trustee.
create or replace function app.volunteer_access()
returns text language sql stable security definer set search_path = '' as $$
  select case
    when app.has_role('hr_admin') or app.has_role_group('department_head', 'volunteer_management') then 'manage'
    when app.has_role('integrated_operations') or app.has_role('integrated_operations_director') or app.has_role_group('board') then 'read'
  end
$$;

create or replace function app.current_volunteer_id()
returns text language sql stable security definer set search_path = '' as $$
  select v.volunteer_id from public.volunteers v
   where v.auth_user_id = auth.uid() and not exists (select 1 from public.members m where m.auth_user_id = auth.uid())
$$;

-- May this volunteer take part in a drive on this day? Step 2 asks this before every sign-up.
create or replace function app.volunteer_can_join(p_volunteer_id text, p_drive_on date)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select v.status = 'approved' and case v.consent_status
             when 'not_needed' then true
             when 'agreed' then true
             when 'refused' then false
             else p_drive_on <= v.consent_due_on and (now() at time zone 'Asia/Kolkata')::date <= v.consent_due_on
           end
      from public.volunteers v where v.volunteer_id = p_volunteer_id), false)
$$;

revoke all on function app.volunteer_access(), app.current_volunteer_id(), app.volunteer_can_join(text, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The volunteer's own side
-- ---------------------------------------------------------------------------
create or replace function api.my_volunteer()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_member boolean; v jsonb;
begin
  perform app.require(v_uid is not null, 'NOT_SIGNED_IN');
  v_member := exists (select 1 from public.members where auth_user_id = v_uid);
  select jsonb_build_object('volunteerId', o.volunteer_id, 'name', o.display_name, 'city', o.city, 'area', o.area,
           'status', o.status, 'under18', o.is_minor, 'consent', o.consent_status, 'consentDueOn', o.consent_due_on,
           'askedAt', o.created_at, 'parentEmail', p.parent_email)
    into v
    from public.volunteers o join public.volunteer_private p using (volunteer_id)
   where o.volunteer_id = app.current_volunteer_id();
  return jsonb_build_object('ok', true, 'volunteer', v,
    'signupOpen', not v_member and (select signup_open from public.volunteer_settings),
    'consentDays', (select consent_days from public.volunteer_settings));
end $$;

create or replace function api.volunteer_sign_up(p_name text, p_adult boolean, p_phone text, p_city text, p_area text, p_heard text, p_promise boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_user record; v_set public.volunteer_settings; v_id text; v_phone text;
begin
  perform app.require(v_uid is not null, 'NOT_SIGNED_IN');
  select * into v_set from public.volunteer_settings;
  perform app.require(v_set.signup_open, 'VOLUNTEER_SIGNUP_CLOSED');
  select lower(u.email) as email, u.email_confirmed_at, coalesce(u.raw_app_meta_data ->> 'provider', '') as provider
    into v_user from auth.users u where u.id = v_uid;
  perform app.require(v_user.email_confirmed_at is not null and v_user.provider = 'google', 'GOOGLE_VERIFIED_EMAIL_REQUIRED');
  -- One account type each. This also covers past members and people with an open invitation.
  perform app.require(not exists (select 1 from public.members m where m.auth_user_id = v_uid or m.email_lower = v_user.email), 'VOLUNTEER_IS_MEMBER');
  perform app.require(not exists (select 1 from public.volunteers where auth_user_id = v_uid), 'VOLUNTEER_ALREADY_ASKED');

  perform app.require(p_adult is not null, 'VOLUNTEER_AGE_REQUIRED');
  perform app.require(p_promise, 'VOLUNTEER_PROMISE_REQUIRED');
  perform app.require(p_heard in ('friend', 'social', 'college', 'drive', 'other'), 'VOLUNTEER_HEARD_REQUIRED');
  if p_adult then
    v_phone := regexp_replace(coalesce(p_phone, ''), '[\s()-]', '', 'g');
    perform app.require(v_phone ~ '^(\+?91)?[6-9][0-9]{9}$', 'VOLUNTEER_PHONE_INVALID');
    v_phone := '+91' || right(v_phone, 10);
  end if;  -- Under 18: no phone number is kept before a parent agrees, even if one is sent.

  insert into public.volunteers (auth_user_id, display_name, city, area, heard_from, is_minor, consent_status, guidelines_version)
  values (v_uid, app.clean_text(p_name, 2, 80, 'VOLUNTEER_NAME_INVALID'), app.clean_text(p_city, 2, 60, 'VOLUNTEER_AREA_INVALID'),
          app.clean_text(p_area, 2, 80, 'VOLUNTEER_AREA_INVALID'), p_heard, not p_adult,
          case when p_adult then 'not_needed' else 'needed' end, v_set.guidelines_version)
  returning volunteer_id into v_id;
  insert into public.volunteer_private (volunteer_id, email_lower, phone) values (v_id, v_user.email, v_phone);
  perform app.audit('volunteers', 'volunteers.asked_to_join', null, v_id, null, null, jsonb_build_object('under18', not p_adult));
  return api.my_volunteer();
end $$;

create or replace function api.volunteer_set_parent_email(p_email text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id(); v public.volunteers; v_private public.volunteer_private;
        v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  select * into v from public.volunteers where volunteer_id = v_id for update;
  select * into v_private from public.volunteer_private where volunteer_id = v_id for update;
  perform app.require(v.consent_status in ('needed', 'email_given') and v.status <> 'declined', 'VOLUNTEER_CONSENT_NOT_OPEN');
  perform app.require(length(v_email) <= 254 and v_email ~ '^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$', 'VOLUNTEER_PARENT_EMAIL_INVALID');
  perform app.require(v_email <> v_private.email_lower, 'VOLUNTEER_PARENT_EMAIL_OWN');
  if v_email is distinct from v_private.parent_email then
    perform app.require(v_private.parent_email_changes < 5, 'VOLUNTEER_PARENT_EMAIL_LIMIT');
    update public.volunteer_private set parent_email = v_email, parent_email_changes = parent_email_changes + 1 where volunteer_id = v_id;
    update public.volunteers set consent_status = 'email_given', updated_at = now() where volunteer_id = v_id;
    perform app.audit('volunteers', 'volunteers.parent_email_given', null, v_id, null, null, '{}'::jsonb);
  end if;
  return api.my_volunteer();
end $$;

-- ---------------------------------------------------------------------------
-- The team's side
-- ---------------------------------------------------------------------------
create or replace function api.volunteer_directory()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_access text := app.volunteer_access();
begin
  perform app.require(v_access is not null, 'VOLUNTEERS_NOT_AUTHORISED');
  return jsonb_build_object('access', v_access, 'signupOpen', (select signup_open from public.volunteer_settings),
    'volunteers', coalesce((
      select jsonb_agg(jsonb_build_object('volunteerId', v.volunteer_id, 'name', v.display_name, 'city', v.city, 'area', v.area,
               'heard', v.heard_from, 'status', v.status, 'under18', v.is_minor, 'consent', v.consent_status,
               'consentDueOn', v.consent_due_on, 'askedAt', v.created_at, 'decidedBy', m.display_name,
               'decidedAt', v.decided_at, 'reason', v.decision_reason) order by v.created_at, v.volunteer_id)
        from public.volunteers v left join public.members m on m.member_id = v.decided_by_member_id), '[]'::jsonb));
end $$;

create or replace function api.volunteer_contact(p_volunteer_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_access text := app.volunteer_access(); v public.volunteer_private;
begin
  perform app.require(v_access is not null, 'VOLUNTEERS_NOT_AUTHORISED');
  perform app.rate_limit('volunteer_contact', 60, interval '1 hour');
  select * into v from public.volunteer_private where volunteer_id = p_volunteer_id;
  perform app.require(found, 'VOLUNTEER_NOT_FOUND');
  perform app.audit('volunteers', 'volunteers.contact_opened', null, p_volunteer_id, null, null, '{}'::jsonb);
  return jsonb_build_object('email', v.email_lower, 'phone', v.phone)
      || case when v_access = 'manage' then jsonb_build_object('parentEmail', v.parent_email) else '{}'::jsonb end;
end $$;

-- approve (from waiting or declined), decline, pause, resume.
create or replace function api.volunteer_decide(p_volunteer_id text, p_decision text, p_reason text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.volunteers; v_reason text; v_to text;
begin
  perform app.require(app.volunteer_access() = 'manage', 'VOLUNTEERS_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.volunteers where volunteer_id = p_volunteer_id for update;
  perform app.require(found, 'VOLUNTEER_NOT_FOUND');
  v_to := case
    when p_decision = 'approve' and v.status in ('waiting', 'declined') then 'approved'
    when p_decision = 'decline' and v.status = 'waiting' then 'declined'
    when p_decision = 'pause' and v.status = 'approved' then 'paused'
    when p_decision = 'resume' and v.status = 'paused' then 'approved' end;
  perform app.require(v_to is not null, 'VOLUNTEER_DECISION_STALE');
  perform app.require(v_to <> 'approved' or v.consent_status <> 'refused', 'VOLUNTEER_PARENT_REFUSED');
  if p_decision in ('decline', 'pause') then v_reason := app.clean_text(p_reason, 5, 500, 'VOLUNTEER_REASON_REQUIRED'); end if;
  update public.volunteers
     set status = v_to, decided_by_member_id = v_me, decided_at = now(), decision_reason = v_reason, updated_at = now(),
         -- The days to get consent start at the first approval, and pausing does not restart them.
         consent_due_on = case when v_to = 'approved' and is_minor and consent_due_on is null
                               then (now() at time zone 'Asia/Kolkata')::date + (select consent_days from public.volunteer_settings)
                               else consent_due_on end
   where volunteer_id = p_volunteer_id;
  perform app.audit('volunteers', 'volunteers.' || p_decision, null, p_volunteer_id, null, v_reason, jsonb_build_object('from', v.status, 'to', v_to));
  return jsonb_build_object('ok', true, 'status', v_to);
end $$;

do $$ declare f text; begin
  foreach f in array array['api.my_volunteer()', 'api.volunteer_sign_up(text, boolean, text, text, text, text, boolean)',
    'api.volunteer_set_parent_email(text)', 'api.volunteer_directory()', 'api.volunteer_contact(text)', 'api.volunteer_decide(text, text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
