-- =============================================================================
-- Social insights page (spec: docs/departments/social-connectors.md, "Social insights").
--
-- One page for Social Media Marketing, Content Writing, Graphic Design, Campaigns, organisation leads and
-- the board: the same readers as the content calendar (app.content_reader), so nobody gains access.
--   * every daily reading is kept, so the page can show what each day added;
--   * Reel watch time, which Buffer already sends, is kept too;
--   * follower counts are typed in, because Buffer does not give them.
-- These numbers feed nobody's KPIs.
-- =============================================================================

alter table public.content_post_stats drop constraint content_post_stats_metric_check;
alter table public.content_post_stats add constraint content_post_stats_metric_check
  check (metric in ('reach', 'impressions', 'views', 'viewers', 'reactions', 'comments', 'shares', 'reposts', 'saves', 'clicks', 'follows',
                    'engagementRate', 'totalTimeWatched', 'averageTimeWatched'));

-- A post's running totals as they stood on each day they were read.
create table public.content_post_stat_days (
  send_id  text not null references public.content_post_sends(send_id) on delete cascade,
  metric   text not null check (metric in ('reach', 'impressions', 'views', 'reactions', 'comments', 'shares', 'saves', 'clicks')),
  day      date not null,
  value    numeric not null check (value between 0 and 1000000000),
  primary key (send_id, metric, day)
);
alter table public.content_post_stat_days enable row level security;
create policy content_post_stat_days_read on public.content_post_stat_days for select to authenticated
  using (app.content_reader(app.current_member_id()));
revoke all on public.content_post_stat_days from anon, authenticated;
grant select on public.content_post_stat_days to authenticated;

insert into public.content_post_stat_days (send_id, metric, day, value)
select t.send_id, t.metric, (s.stats_at at time zone 'Asia/Kolkata')::date, t.value
  from public.content_post_stats t join public.content_post_sends s on s.send_id = t.send_id
 where s.stats_at is not null and t.metric in ('reach', 'impressions', 'views', 'reactions', 'comments', 'shares', 'saves', 'clicks');

create table public.social_follower_counts (
  account_id   text not null references public.social_accounts(account_id) on delete cascade,
  counted_on   date not null,
  followers    int not null check (followers between 0 and 1000000000),
  recorded_by  text not null references public.members(member_id),
  recorded_at  timestamptz not null default now(),
  primary key (account_id, counted_on)
);
create index social_follower_counts_by_idx on public.social_follower_counts (recorded_by);
alter table public.social_follower_counts enable row level security;
create policy social_follower_counts_read on public.social_follower_counts for select to authenticated
  using (app.content_reader(app.current_member_id()));
revoke all on public.social_follower_counts from anon, authenticated;
grant select on public.social_follower_counts to authenticated;

create or replace function api.social_save_stats(p_send_id text, p_stats jsonb, p_read_at timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.content_posts; v_reach numeric; v_saves numeric; v_shares numeric;
begin
  perform app.require(jsonb_typeof(p_stats) = 'object' and p_read_at is not null, 'SOCIAL_STATS_INVALID');
  select p.* into v from public.content_posts p join public.content_post_sends s on s.post_id = p.post_id where s.send_id = p_send_id for update of p;
  perform app.require(v.post_id is not null, 'SOCIAL_SEND_NOT_FOUND');
  insert into public.content_post_stats (send_id, metric, value)
  select p_send_id, e.key, least(greatest((e.value #>> '{}')::numeric, 0), 1000000000) from jsonb_each(p_stats) e
   where jsonb_typeof(e.value) = 'number' and e.key in ('reach', 'impressions', 'views', 'viewers', 'reactions', 'comments', 'shares', 'reposts', 'saves',
                                                        'clicks', 'follows', 'engagementRate', 'totalTimeWatched', 'averageTimeWatched')
  on conflict (send_id, metric) do update set value = excluded.value;
  insert into public.content_post_stat_days (send_id, metric, day, value)
  select p_send_id, e.key, (p_read_at at time zone 'Asia/Kolkata')::date, least(greatest((e.value #>> '{}')::numeric, 0), 1000000000) from jsonb_each(p_stats) e
   where jsonb_typeof(e.value) = 'number' and e.key in ('reach', 'impressions', 'views', 'reactions', 'comments', 'shares', 'saves', 'clicks')
  on conflict (send_id, metric, day) do update set value = excluded.value;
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

-- Follower counts, typed from the app of each network. Typing the same day again corrects it.
create or replace function api.record_followers(p_account_id text, p_followers int, p_counted_on date default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_day date := coalesce(p_counted_on, app.ist_today());
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.content_planner(v_actor), 'SOCIAL_FOLLOWERS_NOT_ALLOWED');
  perform app.require(exists (select 1 from public.social_accounts a where a.account_id = p_account_id), 'SOCIAL_ACCOUNT_NOT_FOUND');
  perform app.require(p_followers between 0 and 1000000000, 'SOCIAL_FOLLOWERS_INVALID');
  perform app.require(v_day between app.ist_today() - 366 and app.ist_today(), 'SOCIAL_FOLLOWERS_DAY_INVALID');
  insert into public.social_follower_counts (account_id, counted_on, followers, recorded_by) values (p_account_id, v_day, p_followers, v_actor)
  on conflict (account_id, counted_on) do update set followers = excluded.followers, recorded_by = excluded.recorded_by, recorded_at = now();
  perform app.audit('calendar', 'social.followers_recorded', null, p_account_id, app.content_planning_department(), null,
                    jsonb_build_object('day', v_day, 'followers', p_followers));
  return jsonb_build_object('ok', true);
end $$;

-- Everything the page shows. Posts reach back two periods, so the page can compare with the one before.
create or replace function api.social_insights(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_from date;
begin
  perform app.require(app.content_reader(v_actor), 'CONTENT_NOT_AUTHORISED');
  perform app.require(p_days between 1 and 366, 'CONTENT_STATS_DAYS_INVALID');
  v_from := app.ist_today() - p_days + 1;
  return jsonb_build_object('ok', true, 'from', v_from, 'today', app.ist_today(), 'canRecord', app.content_planner(v_actor),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.account_id, 'name', a.name, 'service', a.service,
        'followers', coalesce((select jsonb_agg(jsonb_build_object('day', f.counted_on, 'n', f.followers) order by f.counted_on)
                                 from public.social_follower_counts f where f.account_id = a.account_id and f.counted_on > app.ist_today() - 733), '[]'::jsonb)) order by a.service, a.name)
      from public.social_accounts a
     where a.is_on or exists (select 1 from public.content_post_sends s where s.account_id = a.account_id and s.status = 'sent')), '[]'::jsonb),
    'posts', coalesce((select jsonb_agg(x.j order by x.sent_at desc, x.send_id) from (
      select s.sent_at, s.send_id,
             jsonb_build_object('sendId', s.send_id, 'postId', p.post_id, 'title', p.title, 'pillar', p.pillar, 'campaign', c.title, 'accountId', a.account_id,
                                'account', a.name, 'service', a.service, 'sentAt', s.sent_at, 'day', (s.sent_at at time zone 'Asia/Kolkata')::date, 'url', s.url, 'readAt', s.stats_at,
                                'stats', coalesce((select jsonb_object_agg(t.metric, t.value) from public.content_post_stats t where t.send_id = s.send_id), '{}'::jsonb)) as j
        from public.content_post_sends s
        join public.content_posts p on p.post_id = s.post_id
        join public.social_accounts a on a.account_id = s.account_id
        left join public.campaigns c on c.campaign_id = p.campaign_id
       where s.status = 'sent' and s.sent_at >= ((v_from - p_days)::timestamp at time zone 'Asia/Kolkata')
       order by s.sent_at desc limit 1000) x), '[]'::jsonb),
    -- What each day added: the rise over the highest total seen before, so a network's correction is never counted twice.
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', g.day, 'sendId', g.send_id, 'metric', g.metric, 'n', g.gain) order by g.day, g.send_id, g.metric) from (
      select m.send_id, m.metric, m.day, m.high - coalesce(lag(m.high) over (partition by m.send_id, m.metric order by m.day), 0) as gain
        from (select d.send_id, d.metric, d.day, max(d.value) over (partition by d.send_id, d.metric order by d.day) as high
                from public.content_post_stat_days d
                join public.content_post_sends s on s.send_id = d.send_id
               where s.sent_at > ((v_from - 40)::timestamp at time zone 'Asia/Kolkata')) m) g
     where g.gain > 0 and g.day >= v_from), '[]'::jsonb));
end $$;

revoke all on function api.social_insights(int), api.record_followers(text, int, date) from public, anon;
grant execute on function api.social_insights(int), api.record_followers(text, int, date) to authenticated;
revoke all on function api.social_save_stats(text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function api.social_save_stats(text, jsonb, timestamptz) to service_role;
