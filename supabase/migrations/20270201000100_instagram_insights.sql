-- =============================================================================
-- Instagram insights straight from Meta (spec: docs/departments/social-connectors.md, "Instagram from Meta").
--
-- Once a day the Edge Function social-post (task "instagram") reads the organisation's own Instagram
-- account: followers, what the whole account reached each day, and every post, those made outside the
-- portal included. It only reads. The first token is typed into the function's secrets by the owner; Meta
-- ends a token after 60 days, so the function renews it weekly and keeps the renewed one in Supabase Vault.
-- Only the service role can reach it. Readers are those of the page: app.content_reader.
-- =============================================================================

create table public.instagram_connection (
  singleton    boolean primary key default true check (singleton),
  account_id   text references public.social_accounts(account_id) on delete set null,
  username     text check (username is null or length(username) <= 60),
  asked_at     timestamptz,
  checked_at   timestamptz,                       -- the last reading that worked
  next_at      timestamptz,                       -- null: not set up, or nobody has asked yet
  problem      text check (problem is null or length(problem) <= 300),
  seed_hash    text,                              -- which typed token the renewed one came from; never the token
  seed_seen_at timestamptz,
  renewed_at   timestamptz,
  expires_at   timestamptz
);
create index instagram_connection_account_idx on public.instagram_connection (account_id);
insert into public.instagram_connection default values;

create table public.instagram_days (
  day     date not null,                          -- Instagram's own day, which starts at midnight in California
  metric  text not null check (metric in ('reach', 'views', 'profile_views', 'website_clicks', 'accounts_engaged', 'total_interactions')),
  value   numeric not null check (value between 0 and 1000000000),
  primary key (day, metric)
);

create table public.instagram_posts (
  media_id   text primary key check (length(media_id) between 1 and 60),
  shortcode  text not null check (length(shortcode) between 1 and 60),
  url        text not null check (url ~* '^https://[^\s]+$'),
  caption    text check (caption is null or length(caption) <= 200),
  kind       text not null check (kind in ('post', 'reel')),
  posted_at  timestamptz not null,
  read_at    timestamptz
);
create index instagram_posts_posted_idx on public.instagram_posts (posted_at desc);
create index instagram_posts_shortcode_idx on public.instagram_posts (shortcode);

create table public.instagram_post_days (
  media_id  text not null references public.instagram_posts(media_id) on delete cascade,
  metric    text not null check (metric in ('reach', 'views', 'reactions', 'comments', 'shares', 'saves')),
  day       date not null,
  value     numeric not null check (value between 0 and 1000000000),
  primary key (media_id, metric, day)
);

do $$
declare t text;
begin
  foreach t in array array['instagram_connection', 'instagram_days', 'instagram_posts', 'instagram_post_days'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if t <> 'instagram_connection' then     -- the connection is read only through api.social_insights
      execute format('create policy %I on public.%I for select to authenticated using (app.content_reader(app.current_member_id()))', t || '_read', t);
      execute format('grant select on public.%I to authenticated', t);
    end if;
  end loop;
end $$;

-- A follower count without a name was read from Instagram.
alter table public.social_follower_counts alter column recorded_by drop not null;

create or replace function app.instagram_today()
returns date language sql stable set search_path = '' as $$ select (now() at time zone 'America/Los_Angeles')::date $$;

-- The part of an Instagram address that names the post: /p/ABC/, /reel/ABC/ and /tv/ABC/ are the same post.
create or replace function app.instagram_shortcode(p_url text)
returns text language sql immutable set search_path = '' as $$ select substring(p_url from '/(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)') $$;

-- -----------------------------------------------------------------------------
-- For the Edge Function (service role) only
-- -----------------------------------------------------------------------------

-- What to do now. A token typed anew always wins over a renewed one.
create or replace function api.instagram_start(p_seed_hash text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.instagram_connection; v_token text; v_today date := app.instagram_today();
begin
  perform app.require(length(p_seed_hash) = 64, 'INSTAGRAM_TOKEN_INVALID');
  select * into v from public.instagram_connection where singleton for update;
  if v.seed_hash is distinct from p_seed_hash then
    update public.instagram_connection set seed_hash = p_seed_hash, seed_seen_at = now(), renewed_at = null, expires_at = null where singleton returning * into v;
  end if;
  if v.renewed_at is not null and to_regclass('vault.decrypted_secrets') is not null then
    execute $q$select max(decrypted_secret) from vault.decrypted_secrets where name = 'instagram_token'$q$ into v_token;
  end if;
  -- A run that dies half way is tried again in an hour.
  update public.instagram_connection set next_at = now() + interval '1 hour' where singleton;
  return jsonb_build_object('token', v_token, 'renew', coalesce(v.renewed_at, v.seed_seen_at + interval '-5 days') < now() - interval '6 days',
    -- The last three days are read again, because Instagram's numbers can be two days late.
    'days', coalesce((select jsonb_agg(d.day order by d.day desc) from (select v_today - n as day from generate_series(1, 30) n) d
                       where d.day >= v_today - 3 or not exists (select 1 from public.instagram_days x where x.day = d.day)), '[]'::jsonb));
end $$;

create or replace function api.instagram_keep_token(p_token text, p_expires_in int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require(length(p_token) between 20 and 2000 and p_expires_in > 0, 'INSTAGRAM_TOKEN_INVALID');
  execute $q$select id from vault.secrets where name = 'instagram_token'$q$ into v_id;
  if v_id is null then execute 'select vault.create_secret($1, $2, $3)' using p_token, 'instagram_token', 'Renewed by the portal every week. Read-only access to our own Instagram account.';
  else execute 'select vault.update_secret($1, $2)' using v_id, p_token; end if;
  update public.instagram_connection set renewed_at = now(), expires_at = now() + make_interval(secs => p_expires_in) where singleton;
  return jsonb_build_object('ok', true);
end $$;

create or replace function app.instagram_number(p_value jsonb)
returns numeric language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_value) = 'number' then least(greatest((p_value #>> '{}')::numeric, 0), 1000000000) end
$$;

-- The account and its days. Followers join the counts members type, for the account of the same name in Buffer.
create or replace function api.instagram_save_account(p_username text, p_followers int, p_days jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_account text;
begin
  perform app.require(length(p_username) between 1 and 60 and jsonb_typeof(p_days) = 'array', 'INSTAGRAM_ANSWER_INVALID');
  select a.account_id into v_account from public.social_accounts a where a.service = 'instagram'
   order by (lower(ltrim(a.name, '@')) = lower(p_username)) desc, a.is_on desc, a.disconnected, a.account_id limit 1;
  update public.instagram_connection set username = p_username, account_id = v_account where singleton;
  if v_account is not null and p_followers between 0 and 1000000000 then
    insert into public.social_follower_counts (account_id, counted_on, followers, recorded_by) values (v_account, app.ist_today(), p_followers, null)
    on conflict (account_id, counted_on) do update set followers = excluded.followers, recorded_by = null, recorded_at = now();
  end if;
  insert into public.instagram_days (day, metric, value)
  select (d ->> 'day')::date, m.key, app.instagram_number(m.value) from jsonb_array_elements(p_days) d, jsonb_each(d -> 'numbers') m
   where m.key in ('reach', 'views', 'profile_views', 'website_clicks', 'accounts_engaged', 'total_interactions') and app.instagram_number(m.value) is not null
     and (d ->> 'day')::date between app.instagram_today() - 60 and app.instagram_today()
  on conflict (day, metric) do update set value = excluded.value;
  return jsonb_build_object('ok', true);
end $$;

-- Keeps the list of posts and answers which ones to read now: posts of the last 35 days once a day, older
-- ones once. A post the portal sent is left to Buffer, which already reads it.
create or replace function api.instagram_save_posts(p_posts jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require(jsonb_typeof(p_posts) = 'array', 'INSTAGRAM_ANSWER_INVALID');
  insert into public.instagram_posts (media_id, shortcode, url, caption, kind, posted_at)
  select e ->> 'id', app.instagram_shortcode(e ->> 'url'), e ->> 'url', nullif(left(btrim(regexp_replace(coalesce(e ->> 'caption', ''), '\s+', ' ', 'g')), 200), ''),
         case when e ->> 'kind' = 'reel' then 'reel' else 'post' end, (e ->> 'postedAt')::timestamptz
    from jsonb_array_elements(p_posts) e where app.instagram_shortcode(e ->> 'url') is not null
  on conflict (media_id) do update set shortcode = excluded.shortcode, url = excluded.url, caption = excluded.caption, kind = excluded.kind;
  return coalesce((select jsonb_agg(x.media_id) from (
    select i.media_id from public.instagram_posts i
     where (i.read_at is null or (i.posted_at > now() - interval '35 days' and i.read_at < now() - interval '20 hours'))
       and not exists (select 1 from public.content_post_sends s where s.status = 'sent' and app.instagram_shortcode(s.url) = i.shortcode)
     order by i.read_at nulls first, i.posted_at desc limit 61) x), '[]'::jsonb);
end $$;

create or replace function api.instagram_save_post_stats(p_media_id text, p_stats jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require(jsonb_typeof(p_stats) = 'object', 'INSTAGRAM_ANSWER_INVALID');
  update public.instagram_posts set read_at = now() where media_id = p_media_id;
  perform app.require(found, 'INSTAGRAM_ANSWER_INVALID');
  insert into public.instagram_post_days (media_id, metric, day, value)
  select p_media_id, m.key, app.ist_today(), app.instagram_number(m.value) from jsonb_each(p_stats) m
   where m.key in ('reach', 'views', 'reactions', 'comments', 'shares', 'saves') and app.instagram_number(m.value) is not null
  on conflict (media_id, metric, day) do update set value = excluded.value;
  return jsonb_build_object('ok', true);
end $$;

-- Every run ends here. Next: tomorrow at 3 pm, when Instagram's day has ended; in an hour when posts are left or Meta was busy.
create or replace function api.instagram_finish(p_problem text, p_soon boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.instagram_connection
     set problem = left(p_problem, 300), checked_at = case when p_problem is null then now() else checked_at end,
         next_at = case when p_soon then now() + interval '1 hour' else ((app.ist_today() + 1)::timestamp + interval '15 hours') at time zone 'Asia/Kolkata' end
   where singleton;
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Waking it
-- -----------------------------------------------------------------------------
create or replace function app.instagram_tick()
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if exists (select 1 from public.instagram_connection c where c.next_at <= now()) then return app.social_wake('instagram'); end if;
  return false;
end $$;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('kitab-instagram-tick', '*/10 * * * *', 'select app.instagram_tick()');
  end if;
end $do$;

-- The board starts it, and may ask again after changing the token.
create or replace function api.check_instagram()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.rate_limit('social_check', 20, interval '1 hour');
  perform app.require(app.member_in_group(v_actor, 'board'), 'SOCIAL_BOARD_ONLY');
  update public.instagram_connection set asked_at = now(), next_at = coalesce(next_at, now() + interval '1 hour') where singleton;
  perform app.audit('calendar', 'social.instagram_checked', null, null, app.content_planning_department(), null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'asked', app.social_wake('instagram'));
end $$;

-- -----------------------------------------------------------------------------
-- The page: posts made outside the portal join the list, and the account's own days come along
-- -----------------------------------------------------------------------------
create or replace function api.social_insights(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_from date; v_ig public.instagram_connection;
begin
  perform app.require(app.content_reader(v_actor), 'CONTENT_NOT_AUTHORISED');
  perform app.require(p_days between 1 and 366, 'CONTENT_STATS_DAYS_INVALID');
  v_from := app.ist_today() - p_days + 1;
  select * into v_ig from public.instagram_connection where singleton;
  return jsonb_build_object('ok', true, 'from', v_from, 'today', app.ist_today(), 'canRecord', app.content_planner(v_actor),
    'instagram', jsonb_build_object('on', v_ig.checked_at is not null, 'accountId', v_ig.account_id, 'username', v_ig.username, 'askedAt', v_ig.asked_at, 'checkedAt', v_ig.checked_at,
      'problem', v_ig.problem, 'canCheck', app.member_in_group(v_actor, 'board'),
      'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'metric', d.metric, 'n', d.value) order by d.day, d.metric)
                          from public.instagram_days d where d.day >= v_from - p_days), '[]'::jsonb)),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.account_id, 'name', a.name, 'service', a.service,
        'followers', coalesce((select jsonb_agg(jsonb_build_object('day', f.counted_on, 'n', f.followers) order by f.counted_on)
                                 from public.social_follower_counts f where f.account_id = a.account_id and f.counted_on > app.ist_today() - 733), '[]'::jsonb)) order by a.service, a.name)
      from public.social_accounts a
     where a.is_on or a.account_id = v_ig.account_id
        or exists (select 1 from public.content_post_sends s where s.account_id = a.account_id and s.status = 'sent')), '[]'::jsonb),
    'posts', coalesce((select jsonb_agg(x.j order by x.sent_at desc, x.id) from (
      select u.* from (
        select s.sent_at, s.send_id as id,
               jsonb_build_object('sendId', s.send_id, 'postId', p.post_id, 'title', p.title, 'pillar', p.pillar, 'campaign', c.title, 'accountId', a.account_id, 'outside', false,
                                  'account', a.name, 'service', a.service, 'sentAt', s.sent_at, 'day', (s.sent_at at time zone 'Asia/Kolkata')::date, 'url', s.url, 'readAt', s.stats_at,
                                  'stats', coalesce((select jsonb_object_agg(t.metric, t.value) from public.content_post_stats t where t.send_id = s.send_id), '{}'::jsonb)) as j
          from public.content_post_sends s
          join public.content_posts p on p.post_id = s.post_id
          join public.social_accounts a on a.account_id = s.account_id
          left join public.campaigns c on c.campaign_id = p.campaign_id
         where s.status = 'sent'
        union all
        select i.posted_at, i.media_id,
               jsonb_build_object('sendId', i.media_id, 'postId', null, 'title', coalesce(i.caption, case i.kind when 'reel' then 'Reel without a caption' else 'Post without a caption' end),
                                  'pillar', null, 'campaign', null, 'accountId', a.account_id, 'outside', true, 'account', a.name, 'service', 'instagram',
                                  'sentAt', i.posted_at, 'day', (i.posted_at at time zone 'Asia/Kolkata')::date, 'url', i.url, 'readAt', i.read_at,
                                  'stats', coalesce((select jsonb_object_agg(t.metric, t.value) from (
                                              select distinct on (q.metric) q.metric, q.value from public.instagram_post_days q where q.media_id = i.media_id order by q.metric, q.day desc) t), '{}'::jsonb))
          from public.instagram_posts i
          join public.social_accounts a on a.account_id = v_ig.account_id
         where not exists (select 1 from public.content_post_sends s where s.status = 'sent' and app.instagram_shortcode(s.url) = i.shortcode)) u
       where u.sent_at >= ((v_from - p_days)::timestamp at time zone 'Asia/Kolkata')
       order by u.sent_at desc limit 1000) x), '[]'::jsonb),
    -- What each day added: the rise over the highest total seen before, so a network's correction is never counted twice.
    -- The first reading of an outside post counts only while the post is new: an old one would land all at once.
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', g.day, 'sendId', g.id, 'metric', g.metric, 'n', g.gain) order by g.day, g.id, g.metric) from (
      select m.id, m.metric, m.day, m.high - coalesce(lag(m.high) over w, case when m.old then m.high else 0 end) as gain
        from (select r.id, r.metric, r.day, r.old, max(r.value) over (partition by r.id, r.metric order by r.day) as high from (
                select d.send_id as id, d.metric, d.day, d.value, false as old
                  from public.content_post_stat_days d join public.content_post_sends s on s.send_id = d.send_id
                 where s.sent_at > ((v_from - 40)::timestamp at time zone 'Asia/Kolkata')
                union all
                select q.media_id, q.metric, q.day, q.value, q.day > (i.posted_at at time zone 'Asia/Kolkata')::date + 3
                  from public.instagram_post_days q join public.instagram_posts i on i.media_id = q.media_id
                 where i.posted_at > ((v_from - 40)::timestamp at time zone 'Asia/Kolkata')
                   and not exists (select 1 from public.content_post_sends s where s.status = 'sent' and app.instagram_shortcode(s.url) = i.shortcode)) r) m
      window w as (partition by m.id, m.metric order by m.day)) g
     where g.gain > 0 and g.day >= v_from), '[]'::jsonb));
end $$;

revoke all on function app.instagram_today(), app.instagram_shortcode(text), app.instagram_number(jsonb), app.instagram_tick() from public, anon, authenticated;
revoke all on function api.check_instagram(), api.social_insights(int) from public, anon;
grant execute on function api.check_instagram(), api.social_insights(int) to authenticated;
do $$
declare f text;
begin
  foreach f in array array['api.instagram_start(text)', 'api.instagram_keep_token(text, int)', 'api.instagram_save_account(text, int, jsonb)', 'api.instagram_save_posts(jsonb)',
                           'api.instagram_save_post_stats(text, jsonb)', 'api.instagram_finish(text, boolean)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
