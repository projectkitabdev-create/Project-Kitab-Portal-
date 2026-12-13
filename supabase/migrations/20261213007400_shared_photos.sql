-- =============================================================================
-- Shared profile photos in Messages (owner, 13 Dec 2026). A member who chose to show their photo to
-- every member ("members") now has it next to their messages, not only on their verified card.
-- Members could already open these photo files (storage policy member_photos_read, migration 3100);
-- this lets them read which file belongs to whom. "Only me" photos stay private to their owner.
-- =============================================================================

create policy shared_photos_read on public.member_cards for select to authenticated
  using (photo_visibility = 'members' and photo_path is not null and app.is_active_member());
