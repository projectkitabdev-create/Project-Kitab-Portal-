-- =============================================================================
-- Messaging, phase 5: pictures. Spec: docs/MESSAGING.md, owner's answers of 14 Dec 2026.
--  - Private Storage bucket "message-files". The browser shrinks a picture to about 200 KB
--    before upload; the bucket refuses anything over 400 KB.
--  - PDFs, Docs and Sheets are NOT uploaded: they are Google Drive links inside the message
--    text, previewed by the browser. Nothing here is needed for them.
--  - A file is readable only by people who can read its message. A hidden message's picture is
--    readable by moderators and by HR during an audit. HR making the yearly log reads old ones.
--  - A member uploads into their own folder, then attaches with api.send_image.
--  - The admin page shows how much of the free 1 GB is used.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('message-files', 'message-files', false, 409600, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function app.can_see_message_file(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.message_files f join public.messages m on m.message_id = f.message_id
     where f.path = p_path
       and ((app.can_read_channel(m.channel_id) and (m.hidden_at is null or app.can_moderate(app.current_member_id(), m.channel_id)))
            or app.has_open_audit(app.current_member_id(), m.channel_id)
            -- HR making the yearly log puts the pictures that are about to be deleted inside it.
            or (app.is_hr(app.current_member_id()) and exists (
                  select 1 from public.chat_exports e
                   where e.hr_member_id = app.current_member_id() and e.purged_at is null
                     and e.created_at > now() - interval '24 hours' and m.created_at < e.cutoff))))
$$;

-- Own folder, a member who may share, and not more than 40 uploads an hour.
create or replace function app.can_upload_message_file(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.member_can_share(app.current_member_id())
     and split_part(p_path, '/', 1) = app.current_member_id()
     and p_path ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9-]+\.(jpg|png|webp)$'
     and (select count(*) from storage.objects o
           where o.bucket_id = 'message-files' and split_part(o.name, '/', 1) = app.current_member_id()
             and o.created_at > now() - interval '1 hour') < 40
$$;

create or replace function app.message_file_attached(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.message_files f where f.path = p_path)
$$;

create or replace function app.message_file_queued(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_hr(app.current_member_id()) and exists (select 1 from public.message_file_purge q where q.path = p_path)
$$;

create policy message_files_bucket_read on storage.objects for select to authenticated using (
  bucket_id = 'message-files' and app.current_member_id() is not null
  and (app.can_see_message_file(name)
       or ((storage.foldername(name))[1] = app.current_member_id() and not app.message_file_attached(name))
       or app.message_file_queued(name)));
create policy message_files_bucket_add on storage.objects for insert to authenticated with check (
  bucket_id = 'message-files' and app.can_upload_message_file(name));
-- A member removes only an upload that never reached a message; HR removes what the yearly deletion queued.
create policy message_files_bucket_remove on storage.objects for delete to authenticated using (
  bucket_id = 'message-files'
  and (((storage.foldername(name))[1] = app.current_member_id() and not app.message_file_attached(name)) or app.message_file_queued(name)));

-- A picture with an optional caption. send_message does every check and notification.
create or replace function api.send_image(p_channel text, p_path text, p_width int, p_height int,
                                          p_caption text default '', p_mentions text[] default '{}', p_parent text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_size bigint; v_out jsonb;
begin
  perform app.require(app.member_can_share(v_me), 'IMAGE_NOT_ALLOWED');
  select coalesce((o.metadata ->> 'size')::bigint, 0) into v_size
    from storage.objects o where o.bucket_id = 'message-files' and o.name = p_path;
  perform app.require(found and split_part(p_path, '/', 1) = v_me and not app.message_file_attached(p_path), 'IMAGE_NOT_UPLOADED');
  perform app.require(v_size <= 409600, 'IMAGE_TOO_LARGE');
  perform app.require(p_width between 1 and 4000 and p_height between 1 and 4000, 'IMAGE_NOT_UPLOADED');
  v_out := api.send_message(p_channel, coalesce(nullif(btrim(coalesce(p_caption, '')), ''), 'Photo'), p_mentions, p_parent);
  insert into public.message_files (message_id, path, size_bytes, width, height)
  values (v_out ->> 'messageId', p_path, v_size, p_width, p_height);
  return v_out;
end $$;

-- For the admin page: what Storage holds, by bucket.
create or replace function api.storage_usage()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_hr(v_me) or app.has_capability('admin.members.read'), 'STORAGE_USAGE_NOT_AUTHORISED');
  return jsonb_build_object(
    'limitBytes', 1073741824,
    'buckets', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', x.bucket_id, 'files', x.n, 'bytes', x.bytes) order by x.bytes desc)
        from (select o.bucket_id, count(*) as n, coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes
                from storage.objects o group by o.bucket_id) x), '[]'));
end $$;

revoke all on function app.can_see_message_file(text), app.can_upload_message_file(text), app.message_file_attached(text),
  app.message_file_queued(text) from public, anon;
grant execute on function app.can_see_message_file(text), app.can_upload_message_file(text), app.message_file_attached(text),
  app.message_file_queued(text) to authenticated;
revoke all on function api.send_image(text, text, int, int, text, text[], text), api.storage_usage() from public, anon;
grant execute on function api.send_image(text, text, int, int, text, text[], text), api.storage_usage() to authenticated;
