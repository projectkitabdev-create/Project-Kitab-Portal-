-- =============================================================================
-- Volunteer Portal, step 4: a parent's consent, notifications, hours corrections and the team's
-- overview (owner, 23 Dec 2026). Spec: docs/VOLUNTEER-PORTAL.md.
--  - The hourly mailer (integrations/invite-emails) emails the parent a private link. Only a hash of
--    the link's code is kept. The page needs no sign-in and learns only the volunteer's first name.
--  - app.volunteer_tick() runs every 15 minutes: drive reminders, the lock after the consent days,
--    and deletion. Deleting a volunteer removes the account and everything about them; the audit log
--    keeps only their ID.
--  - Volunteers get their own notices and devices. The members' tables are not touched.
-- =============================================================================

alter table public.volunteers
  add column consent_locked_at timestamptz,
  add column delete_on         date,
  add column notify_drives     boolean not null default true;

-- ---------------------------------------------------------------------------
-- 1. Notices to volunteers, and their phones
-- ---------------------------------------------------------------------------
create table public.volunteer_notices (
  notice_id    text primary key default app.new_id('VNT-', 16),
  volunteer_id text not null references public.volunteers(volunteer_id) on delete cascade,
  kind         text not null check (length(kind) <= 40),
  ref          text not null default '' check (length(ref) <= 120),
  title        text not null check (length(title) <= 120),
  body         text not null check (length(body) <= 320),
  drive_id     text references public.drives(drive_id) on delete cascade,
  created_at   timestamptz not null default now(),
  read_at      timestamptz
);
create index volunteer_notices_by_volunteer on public.volunteer_notices (volunteer_id, created_at desc);
-- Reminders are said once.
create unique index volunteer_notices_once on public.volunteer_notices (volunteer_id, kind, ref) where ref <> '';

create table public.volunteer_push (
  endpoint     text primary key check (length(endpoint) <= 1000
                 and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)/'),
  volunteer_id text not null references public.volunteers(volunteer_id) on delete cascade,
  p256dh       text not null check (p256dh ~ '^[A-Za-z0-9_-]{40,200}={0,2}$'),
  auth         text not null check (auth ~ '^[A-Za-z0-9_-]{10,100}={0,2}$'),
  created_at   timestamptz not null default now(),
  last_success_at timestamptz
);
create index volunteer_push_by_volunteer on public.volunteer_push (volunteer_id, created_at desc);

create or replace function app.volunteer_notify(p_volunteer_id text, p_kind text, p_title text, p_body text, p_drive_id text default null, p_ref text default '')
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.volunteer_notices (volunteer_id, kind, ref, title, body, drive_id)
  values (p_volunteer_id, p_kind, p_ref, left(p_title, 120), left(p_body, 320), p_drive_id)
  on conflict do nothing
$$;

-- As app.push_on_notification (migration 20261229000100), for volunteers.
create or replace function app.push_on_volunteer_notice()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from public.volunteer_push where volunteer_id = new.volunteer_id)
     -- "Drive reminders" off: reminders stay in the list. A cancelled or changed drive is always sent.
     or (new.kind in ('drive_reminder', 'briefing', 'hours') and not (select notify_drives from public.volunteers where volunteer_id = new.volunteer_id))
     or to_regnamespace('net') is null or to_regclass('vault.decrypted_secrets') is null then return new; end if;
  begin
    execute $q$select max(decrypted_secret) filter (where name = 'push_function_url'), max(decrypted_secret) filter (where name = 'push_shared_secret')
                 from vault.decrypted_secrets where name in ('push_function_url', 'push_shared_secret')$q$ into v_url, v_secret;
    if v_url is null or v_secret is null or v_url !~ '^https://' then return new; end if;
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
      using v_url, jsonb_build_object('volunteerNoticeId', new.notice_id), jsonb_build_object('Content-Type', 'application/json', 'X-Push-Secret', v_secret);
  exception when others then
    raise warning 'push not queued for %: %', new.notice_id, sqlerrm;
  end;
  return new;
end $$;
create trigger volunteer_notices_push after insert on public.volunteer_notices for each row execute function app.push_on_volunteer_notice();

create or replace function app.volunteer_drive_line(p_starts_at timestamptz, p_area text)
returns text language sql stable set search_path = '' as $$
  select to_char(p_starts_at at time zone 'Asia/Kolkata', 'FMDy FMDD Mon, FMHH12:MI am') || coalesce(', ' || p_area, '')
$$;

-- What happened to their account.
create or replace function app.tell_volunteer_about_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'approved' and old.status = 'paused' then
      perform app.volunteer_notify(new.volunteer_id, 'account', 'Welcome back', 'Your account is open again. You can join drives.');
    elsif new.status = 'approved' then
      perform app.volunteer_notify(new.volunteer_id, 'account', 'You’re in', 'The team approved your request. Choose your first drive.');
    elsif new.status = 'paused' then
      perform app.volunteer_notify(new.volunteer_id, 'account', 'Your account is paused', 'You can’t join drives for now, and your coming places were given up. Ask the team if you have a question.');
    elsif new.status = 'declined' then
      perform app.volunteer_notify(new.volunteer_id, 'account', 'We can’t offer you a place now', 'Thank you for asking to volunteer with Project Kitab.');
    end if;
  end if;
  if new.consent_status is distinct from old.consent_status then
    if new.consent_status = 'agreed' then
      perform app.volunteer_notify(new.volunteer_id, 'consent', 'Your parent or guardian agreed', 'Every drive is open to you now.');
    elsif new.consent_status = 'refused' then
      perform app.volunteer_notify(new.volunteer_id, 'consent', 'Your parent or guardian said no', 'Drives are locked, and your account will be deleted within a day.');
    end if;
  end if;
  return null;
end $$;
create trigger tell_volunteer_about_account after update of status, consent_status on public.volunteers
  for each row execute function app.tell_volunteer_about_account();

create or replace function app.tell_volunteer_place_opened()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_d public.drives;
begin
  select * into v_d from public.drives where drive_id = new.drive_id;
  perform app.volunteer_notify(new.volunteer_id, 'place', 'A place opened for you',
    'You’re going to "' || left(v_d.title, 80) || '", ' || app.volunteer_drive_line(v_d.starts_at, v_d.volunteer_area) || '. Can’t come? Give up your place in the app.', new.drive_id);
  return null;
end $$;
create trigger tell_volunteer_place_opened after update of standby on public.volunteer_signups
  for each row when (old.standby and not new.standby and old.status = 'going' and new.status = 'going') execute function app.tell_volunteer_place_opened();

create or replace function app.tell_volunteers_about_drive()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s record; v_name text := '"' || left(new.title, 80) || '"';
begin
  if not exists (select 1 from public.volunteer_signups where drive_id = new.drive_id and status = 'going') then return null; end if;
  if new.status = 'cancelled' and old.status = 'open' then
    for s in select volunteer_id from public.volunteer_signups where drive_id = new.drive_id and status = 'going' loop
      perform app.volunteer_notify(s.volunteer_id, 'cancelled', 'Drive cancelled', v_name || ' on ' || app.volunteer_drive_line(old.starts_at, new.volunteer_area) || ' is not happening.', new.drive_id);
    end loop;
  elsif new.status = 'completed' and old.status = 'open' then
    for s in select a.volunteer_id, a.outcome, a.hours from public.volunteer_attendance a where a.drive_id = new.drive_id loop
      perform app.volunteer_notify(s.volunteer_id, 'hours',
        case when s.outcome = 'counted' then trim_scale(s.hours) || case when s.hours = 1 then ' hour added' else ' hours added' end else 'This drive’s hours weren’t counted' end,
        case when s.outcome = 'counted' then 'Thank you for ' || v_name || '. Tell us how it went.'
             else 'You reached ' || v_name || ' more than 15 minutes late without telling us. If that’s wrong, report it in the app.' end, new.drive_id);
    end loop;
  elsif new.status = 'open' and new.starts_at > now() then
    if new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at or new.location is distinct from old.location then
      for s in select volunteer_id from public.volunteer_signups where drive_id = new.drive_id and status = 'going' and not standby loop
        perform app.volunteer_notify(s.volunteer_id, 'changed', 'Your drive has changed', v_name || ': ' || app.volunteer_drive_line(new.starts_at, new.volunteer_area) || '. Check your ticket for the time and place.', new.drive_id);
      end loop;
    end if;
    if new.briefed_at is not null and old.briefed_at is null then
      for s in select volunteer_id from public.volunteer_signups where drive_id = new.drive_id and status = 'going' and not standby loop
        perform app.volunteer_notify(s.volunteer_id, 'briefing', 'Your briefing is ready', 'Read it before ' || v_name || ', ' || app.volunteer_drive_line(new.starts_at, new.volunteer_area) || '.', new.drive_id, new.drive_id);
      end loop;
    end if;
  end if;
  return null;
end $$;
create trigger tell_volunteers_about_drive after update of status, starts_at, ends_at, location, briefed_at on public.drives
  for each row execute function app.tell_volunteers_about_drive();

-- ---------------------------------------------------------------------------
-- 2. Alerts to the team
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('volunteers', 'home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages', 'press', 'kpis', 'meetings', 'fundraising'));

-- HR and the heads of Volunteer Management. One unread alert of a kind at a time, so a busy week of
-- sign-ups is one line in the Inbox, not fifty.
create or replace function app.tell_volunteer_team(p_event text, p_title text, p_body text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify(r.member_id, 'volunteers', p_event, p_title, p_body, 'volunteers')
    from (select distinct ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
           where ra.revoked_at is null
             and (ra.role_code = 'hr_admin' or (ra.department_id = 'volunteer_management' and ra.role_code = any (app.role_group_roles('department_head'))))) r
   where not exists (select 1 from public.notifications n where n.recipient_member_id = r.member_id and n.event_type = p_event and not n.is_read)
$$;

create or replace function app.tell_team_about_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.tell_volunteer_team('volunteers.asked', 'Someone asked to volunteer', 'Answer new requests within 3 days on the Volunteers page.');
  return null;
end $$;
create trigger tell_team_about_request after insert on public.volunteers for each row execute function app.tell_team_about_request();

-- ---------------------------------------------------------------------------
-- 3. A parent's consent
-- ---------------------------------------------------------------------------
create table public.volunteer_consent_links (
  code_hash    bytea primary key,
  volunteer_id text not null references public.volunteers(volunteer_id) on delete cascade,
  parent_email text not null,
  kind         text not null check (kind in ('ask', 'reminder')),
  wording      text not null default '2026-12',
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '30 days',
  sent_at      timestamptz,
  failed_at    timestamptz,
  error_code   text check (length(error_code) <= 60),
  answer       text check (answer in ('agreed', 'refused')),
  answered_at  timestamptz,
  parent_name  text check (length(parent_name) between 2 and 80)
);
create index volunteer_consent_links_by_volunteer on public.volunteer_consent_links (volunteer_id, created_at desc);
comment on table public.volunteer_consent_links is 'Each email to a parent, and their answer: when, by whom, and which wording they saw.';

-- The name goes into an email to someone we don't know, so it can't carry a link or markup.
create or replace function app.first_name(p_name text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(left(btrim(regexp_replace(split_part(btrim(p_name), ' ', 1), '[][0-9.:/@<>&"#?=%,;(){}|~`$*!_+^\\]', '', 'g')), 30), ''), 'Your child')
$$;

-- For the mailer only: one email when the address is given, one reminder 3 days later.
create or replace function app.consent_emails_due(p_limit int default 40)
returns table (volunteer_id text, kind text, email text, first_name text)
language sql stable security definer set search_path = '' as $$
  select v.volunteer_id, case when l.sent = 0 then 'ask' else 'reminder' end, p.parent_email, app.first_name(v.display_name)
    from public.volunteers v join public.volunteer_private p using (volunteer_id)
    cross join lateral (select count(*) filter (where x.sent_at is not null) as sent, max(x.sent_at) as last_sent,
                               count(*) filter (where x.failed_at is not null) as failed, max(x.failed_at) as last_failed
                          from public.volunteer_consent_links x where x.volunteer_id = v.volunteer_id and x.parent_email = p.parent_email) l
   where v.consent_status = 'email_given' and v.status <> 'declined' and v.delete_on is null and p.parent_email is not null
     and (l.sent = 0 or (l.sent = 1 and l.last_sent < now() - interval '3 days'))
     and l.failed < 5 and (l.last_failed is null or l.last_failed < now() - interval '6 hours')
   order by v.created_at limit greatest(1, least(p_limit, 100))
$$;

-- Makes the code for one email. It is returned once and never stored.
create or replace function app.consent_email_start(p_volunteer_id text, p_kind text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_code text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.volunteer_consent_links (code_hash, volunteer_id, parent_email, kind)
  select sha256(convert_to(v_code, 'UTF8')), p_volunteer_id, parent_email, p_kind from public.volunteer_private
   where volunteer_id = p_volunteer_id and parent_email is not null;
  perform app.require(found, 'VOLUNTEER_NOT_FOUND');
  return v_code;
end $$;

create or replace function app.consent_email_done(p_code text, p_ok boolean, p_error text default null)
returns void language sql volatile security definer set search_path = '' as $$
  update public.volunteer_consent_links set sent_at = case when p_ok then now() end, failed_at = case when not p_ok then now() end,
         error_code = case when not p_ok then left(coalesce(p_error, 'unknown'), 60) end
   where code_hash = sha256(convert_to(p_code, 'UTF8'))
$$;

create or replace function app.consent_state(p_link public.volunteer_consent_links, p_volunteer public.volunteers)
returns text language sql stable security definer set search_path = '' as $$
  select case
    -- A newer address replaced the one this email went to.
    when p_link.volunteer_id is null or p_link.parent_email is distinct from (select parent_email from public.volunteer_private where volunteer_id = p_link.volunteer_id) then 'gone'
    when p_volunteer.consent_status in ('agreed', 'refused') then p_volunteer.consent_status
    when p_link.expires_at < now() or p_volunteer.status = 'declined' then 'expired'
    else 'ask' end
$$;

create or replace function api.consent_view(p_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_l public.volunteer_consent_links; v public.volunteers; v_state text;
begin
  select * into v_l from public.volunteer_consent_links where code_hash = sha256(convert_to(coalesce(p_code, ''), 'UTF8'));
  select * into v from public.volunteers where volunteer_id = v_l.volunteer_id;
  v_state := app.consent_state(v_l, v);
  return jsonb_build_object('state', v_state)
      || case when v_state in ('ask', 'agreed') then jsonb_build_object('name', app.first_name(v.display_name)) else '{}'::jsonb end;
end $$;

-- Agree, say no, or withdraw later with the same link.
create or replace function api.consent_answer(p_code text, p_agree boolean, p_name text default null, p_guardian boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_l public.volunteer_consent_links; v public.volunteers; v_state text; v_name text;
begin
  select * into v_l from public.volunteer_consent_links where code_hash = sha256(convert_to(coalesce(p_code, ''), 'UTF8'));
  perform app.require(found, 'CONSENT_LINK_GONE');
  select * into v from public.volunteers where volunteer_id = v_l.volunteer_id for update;
  v_state := app.consent_state(v_l, v);
  perform app.require(p_agree is not null and (v_state = 'ask' or (v_state = 'agreed' and not p_agree)), 'CONSENT_LINK_GONE');
  if p_agree then
    perform app.require(p_guardian is true, 'CONSENT_GUARDIAN_REQUIRED');
    v_name := app.clean_text(p_name, 2, 80, 'CONSENT_NAME_REQUIRED');
  end if;
  update public.volunteer_consent_links set answer = case when p_agree then 'agreed' else 'refused' end, answered_at = now(),
         parent_name = coalesce(v_name, parent_name) where code_hash = v_l.code_hash;
  update public.volunteers set consent_status = case when p_agree then 'agreed' else 'refused' end, updated_at = now(),
         consent_locked_at = case when p_agree then null else consent_locked_at end,
         delete_on = case when p_agree then null else (now() at time zone 'Asia/Kolkata')::date + 1 end
   where volunteer_id = v.volunteer_id;
  perform app.audit('volunteers', case when p_agree then 'volunteers.parent_agreed' else 'volunteers.parent_refused' end, null, v.volunteer_id, null, null,
                    jsonb_build_object('wording', v_l.wording));
  return jsonb_build_object('state', case when p_agree then 'agreed' else 'refused' end, 'name', app.first_name(v.display_name));
end $$;

-- ---------------------------------------------------------------------------
-- 4. The clock: reminders, the lock, deletion
-- ---------------------------------------------------------------------------
create or replace function app.release_places_of(p_volunteer_id text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare s record; v_standby boolean;
begin
  for s in select g.drive_id from public.volunteer_signups g join public.drives d using (drive_id)
            where g.volunteer_id = p_volunteer_id and g.status = 'going' and d.status = 'open' and d.starts_at > now()
            order by g.drive_id loop
    perform 1 from public.drives where drive_id = s.drive_id for update;
    update public.volunteer_signups g set status = 'cancelled', cancelled_at = now()
     where g.drive_id = s.drive_id and g.volunteer_id = p_volunteer_id and g.status = 'going'
       and not exists (select 1 from public.volunteer_attendance a where a.drive_id = g.drive_id and a.volunteer_id = g.volunteer_id)
    returning g.standby into v_standby;
    if found then
      perform app.audit('volunteers', 'volunteers.place_released', null, p_volunteer_id, null, null, jsonb_build_object('driveId', s.drive_id));
      if not v_standby then perform app.drive_next_from_waitlist(s.drive_id); end if;
    end if;
  end loop;
end $$;

create or replace function app.release_volunteer_places()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'approved' or new.consent_status = 'refused' then perform app.release_places_of(new.volunteer_id); end if;
  return null;
end $$;

-- Is it time to delete this volunteer? A parent said no, or 7 days have passed since the lock.
-- A parent always gets 7 days from our email. If the email never went out, nothing is deleted.
create or replace function app.volunteer_deletion_due(p public.volunteers)
returns boolean language sql stable security definer set search_path = '' as $$
  select p.is_minor and (p.delete_on <= (now() at time zone 'Asia/Kolkata')::date
      or (p.consent_status in ('needed', 'email_given') and p.consent_due_on + 7 < (now() at time zone 'Asia/Kolkata')::date
          and (p.consent_status = 'needed' or coalesce((
                select min(l.sent_at) < now() - interval '7 days' from public.volunteer_consent_links l join public.volunteer_private x using (volunteer_id)
                 where l.volunteer_id = p.volunteer_id and l.parent_email = x.parent_email), false))))
$$;

-- Removes the volunteer, everything about them, and their sign-in. Under-18s only, by the rule above.
create or replace function app.delete_volunteer_if_due(p_volunteer_id text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare v public.volunteers;
begin
  select * into v from public.volunteers where volunteer_id = p_volunteer_id for update skip locked;
  if not found or app.volunteer_deletion_due(v) is not true then return false; end if;
  -- Checked in on a drive that is not closed yet: wait until it is.
  if exists (select 1 from public.volunteer_attendance a join public.drives d using (drive_id) where a.volunteer_id = v.volunteer_id and d.status = 'open') then return false; end if;
  perform app.release_places_of(v.volunteer_id);
  perform app.audit('volunteers', 'volunteers.deleted', null, v.volunteer_id, null, null, jsonb_build_object('why', case when v.consent_status = 'refused' then 'parent said no' else 'no consent' end));
  delete from public.volunteers where volunteer_id = v.volunteer_id;
  if not exists (select 1 from public.members where auth_user_id = v.auth_user_id) then delete from auth.users where id = v.auth_user_id; end if;
  return true;
end $$;

create or replace function app.volunteer_tick()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r record; v_now timestamp := now() at time zone 'Asia/Kolkata'; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_locked int := 0; v_deleted int := 0; v_failed int := 0;
begin
  -- Reminders go out between 8 in the morning and 9 at night.
  if extract(hour from v_now) between 8 and 20 then
    perform app.volunteer_notify(s.volunteer_id, 'drive_reminder',
        case when (d.starts_at at time zone 'Asia/Kolkata')::date = v_today then 'Your drive is today' else 'Your drive is tomorrow' end,
        case when s.confirmed_at is null then 'Are you still coming? Open your ticket to answer. ' else '' end
          || '"' || left(d.title, 80) || '", ' || app.volunteer_drive_line(d.starts_at, d.volunteer_area) || '.',
        d.drive_id, d.drive_id || ' ' || (d.starts_at at time zone 'Asia/Kolkata')::date)
      from public.volunteer_signups s join public.drives d using (drive_id)
     where s.status = 'going' and not s.standby and d.status = 'open' and d.starts_at > now() and d.starts_at < now() + interval '26 hours'
       and s.rsvp_at < now() - interval '3 hours'
       and (d.starts_at at time zone 'Asia/Kolkata')::date <= v_today + 1;
    perform app.volunteer_notify(v.volunteer_id, 'consent',
        case when v.consent_due_on = v_today then 'Drives lock after today' else (v.consent_due_on - v_today) || ' days until drives lock' end,
        case when v.consent_status = 'needed' then 'Add your parent’s or guardian’s email so we can ask for their consent.' else 'Your parent or guardian hasn’t answered our email yet. Ask them to check, and to look in spam.' end,
        null, 'due ' || v.consent_due_on || ' ' || (v.consent_due_on - v_today))
      from public.volunteers v
     where v.status = 'approved' and v.consent_status in ('needed', 'email_given') and v.consent_due_on - v_today in (0, 3);
  end if;

  for r in select volunteer_id from public.volunteers
            where consent_status in ('needed', 'email_given') and consent_due_on < v_today and consent_locked_at is null order by volunteer_id limit 100 loop
    begin
      perform 1 from public.volunteers where volunteer_id = r.volunteer_id and consent_status in ('needed', 'email_given') for update skip locked;
      if found then
        update public.volunteers set consent_locked_at = now() where volunteer_id = r.volunteer_id;
        perform app.release_places_of(r.volunteer_id);
        perform app.volunteer_notify(r.volunteer_id, 'consent', 'Drives are locked', 'We don’t have your parent’s or guardian’s consent yet, so your coming places were given up. Without it, your account is deleted in 7 days.');
        v_locked := v_locked + 1;
      end if;
    exception when others then v_failed := v_failed + 1; raise warning 'lock failed for %: %', r.volunteer_id, sqlerrm;
    end;
  end loop;

  for r in select v.volunteer_id from public.volunteers v where app.volunteer_deletion_due(v) order by v.volunteer_id limit 100 loop
    begin
      if app.delete_volunteer_if_due(r.volunteer_id) then v_deleted := v_deleted + 1; end if;
    exception when others then v_failed := v_failed + 1; raise warning 'deletion failed for %: %', r.volunteer_id, sqlerrm;
    end;
  end loop;

  delete from public.volunteer_notices where created_at < now() - interval '120 days';
  return jsonb_build_object('locked', v_locked, 'deleted', v_deleted, 'failed', v_failed);
end $$;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('kitab-volunteer-tick', '*/15 * * * *', 'select app.volunteer_tick()');
  end if;
end $do$;

-- ---------------------------------------------------------------------------
-- 5. "Report a mistake in my hours"
-- ---------------------------------------------------------------------------
create table public.volunteer_hours_reports (
  report_id    text primary key default app.new_id('VHR-', 12),
  volunteer_id text not null references public.volunteers(volunteer_id) on delete cascade,
  drive_id     text not null references public.drives(drive_id) on delete cascade,
  message      text not null check (length(message) between 5 and 500),
  hours_before numeric(5,2),
  status       text not null default 'open' check (status in ('open', 'changed', 'kept')),
  hours_after  numeric(5,2),
  reply        text check (length(reply) <= 300),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by_member_id text references public.members(member_id),
  unique (volunteer_id, drive_id)
);

create or replace function api.volunteer_report_hours(p_drive_id text, p_message text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id(); v_d public.drives; v_msg text;
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  select d.* into v_d from public.drives d join public.volunteer_signups s on s.drive_id = d.drive_id and s.volunteer_id = v_id and s.outcome is not null
   where d.drive_id = p_drive_id and d.status = 'completed';
  perform app.require(found, 'DRIVE_NOT_FOUND');
  perform app.require(v_d.ends_at > now() - interval '30 days', 'VOLUNTEER_REPORT_TOO_LATE');
  v_msg := app.clean_text(p_message, 5, 500, 'VOLUNTEER_REPORT_REQUIRED');
  perform app.require(not exists (select 1 from public.volunteer_hours_reports where volunteer_id = v_id and drive_id = p_drive_id), 'VOLUNTEER_REPORT_EXISTS');
  insert into public.volunteer_hours_reports (volunteer_id, drive_id, message, hours_before)
  values (v_id, p_drive_id, v_msg, (select hours from public.volunteer_attendance where volunteer_id = v_id and drive_id = p_drive_id));
  perform app.audit('volunteers', 'volunteers.hours_reported', null, v_id, v_d.department_id, null, jsonb_build_object('driveId', p_drive_id));
  perform app.tell_volunteer_team('volunteers.hours_reported', 'A volunteer reported a mistake in their hours', 'Check it on the Volunteers page, under Hours.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.volunteer_hours_reports()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.volunteer_access() = 'manage', 'VOLUNTEERS_NOT_AUTHORISED');
  return coalesce((select jsonb_agg(x.j order by x.open desc, x.at desc) from (
    select r.status = 'open' as open, r.created_at as at, jsonb_build_object('reportId', r.report_id, 'name', v.display_name, 'title', d.title, 'startsAt', d.starts_at, 'endsAt', d.ends_at,
             'arrivedAt', a.arrived_at, 'leftAt', a.left_at, 'message', r.message, 'hoursBefore', coalesce(r.hours_before, 0), 'status', r.status,
             'hoursAfter', r.hours_after, 'reply', r.reply, 'askedAt', r.created_at, 'decidedBy', m.display_name) as j
      from public.volunteer_hours_reports r join public.volunteers v using (volunteer_id) join public.drives d using (drive_id)
      left join public.volunteer_attendance a on a.drive_id = r.drive_id and a.volunteer_id = r.volunteer_id
      left join public.members m on m.member_id = r.decided_by_member_id
     order by r.status = 'open' desc, r.created_at desc limit 100) x), '[]'::jsonb);
end $$;

-- p_hours null keeps the hours as they are.
create or replace function api.answer_hours_report(p_report_id text, p_hours numeric, p_reply text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); r public.volunteer_hours_reports; v_d public.drives; v_reply text;
begin
  perform app.require(app.volunteer_access() = 'manage', 'VOLUNTEERS_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into r from public.volunteer_hours_reports where report_id = p_report_id for update;
  perform app.require(found, 'VOLUNTEER_NOT_FOUND');
  perform app.require(r.status = 'open', 'VOLUNTEER_DECISION_STALE');
  select * into v_d from public.drives where drive_id = r.drive_id;
  if p_hours is not null then
    perform app.require(p_hours between 0 and extract(epoch from (v_d.ends_at - v_d.starts_at)) / 3600.0 + 0.5 and p_hours * 4 = floor(p_hours * 4), 'VOLUNTEER_HOURS_INVALID');
    v_reply := nullif(app.clean_text(p_reply, 0, 300, 'VOLUNTEER_REPLY_REQUIRED'), '');
    -- Marked absent, but they were there: record the drive's own times.
    insert into public.volunteer_attendance (drive_id, volunteer_id, arrived_at, left_at, recorded_by_member_id, hours, outcome)
    values (r.drive_id, r.volunteer_id, v_d.starts_at, v_d.ends_at, v_me, p_hours, 'counted')
    on conflict (drive_id, volunteer_id) do update set hours = p_hours, outcome = 'counted', updated_at = now();
    update public.volunteer_signups set outcome = 'attended' where drive_id = r.drive_id and volunteer_id = r.volunteer_id;
  else
    v_reply := app.clean_text(p_reply, 5, 300, 'VOLUNTEER_REPLY_REQUIRED');
  end if;
  update public.volunteer_hours_reports set status = case when p_hours is null then 'kept' else 'changed' end, hours_after = p_hours, reply = v_reply,
         decided_at = now(), decided_by_member_id = v_me where report_id = p_report_id;
  perform app.audit('volunteers', 'volunteers.hours_answered', null, r.volunteer_id, v_d.department_id, null,
                    jsonb_build_object('driveId', r.drive_id, 'before', r.hours_before, 'after', p_hours));
  perform app.volunteer_notify(r.volunteer_id, 'report', case when p_hours is null then 'Your hours stay the same' else 'Your hours are now ' || trim_scale(p_hours) end,
                               '"' || left(v_d.title, 80) || '".' || coalesce(' ' || v_reply, ''), r.drive_id);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- 6. The volunteer's own side
-- ---------------------------------------------------------------------------
create or replace function api.my_volunteer()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_member boolean; v jsonb;
begin
  perform app.require(v_uid is not null, 'NOT_SIGNED_IN');
  v_member := exists (select 1 from public.members where auth_user_id = v_uid);
  select jsonb_build_object('volunteerId', o.volunteer_id, 'name', o.display_name, 'city', o.city, 'area', o.area,
           'status', o.status, 'under18', o.is_minor, 'consent', o.consent_status, 'consentDueOn', o.consent_due_on,
           'askedAt', o.created_at, 'parentEmail', p.parent_email, 'phone', p.phone, 'notifyDrives', o.notify_drives,
           'unread', (select count(*) from public.volunteer_notices n where n.volunteer_id = o.volunteer_id and n.read_at is null))
    into v
    from public.volunteers o join public.volunteer_private p using (volunteer_id)
   where o.volunteer_id = app.current_volunteer_id();
  return jsonb_build_object('ok', true, 'volunteer', v,
    'signupOpen', not v_member and (select signup_open from public.volunteer_settings),
    'consentDays', (select consent_days from public.volunteer_settings));
end $$;

create or replace function api.volunteer_notices()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id();
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.notice_id, 'kind', n.kind, 'title', n.title, 'body', n.body, 'driveId', n.drive_id, 'at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc)
                     from (select * from public.volunteer_notices where volunteer_id = v_id order by created_at desc limit 40) n), '[]'::jsonb);
end $$;

create or replace function api.volunteer_notices_read()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id();
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  update public.volunteer_notices set read_at = now() where volunteer_id = v_id and read_at is null;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.volunteer_save_push(p_endpoint text, p_p256dh text, p_auth text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id();
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  perform app.require(p_endpoint is not null and length(p_endpoint) <= 1000
    and p_endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)/', 'PUSH_ENDPOINT_INVALID');
  perform app.require(p_p256dh ~ '^[A-Za-z0-9_-]{40,200}={0,2}$' and p_auth ~ '^[A-Za-z0-9_-]{10,100}={0,2}$', 'PUSH_KEYS_INVALID');
  insert into public.volunteer_push (endpoint, volunteer_id, p256dh, auth) values (p_endpoint, v_id, p_p256dh, p_auth)
  on conflict (endpoint) do update set volunteer_id = v_id, p256dh = excluded.p256dh, auth = excluded.auth;
  delete from public.volunteer_push where volunteer_id = v_id and endpoint in
    (select endpoint from public.volunteer_push where volunteer_id = v_id order by created_at desc, endpoint offset 5);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.volunteer_remove_push(p_endpoint text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id();
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  delete from public.volunteer_push where endpoint = p_endpoint and volunteer_id = v_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.volunteer_set_reminders(p_on boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id();
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  update public.volunteers set notify_drives = coalesce(p_on, true) where volunteer_id = v_id;
  return api.my_volunteer();
end $$;

-- Under 18: only after a parent has agreed.
create or replace function api.volunteer_set_phone(p_phone text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id(); v_phone text := regexp_replace(coalesce(p_phone, ''), '[\s()-]', '', 'g');
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  perform app.require(exists (select 1 from public.volunteers where volunteer_id = v_id and consent_status in ('not_needed', 'agreed')), 'VOLUNTEER_CONSENT_NEEDED');
  perform app.require(v_phone ~ '^(\+?91)?[6-9][0-9]{9}$', 'VOLUNTEER_PHONE_INVALID');
  update public.volunteer_private set phone = '+91' || right(v_phone, 10) where volunteer_id = v_id;
  perform app.audit('volunteers', 'volunteers.phone_changed', null, v_id, null, null, '{}'::jsonb);
  return api.my_volunteer();
end $$;

-- The drives list also says whether a mistake in the hours was reported.
do $$
declare v_src text := replace(pg_get_functiondef('api.volunteer_drives()'::regprocedure), E'\r\n', E'\n'); v_old text := $a$'feedbackSent', f.volunteer_id is not null)$a$;
begin
  if position(v_old in v_src) = 0 then raise exception 'anchor not found in api.volunteer_drives'; end if;
  execute replace(v_src, v_old, $b$'feedbackSent', f.volunteer_id is not null,
                         'hoursReport', (select r.status from public.volunteer_hours_reports r where r.drive_id = d.drive_id and r.volunteer_id = v_id))$b$);
end $$;

-- ---------------------------------------------------------------------------
-- 7. The team's side
-- ---------------------------------------------------------------------------
-- 'totals': the director and department heads of Programs and Education. Numbers, drives and
-- feedback; no names and no contact details.
create or replace function app.volunteer_overview_access()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(app.volunteer_access(), case when app.places_head_in_division(app.current_member_id(), 'programs_education') then 'totals' end)
$$;

create or replace function api.volunteer_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_access text := app.volunteer_overview_access(); v_from timestamptz := now() - interval '90 days';
begin
  perform app.require(v_access is not null, 'VOLUNTEERS_NOT_AUTHORISED');
  return (
    with d as (
      select x.drive_id, x.title, x.starts_at, x.capacity, x.status, coalesce(c.name, x.volunteer_area, 'No location') as region
        from public.drives x left join public.places c on c.place_id = app.place_city(x.site_id)
       where x.kind = 'drive' and x.status <> 'cancelled' and x.starts_at > v_from
    ), n as (
      select d.*, (select count(*) from public.volunteer_signups s where s.drive_id = d.drive_id and s.status = 'going' and not s.standby) as going,
             (select count(*) from public.volunteer_signups s where s.drive_id = d.drive_id and s.status = 'going' and s.standby) as waiting,
             (select count(*) from public.volunteer_attendance a where a.drive_id = d.drive_id) as came,
             app.drive_places_taken(d.drive_id) as taken
        from d
    ), f as (
      select v.*, d.title, d.starts_at from public.volunteer_feedback v join public.drives d using (drive_id) where v.submitted_at > v_from
    )
    select jsonb_build_object('access', v_access,
      'approved', (select count(*) from public.volunteers where status = 'approved'),
      'asking', (select count(*) from public.volunteers where status = 'waiting'),
      'consentOpen', (select count(*) from public.volunteers where status = 'approved' and consent_status in ('needed', 'email_given')),
      'active', (select count(distinct a.volunteer_id) from public.volunteer_attendance a join d using (drive_id)),
      'hours', (select coalesce(sum(a.hours), 0) from public.volunteer_attendance a join d using (drive_id) where a.outcome = 'counted'),
      'held', (select count(*) from n where status = 'completed'),
      'coming', (select count(*) from n where status = 'open' and starts_at > now()),
      'regions', coalesce((select jsonb_agg(jsonb_build_object('region', r.region, 'held', r.held, 'coming', r.coming, 'volunteers', r.people) order by r.held + r.coming desc, r.region)
         from (select n.region, count(*) filter (where n.status = 'completed') as held, count(*) filter (where n.status = 'open' and n.starts_at > now()) as coming,
                      (select count(distinct a.volunteer_id) from public.volunteer_attendance a join d on d.drive_id = a.drive_id where d.region = n.region) as people
                 from n group by n.region order by count(*) desc, n.region limit 30) r), '[]'::jsonb),
      'next', coalesce((select jsonb_agg(jsonb_build_object('driveId', q.drive_id, 'title', q.title, 'region', q.region, 'startsAt', q.starts_at, 'volunteers', q.going, 'taken', q.taken, 'capacity', q.capacity, 'waitlist', q.waiting) order by q.starts_at)
         from (select * from n where status = 'open' and starts_at > now() order by starts_at limit 12) q), '[]'::jsonb),
      'rating', (select round(avg(rating), 1) from f), 'ratings', (select count(*) from f),
      'feedback', coalesce((select jsonb_agg(jsonb_build_object('title', q.title, 'on', q.starts_at, 'rating', q.rating, 'wentWell', q.went_well, 'improve', q.improve) order by q.submitted_at desc)
         from (select * from f where went_well <> '' or improve <> '' order by submitted_at desc limit 20) q), '[]'::jsonb)));
end $$;

create or replace function api.volunteer_directory()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_access text := app.volunteer_access();
begin
  perform app.require(v_access is not null, 'VOLUNTEERS_NOT_AUTHORISED');
  return jsonb_build_object('access', v_access, 'signupOpen', (select signup_open from public.volunteer_settings),
    'canSwitch', v_access = 'manage' or app.has_role_group('board'),
    'openReports', case when v_access = 'manage' then (select count(*) from public.volunteer_hours_reports where status = 'open') end,
    'volunteers', coalesce((
      select jsonb_agg(jsonb_build_object('volunteerId', v.volunteer_id, 'name', v.display_name, 'city', v.city, 'area', v.area,
               'heard', v.heard_from, 'status', v.status, 'under18', v.is_minor, 'consent', v.consent_status,
               'consentDueOn', v.consent_due_on, 'askedAt', v.created_at, 'decidedBy', m.display_name,
               'decidedAt', v.decided_at, 'reason', v.decision_reason, 'drives', coalesce(a.drives, 0), 'hours', coalesce(a.hours, 0),
               'emailFailed', v.consent_status = 'email_given' and l.failed and not l.sent) order by v.created_at, v.volunteer_id)
        from public.volunteers v left join public.members m on m.member_id = v.decided_by_member_id
        left join (select volunteer_id, count(*) as drives, sum(hours) filter (where outcome = 'counted') as hours from public.volunteer_attendance where outcome is not null group by volunteer_id) a using (volunteer_id)
        left join lateral (select bool_or(x.failed_at is not null) as failed, bool_or(x.sent_at is not null) as sent from public.volunteer_consent_links x where x.volunteer_id = v.volunteer_id) l on true), '[]'::jsonb));
end $$;

create or replace function api.set_volunteer_signup(p_open boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.volunteer_access() = 'manage' or app.has_role_group('board'), 'VOLUNTEERS_NOT_AUTHORISED');
  perform app.require(p_open is not null, 'VOLUNTEER_DECISION_STALE');
  update public.volunteer_settings set signup_open = p_open;
  perform app.audit('volunteers', case when p_open then 'volunteers.signup_opened' else 'volunteers.signup_closed' end, null, null, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'signupOpen', p_open);
end $$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table public.volunteer_notices enable row level security;
alter table public.volunteer_push enable row level security;
alter table public.volunteer_consent_links enable row level security;
alter table public.volunteer_hours_reports enable row level security;
revoke all on public.volunteer_notices, public.volunteer_push, public.volunteer_consent_links, public.volunteer_hours_reports from anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then   -- the send-push function
    grant select on public.volunteer_notices to service_role;
    grant select, update, delete on public.volunteer_push to service_role;
  end if;
end $$;

revoke all on function app.volunteer_notify(text, text, text, text, text, text), app.push_on_volunteer_notice(), app.volunteer_drive_line(timestamptz, text),
  app.tell_volunteer_about_account(), app.tell_volunteer_place_opened(), app.tell_volunteers_about_drive(), app.tell_volunteer_team(text, text, text),
  app.tell_team_about_request(), app.consent_emails_due(int), app.first_name(text), app.consent_email_start(text, text), app.consent_email_done(text, boolean, text),
  app.consent_state(public.volunteer_consent_links, public.volunteers), app.release_places_of(text), app.volunteer_deletion_due(public.volunteers),
  app.delete_volunteer_if_due(text), app.volunteer_tick(), app.volunteer_overview_access() from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['api.volunteer_report_hours(text, text)', 'api.volunteer_hours_reports()', 'api.answer_hours_report(text, numeric, text)',
    'api.volunteer_notices()', 'api.volunteer_notices_read()', 'api.volunteer_save_push(text, text, text)', 'api.volunteer_remove_push(text)',
    'api.volunteer_set_reminders(boolean)', 'api.volunteer_set_phone(text)', 'api.volunteer_overview()', 'api.set_volunteer_signup(boolean)',
    'api.consent_view(text)', 'api.consent_answer(text, boolean, text, boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- A parent has no account. The code in the link is the only key.
grant execute on function api.consent_view(text), api.consent_answer(text, boolean, text, boolean) to anon;
