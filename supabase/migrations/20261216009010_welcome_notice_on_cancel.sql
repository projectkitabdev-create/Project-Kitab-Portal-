-- =============================================================================
-- Migration 9010: a cancelled invitation clears its "New volunteer to welcome" notice.
--
-- Migration 4900 tells the volunteer-welcome team when a volunteer is added. If the
-- invitation is then cancelled (for example to re-invite the person under the right email),
-- the first notice stayed unread next to the new one, so the Inbox showed the same person
-- twice. From now on, cancelling an invitation (the member goes from invited to inactive)
-- marks that member's welcome notices as read. Notices already in the Inbox are not changed.
-- =============================================================================

create or replace function app.welcome_notice_cancelled()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications
     set is_read = true, read_at = now()
   where event_type = 'welcome.new_volunteer'
     and related_record_id = new.member_id
     and not is_read;
  return new;
end $$;

create trigger welcome_notice_cancelled after update of status on public.members
  for each row when (old.status = 'invited' and new.status = 'inactive')
  execute function app.welcome_notice_cancelled();

revoke execute on function app.welcome_notice_cancelled() from public, anon, authenticated;
