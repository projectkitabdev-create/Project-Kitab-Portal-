-- =============================================================================
-- Messaging retention: kept for 1 year (owner, 14 Dec 2026).
--  1. When a message passes a year old, HR is told (at most once in 30 days).
--  2. HR downloads the full chat log as one file the portal builds, page by page.
--  3. Only after the last page was served, and after HR types DELETE, messages older than a
--     year are deleted for good, with their pictures.
--  - The audit trail stays: hidden text, earlier versions, audits and reports.
--  - Nothing is ever deleted on a timer. The one function that deletes is
--    api.purge_old_messages, and it needs HR's own complete export from the last 24 hours.
--  - A thread's first message that is over a year old but still has newer replies is emptied,
--    not removed, so the newer replies keep their place.
-- =============================================================================

create or replace function app.prompt_retention()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare v_member text;
begin
  if exists (select 1 from public.messages m where m.created_at < now() - interval '1 year' and m.removed_at is null)
     and not exists (select 1 from public.notifications n where n.event_type = 'retention.due' and n.created_at > now() - interval '30 days') then
    for v_member in select m.member_id from public.members m where m.status = 'active' and app.is_hr(m.member_id) loop
      perform app.notify(v_member, 'messages', 'retention.due', 'Yearly chat log: download it now',
                         'Messages over a year old are ready to remove. Download the log first on Administration.',
                         'administration', null, 'normal');
    end loop;
  end if;
  return null;
end $$;
create trigger messages_retention_prompt after insert on public.messages for each statement execute function app.prompt_retention();

create or replace function api.retention_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_cutoff timestamptz := now() - interval '1 year';
begin
  perform app.require(app.is_hr(v_me), 'RETENTION_NOT_AUTHORISED');
  return jsonb_build_object(
    'oldestAt', (select min(created_at) from public.messages where removed_at is null),
    'due', (select count(*) from public.messages where removed_at is null and created_at < v_cutoff),
    'total', (select count(*) from public.messages),
    'pendingFiles', coalesce((select jsonb_agg(path order by queued_at, path) from
                               (select path, queued_at from public.message_file_purge order by queued_at, path limit 500) q), '[]'),
    'lastPurge', (select jsonb_build_object('at', e.purged_at, 'count', e.purged_count, 'by', m.display_name)
                    from public.chat_exports e join public.members m on m.member_id = e.hr_member_id
                   where e.purged_at is not null order by e.purged_at desc limit 1));
end $$;

create or replace function api.begin_chat_export()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_id text := app.new_id('EXP-', 12); v_n int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_hr(v_me), 'RETENTION_NOT_AUTHORISED');
  perform app.rate_limit('chat_export', 5, interval '1 day');
  select count(*) into v_n from public.messages where created_at <= now();
  insert into public.chat_exports (export_id, hr_member_id, cutoff, through, message_count)
  values (v_id, v_me, now() - interval '1 year', now(), v_n);
  perform app.audit('messaging', 'chat_log.exported', null, v_id, null, null, jsonb_build_object('messages', v_n));
  return jsonb_build_object('ok', true, 'exportId', v_id, 'total', v_n,
                            'cutoff', now() - interval '1 year', 'through', now());
end $$;

-- The file, 500 messages at a time, conversation by conversation and oldest first.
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
                                    'image', (select f.path from public.message_files f where f.message_id = mm.message_id),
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

-- Deletes messages over a year old. p_confirm must be the word DELETE.
create or replace function api.purge_old_messages(p_export text, p_confirm text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_e public.chat_exports; v_deleted int; v_stubbed int; v_total int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_hr(v_me), 'RETENTION_NOT_AUTHORISED');
  perform app.require(coalesce(p_confirm, '') = 'DELETE', 'PURGE_NOT_CONFIRMED');
  select * into v_e from public.chat_exports e where e.export_id = p_export and e.hr_member_id = v_me for update;
  perform app.require(v_e.export_id is not null, 'EXPORT_NOT_FOUND');
  perform app.require(v_e.completed_at is not null and v_e.completed_at > now() - interval '24 hours' and v_e.purged_at is null,
                      'EXPORT_NOT_COMPLETE');

  -- Pictures of everything about to go, and uploads that never reached a message.
  insert into public.message_file_purge (path)
  select f.path from public.message_files f join public.messages m on m.message_id = f.message_id where m.created_at < v_e.cutoff
  union
  select o.name from storage.objects o
   where o.bucket_id = 'message-files' and o.created_at < now() - interval '1 day' and not app.message_file_attached(o.name)
  on conflict do nothing;
  delete from public.message_files f using public.messages m where m.message_id = f.message_id and m.created_at < v_e.cutoff;

  select count(*) into v_total from public.messages where created_at < v_e.cutoff and removed_at is null;

  -- Old thread starters with newer replies: empty them.
  delete from public.message_reactions r using public.messages m
   where m.message_id = r.message_id and m.created_at < v_e.cutoff;
  delete from public.message_pins p using public.messages m where m.message_id = p.message_id and m.created_at < v_e.cutoff;
  delete from public.announcement_reads r using public.messages m where m.message_id = r.message_id and m.created_at < v_e.cutoff;
  update public.messages p
     set body = 'Removed after one year', mentions = '{}', announcement_title = null, removed_at = now(), touched_at = now()
   where p.created_at < v_e.cutoff and p.removed_at is null and p.parent_message_id is null
     and exists (select 1 from public.messages r where r.parent_message_id = p.message_id and r.created_at >= v_e.cutoff);
  get diagnostics v_stubbed = row_count;
  delete from public.messages m
   where m.created_at < v_e.cutoff
     and not exists (select 1 from public.messages r where r.parent_message_id = m.message_id and r.created_at >= v_e.cutoff);
  v_deleted := greatest(v_total - v_stubbed, 0);

  update public.chat_exports set purged_at = now(), purged_count = v_total where export_id = p_export;
  update public.notifications set is_read = true, read_at = coalesce(read_at, now()) where event_type = 'retention.due' and not is_read;
  perform app.audit('messaging', 'messages.purged', null, p_export, null, null,
                    jsonb_build_object('deleted', v_deleted, 'emptied', v_stubbed, 'olderThan', v_e.cutoff));
  return jsonb_build_object('ok', true, 'deleted', v_deleted, 'emptied', v_stubbed,
                            'files', coalesce((select jsonb_agg(path order by queued_at, path) from
                                                (select path, queued_at from public.message_file_purge order by queued_at, path limit 500) q), '[]'));
end $$;

-- After the browser removed the files: forget the ones that are really gone.
create or replace function api.purge_files_done()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_hr(v_me), 'RETENTION_NOT_AUTHORISED');
  delete from public.message_file_purge q
   where not exists (select 1 from storage.objects o where o.bucket_id = 'message-files' and o.name = q.path);
  return jsonb_build_object('ok', true, 'left', (select count(*) from public.message_file_purge));
end $$;

revoke all on function app.prompt_retention() from public, anon, authenticated;
revoke all on function api.retention_status(), api.begin_chat_export(), api.chat_export_page(text, text),
  api.purge_old_messages(text, text), api.purge_files_done() from public, anon;
grant execute on function api.retention_status(), api.begin_chat_export(), api.chat_export_page(text, text),
  api.purge_old_messages(text, text), api.purge_files_done() to authenticated;
