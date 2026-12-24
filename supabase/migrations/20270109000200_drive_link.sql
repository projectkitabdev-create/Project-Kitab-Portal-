-- The shareable drive link: volunteer.projectkitab.org/d/<drive id> (docs/VOLUNTEER-PORTAL.md, step 5).
-- Anyone with the link sees the drive's date, area and places left. Never its title (someone may have
-- typed a school's name), time, address, details or any person: those come after sign-in. Only drives
-- open to volunteers answer. The drive id is random, so links cannot be guessed.
create or replace function api.drive_preview(p_drive_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object(
             'state', case when d.status = 'cancelled' then 'cancelled'
                           when d.status = 'completed' or d.ends_at <= now() then 'over' else 'open' end,
             'kind', d.kind,
             'area', d.volunteer_area,
             'on', (d.starts_at at time zone 'Asia/Kolkata')::date,
             'placesLeft', case when d.list_locked_at is not null then 0
                                when d.capacity is null then null  -- no limit
                                else greatest(d.capacity - app.drive_places_taken(d.drive_id), 0) end,
             'signupOpen', exists (select 1 from public.volunteer_settings where signup_open))
      from public.drives d
     where d.drive_id = p_drive_id and d.volunteers_welcome), '{"state": "gone"}'::jsonb)
$$;
revoke all on function api.drive_preview(text) from public;
grant execute on function api.drive_preview(text) to anon, authenticated;
