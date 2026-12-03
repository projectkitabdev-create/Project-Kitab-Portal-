-- =============================================================================
-- Migration 1800: owner decisions of 2026-12-02 on the department documents
-- (docs/departments/README.md, conflicts 1–3).
--
-- 1. Certificate levels follow the Volunteer Management deck: a certificate at 10 hours
--    and a letter of recommendation at 20 hours, each with the exact hours written on it.
--    The higher recognition levels stay above 20 hours; signers are unchanged. The
--    30-hour Certificate of Appreciation is gone. "The board" (level 5) is the Executive
--    Council, the trustees and the founders.
--      1  10 h  Certificate of Participation        Department Director
--      2  20 h  Letter of Recommendation            Managing Trustee
--      3  60 h  Letter of Appreciation              President / Vice President
--      4 100 h  Premium Letter of Recommendation    President and Managing Trustee
--      5 150 h  Senior Volunteer                    The board
--    Legacy credit still counts for levels 1–3 only. Members who already have enough
--    hours for a lower threshold are recognised now (milestones never move backwards).
-- 2. Two separate flags, never merged:
--      * inactive: no recorded activity for 6+ weeks (HR). HR checks in within 2 weeks.
--      * no-show list: 3 or more drive no-shows (Integrated Operations).
--    Neither changes a member's status; they are lists for HR, Operations and leaders.
--    How someone comes off the no-show list is not decided yet: the count is all-time.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Certificate levels
-- -----------------------------------------------------------------------------
update public.volunteering_milestones set hours = 10, title = 'Certificate of Participation', signer = 'Department Director',
  meaning = 'Certifies the volunteer''s contribution, with their exact verified hours.' where level = 1;
update public.volunteering_milestones set hours = 20, title = 'Letter of Recommendation', signer = 'Managing Trustee',
  meaning = 'A personalised letter detailing the volunteer''s role, impact and exact verified hours.' where level = 2;
update public.volunteering_milestones set hours = 60, title = 'Letter of Appreciation', signer = 'President / Vice President',
  meaning = 'Recognises specific contributions and commitment on Project Kitab letterhead.' where level = 3;
update public.volunteering_milestones set hours = 100, title = 'Premium Letter of Recommendation', signer = 'President and Managing Trustee',
  meaning = 'A premium letter of recommendation, co-signed by the President and the Managing Trustee.' where level = 4;
update public.volunteering_milestones set hours = 150, title = 'Senior Volunteer', signer = 'The board (Executive Council, trustees and founders)',
  meaning = 'Senior Volunteer status, recognised by the board.' where level = 5;

-- The exact verified hours at the time of the request, for HR to write on the certificate.
alter table public.volunteering_certificate_requests
  add column hours_at_request numeric(8,2) check (hours_at_request >= 0);

create or replace function api.request_volunteering_certificate(p_level int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_ms public.volunteering_milestones; v_live numeric; v_legacy numeric;
  v_due timestamptz; v_id text; v_holidays date[]; v_hours numeric;
begin
  perform app.require(app.has_capability('volunteer.hours.submit.self') and app.has_capability('volunteer.hours.read.self'),
                      'VOLUNTEERING_SUBMIT_NOT_AUTHORISED');
  select * into v_ms from public.volunteering_milestones where level = p_level;
  perform app.require(v_ms.level is not null, 'VOLUNTEERING_CERTIFICATE_LEVEL_INVALID');
  perform app.require(not app.volunteering_programme_removed(v_actor), 'VOLUNTEERING_PROGRAMME_REMOVED');
  select coalesce(sum(approved_hours), 0) into v_live from public.volunteering_entries
   where member_id = v_actor and status in ('approved', 'adjusted');
  select coalesce(max(credited_hours_on_approval) filter (where status = 'approved'), 0) into v_legacy
    from public.volunteering_legacy_claims where member_id = v_actor;
  perform app.require(exists (select 1 from public.volunteering_milestone_events where member_id = v_actor and level >= p_level)
                      or v_live >= v_ms.hours or (p_level <= 3 and v_live + v_legacy >= v_ms.hours),
                      'VOLUNTEERING_MILESTONE_NOT_REACHED');
  v_hours := v_live + v_legacy;
  select coalesce((select holiday_dates from public.volunteering_config where singleton), '{}') into v_holidays;
  v_due := app.add_working_days(now(), 7, v_holidays);
  insert into public.volunteering_certificate_requests (member_id, level, certificate_title, required_signatory, dispatch_due_at, hours_at_request)
  values (v_actor, p_level, v_ms.title, v_ms.signer, v_due, v_hours) returning request_id into v_id;
  perform app.audit('volunteering', 'volunteer.certificate_requested', v_actor, v_id, null, 'Requested ' || v_ms.title || '.',
                    jsonb_build_object('hoursAtRequest', v_hours));
  return jsonb_build_object('ok', true, 'requestId', v_id, 'status', 'requested', 'dispatchDueAt', v_due, 'title', v_ms.title, 'hours', v_hours);
end $$;

-- Recognise anyone whose verified hours already meet a lowered threshold.
do $$
declare m text;
begin
  for m in select distinct member_id from public.volunteering_entries where status in ('approved', 'adjusted')
           union select member_id from public.volunteering_legacy_claims where status = 'approved' loop
    perform app.apply_volunteering_milestones(m, 'live');
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Activity flags: inactive (6+ weeks) and the no-show list (3+ no-shows)
-- -----------------------------------------------------------------------------
-- Last recorded activity: drive attendance, volunteering entries, work submissions and
-- work progress, onboarding steps. A new member counts from when they joined.
create or replace function app.member_last_activity(p_member text)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select greatest(
    (select coalesce(m.linked_at, m.created_at) from public.members m where m.member_id = p_member),
    (select max(arrived_at) from public.drive_attendance where member_id = p_member),
    (select max(submitted_at) from public.volunteering_entries where member_id = p_member),
    (select max(submitted_at) from public.work_submissions where member_id = p_member),
    (select max(greatest(started_at, stage_changed_at)) from public.work_assignments where member_id = p_member),
    (select max(completed_at) from public.onboarding_item_completions where member_id = p_member))
$$;

-- Active volunteers (regular members) with either flag, for HR, Operations (organisation-wide) or a department's
-- leaders (their department only). Pass a department to narrow the list.
create or replace function api.member_activity_flags(p_department_id text default null)
returns table (member_id text, display_name text, primary_department_id text, last_activity_at timestamptz,
               inactive boolean, inactive_since timestamptz, check_in_due timestamptz, no_shows int, on_no_show_list boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean;
begin
  perform app.require_member();
  v_all := app.has_capability('hr.members.read') or app.has_capability('operations.read.all');
  perform app.require(v_all or (p_department_id is not null and (app.has_department_capability('work.read.department', p_department_id)
                                                                 or app.has_capability('work.read.all'))), 'ACTIVITY_FLAGS_NOT_AUTHORISED');
  return query
    with base as (
      select m.member_id, m.display_name, m.primary_department_id, app.member_last_activity(m.member_id) as last_at,
             (select count(*)::int from public.drive_rsvps r where r.member_id = m.member_id and r.outcome = 'no_show') as ns
      from public.members m
      where m.status = 'active' and m.member_type = 'regular_member'   -- the HR rule is about volunteers, not appointed leaders
        and (p_department_id is null or exists (select 1 from public.member_departments md
                                                 where md.member_id = m.member_id and md.department_id = p_department_id)))
    select b.member_id, b.display_name, b.primary_department_id, b.last_at,
           b.last_at < now() - interval '6 weeks',
           case when b.last_at < now() - interval '6 weeks' then b.last_at + interval '6 weeks' end,
           case when b.last_at < now() - interval '6 weeks' then b.last_at + interval '8 weeks' end,
           b.ns, b.ns >= 3
    from base b
    where b.last_at < now() - interval '6 weeks' or b.ns >= 3
    order by b.last_at;
end $$;

-- The drive register also says when someone is on the no-show list (3+ before this drive).
-- (api.drive_register already returns past_no_shows; the website shows the flag from it.)

do $$
declare f text;
begin
  foreach f in array array['api.member_activity_flags(text)', 'api.request_volunteering_certificate(int)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke all on function app.member_last_activity(text) from public, anon, authenticated';
end $$;
