-- =============================================================================
-- Volunteer Portal, step 3: what the phone screens need. Spec: docs/VOLUNTEER-PORTAL.md.
--  - The ticket's "Briefed" hole is punched when the volunteer says they have read the briefing.
--  - A drive with no limit on places returned 0 places left, which reads as full. It now returns null.
-- =============================================================================

alter table public.volunteer_signups add column briefed_at timestamptz;

create or replace function api.volunteer_drives()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id(); v public.volunteers;
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  select * into v from public.volunteers where volunteer_id = v_id;
  return jsonb_build_object('ok', true,
    'totalHours', (select coalesce(sum(hours), 0) from public.volunteer_attendance where volunteer_id = v_id and outcome = 'counted'),
    'drives', coalesce((
      select jsonb_agg(jsonb_build_object('driveId', d.drive_id, 'kind', d.kind, 'title', d.title, 'area', d.volunteer_area,
               'startsAt', d.starts_at, 'endsAt', d.ends_at, 'status', d.status, 'cancelReason', d.cancel_reason,
               'placesLeft', case when d.list_locked_at is not null then 0
                                  when d.capacity is null then null  -- no limit
                                  else greatest(d.capacity - app.drive_places_taken(d.drive_id), 0) end,
               'canJoin', d.status = 'open' and now() < d.ends_at and app.volunteer_can_join(v_id, (d.starts_at at time zone 'Asia/Kolkata')::date),
               'clash', app.volunteer_clash(v_id, d.drive_id),
               'mine', case when s.volunteer_id is not null then jsonb_build_object('status', s.status, 'standby', s.standby,
                         'confirmedAt', s.confirmed_at, 'briefedAt', s.briefed_at, 'lateMinutes', s.late_minutes, 'arrivedAt', a.arrived_at, 'leftAt', a.left_at,
                         'hours', a.hours, 'outcome', coalesce(a.outcome, s.outcome), 'feedbackSent', f.volunteer_id is not null) end)
             -- Where to go and who to call: only with a place, and only while the drive is on.
             || case when s.status = 'going' and not s.standby and d.status = 'open' then jsonb_build_object('place', jsonb_build_object(
                  'location', d.location, 'lat', d.lat, 'lng', d.lng, 'details', d.details, 'leadName', m.display_name, 'briefedAt', d.briefed_at,
                  'brief', case when b.drive_id is not null then jsonb_build_object('reportingPoint', b.reporting_point, 'mapUrl', b.map_url,
                             'dressCode', b.dress_code, 'bring', b.bring, 'contact', b.contact, 'groupUrl', b.group_url, 'notes', b.notes) end)) else '{}'::jsonb end
             order by d.starts_at, d.drive_id)
        from public.drives d
        join public.members m on m.member_id = d.poc_member_id
        left join public.volunteer_signups s on s.drive_id = d.drive_id and s.volunteer_id = v_id
        left join public.volunteer_attendance a on a.drive_id = d.drive_id and a.volunteer_id = v_id
        left join public.volunteer_feedback f on f.drive_id = d.drive_id and f.volunteer_id = v_id
        left join public.drive_briefs b on b.drive_id = d.drive_id
       where s.volunteer_id is not null
          or (d.volunteers_welcome and d.status = 'open' and d.ends_at > now() and v.status in ('waiting', 'approved'))), '[]'::jsonb));
end $$;

create or replace function api.volunteer_read_briefing(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives := app.volunteer_on_drive(p_drive_id); v_id text := app.current_volunteer_id();
begin
  perform app.require(v_d.status = 'open' and exists (select 1 from public.volunteer_signups
                       where drive_id = p_drive_id and volunteer_id = v_id and status = 'going' and not standby), 'DRIVE_RSVP_NOT_FOUND');
  perform app.require(exists (select 1 from public.drive_briefs where drive_id = p_drive_id), 'DRIVE_BRIEF_NOT_READY');
  update public.volunteer_signups set briefed_at = coalesce(briefed_at, now()) where drive_id = p_drive_id and volunteer_id = v_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function api.volunteer_read_briefing(text) from public, anon;
grant execute on function api.volunteer_read_briefing(text) to authenticated;
