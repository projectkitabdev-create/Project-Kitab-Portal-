-- =============================================================================
-- Messaging update, phase 3: link previews, up to five pictures per message, built-in stickers.
-- Spec: docs/MESSAGING-2.md.
--  - A preview is written only by the "link-preview" server function (service role). Its
--    thumbnail is a small JPEG kept in the row, so it goes when the message goes and needs no
--    Storage rules of its own.
--  - message_files now holds one row per picture.
--  - A sticker is one of a fixed set drawn by the website; nothing is uploaded.
-- =============================================================================

alter table public.message_files add column position smallint not null default 1 check (position between 1 and 5);
alter table public.message_files drop constraint message_files_pkey;
alter table public.message_files add constraint message_files_pkey primary key (message_id, position);

alter table public.messages add column sticker text
  check (sticker ~ '^[a-z]+(-[a-z]+)*$' and char_length(sticker) <= 30);
-- A sticker message cannot be turned into other words by editing it.
alter table public.messages add constraint messages_sticker_body
  check (sticker is null or body = 'Sticker' or hidden_at is not null or removed_at is not null);

create table public.link_previews (
  message_id  text primary key references public.messages (message_id) on delete cascade,
  url         text not null check (char_length(url) <= 2000),
  title       text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 300),
  image       text check (image ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' and char_length(image) <= 48000),
  created_at  timestamptz not null default now()
);
alter table public.link_previews enable row level security;
revoke all on public.link_previews from anon, authenticated;
grant select on public.link_previews to authenticated;
create policy link_previews_read on public.link_previews for select to authenticated
  using (exists (select 1 from public.messages m where m.message_id = link_previews.message_id
                  and m.hidden_at is null and m.removed_at is null and app.can_read_channel(m.channel_id)));

-- Editing the link out, hiding, deleting or the yearly emptying drops the preview.
create or replace function app.drop_stale_preview()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.link_previews p where p.message_id = new.message_id
     and (new.hidden_at is not null or new.removed_at is not null or position(p.url in new.body) = 0);
  return new;
end $$;
create trigger messages_drop_stale_preview after update of body, hidden_at, removed_at on public.messages
  for each row execute function app.drop_stale_preview();

-- The first https link of my own message, if it still needs a preview. Drive and Docs links
-- already have their own card.
create or replace function api.link_preview_target(p_message text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_url text;
begin
  perform app.rate_limit('link_preview', 30, interval '10 minutes');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.author_member_id = v_me
                      and v_msg.hidden_at is null and v_msg.removed_at is null, 'MESSAGE_NOT_FOUND');
  v_url := rtrim(substring(v_msg.body from 'https://[^\s<>"]+'), '.,;:!?)]}''*_`');
  if v_url is null or char_length(v_url) > 2000 or v_url ~* '^https://(docs|drive)\.google\.com/'
     or exists (select 1 from public.link_previews p where p.message_id = p_message) then
    v_url := null;
  end if;
  return jsonb_build_object('url', v_url);
end $$;

create or replace function api.save_link_preview(p_message text, p_url text, p_title text, p_description text default '', p_image text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into public.link_previews (message_id, url, title, description, image)
  select m.message_id, p_url, left(btrim(p_title), 200), left(btrim(coalesce(p_description, '')), 300), p_image
    from public.messages m
   where m.message_id = p_message and m.hidden_at is null and m.removed_at is null and position(p_url in m.body) > 0
  on conflict (message_id) do nothing;
  if found then
    update public.messages set touched_at = now() where message_id = p_message;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- One to five pictures with an optional caption, quote or thread. send_message does every check.
create or replace function api.send_images(p_channel text, p_images jsonb, p_caption text default '',
                                           p_mentions text[] default '{}', p_parent text default null, p_quote text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me text := app.require_member(); v_out jsonb; v_img record; v_size bigint; v_caption text;
begin
  perform app.require(app.member_can_share(v_me), 'IMAGE_NOT_ALLOWED');
  perform app.require(jsonb_typeof(p_images) = 'array', 'IMAGE_NOT_UPLOADED');
  perform app.require(jsonb_array_length(p_images) between 1 and 5, 'IMAGE_COUNT_INVALID');
  perform app.require((select count(distinct e ->> 'path') from jsonb_array_elements(p_images) e) = jsonb_array_length(p_images), 'IMAGE_NOT_UPLOADED');
  v_caption := coalesce(nullif(btrim(coalesce(p_caption, '')), ''), 'Photo');
  if p_quote is null then
    v_out := api.send_message(p_channel, v_caption, p_mentions, p_parent);
  else
    v_out := api.send_quote(p_channel, v_caption, p_quote, p_mentions, p_parent);
  end if;
  for v_img in select e.value as v, e.ordinality as n from jsonb_array_elements(p_images) with ordinality e loop
    select coalesce((o.metadata ->> 'size')::bigint, 0) into v_size
      from storage.objects o where o.bucket_id = 'message-files' and o.name = v_img.v ->> 'path';
    perform app.require(found and split_part(v_img.v ->> 'path', '/', 1) = v_me
                        and not app.message_file_attached(v_img.v ->> 'path'), 'IMAGE_NOT_UPLOADED');
    perform app.require(v_size <= 409600, 'IMAGE_TOO_LARGE');
    perform app.require((v_img.v ->> 'width')::int between 1 and 4000 and (v_img.v ->> 'height')::int between 1 and 4000, 'IMAGE_NOT_UPLOADED');
    insert into public.message_files (message_id, position, path, size_bytes, width, height)
    values (v_out ->> 'messageId', v_img.n, v_img.v ->> 'path', v_size, (v_img.v ->> 'width')::int, (v_img.v ->> 'height')::int);
  end loop;
  return v_out;
end $$;

create or replace function api.send_sticker(p_channel text, p_sticker text, p_parent text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_out jsonb;
begin
  perform app.require(p_sticker is not null and p_sticker ~ '^[a-z]+(-[a-z]+)*$' and char_length(p_sticker) <= 30, 'STICKER_INVALID');
  v_out := api.send_message(p_channel, 'Sticker', '{}', p_parent);
  update public.messages set sticker = p_sticker where message_id = v_out ->> 'messageId';
  return v_out;
end $$;

-- Forwarding now copies every picture (one new path each) and keeps a sticker a sticker.
drop function api.forward_message(text, text, text);
create function api.forward_message(p_message text, p_channel text, p_paths text[] default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_images jsonb; v_count int; v_out jsonb; v_text text;
begin
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.hidden_at is null and v_msg.removed_at is null, 'MESSAGE_NOT_FOUND');
  select count(*), jsonb_agg(jsonb_build_object('path', p_paths[f.position], 'width', f.width, 'height', f.height) order by f.position)
    into v_count, v_images from public.message_files f where f.message_id = p_message;
  perform app.require(v_count = coalesce(cardinality(p_paths), 0), 'IMAGE_NOT_UPLOADED');
  v_text := left(coalesce(v_msg.announcement_title || E'\n', '') || v_msg.body, 4000);
  if v_msg.sticker is not null then
    v_out := api.send_sticker(p_channel, v_msg.sticker);
  elsif v_count = 0 then
    v_out := api.send_message(p_channel, v_text);
  else
    v_out := api.send_images(p_channel, v_images, v_text);
  end if;
  update public.messages set forwarded = true where message_id = v_out ->> 'messageId';
  return v_out;
end $$;

-- The same three reads as before, now with every picture, the sticker and the preview.
create or replace function app.message_json(p_me text, m public.messages)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'messageId', m.message_id, 'authorId', m.author_member_id, 'author', a.display_name,
    'badge', app.member_badge(m.author_member_id), 'mine', m.author_member_id = p_me,
    'text', case when m.hidden_at is null then m.body
                 when app.can_moderate(p_me, m.channel_id) then (select h.body from public.message_hidden h where h.message_id = m.message_id) end,
    'hidden', m.hidden_at is not null,
    'hiddenReason', case when m.hidden_at is not null and app.can_moderate(p_me, m.channel_id)
                         then (select h.reason from public.message_hidden h where h.message_id = m.message_id) end,
    'removed', m.removed_at is not null,
    'deleted', m.deleted_at is not null,
    'canDelete', m.author_member_id = p_me and m.hidden_at is null and m.removed_at is null,
    'forwarded', m.forwarded,
    'quote', (select jsonb_build_object('messageId', q.message_id, 'author', qa.display_name,
                                        'text', case when q.hidden_at is null then left(q.body, 140) end)
                from public.messages q join public.members qa on qa.member_id = q.author_member_id
               where q.message_id = m.quote_message_id),
    'mentionsMe', p_me = any (m.mentions), 'mentions', to_jsonb(m.mentions),
    'edited', m.edited_at is not null, 'at', m.created_at,
    'canEdit', m.author_member_id = p_me and m.sticker is null and m.hidden_at is null and m.removed_at is null and m.created_at > now() - interval '24 hours'
               and app.channel_state(m.channel_id) = 'open',
    'pinned', exists (select 1 from public.message_pins p where p.message_id = m.message_id),
    'replies', (select count(*) from public.messages r where r.parent_message_id = m.message_id),
    'lastReplyAt', (select max(r.created_at) from public.messages r where r.parent_message_id = m.message_id),
    'title', m.announcement_title,
    'gotIt', case when m.announcement_title is not null
                  then exists (select 1 from public.announcement_reads r where r.message_id = m.message_id and r.member_id = p_me) end,
    'receipts', case when m.announcement_title is not null and m.author_member_id = p_me then app.announcement_counts(m) end,
    'image', (select jsonb_build_object('path', f.path, 'width', f.width, 'height', f.height)
                from public.message_files f
               where f.message_id = m.message_id and f.position = 1 and (m.hidden_at is null or app.can_moderate(p_me, m.channel_id))),
    'images', coalesce((select jsonb_agg(jsonb_build_object('path', f.path, 'width', f.width, 'height', f.height) order by f.position)
                          from public.message_files f
                         where f.message_id = m.message_id and (m.hidden_at is null or app.can_moderate(p_me, m.channel_id))), '[]'),
    'sticker', case when m.hidden_at is null then m.sticker end,
    'preview', (select jsonb_build_object('url', p.url, 'title', p.title, 'description', p.description, 'hasImage', p.image is not null)
                  from public.link_previews p where p.message_id = m.message_id and m.hidden_at is null),
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n, 'mine', x.mine) order by x.first_at)
        from (select r.emoji, count(*) as n, bool_or(r.member_id = p_me) as mine, min(r.created_at) as first_at
                from public.message_reactions r where r.message_id = m.message_id group by r.emoji) x), '[]'))
  from public.members a where a.member_id = m.author_member_id
$$;

create or replace function api.audit_messages(p_audit text, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_a public.audit_access;
begin
  select * into v_a from public.audit_access a where a.audit_id = p_audit and a.hr_member_id = v_me;
  perform app.require(v_a.audit_id is not null and app.has_open_audit(v_me, v_a.channel_id) and v_a.closed_at is null
                      and v_a.opened_at > now() - interval '24 hours', 'AUDIT_NOT_OPEN');
  return jsonb_build_object(
    'auditId', v_a.audit_id, 'label', v_a.channel_label, 'reason', v_a.reason,
    'messages', coalesce((
      select jsonb_agg(j order by at) from (
        select mm.created_at as at,
               jsonb_build_object('messageId', mm.message_id, 'parentId', mm.parent_message_id, 'author', a.display_name, 'at', mm.created_at,
                                  'title', coalesce(h.announcement_title, mm.announcement_title), 'text', coalesce(h.body, mm.body),
                                  'hidden', mm.hidden_at is not null, 'hiddenReason', h.reason,
                                  'image', (select jsonb_build_object('path', f.path, 'width', f.width, 'height', f.height)
                                              from public.message_files f where f.message_id = mm.message_id and f.position = 1),
                                  'images', coalesce((select jsonb_agg(jsonb_build_object('path', f.path, 'width', f.width, 'height', f.height) order by f.position)
                from public.message_files f where f.message_id = mm.message_id), '[]'),
                                  'sticker', mm.sticker,
                                  'edits', coalesce((select jsonb_agg(jsonb_build_object('text', e.body, 'replacedAt', e.replaced_at) order by e.edit_id)
                                                       from public.message_edits e where e.message_id = mm.message_id), '[]')) as j
          from public.messages mm
          join public.members a on a.member_id = mm.author_member_id
          left join public.message_hidden h on h.message_id = mm.message_id
         where mm.channel_id = v_a.channel_id and (p_before is null or mm.created_at < p_before)
         order by mm.created_at desc limit 100) t), '[]'));
end $$;

create or replace function api.chat_export_page(p_export text, p_after text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_e public.chat_exports; v_after public.messages; v_rows jsonb; v_next text; v_n int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_hr(v_me), 'RETENTION_NOT_AUTHORISED');
  select * into v_e from public.chat_exports e where e.export_id = p_export and e.hr_member_id = v_me;
  perform app.require(v_e.export_id is not null and v_e.created_at > now() - interval '24 hours', 'EXPORT_NOT_FOUND');
  if p_after is not null then
    select * into v_after from public.messages m where m.message_id = p_after;
    perform app.require(v_after.message_id is not null, 'EXPORT_NOT_FOUND');
  end if;
  select coalesce(jsonb_agg(t.j order by t.channel_id, t.created_at, t.message_id), '[]'), count(*),
         (array_agg(t.message_id order by t.channel_id desc, t.created_at desc, t.message_id desc))[1]
    into v_rows, v_n, v_next
    from (select mm.channel_id, mm.created_at, mm.message_id,
                 jsonb_build_object('messageId', mm.message_id, 'parentId', mm.parent_message_id,
                                    'channelId', mm.channel_id, 'channel', app.channel_label(mm.channel_id),
                                    'authorId', mm.author_member_id, 'author', a.display_name, 'at', mm.created_at,
                                    'title', coalesce(h.announcement_title, mm.announcement_title), 'text', coalesce(h.body, mm.body),
                                    'hiddenReason', h.reason,
                                    'images', coalesce((select jsonb_agg(f.path order by f.position) from public.message_files f where f.message_id = mm.message_id), '[]'),
                                    'sticker', mm.sticker,
                                    'toDelete', mm.created_at < v_e.cutoff,
                                    'edits', coalesce((select jsonb_agg(jsonb_build_object('text', e.body, 'replacedAt', e.replaced_at) order by e.edit_id)
                                                         from public.message_edits e where e.message_id = mm.message_id), '[]')) as j
            from public.messages mm
            join public.members a on a.member_id = mm.author_member_id
            left join public.message_hidden h on h.message_id = mm.message_id
           where mm.created_at <= v_e.through
             and (p_after is null or (mm.channel_id, mm.created_at, mm.message_id) > (v_after.channel_id, v_after.created_at, v_after.message_id))
           order by mm.channel_id, mm.created_at, mm.message_id
           limit 500) t;
  if v_n < 500 then
    update public.chat_exports set completed_at = coalesce(completed_at, now()) where export_id = p_export;
    v_next := null;
  end if;
  return jsonb_build_object('rows', v_rows, 'next', v_next);
end $$;

revoke all on function app.message_json(text, public.messages), app.drop_stale_preview() from public, anon, authenticated;
revoke all on function api.link_preview_target(text), api.send_images(text, jsonb, text, text[], text, text),
  api.send_sticker(text, text, text), api.forward_message(text, text, text[]) from public, anon;
grant execute on function api.link_preview_target(text), api.send_images(text, jsonb, text, text[], text, text),
  api.send_sticker(text, text, text), api.forward_message(text, text, text[]) to authenticated;
-- Only the server function may write a preview.
revoke all on function api.save_link_preview(text, text, text, text, text) from public, anon, authenticated;
grant usage on schema api to service_role;
grant execute on function api.save_link_preview(text, text, text, text, text) to service_role;
