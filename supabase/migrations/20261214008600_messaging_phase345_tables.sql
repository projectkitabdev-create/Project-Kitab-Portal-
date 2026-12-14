-- =============================================================================
-- Messaging, phases 3 to 5: tables, helpers and the shared message reads.
-- Spec: docs/MESSAGING.md (signed off 9 Dec 2026; owner's answers 14 Dec 2026).
-- The writes are in migrations 8610 (announcements), 8620 (hide and audit), 8630 (pictures)
-- and 8640 (the yearly download and deletion).
--
--  - Announcements are messages with a title. "Got it" is a row in announcement_reads.
--  - Hiding MOVES the text out of public.messages into message_hidden. Members can select
--    messages (and Realtime sends the whole row), so the row itself must not keep hidden text.
--  - message_edits and message_hidden are the audit trail: no foreign key to messages, so the
--    yearly deletion (8640) leaves them in place.
-- =============================================================================

alter table public.messages add column announcement_title text check (char_length(announcement_title) between 1 and 120);
-- Set on a message the yearly deletion emptied because newer replies still hang from it.
alter table public.messages add column removed_at timestamptz;
create index messages_created_idx on public.messages (created_at);
create index messages_announcement_idx on public.messages (channel_id, created_at desc) where announcement_title is not null;

create table public.announcement_reads (
  message_id text not null references public.messages (message_id) on delete cascade,
  member_id  text not null references public.members (member_id) on delete cascade,
  read_at    timestamptz not null default now(),
  primary key (message_id, member_id)
);

create table public.message_hidden (
  message_id          text primary key,
  channel_id          text not null,
  author_member_id    text not null,
  body                text not null,
  announcement_title  text,
  reason              text not null,
  hidden_by_member_id text not null,
  sent_at             timestamptz not null,
  hidden_at           timestamptz not null default now()
);

create table public.audit_access (
  audit_id      text primary key,
  hr_member_id  text not null references public.members (member_id),
  channel_id    text not null,          -- no foreign key: the record outlives the conversation
  channel_label text not null,
  reason        text not null,
  opened_at     timestamptz not null default now(),
  closed_at     timestamptz
);
create index audit_access_hr_idx on public.audit_access (hr_member_id, opened_at desc);

create table public.audit_reports (
  report_id  text primary key,
  audit_id   text not null references public.audit_access (audit_id),
  summary    text not null,
  created_at timestamptz not null default now()
);

create table public.message_files (
  message_id text primary key references public.messages (message_id) on delete cascade,
  path       text not null unique,
  size_bytes int not null default 0,
  width      int not null check (width between 1 and 4000),
  height     int not null check (height between 1 and 4000)
);
-- Pictures whose message is gone, waiting for HR's browser to delete the file from Storage.
create table public.message_file_purge (path text primary key, queued_at timestamptz not null default now());

create table public.chat_exports (
  export_id     text primary key,
  hr_member_id  text not null references public.members (member_id),
  cutoff        timestamptz not null,   -- messages older than this may be deleted
  through       timestamptz not null,   -- the file holds everything up to this moment
  message_count int not null,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz,            -- the last page of the file was served
  purged_at     timestamptz,
  purged_count  int
);

-- The audit trail must outlive the message.
alter table public.message_edits drop constraint message_edits_message_id_fkey;
alter table public.message_edits add column channel_id text, add column author_member_id text;
update public.message_edits e set channel_id = m.channel_id, author_member_id = m.author_member_id
  from public.messages m where m.message_id = e.message_id;
create or replace function app.message_edit_context()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select m.channel_id, m.author_member_id into new.channel_id, new.author_member_id
    from public.messages m where m.message_id = new.message_id;
  return new;
end $$;
create trigger message_edits_context before insert on public.message_edits for each row execute function app.message_edit_context();

-- -----------------------------------------------------------------------------
-- Who may do what
-- -----------------------------------------------------------------------------
create or replace function app.is_hr(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.member_holds_role(p_member, array['hr_admin'])
$$;

-- An audit stays open until HR closes it, and lapses after 24 hours if they forget.
create or replace function app.has_open_audit(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_hr(p_member) and exists (
    select 1 from public.audit_access a
     where a.hr_member_id = p_member and a.channel_id = p_channel and a.closed_at is null
       and a.opened_at > now() - interval '24 hours')
$$;

-- Hiding: HR everywhere; otherwise the people who run that conversation, if they are in it.
create or replace function app.can_moderate(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_hr(p_member) or (app.is_channel_member(p_member, p_channel) and coalesce((
    select case c.kind
      when 'department' then app.member_in_group(p_member, 'department_head', c.department_id)
      when 'division' then exists (select 1 from public.role_assignments ra
                                     join public.departments d on d.department_id = ra.department_id
                                    where ra.member_id = p_member and ra.revoked_at is null
                                      and ra.role_code = 'division_director' and d.division_id = c.division_id)
      when 'campaign' then app.member_holds_role(p_member, array['campaigns_leadership'])
                           or app.member_in_group(p_member, 'department_head', 'campaigns')
      when 'drive' then app.member_holds_role(p_member, array['integrated_operations', 'integrated_operations_director'])
      when 'group' then case c.group_key
        when 'campaigns' then app.member_holds_role(p_member, array['campaigns_leadership'])
                              or app.member_in_group(p_member, 'department_head', 'campaigns')
        when 'operations' then app.member_holds_role(p_member, array['integrated_operations_director'])
        when 'mentors' then app.member_holds_role(p_member, array['department_manager', 'acting_manager'])
        else false end
      else false end
      from public.channels c where c.channel_id = p_channel), false))
$$;

-- Announcements: HR and the board to everyone; a unit's own leads to their unit.
create or replace function app.can_announce(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_post_channel(p_member, p_channel) and coalesce((
    select case c.kind
      when 'announce' then app.is_hr(p_member) or app.member_in_group(p_member, 'board')
      when 'department' then app.member_in_group(p_member, 'department_head', c.department_id)
      when 'division' then exists (select 1 from public.role_assignments ra
                                     join public.departments d on d.department_id = ra.department_id
                                    where ra.member_id = p_member and ra.revoked_at is null
                                      and ra.role_code = 'division_director' and d.division_id = c.division_id)
      when 'campaign' then app.member_holds_role(p_member, array['campaigns_leadership'])
                           or app.member_in_group(p_member, 'department_head', 'campaigns')
      else false end
      from public.channels c where c.channel_id = p_channel), false)
$$;

-- Tier 2, Tier 3 and appointed members share pictures (spec section 2).
create or replace function app.member_can_share(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active'
                    and (m.tier in ('tier_2', 'tier_3') or m.member_type = 'appointed_role'))
$$;

-- -----------------------------------------------------------------------------
-- Row-level security. Every write goes through the api functions.
-- -----------------------------------------------------------------------------
alter table public.announcement_reads enable row level security;
alter table public.message_hidden enable row level security;
alter table public.audit_access enable row level security;
alter table public.audit_reports enable row level security;
alter table public.message_files enable row level security;
alter table public.message_file_purge enable row level security;
alter table public.chat_exports enable row level security;
revoke all on public.announcement_reads, public.message_hidden, public.audit_access, public.audit_reports,
  public.message_files, public.message_file_purge, public.chat_exports from anon, authenticated;
grant select on public.announcement_reads, public.message_hidden, public.audit_access, public.audit_reports,
  public.message_files, public.message_file_purge, public.chat_exports to authenticated;

create policy announcement_reads_own on public.announcement_reads for select to authenticated
  using (member_id = app.current_member_id());
create policy message_hidden_moderators on public.message_hidden for select to authenticated
  using (app.can_read_channel(channel_id) and app.can_moderate(app.current_member_id(), channel_id));
-- HR sees who opened which audit (not the reports); the board reads both.
create policy audit_access_read on public.audit_access for select to authenticated
  using (app.is_hr(app.current_member_id()) or app.member_in_group(app.current_member_id(), 'board'));
create policy audit_reports_board on public.audit_reports for select to authenticated
  using (app.member_in_group(app.current_member_id(), 'board'));
create policy message_files_read on public.message_files for select to authenticated
  using (exists (select 1 from public.messages m where m.message_id = message_files.message_id and app.can_read_channel(m.channel_id)
                    and (m.hidden_at is null or app.can_moderate(app.current_member_id(), m.channel_id))));
create policy message_file_purge_hr on public.message_file_purge for select to authenticated
  using (app.is_hr(app.current_member_id()));
create policy chat_exports_hr on public.chat_exports for select to authenticated
  using (app.is_hr(app.current_member_id()));

-- -----------------------------------------------------------------------------
-- Reads
-- -----------------------------------------------------------------------------

-- How many of the people an announcement was for have tapped "Got it".
create or replace function app.announcement_counts(m public.messages)
returns jsonb language sql stable security definer set search_path = '' as $$
  with people as (
    select x.member_id from public.members x
     where x.status = 'active' and x.member_id <> m.author_member_id and app.is_channel_member(x.member_id, m.channel_id))
  select jsonb_build_object(
    'total', (select count(*) from people),
    'read', (select count(*) from people p join public.announcement_reads r on r.message_id = m.message_id and r.member_id = p.member_id))
$$;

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
    'mentionsMe', p_me = any (m.mentions), 'mentions', to_jsonb(m.mentions),
    'edited', m.edited_at is not null, 'at', m.created_at,
    'canEdit', m.author_member_id = p_me and m.hidden_at is null and m.removed_at is null and m.created_at > now() - interval '24 hours'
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
               where f.message_id = m.message_id and (m.hidden_at is null or app.can_moderate(p_me, m.channel_id))),
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'count', x.n, 'mine', x.mine) order by x.first_at)
        from (select r.emoji, count(*) as n, bool_or(r.member_id = p_me) as mine, min(r.created_at) as first_at
                from public.message_reactions r where r.message_id = m.message_id group by r.emoji) x), '[]'))
  from public.members a where a.member_id = m.author_member_id
$$;

create or replace function api.channel_messages(p_channel text, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  return jsonb_build_object(
    'channelId', p_channel, 'label', app.channel_label(p_channel), 'state', app.channel_state(p_channel),
    'canPost', app.can_post_channel(v_me, p_channel), 'canPin', app.can_pin_channel(v_me, p_channel),
    'canAnnounce', app.can_announce(v_me, p_channel), 'canModerate', app.can_moderate(v_me, p_channel),
    'canShareImages', app.can_post_channel(v_me, p_channel) and app.member_can_share(v_me),
    'reason', app.channel_reason(p_channel),
    'notify', coalesce((select s.notify from public.channel_settings s where s.member_id = v_me and s.channel_id = p_channel),
                       app.channel_default_notify(p_channel)),
    'lastReadAt', (select s.last_read_at from public.channel_settings s where s.member_id = v_me and s.channel_id = p_channel),
    'pins', coalesce((
      select jsonb_agg(jsonb_build_object('messageId', mm.message_id, 'author', a.display_name, 'at', mm.created_at,
                                          'text', case when mm.hidden_at is null then left(mm.body, 140) end,
                                          'pinnedBy', b.display_name, 'pinnedAt', p.pinned_at) order by p.pinned_at desc)
        from public.message_pins p
        join public.messages mm on mm.message_id = p.message_id
        join public.members a on a.member_id = mm.author_member_id
        join public.members b on b.member_id = p.pinned_by_member_id
       where p.channel_id = p_channel), '[]'),
    'messages', coalesce((
      select jsonb_agg(j order by at) from (
        select mm.created_at as at, app.message_json(v_me, mm) as j
          from public.messages mm
         where mm.channel_id = p_channel and mm.parent_message_id is null
           and (p_before is null or mm.created_at < p_before)
         order by mm.created_at desc limit 50) t), '[]'));
end $$;

-- A thread, now saying whether the member may hide messages or add pictures there.
create or replace function api.thread_messages(p_message text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_parent public.messages;
begin
  v_parent := app.visible_message(v_me, p_message);
  perform app.require(v_parent.message_id is not null and v_parent.parent_message_id is null, 'MESSAGE_NOT_FOUND');
  return jsonb_build_object(
    'channelId', v_parent.channel_id, 'label', app.channel_label(v_parent.channel_id),
    'canPost', app.can_post_channel(v_me, v_parent.channel_id) and v_parent.hidden_at is null,
    'canModerate', app.can_moderate(v_me, v_parent.channel_id),
    'canShareImages', app.can_post_channel(v_me, v_parent.channel_id) and app.member_can_share(v_me),
    'parent', app.message_json(v_me, v_parent),
    'replies', coalesce((select jsonb_agg(app.message_json(v_me, r) order by r.created_at)
                           from public.messages r where r.parent_message_id = p_message), '[]'));
end $$;

revoke all on function app.message_edit_context(), app.is_hr(text), app.has_open_audit(text, text), app.can_moderate(text, text),
  app.can_announce(text, text), app.member_can_share(text), app.announcement_counts(public.messages),
  app.message_json(text, public.messages) from public, anon, authenticated;
-- Used by the policies above.
grant execute on function app.is_hr(text), app.can_moderate(text, text), app.member_in_group(text, text, text) to authenticated;
revoke all on function api.channel_messages(text, timestamptz) from public, anon;
grant execute on function api.channel_messages(text, timestamptz) to authenticated;
