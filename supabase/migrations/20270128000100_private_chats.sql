-- =============================================================================
-- Private chats, groups members start themselves, and groups across departments
-- (owner, 29 Dec 2026; reverses "no direct messages" of 7 Dec 2026). Spec: docs/MESSAGING-3.md.
--
--  - 'direct': two members. 'custom': a group a member starts, with named people, whole
--    departments, or both. Whole departments follow the register: people join and leave with them.
--  - Members only. Volunteer accounts are not members, so app.require_member() keeps them out.
--  - HR gets no standing access. It reads one of these chats only through an audit with a written,
--    logged reason, and finds it only by naming a member and giving that reason. They are left out
--    of the audit list, HR's edit history and the yearly log. Because the yearly log leaves them
--    out, the yearly deletion does too.
--  - Anyone in the chat can report a message. Reports go to HR (never to the group's admins). If
--    HR wrote the message, the Council gets it as well, and the author never reviews it.
--  - A block stops private messages both ways and being added to each other's groups.
-- =============================================================================

alter table public.channels drop constraint channels_kind_check;
alter table public.channels add constraint channels_kind_check
  check (kind in ('announce', 'department', 'division', 'campaign', 'drive', 'group', 'direct', 'custom'));
alter table public.channels
  add column title text check (char_length(title) between 2 and 60),
  add column created_by_member_id text references public.members (member_id) on delete set null,
  add column direct_key text unique,
  add column department_scope text not null default 'everyone' check (department_scope in ('everyone', 'heads')),
  add column closed_at timestamptz,
  add constraint channels_direct_key_check check ((kind = 'direct') = (direct_key is not null)),
  add constraint channels_title_check1 check ((kind = 'custom') = (title is not null));

create table public.chat_members (
  channel_id         text not null references public.channels (channel_id) on delete cascade,
  member_id          text not null references public.members (member_id) on delete cascade,
  added_by_member_id text references public.members (member_id) on delete set null,
  added_at           timestamptz not null default now(),
  is_admin           boolean not null default false,
  left_at            timestamptz,
  primary key (channel_id, member_id)
);
create index chat_members_member_idx on public.chat_members (member_id) where left_at is null;

create table public.chat_departments (
  channel_id    text not null references public.channels (channel_id) on delete cascade,
  department_id text not null references public.departments (department_id) on delete cascade,
  added_at      timestamptz not null default now(),
  primary key (channel_id, department_id)
);
create index chat_departments_department_idx on public.chat_departments (department_id);

create table public.member_blocks (
  blocker_member_id text not null references public.members (member_id) on delete cascade,
  blocked_member_id text not null references public.members (member_id) on delete cascade,
  created_at        timestamptz not null default now(),
  primary key (blocker_member_id, blocked_member_id),
  check (blocker_member_id <> blocked_member_id)
);

create table public.message_decisions (
  message_id           text primary key references public.messages (message_id) on delete cascade,
  channel_id           text not null references public.channels (channel_id) on delete cascade,
  recorded_by_member_id text not null references public.members (member_id) on delete cascade,
  recorded_at          timestamptz not null default now()
);
create index message_decisions_channel_idx on public.message_decisions (channel_id, recorded_at desc);

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function app.is_private_chat(p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.channels c where c.channel_id = p_channel and c.kind in ('direct', 'custom'))
$$;

-- In a custom group because one of its departments is theirs.
create or replace function app.in_chat_department(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.chat_departments cd
      join public.channels c on c.channel_id = cd.channel_id
     where cd.channel_id = p_channel
       and case c.department_scope
             when 'heads' then app.member_in_group(p_member, 'department_head', cd.department_id)
             else exists (select 1 from public.member_departments md where md.member_id = p_member and md.department_id = cd.department_id)
               or exists (select 1 from public.role_assignments ra
                           where ra.member_id = p_member and ra.revoked_at is null and ra.department_id = cd.department_id) end)
$$;

create or replace function app.in_private_chat(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_members cm
                  where cm.channel_id = p_channel and cm.member_id = p_member and cm.left_at is null)
      or app.in_chat_department(p_member, p_channel)
$$;

-- The private chats and groups a member might be in. Narrows the list before the full check.
create or replace function app.private_chat_ids(p_member text)
returns setof text language sql stable security definer set search_path = '' as $$
  select cm.channel_id from public.chat_members cm where cm.member_id = p_member and cm.left_at is null
  union
  select cd.channel_id from public.chat_departments cd where app.in_chat_department(p_member, cd.channel_id)
$$;

create or replace function app.is_chat_admin(p_member text, p_channel text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_members cm
                  where cm.channel_id = p_channel and cm.member_id = p_member and cm.is_admin and cm.left_at is null)
$$;

create or replace function app.is_blocked_pair(p_a text, p_b text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_blocks b
                  where (b.blocker_member_id = p_a and b.blocked_member_id = p_b)
                     or (b.blocker_member_id = p_b and b.blocked_member_id = p_a))
$$;

-- The other person in a private chat.
create or replace function app.direct_partner(p_member text, p_channel text)
returns text language sql stable security definer set search_path = '' as $$
  select cm.member_id from public.chat_members cm
    join public.channels c on c.channel_id = cm.channel_id and c.kind = 'direct'
   where cm.channel_id = p_channel and cm.member_id <> p_member limit 1
$$;

-- Who handles a report. Outside private chats, whoever moderates the conversation, as before.
create or replace function app.can_review_flag(p_member text, p_channel text, p_author text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when app.is_private_chat(p_channel)
              then p_member <> p_author
                   and (app.is_hr(p_member) or (app.is_hr(p_author) and app.member_in_group(p_member, 'board')))
              else app.can_moderate(p_member, p_channel) end
$$;

-- How the chat is named in a notice to the other people in it.
create or replace function app.channel_label_sent(p_channel text, p_sender text)
returns text language sql stable security definer set search_path = '' as $$
  select case when c.kind = 'direct'
              then 'your chat with ' || (select m.display_name from public.members m where m.member_id = p_sender)
              else app.channel_label(p_channel) end
    from public.channels c where c.channel_id = p_channel
$$;

-- Whole departments: a director or manager of one of them, or an organisation lead.
create or replace function app.can_link_departments(p_member text, p_departments text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_message_org_lead(p_member) or app.is_hr(p_member)
      or exists (select 1 from unnest(p_departments) d where app.member_in_group(p_member, 'department_head', d))
$$;

-- -----------------------------------------------------------------------------
-- Existing functions learn the two new kinds. Each edit must match exactly once (or the stated
-- number of times), so a changed original stops the migration instead of being half applied.
-- -----------------------------------------------------------------------------
create or replace function pg_temp.patch(p_fn text, p_from text, p_to text, p_times int default 1)
returns void language plpgsql as $$
declare v_def text; v_n int;
begin
  select pg_catalog.pg_get_functiondef(p.oid) into strict v_def
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname || '.' || p.proname = p_fn;
  -- Files saved on Windows carry carriage returns; compare without them.
  v_def := replace(v_def, E'\r', ''); p_from := replace(p_from, E'\r', ''); p_to := replace(p_to, E'\r', '');
  v_n := (length(v_def) - length(replace(v_def, p_from, ''))) / length(p_from);
  if v_n <> p_times then raise exception 'patch % expected % matches of "%", found %', p_fn, p_times, p_from, v_n; end if;
  execute replace(v_def, p_from, p_to);
end $$;

do $patch$
begin
perform pg_temp.patch('app.is_own_channel_member', 'when ''group'' then case c.group_key',
  'when ''direct'' then app.in_private_chat(p_member, c.channel_id)
      when ''custom'' then app.in_private_chat(p_member, c.channel_id)
      when ''group'' then case c.group_key');

perform pg_temp.patch('app.channel_state', 'else ''open'' end
  from public.channels c',
  'when ''custom'' then case when c.closed_at is null then ''open'' else ''read_only'' end
    when ''direct'' then case when exists (select 1 from public.chat_members cm join public.members m on m.member_id = cm.member_id
                                          where cm.channel_id = c.channel_id and m.status <> ''active'') then ''read_only'' else ''open'' end
    else ''open'' end
  from public.channels c');

perform pg_temp.patch('app.can_post_channel', 'app.channel_state(p_channel) = ''open''',
  'app.channel_state(p_channel) = ''open''
     and not coalesce(app.is_blocked_pair(p_member, app.direct_partner(p_member, p_channel)), false)');

perform pg_temp.patch('app.can_pin_channel',
  'and exists (select 1 from public.members m where m.member_id = p_member and (m.tier = ''tier_3'' or m.member_type = ''appointed_role''))',
  'and (c.kind in (''direct'', ''custom'')
                or exists (select 1 from public.members m where m.member_id = p_member and (m.tier = ''tier_3'' or m.member_type = ''appointed_role'')))');

perform pg_temp.patch('app.channel_label', 'when ''announce'' then ''Announcements''',
  'when ''announce'' then ''Announcements''
    when ''custom'' then c.title
    when ''direct'' then case
      when exists (select 1 from public.chat_members cm where cm.channel_id = c.channel_id and cm.member_id = app.current_member_id())
        then (select m.display_name from public.members m where m.member_id = app.direct_partner(app.current_member_id(), c.channel_id))
      else (select ''Private chat: '' || string_agg(m.display_name, '' and '' order by m.display_name)
              from public.chat_members cm join public.members m on m.member_id = cm.member_id where cm.channel_id = c.channel_id) end');

perform pg_temp.patch('app.channel_reason', 'when c.kind = ''announce'' then',
  'when c.kind = ''direct'' then ''Only the two of you are here. HR can open a private chat only with a written reason, which is recorded.''
    when c.kind = ''custom'' then coalesce((select m.display_name from public.members m where m.member_id = c.created_by_member_id), ''A member'')
      || '' started this group. HR can open it only with a written reason, which is recorded.''
    when c.kind = ''announce'' then');

perform pg_temp.patch('app.channel_default_notify', '(''announce'', ''drive'')', '(''announce'', ''drive'', ''direct'', ''custom'')');

perform pg_temp.patch('app.can_moderate', 'app.is_hr(p_member) or (', '(app.is_hr(p_member) and not app.is_private_chat(p_channel)) or (');
perform pg_temp.patch('app.can_moderate', 'when ''department'' then', 'when ''custom'' then app.is_chat_admin(p_member, c.channel_id)
      when ''department'' then');

-- The list: only my own private chats, and an empty one only for the person who opened it.
perform pg_temp.patch('api.my_channels', 'where app.is_channel_member(v_me, c.channel_id)',
  'where (c.kind not in (''direct'', ''custom'') or c.channel_id in (select app.private_chat_ids(v_me)))
           and (c.kind <> ''direct'' or c.created_by_member_id = v_me
                or exists (select 1 from public.messages mm where mm.channel_id = c.channel_id))
           and app.is_channel_member(v_me, c.channel_id)');
perform pg_temp.patch('api.my_channels', '''channelId'', c.channel_id,',
  '''channelId'', c.channel_id, ''withId'', app.direct_partner(v_me, c.channel_id),');
perform pg_temp.patch('api.messages_unread', 'where app.is_channel_member(v_me, c.channel_id)',
  'where (c.kind not in (''direct'', ''custom'') or c.channel_id in (select app.private_chat_ids(v_me)))
     and app.is_channel_member(v_me, c.channel_id)');
perform pg_temp.patch('app.my_open_channels', 'where app.is_channel_member(p_member, c.channel_id)',
  'where (c.kind not in (''direct'', ''custom'') or c.channel_id in (select app.private_chat_ids(p_member)))
     and app.is_channel_member(p_member, c.channel_id)');
perform pg_temp.patch('api.channel_messages', '''channelId'', p_channel,',
  '''channelId'', p_channel, ''kind'', (select c.kind from public.channels c where c.channel_id = p_channel),
    ''withId'', app.direct_partner(v_me, p_channel),
    ''iBlocked'', exists (select 1 from public.member_blocks b where b.blocker_member_id = v_me
                            and b.blocked_member_id = app.direct_partner(v_me, p_channel)),');

perform pg_temp.patch('api.send_message', 'app.channel_label(p_channel)', 'app.channel_label_sent(p_channel, v_me)');
perform pg_temp.patch('api.edit_message', 'app.channel_label(v_msg.channel_id)', 'app.channel_label_sent(v_msg.channel_id, v_me)');
perform pg_temp.patch('api.message_alert', 'app.channel_label(v_msg.channel_id)', 'app.channel_label_sent(v_msg.channel_id, v_msg.author_member_id)');

perform pg_temp.patch('app.message_json', '''mentionsMe'',',
  '''decision'', (select rm.display_name from public.message_decisions d join public.members rm on rm.member_id = d.recorded_by_member_id
                   where d.message_id = m.message_id and m.hidden_at is null and m.removed_at is null),
    ''mentionsMe'',');

-- Reports.
perform pg_temp.patch('api.flag_message', 'app.require(not app.can_moderate(v_me, v_msg.channel_id), ''FLAG_USE_HIDE'')',
  'app.require(app.is_private_chat(v_msg.channel_id) or not app.can_moderate(v_me, v_msg.channel_id), ''FLAG_USE_HIDE'')');
perform pg_temp.patch('api.flag_message', 'and app.can_moderate(m.member_id, v_msg.channel_id)',
  'and app.can_review_flag(m.member_id, v_msg.channel_id, v_msg.author_member_id)');
perform pg_temp.patch('api.flag_message', 'v_label := app.channel_label(v_msg.channel_id);',
  'v_label := case (select c.kind from public.channels c where c.channel_id = v_msg.channel_id)
               when ''direct'' then ''a private chat'' when ''custom'' then ''a private group'' else app.channel_label(v_msg.channel_id) end;');
-- The reviewer is not in that chat, so the notice opens the reports list instead.
perform pg_temp.patch('api.flag_message', '''messages'', v_msg.channel_id, ''normal''',
  '''messages'', case when app.is_private_chat(v_msg.channel_id) then ''flags'' else v_msg.channel_id end, ''normal''');
perform pg_temp.patch('api.message_flag_queue', 'app.can_moderate(v_me, f.channel_id)',
  'app.can_review_flag(v_me, f.channel_id, mm.author_member_id)');
perform pg_temp.patch('api.message_flag_queue', '''messageId'', mm.message_id,',
  '''messageId'', mm.message_id, ''private'', app.is_private_chat(mm.channel_id),');
perform pg_temp.patch('api.resolve_message_flags', 'app.can_moderate(v_me, v_msg.channel_id)',
  'app.can_review_flag(v_me, v_msg.channel_id, v_msg.author_member_id)');
perform pg_temp.patch('app.reviews_message_flags', 'where app.can_moderate(p_member, c.channel_id))',
  'where c.kind not in (''direct'', ''custom'') and app.can_moderate(p_member, c.channel_id))
      or exists (select 1 from public.message_flags f join public.messages m on m.message_id = f.message_id
                  where f.resolved_at is null and app.is_private_chat(f.channel_id)
                    and app.can_review_flag(p_member, f.channel_id, m.author_member_id))');
-- A reviewer may hide a message that was reported to them, without opening the chat around it.
perform pg_temp.patch('api.hide_message', 'app.has_open_audit(v_me, v_msg.channel_id)',
  '(app.has_open_audit(v_me, v_msg.channel_id)
               or (app.is_private_chat(v_msg.channel_id) and app.can_review_flag(v_me, v_msg.channel_id, v_msg.author_member_id)
                   and exists (select 1 from public.message_flags f where f.message_id = p_message and f.resolved_at is null)))');

-- HR's lists and the yearly log leave private chats out; so does the yearly deletion.
perform pg_temp.patch('api.audit_channels', 'on x.channel_id = c.channel_id)', 'on x.channel_id = c.channel_id where c.kind not in (''direct'', ''custom''))');
perform pg_temp.patch('api.begin_chat_export', 'where created_at <= now()', 'where created_at <= now() and not app.is_private_chat(channel_id)');
perform pg_temp.patch('api.chat_export_page', 'where mm.created_at <= v_e.through', 'where mm.created_at <= v_e.through and not app.is_private_chat(mm.channel_id)');
perform pg_temp.patch('app.can_see_message_file', 'and m.created_at < e.cutoff)', 'and m.created_at < e.cutoff and not app.is_private_chat(m.channel_id))');
end $patch$;

do $$
declare v_def text; v_new text; v_sig text; v_n int;
begin
  -- The deletion compares created_at with the cutoff in many places; add the same guard to each.
  select pg_catalog.pg_get_functiondef('api.purge_old_messages(text, text)'::regprocedure) into v_def;
  select count(*) into v_n from regexp_matches(v_def, '\m(m|p)\.created_at < v_e\.cutoff', 'g');
  if v_n <> 7 then raise exception 'purge: expected 7 cutoff checks, found %', v_n; end if;
  v_new := regexp_replace(v_def, '\m(m|p)\.created_at < v_e\.cutoff', '(\1.created_at < v_e.cutoff and not app.is_private_chat(\1.channel_id))', 'g');
  if position('from public.messages where created_at < v_e.cutoff' in v_new) = 0 then raise exception 'purge: total not found'; end if;
  v_new := replace(v_new, 'from public.messages where created_at < v_e.cutoff',
                   'from public.messages where not app.is_private_chat(channel_id) and created_at < v_e.cutoff');
  execute v_new;

  -- The reminder and the storage summary count only what the yearly deletion would remove.
  for v_sig in select p.oid::regprocedure::text from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('app', 'api') and p.prosrc like '%interval ''1 year''%'
                  and p.proname not in ('begin_chat_export') loop
    v_def := pg_catalog.pg_get_functiondef(v_sig::regprocedure);
    v_new := replace(replace(v_def, 'where m.created_at < now() - interval ''1 year'' and m.removed_at is null',
                             'where m.created_at < now() - interval ''1 year'' and m.removed_at is null and not app.is_private_chat(m.channel_id)'),
                     'from public.messages where removed_at is null', 'from public.messages where not app.is_private_chat(channel_id) and removed_at is null');
    if v_new <> v_def then execute v_new; end if;
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- Row-level security
-- -----------------------------------------------------------------------------
alter table public.chat_members enable row level security;
alter table public.chat_departments enable row level security;
alter table public.member_blocks enable row level security;
alter table public.message_decisions enable row level security;
revoke all on public.chat_members, public.chat_departments, public.member_blocks, public.message_decisions from anon, authenticated;
grant select on public.chat_members, public.chat_departments, public.member_blocks, public.message_decisions to authenticated;
create policy chat_members_read on public.chat_members for select to authenticated using (app.can_read_channel(channel_id));
create policy chat_departments_read on public.chat_departments for select to authenticated using (app.can_read_channel(channel_id));
create policy member_blocks_own on public.member_blocks for select to authenticated using (blocker_member_id = app.current_member_id());
create policy message_decisions_read on public.message_decisions for select to authenticated using (app.can_read_channel(channel_id));

-- These two gave HR and moderators a standing view. Private chats are outside it.
drop policy message_edits_hr on public.message_edits;
create policy message_edits_hr on public.message_edits for select to authenticated
  using (app.is_hr(app.current_member_id()) and not app.is_private_chat(channel_id));
drop policy message_flags_read on public.message_flags;
create policy message_flags_read on public.message_flags for select to authenticated
  using (flagged_by = app.current_member_id()
         or (not app.is_private_chat(channel_id) and app.can_moderate(app.current_member_id(), channel_id)));

revoke all on function app.is_private_chat(text), app.in_chat_department(text, text), app.in_private_chat(text, text),
  app.private_chat_ids(text), app.is_chat_admin(text, text), app.is_blocked_pair(text, text), app.direct_partner(text, text),
  app.can_review_flag(text, text, text), app.channel_label_sent(text, text), app.can_link_departments(text, text[])
  from public, anon, authenticated;
grant execute on function app.is_private_chat(text) to authenticated;

-- -----------------------------------------------------------------------------
-- api
-- -----------------------------------------------------------------------------

-- Everyone a member can write to. Names are already visible to every member in Announcements.
create or replace function api.chat_directory()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name, 'badge', app.member_badge(m.member_id),
               'departments', coalesce((select jsonb_agg(md.department_id) from public.member_departments md where md.member_id = m.member_id), '[]'),
               'blocked', exists (select 1 from public.member_blocks b where b.blocker_member_id = v_me and b.blocked_member_id = m.member_id))
               order by m.display_name)
        from public.members m where m.status = 'active' and m.member_id <> v_me), '[]'),
    -- The departments this member may bring in whole; empty when they may not.
    'departments', coalesce((
      select jsonb_agg(jsonb_build_object('departmentId', d.department_id, 'name', d.name,
               'mine', app.member_in_group(v_me, 'department_head', d.department_id)) order by d.name)
        from public.departments d
       where d.status = 'active'
         and (app.is_message_org_lead(v_me) or app.is_hr(v_me) or app.member_in_group(v_me, 'department_head'))), '[]'),
    'anyDepartment', app.is_message_org_lead(v_me) or app.is_hr(v_me));
end $$;

create or replace function api.start_direct_chat(p_member text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_key text; v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_member is not null and p_member <> v_me
                      and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active'), 'MEMBER_NOT_FOUND');
  v_key := least(v_me, p_member) || ':' || greatest(v_me, p_member);
  select c.channel_id into v_id from public.channels c where c.direct_key = v_key;
  if v_id is not null then return jsonb_build_object('ok', true, 'channelId', v_id); end if;
  perform app.require(not app.is_blocked_pair(v_me, p_member), 'CHAT_PERSON_UNAVAILABLE');
  perform app.rate_limit('chat_start', 40, interval '1 day');
  v_id := app.new_id('dm:', 16);
  insert into public.channels (channel_id, kind, direct_key, created_by_member_id) values (v_id, 'direct', v_key, v_me)
  on conflict (direct_key) do nothing;
  if not found then
    -- Both opened it at the same moment: use the one that won.
    select c.channel_id into v_id from public.channels c where c.direct_key = v_key;
    return jsonb_build_object('ok', true, 'channelId', v_id);
  end if;
  insert into public.chat_members (channel_id, member_id, added_by_member_id) values (v_id, v_me, v_me), (v_id, p_member, v_me);
  return jsonb_build_object('ok', true, 'channelId', v_id);
end $$;

-- Checks and tidies the people for a group: active, not me, and no block between us.
create or replace function app.clean_chat_people(p_me text, p_members text[])
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare v_ids text[];
begin
  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(coalesce(p_members, '{}')) x where x is not null and x <> p_me;
  perform app.require(cardinality(v_ids) <= 60, 'GROUP_TOO_MANY');
  perform app.require((select count(*) from public.members m where m.member_id = any (v_ids) and m.status = 'active') = cardinality(v_ids),
                      'MEMBER_NOT_FOUND');
  perform app.require(not exists (select 1 from unnest(v_ids) x where app.is_blocked_pair(p_me, x)), 'CHAT_PERSON_UNAVAILABLE');
  return v_ids;
end $$;

create or replace function app.clean_chat_departments(p_me text, p_departments text[])
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare v_ids text[];
begin
  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(coalesce(p_departments, '{}')) x where x is not null;
  if cardinality(v_ids) = 0 then return v_ids; end if;
  perform app.require((select count(*) from public.departments d where d.department_id = any (v_ids) and d.status = 'active') = cardinality(v_ids),
                      'DEPARTMENT_NOT_FOUND');
  perform app.require(app.can_link_departments(p_me, v_ids), 'GROUP_DEPARTMENTS_NOT_ALLOWED');
  return v_ids;
end $$;

create or replace function app.notify_added(p_channel text, p_by text, p_members text[])
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_member text; v_title text; v_name text;
begin
  select c.title into v_title from public.channels c where c.channel_id = p_channel;
  select m.display_name into v_name from public.members m where m.member_id = p_by;
  foreach v_member in array p_members loop
    perform app.notify(v_member, 'messages', 'chat.added', left(v_name || ' added you to ' || v_title, 120),
                       'Open the group to say hello.', 'messages', p_channel, 'normal');
  end loop;
end $$;

create or replace function api.create_group(p_title text, p_members text[] default '{}', p_departments text[] default '{}', p_scope text default 'everyone')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_title text; v_people text[]; v_departments text[]; v_id text := app.new_id('chat:', 16);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_title := app.clean_text(p_title, 2, 60, 'GROUP_TITLE_REQUIRED');
  perform app.require(coalesce(p_scope, '') in ('everyone', 'heads'), 'GROUP_SCOPE_INVALID');
  v_people := app.clean_chat_people(v_me, p_members);
  v_departments := app.clean_chat_departments(v_me, p_departments);
  perform app.require(cardinality(v_people) + cardinality(v_departments) > 0, 'GROUP_NEEDS_PEOPLE');
  perform app.rate_limit('group_create', 10, interval '1 day');
  insert into public.channels (channel_id, kind, title, created_by_member_id, department_scope) values (v_id, 'custom', v_title, v_me, p_scope);
  insert into public.chat_members (channel_id, member_id, added_by_member_id, is_admin) values (v_id, v_me, v_me, true);
  insert into public.chat_members (channel_id, member_id, added_by_member_id) select v_id, x, v_me from unnest(v_people) x;
  insert into public.chat_departments (channel_id, department_id) select v_id, x from unnest(v_departments) x;
  perform app.notify_added(v_id, v_me, v_people);
  perform app.audit('messaging', 'group.created', null, v_id, null, null,
                    jsonb_build_object('people', cardinality(v_people) + 1, 'departments', to_jsonb(v_departments), 'scope', p_scope));
  return jsonb_build_object('ok', true, 'channelId', v_id);
end $$;

-- The caller must run this group, and it must be open.
create or replace function app.require_group_admin(p_channel text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(exists (select 1 from public.channels c where c.channel_id = p_channel and c.kind = 'custom')
                      and app.is_channel_member(v_me, p_channel), 'CHANNEL_NOT_FOUND');
  perform app.require(app.is_chat_admin(v_me, p_channel), 'GROUP_ADMIN_ONLY');
  perform app.require(app.channel_state(p_channel) = 'open', 'CHANNEL_READ_ONLY');
  return v_me;
end $$;

create or replace function api.rename_group(p_channel text, p_title text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_title text;
begin
  perform app.require_group_admin(p_channel);
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_title := app.clean_text(p_title, 2, 60, 'GROUP_TITLE_REQUIRED');
  update public.channels set title = v_title where channel_id = p_channel;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.add_group_people(p_channel text, p_members text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_group_admin(p_channel); v_people text[]; v_new text[];
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_people := app.clean_chat_people(v_me, p_members);
  select coalesce(array_agg(x), '{}') into v_new from unnest(v_people) x
   where not exists (select 1 from public.chat_members cm where cm.channel_id = p_channel and cm.member_id = x and cm.left_at is null);
  perform app.require((select count(*) from public.chat_members cm where cm.channel_id = p_channel and cm.left_at is null) + cardinality(v_new) <= 61,
                      'GROUP_TOO_MANY');
  insert into public.chat_members (channel_id, member_id, added_by_member_id) select p_channel, x, v_me from unnest(v_new) x
  on conflict (channel_id, member_id) do update set left_at = null, is_admin = false, added_by_member_id = excluded.added_by_member_id, added_at = now();
  perform app.notify_added(p_channel, v_me, v_new);
  return jsonb_build_object('ok', true, 'added', cardinality(v_new));
end $$;

create or replace function api.set_group_departments(p_channel text, p_departments text[], p_scope text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_group_admin(p_channel); v_old text[]; v_new text[]; v_added text[];
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(coalesce(p_scope, '') in ('everyone', 'heads'), 'GROUP_SCOPE_INVALID');
  select coalesce(array_agg(department_id), '{}') into v_old from public.chat_departments where channel_id = p_channel;
  select coalesce(array_agg(distinct x), '{}') into v_new from unnest(coalesce(p_departments, '{}')) x where x is not null;
  select coalesce(array_agg(x), '{}') into v_added from unnest(v_new) x where not (x = any (v_old));
  -- Bringing departments in, or opening the group to everyone in them, needs the same right as at the start.
  if cardinality(v_added) > 0 then
    perform app.clean_chat_departments(v_me, v_added);
    perform app.require(app.can_link_departments(v_me, v_new), 'GROUP_DEPARTMENTS_NOT_ALLOWED');
  elsif cardinality(v_new) > 0 and p_scope is distinct from (select c.department_scope from public.channels c where c.channel_id = p_channel) then
    perform app.require(app.can_link_departments(v_me, v_new), 'GROUP_DEPARTMENTS_NOT_ALLOWED');
  end if;
  delete from public.chat_departments where channel_id = p_channel and not (department_id = any (v_new));
  insert into public.chat_departments (channel_id, department_id) select p_channel, x from unnest(v_added) x;
  update public.channels set department_scope = p_scope where channel_id = p_channel;
  perform app.audit('messaging', 'group.departments', null, p_channel, null, null,
                    jsonb_build_object('departments', to_jsonb(v_new), 'scope', p_scope));
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.remove_group_person(p_channel text, p_member text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_group_admin(p_channel);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_member is distinct from v_me, 'GROUP_USE_LEAVE');
  update public.chat_members set left_at = now(), is_admin = false
   where channel_id = p_channel and member_id = p_member and left_at is null;
  perform app.require(found, 'MEMBER_NOT_FOUND');
  return jsonb_build_object('ok', true, 'stillHere', app.is_channel_member(p_member, p_channel));
end $$;

create or replace function api.set_group_admin(p_channel text, p_member text, p_admin boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_group_admin(p_channel);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_member is distinct from v_me, 'GROUP_USE_LEAVE');
  perform app.require(app.is_channel_member(p_member, p_channel), 'MEMBER_NOT_FOUND');
  insert into public.chat_members (channel_id, member_id, added_by_member_id, is_admin) values (p_channel, p_member, v_me, coalesce(p_admin, false))
  on conflict (channel_id, member_id) do update set is_admin = excluded.is_admin, left_at = null;
  return jsonb_build_object('ok', true);
end $$;

-- Leaving. The longest-standing person takes over when the last admin goes. Someone who is there
-- through their department stays in it, so they are told to mute instead.
create or replace function api.leave_group(p_channel text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(exists (select 1 from public.channels c where c.channel_id = p_channel and c.kind = 'custom')
                      and app.is_channel_member(v_me, p_channel), 'CHANNEL_NOT_FOUND');
  perform app.require(not app.in_chat_department(v_me, p_channel), 'GROUP_LEAVE_DEPARTMENT');
  update public.chat_members set left_at = now(), is_admin = false where channel_id = p_channel and member_id = v_me and left_at is null;
  if not exists (select 1 from public.chat_members cm join public.members m on m.member_id = cm.member_id and m.status = 'active'
                  where cm.channel_id = p_channel and cm.is_admin and cm.left_at is null) then
    update public.chat_members set is_admin = true
     where channel_id = p_channel and member_id = (
       select cm.member_id from public.chat_members cm join public.members m on m.member_id = cm.member_id and m.status = 'active'
        where cm.channel_id = p_channel and cm.left_at is null order by cm.added_at, cm.member_id limit 1);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.close_group(p_channel text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_group_admin(p_channel);
  perform app.rate_limit('api_write', 300, interval '1 hour');
  update public.channels set closed_at = now() where channel_id = p_channel;
  perform app.audit('messaging', 'group.closed', null, p_channel, null, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- Who is in a private chat or group, and what the caller may change.
create or replace function api.chat_details(p_channel text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_c public.channels;
begin
  select * into v_c from public.channels c where c.channel_id = p_channel;
  perform app.require(v_c.kind in ('direct', 'custom') and app.is_channel_member(v_me, p_channel), 'CHANNEL_NOT_FOUND');
  return jsonb_build_object(
    'kind', v_c.kind, 'title', v_c.title, 'scope', v_c.department_scope, 'closed', v_c.closed_at is not null,
    'admin', app.is_chat_admin(v_me, p_channel), 'canLeave', v_c.kind = 'custom' and not app.in_chat_department(v_me, p_channel),
    'departments', coalesce((select jsonb_agg(jsonb_build_object('departmentId', d.department_id, 'name', d.name) order by d.name)
                               from public.chat_departments cd join public.departments d on d.department_id = cd.department_id
                              where cd.channel_id = p_channel), '[]'),
    'people', coalesce((select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name, 'admin', cm.is_admin,
                                                            'mine', m.member_id = v_me) order by cm.is_admin desc, m.display_name)
                          from public.chat_members cm join public.members m on m.member_id = cm.member_id and m.status = 'active'
                         where cm.channel_id = p_channel and cm.left_at is null), '[]'));
end $$;

create or replace function api.set_member_block(p_member text, p_blocked boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_member is distinct from v_me and exists (select 1 from public.members m where m.member_id = p_member), 'MEMBER_NOT_FOUND');
  if coalesce(p_blocked, false) then
    insert into public.member_blocks (blocker_member_id, blocked_member_id) values (v_me, p_member) on conflict do nothing;
  else
    delete from public.member_blocks where blocker_member_id = v_me and blocked_member_id = p_member;
  end if;
  return jsonb_build_object('ok', true, 'blocked', coalesce(p_blocked, false));
end $$;

-- A message kept as a decision. Anyone who can post there can keep one; whoever kept it, or a
-- moderator, can take it off again.
create or replace function api.toggle_decision(p_message text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_msg public.messages; v_by text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_msg := app.visible_message(v_me, p_message);
  perform app.require(v_msg.message_id is not null and v_msg.hidden_at is null and v_msg.removed_at is null, 'MESSAGE_NOT_FOUND');
  perform app.require(app.can_post_channel(v_me, v_msg.channel_id), 'CHANNEL_POST_NOT_ALLOWED');
  select d.recorded_by_member_id into v_by from public.message_decisions d where d.message_id = p_message;
  if v_by is null then
    insert into public.message_decisions (message_id, channel_id, recorded_by_member_id) values (p_message, v_msg.channel_id, v_me);
  else
    perform app.require(v_by = v_me or app.can_moderate(v_me, v_msg.channel_id), 'DECISION_NOT_YOURS');
    delete from public.message_decisions where message_id = p_message;
  end if;
  update public.messages set touched_at = now() where message_id = p_message;
  return jsonb_build_object('ok', true, 'decision', v_by is null);
end $$;

create or replace function api.channel_decisions(p_channel text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  return coalesce((
    select jsonb_agg(jsonb_build_object('messageId', m.message_id, 'text', left(m.body, 300), 'author', a.display_name,
                                        'at', m.created_at, 'by', b.display_name) order by d.recorded_at desc)
      from public.message_decisions d
      join public.messages m on m.message_id = d.message_id and m.hidden_at is null and m.removed_at is null
      join public.members a on a.member_id = m.author_member_id
      join public.members b on b.member_id = d.recorded_by_member_id
     where d.channel_id = p_channel), '[]');
end $$;

-- HR names a member and writes the reason first; only then does it see which private chats that
-- member has. Opening one is still a separate audit (api.open_audit), logged on its own.
create or replace function api.audit_private_chats(p_member text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.is_hr(v_me), 'AUDIT_NOT_AUTHORISED');
  perform app.require(exists (select 1 from public.members m where m.member_id = p_member), 'MEMBER_NOT_FOUND');
  v_reason := app.clean_text(p_reason, 10, 500, 'AUDIT_REASON_REQUIRED');
  perform app.rate_limit('audit_lookup', 10, interval '1 day');
  perform app.audit('messaging', 'audit.private_lookup', p_member, null, null, v_reason, null);
  return coalesce((
    select jsonb_agg(jsonb_build_object('channelId', c.channel_id, 'label', app.channel_label(c.channel_id), 'kind', c.kind,
                                        'messages', x.n, 'lastAt', x.last_at) order by x.last_at desc)
      from public.channels c
      join (select channel_id, count(*) as n, max(created_at) as last_at from public.messages group by channel_id) x on x.channel_id = c.channel_id
     where c.kind in ('direct', 'custom')
       and (exists (select 1 from public.chat_members cm where cm.channel_id = c.channel_id and cm.member_id = p_member)
            or app.in_chat_department(p_member, c.channel_id))), '[]');
end $$;

-- Who to ask about a task: for the person doing it, whoever gave it to them; for anyone else who can
-- see it, the person doing it. Null when that person has left.
create or replace function api.task_contact(p_assignment_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_doer text; v_giver text; v_dept text; v_who text;
begin
  select a.member_id, a.assigned_by_member_id, a.department_id into v_doer, v_giver, v_dept
    from public.work_assignments a where a.assignment_id = p_assignment_id;
  perform app.require(v_doer is not null
                      and (v_doer = v_me or app.has_department_capability('work.read.department', v_dept) or app.has_capability('work.read.all')),
                      'WORK_NOT_FOUND');
  v_who := case when v_doer = v_me then v_giver else v_doer end;
  return (select jsonb_build_object('memberId', m.member_id, 'name', m.display_name)
            from public.members m where m.member_id = v_who and m.status = 'active' and m.member_id <> v_me);
end $$;

revoke all on function app.clean_chat_people(text, text[]), app.clean_chat_departments(text, text[]), app.notify_added(text, text, text[]),
  app.require_group_admin(text) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'api.chat_directory()', 'api.start_direct_chat(text)', 'api.create_group(text, text[], text[], text)', 'api.rename_group(text, text)',
    'api.add_group_people(text, text[])', 'api.set_group_departments(text, text[], text)', 'api.remove_group_person(text, text)',
    'api.set_group_admin(text, text, boolean)', 'api.leave_group(text)', 'api.close_group(text)', 'api.chat_details(text)',
    'api.set_member_block(text, boolean)', 'api.toggle_decision(text)', 'api.channel_decisions(text)', 'api.audit_private_chats(text, text)',
    'api.task_contact(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
