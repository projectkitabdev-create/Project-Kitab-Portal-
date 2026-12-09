-- =============================================================================
-- Drive feedback: a reminder for attendees who have not sent it (VM feature, 9 Dec 2026)
-- -----------------------------------------------------------------------------
-- docs/departments/volunteer-management.md, "Feedback summary": the drive's managers (its POC
-- and the department's leaders, app.managed_drive) see the summary on the drive desk and can
-- remind everyone who came and has not sent feedback. A reminder is possible from the end of
-- the drive for 14 days, at most once every 24 hours per drive. No member data is stored here
-- beyond the time of the last reminder.
-- =============================================================================

alter table public.drives add column feedback_reminded_at timestamptz;

create or replace function api.remind_drive_feedback(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id); v_count int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  perform app.require(v_d.status <> 'cancelled', 'DRIVE_CANCELLED');
  perform app.require(now() >= v_d.ends_at and now() < v_d.ends_at + interval '14 days', 'DRIVE_FEEDBACK_REMIND_WINDOW');
  perform app.require(v_d.feedback_reminded_at is null or v_d.feedback_reminded_at < now() - interval '24 hours', 'DRIVE_FEEDBACK_REMINDED_RECENTLY');
  select count(*) into v_count from public.drive_attendance a
   where a.drive_id = p_drive_id and a.member_id <> v_actor
     and not exists (select 1 from public.drive_feedback f where f.drive_id = a.drive_id and f.member_id = a.member_id);
  perform app.require(v_count > 0, 'DRIVE_FEEDBACK_NONE_MISSING');
  perform app.notify(a.member_id, 'drives', 'drive.feedback_reminder', 'How did the drive go?',
                     'Tell us how "' || left(v_d.title, 80) || '" went. It takes a minute and helps the next one.', 'drives', p_drive_id)
  from public.drive_attendance a
   where a.drive_id = p_drive_id and a.member_id <> v_actor
     and not exists (select 1 from public.drive_feedback f where f.drive_id = a.drive_id and f.member_id = a.member_id);
  update public.drives set feedback_reminded_at = now(), updated_at = now() where drive_id = p_drive_id;
  perform app.audit('drives', 'drive.feedback_reminded', null, p_drive_id, v_d.department_id, null, jsonb_build_object('count', v_count));
  return jsonb_build_object('ok', true, 'reminded', v_count);
end $$;

revoke all on function api.remind_drive_feedback(text) from public, anon;
grant execute on function api.remind_drive_feedback(text) to authenticated;
