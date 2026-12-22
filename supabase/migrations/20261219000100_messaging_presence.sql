-- =============================================================================
-- Messaging update, phase 5: online and last seen, typing, @here, read ticks, custom status and
-- the profile card. Spec: docs/MESSAGING-2.md (approved 16 Dec 2026).
-- Presence is shown only to people who share a conversation with you. No table is readable
-- directly: everything goes through api.* functions that check that.
-- =============================================================================

create table public.member_presence (
  member_id      text primary key references public.members (member_id) on delete cascade,
  last_seen_at   timestamptz,
  typing_channel text references public.channels (channel_id) on delete set null,
  typing_at      timestamptz,
  status_text    text check (status_text is null or char_length(status_text) between 1 and 60),
  status_until   timestamptz
);
alter table public.member_presence enable row level security;
revoke all on public.member_presence from anon, authenticated;

-- The site sends a beat every 45 seconds while it is on screen.
create or replace function app.is_online(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_presence p
                  where p.member_id = p_member and p.last_seen_at > now() - interval '100 seconds')
$$;

create or replace function app.shares_channel(p_a text, p_b text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.channels c
                  where app.is_channel_member(p_a, c.channel_id) and app.is_channel_member(p_b, c.channel_id)
                    and app.channel_state(c.channel_id) <> 'not_yet')
$$;

create or replace function app.status_of(p_member text)
returns text language sql stable security definer set search_path = '' as $$
  select p.status_text from public.member_presence p
   where p.member_id = p_member and (p.status_until is null or p.status_until > now())
$$;

-- A heartbeat. With a conversation, it also says "typing there" for the next few seconds.
create or replace function api.presence_ping(p_typing text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_channel text;
begin
  perform app.rate_limit('presence', 2400, interval '1 hour');
  if p_typing is not null and app.can_post_channel(v_me, p_typing) then v_channel := p_typing; end if;
  insert into public.member_presence as p (member_id, last_seen_at, typing_channel, typing_at)
  values (v_me, now(), v_channel, case when v_channel is not null then now() end)
  on conflict (member_id) do update
     set last_seen_at = now(),
         typing_channel = coalesce(excluded.typing_channel, p.typing_channel),
         typing_at = coalesce(excluded.typing_at, p.typing_at);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.set_status(p_text text, p_minutes int default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_text text := nullif(btrim(coalesce(p_text, '')), '');
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(v_text is null or char_length(v_text) <= 60, 'STATUS_INVALID');
  perform app.require(p_minutes is null or p_minutes between 5 and 10080, 'STATUS_INVALID');
  insert into public.member_presence (member_id, status_text, status_until)
  values (v_me, v_text, case when v_text is not null and p_minutes is not null then now() + make_interval(mins => p_minutes) end)
  on conflict (member_id) do update set status_text = excluded.status_text, status_until = excluded.status_until;
  return jsonb_build_object('ok', true, 'status', v_text);
end $$;

-- Who is here, who is typing, and how far everyone else has read (for the two ticks).
create or replace function api.channel_presence(p_channel text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_people jsonb; v_read_to timestamptz;
begin
  perform app.require(app.is_channel_member(v_me, p_channel) and app.channel_state(p_channel) <> 'not_yet', 'CHANNEL_NOT_FOUND');
  select coalesce(jsonb_agg(jsonb_build_object(
           'memberId', m.member_id, 'name', m.display_name,
           'online', coalesce(p.last_seen_at > now() - interval '100 seconds', false),
           'lastSeen', p.last_seen_at,
           'status', app.status_of(m.member_id),
           'typing', coalesce(m.member_id <> v_me and p.typing_channel = p_channel
                              and p.typing_at > now() - interval '8 seconds', false)) order by m.display_name), '[]'),
         case when bool_or(m.member_id <> v_me and s.last_read_at is null) then null
              else min(s.last_read_at) filter (where m.member_id <> v_me) end
    into v_people, v_read_to
    from public.members m
    left join public.member_presence p on p.member_id = m.member_id
    left join public.channel_settings s on s.member_id = m.member_id and s.channel_id = p_channel
   where m.status = 'active' and app.is_channel_member(m.member_id, p_channel);
  return jsonb_build_object('people', v_people, 'readTo', v_read_to);
end $$;

-- Message info: only the author sees who has read it.
create or replace function api.message_reads(p_message text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.messages;
begin
  select * into v from public.messages where message_id = p_message;
  perform app.require(found and v.author_member_id = v_me and app.is_channel_member(v_me, v.channel_id)
                      and app.channel_state(v.channel_id) <> 'not_yet', 'MESSAGE_NOT_FOUND');
  return (
    select jsonb_build_object(
             'read', coalesce(jsonb_agg(m.display_name order by m.display_name) filter (where s.last_read_at >= v.created_at), '[]'),
             'notYet', coalesce(jsonb_agg(m.display_name order by m.display_name)
                                  filter (where s.last_read_at is null or s.last_read_at < v.created_at), '[]'))
      from public.members m
      left join public.channel_settings s on s.member_id = m.member_id and s.channel_id = v.channel_id
     where m.status = 'active' and m.member_id <> v_me and app.is_channel_member(m.member_id, v.channel_id));
end $$;

create or replace function api.member_profile_card(p_member text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_name text;
begin
  select display_name into v_name from public.members where member_id = p_member and status = 'active';
  perform app.require(v_name is not null and app.shares_channel(v_me, p_member), 'MEMBER_NOT_FOUND');
  return jsonb_build_object(
    'memberId', p_member, 'name', v_name, 'mine', p_member = v_me, 'badge', app.member_badge(p_member),
    'departments', coalesce((select jsonb_agg(jsonb_build_object('name', d.name, 'role', md.department_role) order by d.name)
                               from public.member_departments md join public.departments d on d.department_id = md.department_id
                              where md.member_id = p_member), '[]'),
    'status', app.status_of(p_member), 'online', app.is_online(p_member),
    'lastSeen', (select p.last_seen_at from public.member_presence p where p.member_id = p_member));
end $$;

-- @here reaches the members online now. It may be used from Tier 2.
create or replace function app.clean_mentions(p_me text, p_channel text, p_mentions text[])
returns text[] language plpgsql volatile security definer set search_path = '' as $$
declare v_dept text; v_here boolean;
begin
  if coalesce(array_length(p_mentions, 1), 0) > 20 then return '{}'; end if;
  if 'all' = any (p_mentions) then
    perform app.rate_limit('message_all', 6, interval '1 hour');
    return coalesce((select array_agg(m.member_id order by m.member_id) from public.members m
                      where m.status = 'active' and m.member_id <> p_me and app.is_channel_member(m.member_id, p_channel)), '{}');
  end if;
  v_here := coalesce('here' = any (p_mentions), false) and app.member_can_share(p_me);
  if v_here or exists (select 1 from unnest(p_mentions) x where x like 'role:%' or x like 'dept:%') then
    perform app.rate_limit('message_all', 6, interval '1 hour');
  end if;
  select c.department_id into v_dept from public.channels c where c.channel_id = p_channel;
  -- Mentions must be other people in this channel; anything else is dropped silently.
  return coalesce((
    select array_agg(distinct m.member_id) from public.members m
     where m.status = 'active' and m.member_id <> p_me and app.is_channel_member(m.member_id, p_channel)
       and (m.member_id = any (p_mentions)
            or (v_here and app.is_online(m.member_id))
            or exists (select 1 from public.member_departments md
                        where md.member_id = m.member_id
                          and (('role:' || md.department_role = any (p_mentions) and md.department_role <> 'oversight'
                                and (v_dept is null or md.department_id = v_dept))
                               or 'dept:' || md.department_id = any (p_mentions))))), '{}');
end $$;

revoke all on function app.is_online(text), app.shares_channel(text, text), app.status_of(text) from public, anon, authenticated;
revoke all on function api.presence_ping(text), api.set_status(text, int), api.channel_presence(text),
  api.message_reads(text), api.member_profile_card(text) from public, anon;
grant execute on function api.presence_ping(text), api.set_status(text, int), api.channel_presence(text),
  api.message_reads(text), api.member_profile_card(text) to authenticated;
