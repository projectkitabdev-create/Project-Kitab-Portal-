-- =============================================================================
-- Social media connectors (spec: docs/departments/social-connectors.md, 29 Dec 2026).
--
-- What this adds to the content calendar:
--   * Campaigns joins: its members plan campaign posts (pillar "campaigns") and Campaigns leadership
--     approves them. The Social Media lead and the board still approve any post.
--   * social_accounts: the organisation's Instagram and LinkedIn accounts, as Buffer lists them.
--     Only the board switches one on. No key or password is ever stored here.
--   * A post can carry its caption, pictures, a time and the accounts it goes to. Once approved (and
--     consent is confirmed when it shows people) it is queued, and the portal sends it at that time.
--
-- Sending: app.social_tick() runs every minute and wakes the Edge Function "social-post" when something
-- is due. The function claims work with api.social_claim(), which marks each send "handing" BEFORE
-- Buffer is called. A send whose outcome is unknown becomes "unsure" and is never sent again unless a
-- person says it did not go out: Buffer has no way to recognise a repeat.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
alter table public.content_posts
  add column team_department_id text not null default 'social_media_marketing'
      check (team_department_id in ('social_media_marketing', 'campaigns')),
  add column campaign_id text references public.campaigns(campaign_id) on delete set null,
  add column caption text check (caption is null or length(caption) <= 3000),
  add column send_time time,
  add constraint content_campaign_team check (team_department_id <> 'campaigns' or pillar = 'campaigns'),
  add constraint content_campaign_link check (campaign_id is null or pillar = 'campaigns');
create index content_posts_campaign_idx on public.content_posts (campaign_id) where campaign_id is not null;

alter table public.content_post_events drop constraint content_post_events_kind_check;
alter table public.content_post_events add constraint content_post_events_kind_check
  check (kind in ('planned', 'edited', 'briefed', 'linked', 'approved', 'sent_back', 'consent', 'scheduled', 'published',
                  'results', 'dropped', 'details', 'retried'));

create table public.social_accounts (
  account_id    text primary key default app.new_id('SOC-', 12),
  channel_id    text not null unique check (length(channel_id) between 1 and 80),   -- Buffer's channel
  org_id        text not null check (length(org_id) between 1 and 80),              -- Buffer's organisation
  service       text not null check (service in ('instagram', 'linkedin')),
  name          text not null check (length(name) between 1 and 120),
  is_on         boolean not null default false,
  disconnected  boolean not null default false,
  updated_by    text references public.members(member_id),
  updated_at    timestamptz not null default now()
);

create table public.social_connection (
  singleton       boolean primary key default true check (singleton),
  asked_at        timestamptz,
  checked_at      timestamptz,
  problem         text check (problem is null or length(problem) <= 300)
);
insert into public.social_connection default values;

create table public.content_post_sends (
  send_id         text primary key default app.new_id('SND-', 12),
  post_id         text not null references public.content_posts(post_id) on delete cascade,
  account_id      text not null references public.social_accounts(account_id),
  -- chosen (not queued yet), queued, handing (being given to Buffer), handed (Buffer has it), sent, failed, unsure
  status          text not null default 'chosen'
                  check (status in ('chosen', 'queued', 'handing', 'handed', 'sent', 'failed', 'unsure')),
  due_at          timestamptz,
  claimed_at      timestamptz,
  attempts        int not null default 0,
  buffer_post_id  text,
  next_check_at   timestamptz,
  checks          int not null default 0,
  sent_at         timestamptz,
  url             text check (url is null or url ~* '^https://[^\s]+$'),
  problem         text check (problem is null or length(problem) <= 300),
  unique (post_id, account_id),
  constraint content_send_due check (status in ('chosen') or due_at is not null)
);
create index content_post_sends_due_idx on public.content_post_sends (due_at) where status in ('queued', 'handing');
create index content_post_sends_check_idx on public.content_post_sends (next_check_at) where next_check_at is not null;
create index content_post_sends_account_idx on public.content_post_sends (account_id);

create table public.content_post_pictures (
  path      text primary key,
  post_id   text not null references public.content_posts(post_id) on delete cascade,
  position  int not null check (position between 1 and 10),
  alt_text  text not null check (length(alt_text) between 4 and 400),
  unique (post_id, position)
);

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
create or replace function app.content_campaign_lead(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and app.member_holds_role(p_member, array['campaigns_leadership'])
$$;

create or replace function app.content_campaign_member(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (app.is_department_member(p_member, 'campaigns') or app.content_campaign_lead(p_member))
$$;

-- The Social Media side: plans any post.
create or replace function app.content_any_planner(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (app.is_department_member(p_member, app.content_planning_department()) or app.content_lead(p_member))
$$;

create or replace function app.content_planner(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.content_any_planner(p_member) or app.content_campaign_member(p_member)
$$;

create or replace function app.content_reader(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_org_lead(p_member) or app.content_campaign_member(p_member) or (
  p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (exists (select 1 from public.member_departments md where md.member_id = p_member
                     and md.department_id = any (app.content_departments()))
          or exists (select 1 from unnest(app.content_departments()) d where app.member_in_group(p_member, 'department_head', d))
          or app.member_in_group(p_member, 'board')))
$$;

-- Approves and sends back: the Social Media lead and the board any post, Campaigns leadership campaign posts.
create or replace function app.content_can_approve(p_actor text, p_post text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.content_lead(p_actor)
      or (app.content_campaign_lead(p_actor)
          and exists (select 1 from public.content_posts p where p.post_id = p_post and p.pillar = 'campaigns'))
$$;

create or replace function app.content_can_edit(p_actor text, p_post text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_actor is not null and exists (select 1 from public.content_posts p where p.post_id = p_post
           and ((p.owner_member_id = p_actor
                 and (app.content_any_planner(p_actor) or (p.pillar = 'campaigns' and app.content_campaign_member(p_actor))))
                or app.content_can_approve(p_actor, p_post)))
$$;

-- -----------------------------------------------------------------------------
-- RLS: select only; every write is a function. social_connection is read through the context only.
-- -----------------------------------------------------------------------------
alter table public.social_accounts enable row level security;
alter table public.social_connection enable row level security;
alter table public.content_post_sends enable row level security;
alter table public.content_post_pictures enable row level security;
create policy social_accounts_read on public.social_accounts for select to authenticated
  using (app.content_reader(app.current_member_id()));
create policy content_post_sends_read on public.content_post_sends for select to authenticated
  using (app.content_reader(app.current_member_id()));
create policy content_post_pictures_read on public.content_post_pictures for select to authenticated
  using (app.content_reader(app.current_member_id()));
revoke all on public.social_accounts, public.social_connection, public.content_post_sends, public.content_post_pictures
  from anon, authenticated;
grant select on public.social_accounts, public.content_post_sends, public.content_post_pictures to authenticated;

-- Pictures wait in a private bucket until the post is out, then the function deletes them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-media', 'post-media', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function app.can_upload_post_media(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.content_planner(app.current_member_id())
     and p_path ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9-]+\.jpg$'
     and split_part(p_path, '/', 1) = app.current_member_id()
     and (select count(*) from storage.objects o
           where o.bucket_id = 'post-media' and split_part(o.name, '/', 1) = app.current_member_id()
             and o.created_at > now() - interval '1 hour') < 40
$$;
create or replace function app.post_media_attached(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.content_post_pictures x where x.path = p_path)
$$;
create policy post_media_read on storage.objects for select to authenticated using (
  bucket_id = 'post-media' and app.content_reader(app.current_member_id())
  and (app.post_media_attached(name) or (storage.foldername(name))[1] = app.current_member_id()));
create policy post_media_add on storage.objects for insert to authenticated with check (
  bucket_id = 'post-media' and app.can_upload_post_media(name));
create policy post_media_remove on storage.objects for delete to authenticated using (
  bucket_id = 'post-media' and (storage.foldername(name))[1] = app.current_member_id() and not app.post_media_attached(name));

-- -----------------------------------------------------------------------------
-- Queueing
-- -----------------------------------------------------------------------------
-- Everything a post needs before the portal may send it. Returns false when no account is chosen.
create or replace function app.content_send_ready(p_post public.content_posts)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_pictures int; r record;
begin
  if not exists (select 1 from public.content_post_sends s where s.post_id = p_post.post_id) then return false; end if;
  select count(*) into v_pictures from public.content_post_pictures x where x.post_id = p_post.post_id;
  perform app.require(p_post.send_time is not null, 'CONTENT_SEND_TIME_REQUIRED');
  perform app.require((p_post.planned_on + p_post.send_time) at time zone 'Asia/Kolkata' > now(), 'CONTENT_SEND_TIME_PAST');
  for r in select a.service, a.is_on, a.disconnected from public.content_post_sends s
             join public.social_accounts a on a.account_id = s.account_id where s.post_id = p_post.post_id loop
    perform app.require(r.is_on and not r.disconnected, 'CONTENT_ACCOUNT_OFF');
    if r.service = 'instagram' then
      perform app.require(v_pictures > 0, 'CONTENT_INSTAGRAM_PICTURE');
      perform app.require(length(coalesce(p_post.caption, '')) <= 2200, 'CONTENT_INSTAGRAM_CAPTION');
    else
      perform app.require(v_pictures > 0 or p_post.caption is not null, 'CONTENT_CAPTION_REQUIRED');
    end if;
  end loop;
  return true;
end $$;

create or replace function app.content_queue(p_post public.content_posts, p_actor text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_due timestamptz := (p_post.planned_on + p_post.send_time) at time zone 'Asia/Kolkata';
begin
  update public.content_posts set status = 'scheduled', scheduled_at = now(), updated_at = now() where post_id = p_post.post_id;
  update public.content_post_sends set status = 'queued', due_at = v_due, attempts = 0, problem = null where post_id = p_post.post_id;
  perform app.content_event(p_post.post_id, 'scheduled', p_actor, 'The portal sends it');
end $$;

-- A post the portal has started sending can no longer be pulled back.
create or replace function app.content_unqueue(p_post text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require(not exists (select 1 from public.content_post_sends s
                                   where s.post_id = p_post and s.status in ('handing', 'handed', 'sent', 'unsure')), 'CONTENT_ALREADY_SENDING');
  update public.content_post_sends set status = 'chosen', due_at = null, claimed_at = null, attempts = 0, problem = null where post_id = p_post;
end $$;

-- -----------------------------------------------------------------------------
-- api: planning and editing
-- -----------------------------------------------------------------------------
drop function api.plan_content_post(date, text, text, text, text, text, text, text);
create function api.plan_content_post(p_planned_on date, p_platform text, p_pillar text, p_goal text, p_title text,
                                      p_shows_people text, p_notes text default null, p_owner_member_id text default null,
                                      p_campaign_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_owner text; v_id text; v_title text; v_team text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.content_planner(v_actor), 'CONTENT_NOT_AUTHORISED');
  perform app.content_check_fields(p_platform, p_pillar, p_goal, p_shows_people);
  perform app.content_check_date(v_actor, p_planned_on);
  v_title := app.clean_text(p_title, 4, 120, 'CONTENT_TITLE_INVALID');
  v_team := case when app.content_any_planner(v_actor) then app.content_planning_department() else 'campaigns' end;
  perform app.require(v_team <> 'campaigns' or p_pillar = 'campaigns', 'CONTENT_CAMPAIGN_PILLAR_ONLY');
  perform app.content_check_campaign(p_campaign_id, p_pillar);
  -- The owner: the planner, or another member of the same team named by its lead.
  v_owner := coalesce(p_owner_member_id, v_actor);
  perform app.require(v_owner = v_actor
                      or (v_team <> 'campaigns' and app.content_lead(v_actor) and app.content_any_planner(v_owner)
                          and app.is_department_member(v_owner, app.content_planning_department()))
                      or (v_team = 'campaigns' and app.content_campaign_lead(v_actor) and app.content_campaign_member(v_owner)),
                      'CONTENT_OWNER_INVALID');
  insert into public.content_posts (planned_on, platform, pillar, goal, title, notes, shows_people, owner_member_id, created_by_member_id,
                                    team_department_id, campaign_id)
  values (p_planned_on, p_platform, p_pillar, p_goal, v_title, app.content_optional_text(p_notes, 1, 1000, 'CONTENT_NOTES_INVALID'),
          p_shows_people, v_owner, v_actor, v_team, p_campaign_id)
  returning post_id into v_id;
  perform app.content_event(v_id, 'planned', v_actor, null);
  if v_owner <> v_actor then
    perform app.notify(v_owner, 'calendar', 'content.owner', 'A post is yours',
                       left(v_title, 100) || ', planned for ' || to_char(p_planned_on, 'DD Mon') || '.', 'calendar', v_id);
  end if;
  return jsonb_build_object('ok', true, 'postId', v_id);
end $$;

create or replace function app.content_check_campaign(p_campaign text, p_pillar text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require(p_campaign is null or (p_pillar = 'campaigns' and exists (
    select 1 from public.campaigns c where c.campaign_id = p_campaign and c.status not in ('completed', 'cancelled'))), 'CONTENT_CAMPAIGN_INVALID');
end $$;

drop function api.update_content_post(text, date, text, text, text, text, text, text);
create function api.update_content_post(p_post_id text, p_planned_on date, p_platform text, p_pillar text, p_goal text,
                                        p_title text, p_shows_people text, p_notes text default null, p_campaign_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_shows_changed boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'planned', 'CONTENT_NOT_PLANNED');
  perform app.content_check_fields(p_platform, p_pillar, p_goal, p_shows_people);
  -- Someone from Campaigns cannot turn a campaign post into another kind.
  perform app.require(p_pillar = 'campaigns' or (v.team_department_id <> 'campaigns' and app.content_any_planner(v_actor)),
                      'CONTENT_CAMPAIGN_PILLAR_ONLY');
  if p_campaign_id is distinct from v.campaign_id then perform app.content_check_campaign(p_campaign_id, p_pillar); end if;
  if p_planned_on is distinct from v.planned_on then
    perform app.require(not app.content_week_locked(v.planned_on) or app.content_lead(v_actor), 'CONTENT_WEEK_LOCKED');
    perform app.content_check_date(v_actor, p_planned_on);
  end if;
  v_shows_changed := p_shows_people <> v.shows_people;
  update public.content_posts
     set planned_on = p_planned_on, platform = p_platform, pillar = p_pillar, goal = p_goal,
         title = app.clean_text(p_title, 4, 120, 'CONTENT_TITLE_INVALID'),
         notes = app.content_optional_text(p_notes, 1, 1000, 'CONTENT_NOTES_INVALID'),
         shows_people = p_shows_people, campaign_id = case when p_pillar = 'campaigns' then p_campaign_id end,
         consent_confirmed_by = case when v_shows_changed then null else consent_confirmed_by end,
         consent_confirmed_at = case when v_shows_changed then null else consent_confirmed_at end,
         consent_note = case when v_shows_changed then null else consent_note end,
         consent_link = case when v_shows_changed then null else consent_link end,
         updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'edited', v_actor, case when v_shows_changed then 'Who it shows changed; consent cleared' end);
  return jsonb_build_object('ok', true, 'consentCleared', v_shows_changed and v.consent_confirmed_at is not null);
end $$;

-- What the portal sends: the caption, the time that day, the accounts and the pictures, in order.
-- p_pictures: [{"path": "<own upload>", "alt": "<what it shows>"}]. New pictures clear the consent check.
create or replace function api.save_content_details(p_post_id text, p_caption text, p_send_time time, p_accounts text[], p_pictures jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_caption text; v_accounts text[]; v_new boolean; r record;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'planned', 'CONTENT_NOT_PLANNED');
  v_caption := nullif(app.clean_message(p_caption, 0, 3000, 'CONTENT_CAPTION_INVALID'), '');
  select coalesce(array_agg(distinct a), '{}') into v_accounts from unnest(coalesce(p_accounts, '{}')) a;
  perform app.require((select count(*) from public.social_accounts a
                        where a.account_id = any (v_accounts) and a.is_on and not a.disconnected) = cardinality(v_accounts), 'CONTENT_ACCOUNT_OFF');
  perform app.require(jsonb_typeof(coalesce(p_pictures, '[]')) = 'array' and jsonb_array_length(coalesce(p_pictures, '[]')) <= 10,
                      'CONTENT_PICTURES_INVALID');
  v_new := exists (select 1 from jsonb_array_elements(coalesce(p_pictures, '[]')) e
                    where not exists (select 1 from public.content_post_pictures x where x.post_id = p_post_id and x.path = e ->> 'path'));
  for r in select e ->> 'path' as path from jsonb_array_elements(coalesce(p_pictures, '[]')) e loop
    -- Already on this post, or the member's own upload that is on no post.
    perform app.require(exists (select 1 from public.content_post_pictures x where x.post_id = p_post_id and x.path = r.path)
                        or (split_part(r.path, '/', 1) = v_actor and not app.post_media_attached(r.path)
                            and exists (select 1 from storage.objects o where o.bucket_id = 'post-media' and o.name = r.path)),
                        'CONTENT_PICTURE_NOT_UPLOADED');
  end loop;
  perform app.require((select count(distinct e ->> 'path') from jsonb_array_elements(coalesce(p_pictures, '[]')) e)
                      = jsonb_array_length(coalesce(p_pictures, '[]')), 'CONTENT_PICTURES_INVALID');
  delete from public.content_post_pictures where post_id = p_post_id;
  insert into public.content_post_pictures (path, post_id, position, alt_text)
  select e ->> 'path', p_post_id, n, app.clean_text(e ->> 'alt', 4, 400, 'CONTENT_ALT_REQUIRED')
    from jsonb_array_elements(coalesce(p_pictures, '[]')) with ordinality t(e, n);
  delete from public.content_post_sends where post_id = p_post_id and account_id <> all (v_accounts);
  insert into public.content_post_sends (post_id, account_id) select p_post_id, a from unnest(v_accounts) a
  on conflict (post_id, account_id) do nothing;
  update public.content_posts
     set caption = v_caption, send_time = p_send_time, updated_at = now(),
         consent_confirmed_by = case when v_new then null else consent_confirmed_by end,
         consent_confirmed_at = case when v_new then null else consent_confirmed_at end,
         consent_note = case when v_new then null else consent_note end,
         consent_link = case when v_new then null else consent_link end
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'details', v_actor,
                            case when v_new and v.consent_confirmed_at is not null then 'New pictures; consent cleared' end);
  return jsonb_build_object('ok', true, 'consentCleared', v_new and v.consent_confirmed_at is not null);
end $$;

-- -----------------------------------------------------------------------------
-- api: copy and design now go out from the post's own team
-- -----------------------------------------------------------------------------
create or replace function api.link_content_request(p_post_id text, p_kind text, p_request_id text default null,
                                                    p_not_needed boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_target text; v_ok boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'planned', 'CONTENT_NOT_PLANNED');
  perform app.require(p_kind in ('copy', 'design'), 'CONTENT_REQUEST_KIND_INVALID');
  perform app.require(not (coalesce(p_not_needed, false) and p_request_id is not null), 'CONTENT_REQUEST_INVALID');
  v_target := case p_kind when 'copy' then 'content_writing' else 'graphic_design' end;
  if p_request_id is not null then
    select exists (select 1 from public.department_requests r
                    where r.request_id = p_request_id and r.kind = p_kind and r.to_department_id = v_target
                      and r.from_department_id = v.team_department_id and r.status <> 'withdrawn')
      into v_ok;
    perform app.require(v_ok, 'CONTENT_REQUEST_INVALID');
  end if;
  if p_kind = 'copy' then
    update public.content_posts set copy_request_id = p_request_id, copy_not_needed = coalesce(p_not_needed, false), updated_at = now()
     where post_id = p_post_id;
  else
    update public.content_posts set design_request_id = p_request_id, design_not_needed = coalesce(p_not_needed, false), updated_at = now()
     where post_id = p_post_id;
  end if;
  perform app.content_event(p_post_id, 'linked', v_actor,
    p_kind || ': ' || coalesce(p_request_id, case when p_not_needed then 'not needed' else 'unlinked' end));
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.brief_content_post(p_post_id text, p_kind text, p_brief text, p_needed_by date,
                                                  p_link_url text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_res jsonb; v_req text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'planned', 'CONTENT_NOT_PLANNED');
  perform app.require(p_kind in ('copy', 'design'), 'CONTENT_REQUEST_KIND_INVALID');
  perform app.require(p_needed_by is null or p_needed_by <= v.planned_on, 'CONTENT_NEEDED_BY_AFTER_POST');
  v_res := api.send_department_request(v.team_department_id,
                                       case p_kind when 'copy' then 'content_writing' else 'graphic_design' end,
                                       p_kind, left((case p_kind when 'copy' then 'Copy: ' else 'Design: ' end) || v.title, 120),
                                       p_brief, p_needed_by, p_link_url);
  v_req := v_res ->> 'requestId';
  if p_kind = 'copy' then
    update public.content_posts set copy_request_id = v_req, copy_not_needed = false, updated_at = now() where post_id = p_post_id;
  else
    update public.content_posts set design_request_id = v_req, design_not_needed = false, updated_at = now() where post_id = p_post_id;
  end if;
  perform app.content_event(p_post_id, 'briefed', v_actor, p_kind || ': ' || v_req);
  return jsonb_build_object('ok', true, 'requestId', v_req);
end $$;

-- -----------------------------------------------------------------------------
-- api: approval, consent, scheduling
-- -----------------------------------------------------------------------------
-- A post with accounts chosen is queued as soon as it is approved and any consent it needs is confirmed.
create or replace function api.approve_content_post(p_post_id text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_sends boolean; v_consent boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(app.content_can_approve(v_actor, p_post_id), 'CONTENT_LEAD_ONLY');
  perform app.require(v.status = 'planned', 'CONTENT_NOT_PLANNED');
  perform app.require(v.copy_not_needed or exists (select 1 from public.department_requests r
                                                    where r.request_id = v.copy_request_id and r.status = 'delivered'),
                      'CONTENT_COPY_NOT_DELIVERED');
  perform app.require(v.design_not_needed or exists (select 1 from public.department_requests r
                                                      where r.request_id = v.design_request_id and r.status = 'delivered'),
                      'CONTENT_DESIGN_NOT_DELIVERED');
  v_sends := app.content_send_ready(v);
  v_consent := v.shows_people = 'none' or v.consent_confirmed_at is not null;
  update public.content_posts set status = 'approved', approved_by = v_actor, approved_at = now(), updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'approved', v_actor, app.content_optional_text(p_note, 1, 300, 'CONTENT_NOTE_INVALID'));
  if v_sends and v_consent then perform app.content_queue(v, v_actor); end if;
  if v.owner_member_id <> v_actor then
    perform app.notify(v.owner_member_id, 'calendar', 'content.approved', 'Post approved',
                       left(v.title, 100) || case when not v_consent then '. Confirm consent before scheduling.'
                                                  when v_sends then '. The portal sends it at the planned time.'
                                                  else '. Ready to schedule.' end,
                       'calendar', p_post_id);
  end if;
  return jsonb_build_object('ok', true, 'queued', v_sends and v_consent);
end $$;

create or replace function api.send_back_content_post(p_post_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(app.content_can_approve(v_actor, p_post_id), 'CONTENT_LEAD_ONLY');
  perform app.require(v.status in ('approved', 'scheduled'), 'CONTENT_NOT_APPROVED');
  v_note := app.clean_text(p_note, 4, 300, 'CONTENT_SEND_BACK_NOTE_REQUIRED');
  perform app.content_unqueue(p_post_id);
  update public.content_posts set status = 'planned', approved_by = null, approved_at = null, scheduled_at = null, updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'sent_back', v_actor, v_note);
  if v.owner_member_id <> v_actor then
    perform app.notify(v.owner_member_id, 'calendar', 'content.sent_back', 'Post sent back',
                       left(v.title, 80) || ': ' || left(v_note, 200), 'calendar', p_post_id, 'high');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Children: still only the Social Media lead or the board, campaign posts included.
create or replace function api.confirm_content_consent(p_post_id text, p_note text, p_link text default null,
                                                       p_no_child_details boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_link text; v_queue boolean := false;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.shows_people <> 'none', 'CONTENT_CONSENT_NOT_NEEDED');
  perform app.require(v.status in ('planned', 'approved'), 'CONTENT_CONSENT_TOO_LATE');
  if v.shows_people = 'children' then
    perform app.require(app.content_lead(v_actor), 'CONTENT_CHILD_CONSENT_LEAD_ONLY');
    perform app.require(coalesce(p_no_child_details, false), 'CONTENT_CHILD_DETAILS_UNCONFIRMED');
  end if;
  v_link := nullif(btrim(coalesce(p_link, '')), '');
  perform app.require(v_link is null or v_link ~* '^https://[^\s]+$', 'CONTENT_LINK_INVALID');
  if v.status = 'approved' then v_queue := app.content_send_ready(v); end if;
  update public.content_posts
     set consent_confirmed_by = v_actor, consent_confirmed_at = now(),
         consent_note = app.clean_text(p_note, 4, 300, 'CONTENT_CONSENT_NOTE_REQUIRED'), consent_link = v_link, updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'consent', v_actor, v.shows_people);
  if v_queue then perform app.content_queue(v, v_actor); end if;
  return jsonb_build_object('ok', true, 'queued', v_queue);
end $$;

create or replace function api.drop_content_post(p_post_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status in ('planned', 'approved', 'scheduled'), 'CONTENT_ALREADY_CLOSED');
  perform app.require(not app.content_week_locked(v.planned_on) or app.content_lead(v_actor), 'CONTENT_WEEK_LOCKED');
  v_reason := app.clean_text(p_reason, 4, 300, 'CONTENT_DROP_REASON_REQUIRED');
  perform app.content_unqueue(p_post_id);
  update public.content_posts set status = 'dropped', dropped_reason = v_reason, updated_at = now() where post_id = p_post_id;
  perform app.content_event(p_post_id, 'dropped', v_actor, v_reason);
  return jsonb_build_object('ok', true);
end $$;

-- By hand, as before; a post the portal sends itself needs no "mark as scheduled".
create or replace function api.schedule_content_post(p_post_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'approved', 'CONTENT_NOT_APPROVED');
  perform app.require(v.shows_people = 'none' or v.consent_confirmed_at is not null, 'CONTENT_CONSENT_REQUIRED');
  if app.content_send_ready(v) then
    perform app.content_queue(v, v_actor);
  else
    update public.content_posts set status = 'scheduled', scheduled_at = now(), updated_at = now() where post_id = p_post_id;
    perform app.content_event(p_post_id, 'scheduled', v_actor, null);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- By hand: also how a post is closed when a network gave no link, or one account failed.
create or replace function api.publish_content_post(p_post_id text, p_post_url text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_url text := btrim(coalesce(p_post_url, ''));
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'scheduled', 'CONTENT_NOT_SCHEDULED');
  perform app.require(not exists (select 1 from public.content_post_sends s where s.post_id = p_post_id
                                   and s.status in ('queued', 'handing', 'handed')), 'CONTENT_STILL_SENDING');
  perform app.require(v_url ~* '^https://[^\s]+$' and length(v_url) <= 500, 'CONTENT_LINK_INVALID');
  update public.content_post_sends set next_check_at = null where post_id = p_post_id;
  update public.content_posts set status = 'published', published_at = now(), post_url = v_url, updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'published', v_actor, null);
  return jsonb_build_object('ok', true);
end $$;

-- Try one account again. "Unsure" needs the member to say they looked and it is not there.
create or replace function api.retry_content_send(p_send_id text, p_not_posted boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); s public.content_post_sends; v public.content_posts; v_post text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select x.post_id into v_post from public.content_post_sends x where x.send_id = p_send_id;
  v := app.content_lock(v_actor, v_post);
  select * into s from public.content_post_sends where send_id = p_send_id for update;
  perform app.require(v.status = 'scheduled' and s.status in ('failed', 'unsure'), 'CONTENT_SEND_NOT_FAILED');
  perform app.require(s.status = 'failed' or coalesce(p_not_posted, false), 'CONTENT_SEND_CHECK_FIRST');
  perform app.require(exists (select 1 from public.social_accounts a where a.account_id = s.account_id and a.is_on and not a.disconnected),
                      'CONTENT_ACCOUNT_OFF');
  update public.content_post_sends
     set status = 'queued', due_at = now(), claimed_at = null, attempts = 0, problem = null, buffer_post_id = null, next_check_at = null, checks = 0
   where send_id = p_send_id;
  perform app.content_event(v_post, 'retried', v_actor, null);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Waking the Edge Function. It shares the push function's address and secret in Vault, so there is
-- nothing more to set up. Without pg_net, Vault or those two values this does nothing.
-- -----------------------------------------------------------------------------
create or replace function app.social_wake(p_task text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if to_regnamespace('net') is null or to_regclass('vault.decrypted_secrets') is null then return false; end if;
  execute $q$select max(decrypted_secret) filter (where name = 'push_function_url'),
                    max(decrypted_secret) filter (where name = 'push_shared_secret')
               from vault.decrypted_secrets where name in ('push_function_url', 'push_shared_secret')$q$ into v_url, v_secret;
  if v_url is null or v_secret is null or v_url !~ '^https://.+/send-push/?$' then return false; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using regexp_replace(v_url, '/send-push/?$', '/social-post'), jsonb_build_object('task', p_task),
          jsonb_build_object('Content-Type', 'application/json', 'X-Push-Secret', v_secret);
  return true;
exception when others then
  raise warning 'social-post not woken: %', sqlerrm;
  return false;
end $$;

create or replace function app.social_unused_pictures()
returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
   where o.bucket_id = 'post-media' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from public.content_post_pictures x join public.content_posts p on p.post_id = x.post_id
                      where x.path = o.name and p.status not in ('published', 'dropped'))
   order by o.created_at limit 50
$$;

create or replace function app.social_tick()
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if exists (select 1 from public.content_post_sends s
              where (s.status = 'queued' and s.due_at <= now()) or (s.status = 'handing' and s.claimed_at < now() - interval '10 minutes')
                 or s.next_check_at <= now())
     or (extract(minute from now()) = 17 and exists (select 1 from app.social_unused_pictures())) then
    return app.social_wake('work');
  end if;
  return false;
end $$;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('kitab-social-tick', '* * * * *', 'select app.social_tick()');
  end if;
end $do$;

-- -----------------------------------------------------------------------------
-- For the Edge Function (service role) only
-- -----------------------------------------------------------------------------
create or replace function app.social_problem(p_send text, p_status text, p_problem text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_owner text; v_title text; v_post text; v_account text;
begin
  update public.content_post_sends set status = p_status, problem = left(p_problem, 300), next_check_at = null
   where send_id = p_send returning post_id into v_post;
  select p.owner_member_id, p.title, a.name into v_owner, v_title, v_account
    from public.content_post_sends s join public.content_posts p on p.post_id = s.post_id
    join public.social_accounts a on a.account_id = s.account_id where s.send_id = p_send;
  perform app.notify(v_owner, 'calendar', 'content.not_sent',
                     case p_status when 'unsure' then 'Check whether a post went out' else 'A post was not sent' end,
                     left(v_title, 80) || ' (' || left(v_account, 40) || '): ' || left(p_problem, 160), 'calendar', v_post, 'high');
end $$;

create or replace function api.social_claim()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r record; v_sends jsonb := '[]'; v_checks jsonb;
begin
  -- The function stopped part-way: nobody knows whether Buffer got it, so a person must look.
  for r in select s.send_id from public.content_post_sends s
            where s.status = 'handing' and s.claimed_at < now() - interval '10 minutes' for update skip locked loop
    perform app.social_problem(r.send_id, 'unsure', 'The portal lost contact while sending. Look at the account before trying again.');
  end loop;

  for r in select s.send_id, s.due_at, p.post_id, p.caption, p.shows_people, p.consent_confirmed_at, a.channel_id, a.org_id, a.service,
                  a.is_on and not a.disconnected as usable
             from public.content_post_sends s
             join public.content_posts p on p.post_id = s.post_id and p.status = 'scheduled'
             join public.social_accounts a on a.account_id = s.account_id
            where s.status = 'queued' and s.due_at <= now()
            order by s.due_at limit 5 for update of p, s skip locked loop
    if not r.usable then
      perform app.social_problem(r.send_id, 'failed', 'This account is switched off or disconnected.');
    elsif r.shows_people <> 'none' and r.consent_confirmed_at is null then
      perform app.social_problem(r.send_id, 'failed', 'Consent is not confirmed.');
    elsif r.due_at < now() - interval '6 hours' then
      perform app.social_problem(r.send_id, 'failed', 'It missed its time by more than six hours, so it was held back.');
    else
      update public.content_post_sends set status = 'handing', claimed_at = now(), attempts = attempts + 1 where send_id = r.send_id;
      v_sends := v_sends || jsonb_build_object('sendId', r.send_id, 'channelId', r.channel_id, 'orgId', r.org_id, 'service', r.service,
        'text', coalesce(r.caption, ''),
        'pictures', coalesce((select jsonb_agg(jsonb_build_object('path', x.path, 'alt', x.alt_text) order by x.position)
                                from public.content_post_pictures x where x.post_id = r.post_id), '[]'));
    end if;
  end loop;

  -- Ask about each post after 1, 2, 4, 8... minutes, up to 6 hours apart, 12 times.
  with due as (select s.send_id from public.content_post_sends s where s.next_check_at <= now() and s.buffer_post_id is not null
                order by s.next_check_at limit 10 for update skip locked),
       upd as (update public.content_post_sends s
                  set checks = s.checks + 1, next_check_at = now() + least(interval '1 minute' * power(2, s.checks + 1), interval '6 hours')
                 from due where due.send_id = s.send_id returning s.send_id, s.buffer_post_id, s.checks)
  select jsonb_agg(jsonb_build_object('sendId', u.send_id, 'bufferPostId', u.buffer_post_id, 'last', u.checks >= 12)) into v_checks from upd u;

  return jsonb_build_object('sends', v_sends, 'checks', coalesce(v_checks, '[]'),
                            'unused', coalesce((select jsonb_agg(n) from app.social_unused_pictures() n), '[]'));
end $$;

-- What happened to a send: handed, retry (nothing reached the network yet), failed, unsure, sent, or
-- waiting (still not out after the last check).
create or replace function api.social_result(p_send_id text, p_outcome text, p_buffer_post_id text default null, p_url text default null,
                                             p_problem text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.content_post_sends; v public.content_posts; v_post text; v_url text;
begin
  perform app.require(p_outcome in ('handed', 'retry', 'failed', 'unsure', 'sent', 'waiting'), 'SOCIAL_OUTCOME_INVALID');
  select x.post_id into v_post from public.content_post_sends x where x.send_id = p_send_id;
  select * into v from public.content_posts where post_id = v_post for update;
  select * into s from public.content_post_sends where send_id = p_send_id for update;
  perform app.require(s.send_id is not null, 'SOCIAL_SEND_NOT_FOUND');

  if p_outcome in ('handed', 'retry') then
    -- "unsure" too: a slow answer that arrives after the ten minutes still settles it.
    perform app.require(s.status = 'handing' or (s.status = 'unsure' and p_outcome = 'handed'), 'SOCIAL_SEND_NOT_CLAIMED');
    if p_outcome = 'handed' then
      perform app.require(length(coalesce(p_buffer_post_id, '')) between 1 and 80, 'SOCIAL_OUTCOME_INVALID');
      update public.content_post_sends set status = 'handed', buffer_post_id = p_buffer_post_id, problem = null, checks = 0,
             next_check_at = now() + interval '1 minute' where send_id = p_send_id;
    elsif s.attempts < 3 then
      update public.content_post_sends set status = 'queued', claimed_at = null, problem = left(p_problem, 300) where send_id = p_send_id;
    else
      perform app.social_problem(p_send_id, 'failed', coalesce(p_problem, 'Buffer could not be reached.'));
    end if;
    return jsonb_build_object('ok', true);
  end if;

  if p_outcome in ('failed', 'unsure') then
    perform app.require(s.status in ('handing', 'handed'), 'SOCIAL_SEND_NOT_CLAIMED');
    perform app.social_problem(p_send_id, p_outcome, coalesce(p_problem, 'No reason was given.'));
    return jsonb_build_object('ok', true);
  end if;

  if p_outcome = 'waiting' then
    if s.status = 'handed' then
      perform app.social_problem(p_send_id, 'unsure', 'Buffer still shows this post as not sent. Look at the account and at Buffer.');
    else
      update public.content_post_sends set next_check_at = null where send_id = p_send_id;   -- sent, but no link ever came
      if v.status = 'scheduled' then
        perform app.notify(v.owner_member_id, 'calendar', 'content.link_needed', 'Add the link to a post',
                           left(v.title, 100) || ' is out, but no link came back. Paste it to finish.', 'calendar', v_post);
      end if;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  -- sent
  perform app.require(s.status in ('handed', 'sent'), 'SOCIAL_SEND_NOT_CLAIMED');
  v_url := case when p_url ~* '^https://[^\s]+$' and length(p_url) <= 500 then p_url end;
  update public.content_post_sends set status = 'sent', sent_at = coalesce(sent_at, now()), url = coalesce(v_url, url), problem = null,
         next_check_at = case when coalesce(v_url, url) is null then next_check_at end
   where send_id = p_send_id;
  if v.status = 'scheduled' and not exists (select 1 from public.content_post_sends x where x.post_id = v_post and (x.status <> 'sent' or x.url is null)) then
    select x.url into v_url from public.content_post_sends x where x.post_id = v_post order by x.sent_at, x.send_id limit 1;
    update public.content_posts set status = 'published', published_at = now(), post_url = v_url, updated_at = now() where post_id = v_post;
    perform app.content_event(v_post, 'published', v.owner_member_id, 'Sent by the portal');
    perform app.notify(v.owner_member_id, 'calendar', 'content.sent', 'Your post is live', left(v.title, 120), 'calendar', v_post);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- The accounts Buffer lists. A new one starts switched off.
create or replace function api.social_save_accounts(p_accounts jsonb, p_problem text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_problem is null then
    insert into public.social_accounts (channel_id, org_id, service, name, disconnected)
    select e ->> 'channelId', e ->> 'orgId', e ->> 'service', left(coalesce(nullif(btrim(e ->> 'name'), ''), initcap(e ->> 'service')), 120),
           coalesce((e ->> 'disconnected')::boolean, false)
      from jsonb_array_elements(coalesce(p_accounts, '[]')) e where e ->> 'service' in ('instagram', 'linkedin')
    on conflict (channel_id) do update set org_id = excluded.org_id, name = excluded.name, disconnected = excluded.disconnected, updated_at = now();
    update public.social_accounts a set disconnected = true, updated_at = now()
     where not a.disconnected and not exists (select 1 from jsonb_array_elements(coalesce(p_accounts, '[]')) e where e ->> 'channelId' = a.channel_id);
  end if;
  update public.social_connection set checked_at = now(), problem = left(p_problem, 300);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: the board connects accounts
-- -----------------------------------------------------------------------------
create or replace function api.check_social_accounts()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.rate_limit('social_check', 20, interval '1 hour');
  perform app.require(app.member_in_group(v_actor, 'board'), 'SOCIAL_BOARD_ONLY');
  update public.social_connection set asked_at = now();
  return jsonb_build_object('ok', true, 'asked', app.social_wake('accounts'));
end $$;

create or replace function api.switch_social_account(p_account_id text, p_on boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.social_accounts;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.member_in_group(v_actor, 'board'), 'SOCIAL_BOARD_ONLY');
  select * into v from public.social_accounts where account_id = p_account_id for update;
  perform app.require(v.account_id is not null, 'SOCIAL_ACCOUNT_NOT_FOUND');
  perform app.require(not (p_on and v.disconnected), 'CONTENT_ACCOUNT_OFF');
  update public.social_accounts set is_on = coalesce(p_on, false), updated_by = v_actor, updated_at = now() where account_id = p_account_id;
  perform app.audit('calendar', case when p_on then 'social.account_on' else 'social.account_off' end, null, p_account_id,
                    app.content_planning_department(), v.name, jsonb_build_object('service', v.service));
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: reading
-- -----------------------------------------------------------------------------
drop function api.content_calendar();
create function api.content_calendar()
returns table (post_id text, planned_on date, platform text, pillar text, goal text, title text, notes text, shows_people text,
               status text, owner_member_id text, owner_name text, is_mine boolean, can_edit boolean,
               copy_request_id text, copy_status text, copy_needed_by date, copy_not_needed boolean,
               design_request_id text, design_status text, design_needed_by date, design_not_needed boolean,
               consent_confirmed boolean, consent_note text, consent_link text, consent_by_name text,
               post_url text, published_at timestamptz, dropped_reason text,
               reach int, saves int, shares int, profile_visits int, form_clicks int, results_note text,
               results_recorded_at timestamptz, week_locked boolean, slipped boolean, results_due boolean,
               can_approve boolean, team text, campaign_id text, campaign_title text, caption text, send_time text,
               sends jsonb, pictures jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_today date := app.ist_today();
begin
  perform app.require(app.content_reader(v_actor), 'CONTENT_NOT_AUTHORISED');
  return query
    select p.post_id, p.planned_on, p.platform, p.pillar, p.goal, p.title, p.notes, p.shows_people, p.status,
           p.owner_member_id, o.display_name, p.owner_member_id = v_actor, app.content_can_edit(v_actor, p.post_id),
           p.copy_request_id, cr.status, cr.needed_by, p.copy_not_needed,
           p.design_request_id, dr.status, dr.needed_by, p.design_not_needed,
           p.consent_confirmed_at is not null, p.consent_note, p.consent_link, cb.display_name,
           p.post_url, p.published_at, p.dropped_reason,
           p.reach, p.saves, p.shares, p.profile_visits, p.form_clicks, p.results_note, p.results_recorded_at,
           app.content_week_locked(p.planned_on),
           p.status in ('planned', 'approved', 'scheduled') and p.planned_on < v_today,
           p.status = 'published' and p.results_recorded_at is null and p.published_at < now() - interval '7 days',
           app.content_can_approve(v_actor, p.post_id), p.team_department_id, p.campaign_id, c.title, p.caption, to_char(p.send_time, 'HH24:MI'),
           coalesce((select jsonb_agg(jsonb_build_object('id', s.send_id, 'accountId', s.account_id, 'name', a.name, 'service', a.service,
                                                         'status', s.status, 'dueAt', s.due_at, 'url', s.url, 'problem', s.problem) order by a.service, a.name)
                       from public.content_post_sends s join public.social_accounts a on a.account_id = s.account_id
                      where s.post_id = p.post_id), '[]'::jsonb),
           case when p.status in ('published', 'dropped') then '[]'::jsonb else
             coalesce((select jsonb_agg(jsonb_build_object('path', x.path, 'alt', x.alt_text) order by x.position)
                         from public.content_post_pictures x where x.post_id = p.post_id), '[]'::jsonb) end
      from public.content_posts p
      join public.members o on o.member_id = p.owner_member_id
      left join public.members cb on cb.member_id = p.consent_confirmed_by
      left join public.department_requests cr on cr.request_id = p.copy_request_id
      left join public.department_requests dr on dr.request_id = p.design_request_id
      left join public.campaigns c on c.campaign_id = p.campaign_id
     where (p.planned_on between v_today - 7 and v_today + 56)
        or (p.status in ('planned', 'approved', 'scheduled') and p.planned_on < v_today)
        or (p.status = 'published' and p.results_recorded_at is null)
     order by p.planned_on, p.created_at
     limit 500;
end $$;

create or replace function api.content_calendar_context()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_lead boolean; v_any boolean; v_campaign_lead boolean; v_team text; v_board boolean;
begin
  perform app.require(app.content_reader(v_actor), 'CONTENT_NOT_AUTHORISED');
  v_lead := app.content_lead(v_actor);
  v_any := app.content_any_planner(v_actor);
  v_campaign_lead := app.content_campaign_lead(v_actor);
  v_board := app.member_in_group(v_actor, 'board');
  v_team := case when v_any then app.content_planning_department() else 'campaigns' end;
  return jsonb_build_object(
    'ok', true,
    'canPlan', app.content_planner(v_actor),
    'canLead', v_lead,
    'campaignsOnly', not v_any and app.content_campaign_member(v_actor),
    'canConnect', v_board,
    'today', app.ist_today(),
    'lockedWeeks', coalesce((select jsonb_agg(l.week_start order by l.week_start) from public.content_calendar_locks l
                              where l.week_start >= app.content_week_start(app.ist_today()) - 7), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.account_id, 'name', a.name, 'service', a.service, 'on', a.is_on,
                                                             'disconnected', a.disconnected) order by a.service, a.name)
                            from public.social_accounts a), '[]'::jsonb),
    'connection', case when v_board then (select jsonb_build_object('askedAt', c.asked_at, 'checkedAt', c.checked_at, 'problem', c.problem)
                                            from public.social_connection c) end,
    'campaigns', case when app.content_planner(v_actor) then coalesce((
                select jsonb_agg(jsonb_build_object('id', c.campaign_id, 'title', c.title) order by c.title)
                  from public.campaigns c where c.status not in ('completed', 'cancelled')), '[]'::jsonb) else '[]'::jsonb end,
    'owners', case when v_lead or v_campaign_lead then coalesce((
                select jsonb_agg(jsonb_build_object('member_id', m.member_id, 'display_name', m.display_name) order by m.display_name)
                  from public.members m
                  join public.member_departments md on md.member_id = m.member_id and md.department_id = v_team
                 where m.status = 'active'), '[]'::jsonb) else '[]'::jsonb end,
    'linkable', case when app.content_planner(v_actor) then coalesce((
                select jsonb_agg(jsonb_build_object('request_id', r.request_id, 'kind', r.kind, 'title', r.title, 'team', r.from_department_id,
                                                    'status', r.status, 'needed_by', r.needed_by) order by r.sent_at desc)
                  from public.department_requests r
                 where (r.from_department_id = v_team or (v_any and v_campaign_lead and r.from_department_id = 'campaigns'))
                   and ((r.kind = 'copy' and r.to_department_id = 'content_writing')
                        or (r.kind = 'design' and r.to_department_id = 'graphic_design'))
                   and r.status <> 'withdrawn' and r.sent_at > now() - interval '60 days'
                   and not exists (select 1 from public.content_posts p
                                    where p.copy_request_id = r.request_id or p.design_request_id = r.request_id)), '[]'::jsonb)
                else '[]'::jsonb end);
end $$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function app.content_check_campaign(text, text), app.content_send_ready(public.content_posts),
  app.content_queue(public.content_posts, text), app.content_unqueue(text), app.social_wake(text), app.social_tick(),
  app.social_unused_pictures(), app.social_problem(text, text, text) from public, anon, authenticated;
revoke all on function app.content_campaign_lead(text), app.content_campaign_member(text), app.content_any_planner(text),
  app.content_can_approve(text, text), app.can_upload_post_media(text), app.post_media_attached(text) from public, anon;
grant execute on function app.content_campaign_lead(text), app.content_campaign_member(text), app.content_any_planner(text),
  app.content_can_approve(text, text), app.can_upload_post_media(text), app.post_media_attached(text) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'api.plan_content_post(date, text, text, text, text, text, text, text, text)',
    'api.update_content_post(text, date, text, text, text, text, text, text, text)',
    'api.save_content_details(text, text, time, text[], jsonb)',
    'api.retry_content_send(text, boolean)',
    'api.check_social_accounts()',
    'api.switch_social_account(text, boolean)',
    'api.content_calendar()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'api.social_claim()',
    'api.social_result(text, text, text, text, text)',
    'api.social_save_accounts(jsonb, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
