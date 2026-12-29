-- =============================================================================
-- Stats of posts the portal sent (spec: docs/departments/social-connectors.md, "Stats").
--
-- Buffer reads each network once a day. The portal asks Buffer for a post's numbers a day after it went
-- out, then daily for 30 days, and keeps the latest ones for good. At seven days it fills in the post's
-- results (reach, saves, shares) if nobody has typed them. These numbers feed nobody's KPIs.
-- =============================================================================

alter table public.content_post_sends
  add column stats_next_at timestamptz,
  add column stats_at timestamptz;       -- when Buffer last read the network
create index content_post_sends_stats_idx on public.content_post_sends (stats_next_at) where stats_next_at is not null;

create table public.content_post_stats (
  send_id  text not null references public.content_post_sends(send_id) on delete cascade,
  metric   text not null check (metric in ('reach', 'impressions', 'views', 'viewers', 'reactions', 'comments', 'shares', 'reposts',
                                           'saves', 'clicks', 'follows', 'engagementRate')),
  value    numeric not null check (value between 0 and 1000000000),
  primary key (send_id, metric)
);
alter table public.content_post_stats enable row level security;
create policy content_post_stats_read on public.content_post_stats for select to authenticated
  using (app.content_reader(app.current_member_id()));
revoke all on public.content_post_stats from anon, authenticated;
grant select on public.content_post_stats to authenticated;

-- The first look is a day after the post went out.
create or replace function app.content_send_stats_due()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'sent' and old.status <> 'sent' and new.buffer_post_id is not null then
    new.stats_next_at := now() + interval '1 day';
  end if;
  return new;
end $$;
create trigger content_send_stats_due before update of status on public.content_post_sends
  for each row execute function app.content_send_stats_due();

create or replace function app.social_tick()
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if exists (select 1 from public.content_post_sends s
              where (s.status = 'queued' and s.due_at <= now()) or (s.status = 'handing' and s.claimed_at < now() - interval '10 minutes')
                 or s.next_check_at <= now())
     -- Stats and tidying can wait: once an hour is enough.
     or (extract(minute from now()) = 17 and (exists (select 1 from app.social_unused_pictures())
                                              or exists (select 1 from public.content_post_sends s where s.stats_next_at <= now()))) then
    return app.social_wake('work');
  end if;
  return false;
end $$;

-- For the Edge Function: the posts to read now. Taking one moves its next turn on, so a failure waits a day.
create or replace function api.social_claim_stats()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v jsonb;
begin
  with due as (select s.send_id from public.content_post_sends s where s.stats_next_at <= now() order by s.stats_next_at limit 40 for update skip locked),
       upd as (update public.content_post_sends s
                  set stats_next_at = case when s.sent_at > now() - interval '29 days' then now() + interval '1 day' end
                 from due where due.send_id = s.send_id returning s.send_id, s.buffer_post_id)
  select jsonb_agg(jsonb_build_object('sendId', u.send_id, 'bufferPostId', u.buffer_post_id)) into v from upd u;
  return coalesce(v, '[]');
end $$;

create or replace function api.social_save_stats(p_send_id text, p_stats jsonb, p_read_at timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.content_posts; v_reach numeric; v_saves numeric; v_shares numeric;
begin
  perform app.require(jsonb_typeof(p_stats) = 'object' and p_read_at is not null, 'SOCIAL_STATS_INVALID');
  select p.* into v from public.content_posts p join public.content_post_sends s on s.post_id = p.post_id where s.send_id = p_send_id for update of p;
  perform app.require(v.post_id is not null, 'SOCIAL_SEND_NOT_FOUND');
  insert into public.content_post_stats (send_id, metric, value)
  select p_send_id, e.key, least(greatest((e.value #>> '{}')::numeric, 0), 1000000000) from jsonb_each(p_stats) e
   where jsonb_typeof(e.value) = 'number' and e.key in ('reach', 'impressions', 'views', 'viewers', 'reactions', 'comments', 'shares', 'reposts',
                                                        'saves', 'clicks', 'follows', 'engagementRate')
  on conflict (send_id, metric) do update set value = excluded.value;
  update public.content_post_sends set stats_at = p_read_at where send_id = p_send_id;

  -- The seven-day results, unless a member already recorded them. Reach is what makes a result.
  if v.status = 'published' and v.results_recorded_at is null and v.published_at < now() - interval '7 days' then
    select sum(t.value) filter (where t.metric = 'reach'), sum(t.value) filter (where t.metric = 'saves'), sum(t.value) filter (where t.metric = 'shares')
      into v_reach, v_saves, v_shares
      from public.content_post_stats t join public.content_post_sends s on s.send_id = t.send_id where s.post_id = v.post_id;
    if v_reach > 0 then
      update public.content_posts set reach = least(round(v_reach), 100000000), saves = least(round(v_saves), 100000000), shares = least(round(v_shares), 100000000),
             results_note = 'Filled in from Buffer.', results_recorded_at = now(), updated_at = now() where post_id = v.post_id;
      perform app.content_event(v.post_id, 'results', v.owner_member_id, 'Filled in from Buffer');
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- A key that may not read stats: say so to the board, without touching the list of accounts.
create or replace function api.social_note_problem(p_problem text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.social_connection set problem = left(p_problem, 300);
  return jsonb_build_object('ok', true);
end $$;

-- The Stats view: every post the portal sent in the last p_days days, one entry for each account.
create or replace function api.content_stats(p_days int default 90)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.content_reader(v_actor), 'CONTENT_NOT_AUTHORISED');
  perform app.require(p_days between 1 and 366, 'CONTENT_STATS_DAYS_INVALID');
  return jsonb_build_object('ok', true, 'posts', coalesce((
    select jsonb_agg(x.j order by x.sent_at desc, x.send_id) from (
      select s.sent_at, s.send_id,
             jsonb_build_object('sendId', s.send_id, 'postId', p.post_id, 'title', p.title, 'pillar', p.pillar, 'accountId', a.account_id,
                                'account', a.name, 'service', a.service, 'sentAt', s.sent_at, 'url', s.url, 'readAt', s.stats_at,
                                'stats', coalesce((select jsonb_object_agg(t.metric, t.value) from public.content_post_stats t where t.send_id = s.send_id), '{}'::jsonb)) as j
        from public.content_post_sends s
        join public.content_posts p on p.post_id = s.post_id
        join public.social_accounts a on a.account_id = s.account_id
       where s.status = 'sent' and s.sent_at > now() - make_interval(days => p_days)
       order by s.sent_at desc limit 500) x), '[]'::jsonb));
end $$;

revoke all on function app.content_send_stats_due() from public, anon, authenticated;
revoke all on function api.content_stats(int) from public, anon;
grant execute on function api.content_stats(int) to authenticated;
revoke all on function api.social_claim_stats(), api.social_save_stats(text, jsonb, timestamptz), api.social_note_problem(text) from public, anon, authenticated;
grant execute on function api.social_claim_stats(), api.social_save_stats(text, jsonb, timestamptz), api.social_note_problem(text) to service_role;
