-- =============================================================================
-- Tracked links: which posts bring volunteers (owner, 2 Jan 2027).
-- Spec: docs/departments/social-media-marketing.md, "Tracked links".
--  - A post's link opens volunteer sign-up or the page for joining a team, and counts visits and sign-ups.
--  - Only daily totals are kept. Nothing here says who visited or who signed up, and nothing is
--    written on a volunteer or an application: people under 18 sign up too.
--  - Nobody reads these tables directly. Every read and write is one of the functions below.
-- =============================================================================

create table public.content_links (
  code                 text primary key default lower(app.new_id('', 7)) check (code ~ '^[a-z0-9]{3,20}$'),
  post_id              text references public.content_posts(post_id) on delete cascade,
  place                text check (length(place) between 2 and 60),
  goes_to              text not null check (goes_to in ('volunteer', 'apply')),
  created_by_member_id text references public.members(member_id),
  created_at           timestamptz not null default now(),
  check ((post_id is null) <> (place is null)),
  unique (post_id, goes_to)
);
comment on table public.content_links is 'Links whose visits and sign-ups are counted: one post''s, or a fixed place such as an account''s profile.';

create table public.content_link_days (
  code    text not null references public.content_links(code) on delete cascade,
  day     date not null,
  visits  int not null default 0 check (visits >= 0),
  signups int not null default 0 check (signups >= 0),
  primary key (code, day)
);
comment on table public.content_link_days is 'Daily totals for each link. Never who.';

-- A link in an Instagram caption cannot be tapped, so the profiles get links of their own.
insert into public.content_links (code, place, goes_to) values
  ('instagram', 'Instagram profile', 'volunteer'), ('linkedin', 'LinkedIn page', 'volunteer');

alter table public.content_links enable row level security;
alter table public.content_link_days enable row level security;
revoke all on public.content_links, public.content_link_days from anon, authenticated;

-- An unknown code, or a link that leads elsewhere, counts nothing and says nothing.
create or replace function app.count_link(p_code text, p_visits int, p_signups int, p_goes_to text default null)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.content_link_days as d (code, day, visits, signups)
  select l.code, app.ist_today(), p_visits, p_signups from public.content_links l
   where l.code = lower(btrim(p_code)) and (p_goes_to is null or l.goes_to = p_goes_to)
  on conflict (code, day) do update set visits = d.visits + excluded.visits, signups = d.signups + excluded.signups
$$;

-- Public: a visitor opened a link. The page calls it once a day for each device.
create or replace function api.link_opened(p_code text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.count_link(p_code, 1, 0)
$$;

create or replace function api.make_content_link(p_post_id text, p_goes_to text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_code text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.content_can_edit(v_actor, p_post_id), 'CONTENT_POST_NOT_FOUND');
  perform app.require(p_goes_to in ('volunteer', 'apply'), 'CONTENT_LINK_LEADS_INVALID');
  perform app.require(exists (select 1 from public.content_posts where post_id = p_post_id and status <> 'dropped'), 'CONTENT_LINK_DROPPED');
  insert into public.content_links (post_id, goes_to, created_by_member_id) values (p_post_id, p_goes_to, v_actor)
  on conflict (post_id, goes_to) do nothing returning code into v_code;
  if v_code is null then
    select code into v_code from public.content_links where post_id = p_post_id and goes_to = p_goes_to;
  else
    perform app.audit('calendar', 'content.link_made', null, p_post_id, null, null, jsonb_build_object('code', v_code, 'goesTo', p_goes_to));
  end if;
  return jsonb_build_object('ok', true, 'code', v_code);
end $$;

-- The links with their totals over the last p_days days, for the readers of the content calendar.
create or replace function api.content_links(p_days int default 366)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.content_reader(v_actor), 'CONTENT_NOT_AUTHORISED');
  perform app.require(p_days between 1 and 366, 'CONTENT_STATS_DAYS_INVALID');
  return jsonb_build_object('ok', true,
    'open', jsonb_build_object('volunteer', (select signup_open from public.volunteer_settings),
                               'apply', exists (select 1 from public.recruitment_rounds r where app.round_open(r))),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('code', l.code, 'postId', l.post_id, 'title', coalesce(p.title, l.place), 'platform', p.platform,
                                          'goesTo', l.goes_to, 'visits', t.visits, 'signups', t.signups)
                       order by t.signups desc, t.visits desc, l.created_at desc, l.code)
        from public.content_links l
        left join public.content_posts p on p.post_id = l.post_id
        cross join lateral (select coalesce(sum(d.visits), 0) as visits, coalesce(sum(d.signups), 0) as signups from public.content_link_days d
                             where d.code = l.code and d.day > app.ist_today() - p_days) t), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- Signing up and applying now also say which link brought the person. The two functions move to the
-- app schema unchanged, and api keeps a function of the same name that calls them, then counts.
-- To change a sign-up rule, replace the app one.
-- ---------------------------------------------------------------------------
alter function api.volunteer_sign_up(text, boolean, text, text, text, text, boolean) set schema app;
alter function api.apply_to_join(text, text, text, text, text, text, text, boolean) set schema app;

create function api.volunteer_sign_up(p_name text, p_adult boolean, p_phone text, p_city text, p_area text, p_heard text, p_promise boolean, p_link text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v jsonb := app.volunteer_sign_up(p_name, p_adult, p_phone, p_city, p_area, p_heard, p_promise);
begin
  perform app.count_link(p_link, 0, 1, 'volunteer');
  return v;
end $$;

create function api.apply_to_join(p_department_id text, p_name text, p_city text, p_age_band text, p_why text, p_work_link text, p_parent_email text, p_agree boolean, p_link text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v jsonb := app.apply_to_join(p_department_id, p_name, p_city, p_age_band, p_why, p_work_link, p_parent_email, p_agree);
begin
  perform app.count_link(p_link, 0, 1, 'apply');
  return v;
end $$;

do $$ declare f text; begin
  foreach f in array array['app.count_link(text, int, int, text)', 'app.volunteer_sign_up(text, boolean, text, text, text, text, boolean)',
    'app.apply_to_join(text, text, text, text, text, text, text, boolean)', 'api.link_opened(text)', 'api.make_content_link(text, text)', 'api.content_links(int)',
    'api.volunteer_sign_up(text, boolean, text, text, text, text, boolean, text)', 'api.apply_to_join(text, text, text, text, text, text, text, boolean, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f like 'api.%' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
grant execute on function api.link_opened(text) to anon;
