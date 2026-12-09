-- =============================================================================
-- Migration 5400: Conduct on a drive (spec: "Conduct on a drive" in docs/departments/volunteer-management.md,
-- signed off by the owner on 9 Dec 2026 with every recommended answer).
--
--   * drive_conduct_notes: a note against a volunteer at a drive, recorded by the drive's managers or by
--     anyone on a shift at that drive, from 2 hours before the start to 48 hours after the end.
--     A reminder is kept and the volunteer is told. A serious note waits for HR (status awaiting_hr):
--       - the drive does not count for that volunteer while the note is awaiting HR or upheld;
--       - discrimination, harassment, substances and children's safety also hold the volunteer's
--         certificates and letters until HR decides, and while upheld (decision 2);
--       - HR decides: upheld, upheld with no further action (the hold lifts; the drive still does not
--         count), or not upheld (the drive counts again and the hold lifts).
--     The volunteer can reply once before HR decides.
--
-- Who sees what (decision 4): the drive's managers (their drive), Volunteer Management heads, HR, the
-- board, and the person who wrote the note. The volunteer sees, through api.my_conduct_notes only, that a
-- note exists, its category, severity and outcome, and HR's decision; never the text or the writer
-- (decision 3). Reminders are shown for 12 months; serious notes are kept for good (decision 5). Nothing is
-- deleted: older reminders are simply no longer shown.
--
-- The drive is taken off the count without changing close_drive: a trigger on drive_attendance turns a
-- "counted" row with an active serious note into "conduct_not_counted" and rejects its volunteering entry.
-- =============================================================================

create table public.drive_conduct_notes (
  note_id             text primary key default app.new_id('CDN-', 12),
  drive_id            text not null references public.drives(drive_id) on delete cascade,
  member_id           text not null references public.members(member_id),
  category            text not null check (category in ('abusive_language', 'discrimination', 'harassment', 'substances',
                                                        'unapproved_promise', 'children_safety', 'ignoring_poc', 'other')),
  severity            text not null check (severity in ('reminder', 'serious')),
  what_happened       text not null check (length(what_happened) between 10 and 1000),
  asked_to_leave      boolean not null default false,
  holds_certificates  boolean not null default false,
  status              text not null check (status in ('noted', 'awaiting_hr', 'upheld', 'upheld_no_action', 'not_upheld')),
  recorded_by_member_id text not null references public.members(member_id),
  recorded_at         timestamptz not null default now(),
  reply               text check (reply is null or length(reply) between 10 and 1000),
  replied_at          timestamptz,
  decided_by_member_id text references public.members(member_id),
  decided_at          timestamptz,
  decision_note       text check (decision_note is null or length(decision_note) between 4 and 500),
  constraint conduct_always_serious check (severity = 'serious' or category not in ('discrimination', 'harassment', 'substances', 'children_safety')),
  constraint conduct_status_matches check ((severity = 'reminder') = (status = 'noted')),
  constraint conduct_not_self check (member_id <> recorded_by_member_id),
  constraint conduct_decided check ((status in ('upheld', 'upheld_no_action', 'not_upheld')) = (decided_at is not null))
);
create index drive_conduct_notes_drive_idx on public.drive_conduct_notes (drive_id);
create index drive_conduct_notes_member_idx on public.drive_conduct_notes (member_id);
create index drive_conduct_notes_open_idx on public.drive_conduct_notes (recorded_at) where status = 'awaiting_hr';

alter table public.drive_attendance drop constraint if exists drive_attendance_outcome_check;
alter table public.drive_attendance add constraint drive_attendance_outcome_check
  check (outcome in ('counted', 'late_not_counted', 'programme_removed', 'conduct_not_counted'));

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct'));

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
create or replace function app.conduct_vm_head(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and app.member_in_group(p_member, 'department_head', 'volunteer_management')
$$;

create or replace function app.conduct_full_reader(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and (app.member_has_capability(p_member, 'hr.members.read') or app.member_in_group(p_member, 'board')
                                   or app.conduct_vm_head(p_member))
$$;

-- The drive's managers, or anyone on a shift at that drive (the people checking in on the day; decision 1).
create or replace function app.conduct_can_record(p_drive_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_manage_drive(p_drive_id)
      or exists (select 1 from public.drive_shift_members sm where sm.drive_id = p_drive_id and sm.member_id = app.current_member_id())
$$;

-- Reminders are shown for 12 months; serious notes for good.
create or replace function app.conduct_shown(p_severity text, p_recorded_at timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select p_severity = 'serious' or p_recorded_at > now() - interval '12 months'
$$;

create or replace function app.conduct_can_read(p_note text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.drive_conduct_notes n where n.note_id = p_note
                    and app.conduct_shown(n.severity, n.recorded_at)
                    and (n.recorded_by_member_id = app.current_member_id() or app.can_manage_drive(n.drive_id)
                         or app.conduct_full_reader(app.current_member_id())))
$$;

-- A serious note that keeps a drive off the count.
create or replace function app.conduct_blocks_drive(p_drive_id text, p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.drive_conduct_notes n where n.drive_id = p_drive_id and n.member_id = p_member
                    and n.status in ('awaiting_hr', 'upheld', 'upheld_no_action'))
$$;

-- Certificates and letters are held while a zero-tolerance note is awaiting HR or upheld.
create or replace function app.conduct_holds_certificates(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.drive_conduct_notes n where n.member_id = p_member and n.holds_certificates
                    and n.status in ('awaiting_hr', 'upheld'))
$$;

revoke all on function app.conduct_vm_head(text), app.conduct_full_reader(text), app.conduct_blocks_drive(text, text),
  app.conduct_holds_certificates(text) from public, anon, authenticated;
revoke all on function app.conduct_can_record(text), app.conduct_can_read(text), app.conduct_shown(text, timestamptz) from public, anon;
grant execute on function app.conduct_can_record(text), app.conduct_can_read(text), app.conduct_shown(text, timestamptz) to authenticated;

alter table public.drive_conduct_notes enable row level security;
create policy drive_conduct_notes_read on public.drive_conduct_notes for select to authenticated using (app.conduct_can_read(note_id));
revoke all on public.drive_conduct_notes from anon, authenticated;
grant select on public.drive_conduct_notes to authenticated;

-- -----------------------------------------------------------------------------
-- Taking a drive off the count, and putting it back
-- -----------------------------------------------------------------------------
create or replace function app.conduct_uncount(p_drive_id text, p_member text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_entry text;
begin
  update public.drive_attendance set hours = 0, outcome = 'conduct_not_counted', updated_at = now()
   where drive_id = p_drive_id and member_id = p_member and outcome = 'counted'
  returning entry_id into v_entry;
  if v_entry is not null then
    update public.volunteering_entries
       set status = 'rejected', approved_hours = 0, review_decision = 'reject', reviewed_at = now(),
           review_note = 'Not counted: a conduct note on this drive is with HR or was upheld.'
     where entry_id = v_entry;
  end if;
end $$;

create or replace function app.conduct_recount(p_drive_id text, p_member text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_entry text; v_hours numeric;
begin
  select entry_id into v_entry from public.drive_attendance
   where drive_id = p_drive_id and member_id = p_member and outcome = 'conduct_not_counted';
  if not found then return; end if;
  if v_entry is not null then
    update public.volunteering_entries
       set status = 'approved', approved_hours = calculated_hours, review_decision = 'approve', reviewed_at = now(),
           review_note = 'Counted again: HR did not uphold the conduct note.'
     where entry_id = v_entry
    returning calculated_hours into v_hours;
    perform app.apply_volunteering_milestones(p_member, 'live');
  end if;
  update public.drive_attendance set hours = coalesce(v_hours, 0), outcome = 'counted', updated_at = now()
   where drive_id = p_drive_id and member_id = p_member;
end $$;

-- When a drive is closed after a serious note was recorded, close_drive counts it as usual; this takes it off.
create or replace function app.conduct_attendance_counted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if app.conduct_blocks_drive(new.drive_id, new.member_id) then
    perform app.conduct_uncount(new.drive_id, new.member_id);
  end if;
  return null;
end $$;
create trigger drive_attendance_conduct after insert or update of outcome on public.drive_attendance
  for each row when (new.outcome = 'counted') execute function app.conduct_attendance_counted();

-- The certificate hold.
create or replace function app.conduct_certificate_hold()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or (new.status = 'dispatched' and old.status is distinct from 'dispatched') then
    perform app.require(not app.conduct_holds_certificates(new.member_id), 'CONDUCT_CERTIFICATE_HELD');
  end if;
  return new;
end $$;
create trigger volunteering_certificate_conduct_hold before insert or update of status on public.volunteering_certificate_requests
  for each row execute function app.conduct_certificate_hold();

revoke all on function app.conduct_uncount(text, text), app.conduct_recount(text, text), app.conduct_attendance_counted(),
  app.conduct_certificate_hold() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Writes
-- -----------------------------------------------------------------------------
create or replace function api.record_conduct_note(p_drive_id text, p_member_id text, p_category text, p_severity text,
                                                   p_what_happened text, p_asked_to_leave boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives; v_what text; v_id text; v_severity text := p_severity;
        v_hold boolean; r text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_d from public.drives where drive_id = p_drive_id;
  perform app.require(found and app.conduct_can_record(p_drive_id), 'CONDUCT_NOT_AUTHORISED');
  perform app.require(v_d.status <> 'cancelled' and now() between v_d.starts_at - interval '2 hours' and v_d.ends_at + interval '48 hours',
                      'CONDUCT_OUTSIDE_WINDOW');
  perform app.require(p_member_id <> v_actor and (
                        exists (select 1 from public.drive_rsvps where drive_id = p_drive_id and member_id = p_member_id and status = 'going')
                        or exists (select 1 from public.drive_attendance where drive_id = p_drive_id and member_id = p_member_id)),
                      'CONDUCT_MEMBER_NOT_AT_DRIVE');
  perform app.require(p_category in ('abusive_language', 'discrimination', 'harassment', 'substances', 'unapproved_promise',
                                     'children_safety', 'ignoring_poc', 'other'), 'CONDUCT_CATEGORY_INVALID');
  perform app.require(v_severity in ('reminder', 'serious'), 'CONDUCT_SEVERITY_INVALID');
  if p_category in ('discrimination', 'harassment', 'substances', 'children_safety') then v_severity := 'serious'; end if;
  v_hold := p_category in ('discrimination', 'harassment', 'substances', 'children_safety');
  v_what := app.clean_text(p_what_happened, 10, 1000, 'CONDUCT_DETAILS_REQUIRED');

  insert into public.drive_conduct_notes (drive_id, member_id, category, severity, what_happened, asked_to_leave, holds_certificates,
                                          status, recorded_by_member_id)
  values (p_drive_id, p_member_id, p_category, v_severity, v_what, coalesce(p_asked_to_leave, false), v_hold,
          case when v_severity = 'serious' then 'awaiting_hr' else 'noted' end, v_actor)
  returning note_id into v_id;
  perform app.audit('drives', 'drive.conduct_noted', p_member_id, v_id, v_d.department_id, null,
                    jsonb_build_object('driveId', p_drive_id, 'category', p_category, 'severity', v_severity));

  if v_severity = 'serious' then
    perform app.conduct_uncount(p_drive_id, p_member_id);
    perform app.notify(p_member_id, 'drives', 'drive.conduct_serious', 'A conduct note from a drive',
                       'A conduct note was recorded at "' || left(v_d.title, 80) || '". This drive will not count while HR looks at it'
                       || case when v_hold then ', and your certificates are on hold' else '' end
                       || '. HR will be in touch; you can reply once in the portal.', 'conduct', v_id);
    for r in select distinct x from (
               select app.members_with_capability('hr.members.manage', array['hr_admin'], null) x
               union select ra.member_id from public.role_assignments ra
                        join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'department_head'
                        join public.members m on m.member_id = ra.member_id and m.status = 'active'
                       where ra.revoked_at is null and ra.department_id = 'volunteer_management') s
             where x <> v_actor and x <> p_member_id loop
      perform app.notify(r, 'drives', 'drive.conduct_for_hr', 'A serious conduct note',
                         'A serious conduct note was recorded at "' || left(v_d.title, 80) || '". HR decides within 7 days.', 'conduct', v_id, 'high');
    end loop;
  else
    perform app.notify(p_member_id, 'drives', 'drive.conduct_reminder', 'A reminder from a drive',
                       'A short reminder about the Volunteer Guidelines was noted at "' || left(v_d.title, 80) || '". Nothing else changes.',
                       'conduct', v_id);
  end if;
  return jsonb_build_object('ok', true, 'noteId', v_id, 'severity', v_severity, 'holdsCertificates', v_hold);
end $$;

create or replace function api.reply_to_conduct_note(p_note_id text, p_reply text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.drive_conduct_notes; v_reply text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.drive_conduct_notes where note_id = p_note_id for update;
  perform app.require(found and v.member_id = v_actor, 'CONDUCT_NOTE_NOT_FOUND');
  perform app.require(v.status = 'awaiting_hr', 'CONDUCT_NOT_AWAITING_HR');
  perform app.require(v.reply is null, 'CONDUCT_ALREADY_REPLIED');
  v_reply := app.clean_text(p_reply, 10, 1000, 'CONDUCT_REPLY_REQUIRED');
  update public.drive_conduct_notes set reply = v_reply, replied_at = now() where note_id = p_note_id;
  perform app.audit('drives', 'drive.conduct_replied', v_actor, p_note_id, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.decide_conduct_note(p_note_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.drive_conduct_notes; v_note text; v_title text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.member_has_capability(v_actor, 'hr.members.manage'), 'CONDUCT_NOT_AUTHORISED');
  select * into v from public.drive_conduct_notes where note_id = p_note_id for update;
  perform app.require(found, 'CONDUCT_NOTE_NOT_FOUND');
  perform app.require(v.status = 'awaiting_hr', 'CONDUCT_NOT_AWAITING_HR');
  perform app.require(v.member_id <> v_actor, 'CONDUCT_NOT_AUTHORISED');
  perform app.require(p_decision in ('upheld', 'upheld_no_action', 'not_upheld'), 'CONDUCT_DECISION_INVALID');
  v_note := app.clean_text(p_note, 4, 500, 'CONDUCT_DECISION_NOTE_REQUIRED');
  update public.drive_conduct_notes set status = p_decision, decided_by_member_id = v_actor, decided_at = now(), decision_note = v_note
   where note_id = p_note_id;
  if p_decision = 'not_upheld' then perform app.conduct_recount(v.drive_id, v.member_id); end if;
  select title into v_title from public.drives where drive_id = v.drive_id;
  perform app.audit('drives', 'drive.conduct_decided', v.member_id, p_note_id, null, v_note, jsonb_build_object('decision', p_decision));
  perform app.notify(v.member_id, 'drives', 'drive.conduct_decided', 'HR has decided on a conduct note',
                     case p_decision
                       when 'not_upheld' then 'HR did not uphold the note from "' || left(v_title, 80) || '". The drive counts again.'
                       when 'upheld_no_action' then 'HR upheld the note from "' || left(v_title, 80) || '", with no further action. The drive does not count.'
                       else 'HR upheld the note from "' || left(v_title, 80) || '". Open it to read HR''s decision.' end,
                     'conduct', p_note_id);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Reads
-- -----------------------------------------------------------------------------
-- Notes the caller may read, for one drive or all of them, newest first.
create or replace function api.conduct_notes(p_drive_id text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_hr boolean;
begin
  v_hr := app.member_has_capability(v_actor, 'hr.members.manage');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'noteId', n.note_id, 'driveId', n.drive_id, 'driveTitle', d.title, 'driveStartsAt', d.starts_at,
             'memberId', n.member_id, 'name', m.display_name, 'category', n.category, 'severity', n.severity,
             'whatHappened', n.what_happened, 'askedToLeave', n.asked_to_leave, 'holdsCertificates', n.holds_certificates,
             'status', n.status, 'recordedByName', w.display_name, 'recordedAt', n.recorded_at,
             'decideBy', case when n.status = 'awaiting_hr' then n.recorded_at + interval '7 days' end,
             'reply', n.reply, 'repliedAt', n.replied_at, 'decidedByName', h.display_name, 'decidedAt', n.decided_at,
             'decisionNote', n.decision_note, 'canDecide', v_hr and n.status = 'awaiting_hr' and n.member_id <> v_actor)
           order by (n.status = 'awaiting_hr') desc, n.recorded_at desc)
      from public.drive_conduct_notes n
      join public.drives d on d.drive_id = n.drive_id
      join public.members m on m.member_id = n.member_id
      join public.members w on w.member_id = n.recorded_by_member_id
      left join public.members h on h.member_id = n.decided_by_member_id
     where (p_drive_id is null or n.drive_id = p_drive_id)
       and app.conduct_shown(n.severity, n.recorded_at)
       and n.member_id <> v_actor
       and (n.recorded_by_member_id = v_actor or app.can_manage_drive(n.drive_id) or app.conduct_full_reader(v_actor))), '[]');
end $$;

-- The volunteer's own notes: category, severity and outcome, never the text or the writer (decision 3).
create or replace function api.my_conduct_notes()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'noteId', n.note_id, 'driveId', n.drive_id, 'driveTitle', d.title, 'driveStartsAt', d.starts_at,
             'category', n.category, 'severity', n.severity, 'status', n.status, 'holdsCertificates', n.holds_certificates,
             'recordedAt', n.recorded_at, 'reply', n.reply, 'canReply', n.status = 'awaiting_hr' and n.reply is null,
             'decidedAt', n.decided_at, 'decisionNote', n.decision_note) order by n.recorded_at desc)
      from public.drive_conduct_notes n join public.drives d on d.drive_id = n.drive_id
     where n.member_id = v_actor and app.conduct_shown(n.severity, n.recorded_at)), '[]');
end $$;

-- Drives the caller can record a note on right now, with the people at each one.
create or replace function api.conduct_options()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('driveId', d.drive_id, 'title', d.title, 'startsAt', d.starts_at,
             'people', coalesce((select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name) order by m.display_name)
                                   from public.members m
                                  where m.member_id <> v_actor
                                    and (exists (select 1 from public.drive_rsvps r where r.drive_id = d.drive_id and r.member_id = m.member_id and r.status = 'going')
                                         or exists (select 1 from public.drive_attendance a where a.drive_id = d.drive_id and a.member_id = m.member_id))), '[]'))
           order by d.starts_at desc)
      from public.drives d
     where d.status <> 'cancelled' and now() between d.starts_at - interval '2 hours' and d.ends_at + interval '48 hours'
       and app.conduct_can_record(d.drive_id)), '[]');
end $$;

revoke all on function api.record_conduct_note(text, text, text, text, text, boolean), api.reply_to_conduct_note(text, text),
  api.decide_conduct_note(text, text, text), api.conduct_notes(text), api.my_conduct_notes(), api.conduct_options() from public, anon;
grant execute on function api.record_conduct_note(text, text, text, text, text, boolean), api.reply_to_conduct_note(text, text),
  api.decide_conduct_note(text, text, text), api.conduct_notes(text), api.my_conduct_notes(), api.conduct_options() to authenticated;
