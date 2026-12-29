-- =============================================================================
-- Videos on planned posts (spec: docs/departments/social-connectors.md, "Videos and Reels").
--
-- A post carries either pictures or one video. The video is uploaded in the portal, waits in the same
-- private bucket, and goes out as a Reel on Instagram and a video post on LinkedIn. Everything else is as
-- for pictures: a new one clears the consent check, and it is deleted once the post is out.
-- 50 MB is the most the free Supabase plan allows for one file, and 1 GB for all files, so at most
-- ten videos wait at a time.
-- =============================================================================

alter table public.content_post_pictures add column cover_ms int check (cover_ms between 0 and 3600000);

create or replace function app.post_media_kind(p_path text)
returns text language sql immutable set search_path = '' as $$
  select case when p_path ~ '\.(mp4|mov)$' then 'video' else 'picture' end
$$;

update storage.buckets set file_size_limit = 52428800, allowed_mime_types = array['image/jpeg', 'video/mp4', 'video/quicktime'] where id = 'post-media';

create or replace function app.can_upload_post_media(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.content_planner(app.current_member_id())
     and p_path ~ '^[A-Za-z0-9_-]+/[A-Za-z0-9-]+\.(jpg|mp4|mov)$'
     and split_part(p_path, '/', 1) = app.current_member_id()
     and (select count(*) from storage.objects o
           where o.bucket_id = 'post-media' and split_part(o.name, '/', 1) = app.current_member_id()
             and o.created_at > now() - interval '1 hour') < 40
     and (app.post_media_kind(p_path) = 'picture'
          or (select count(*) from storage.objects o where o.bucket_id = 'post-media' and app.post_media_kind(o.name) = 'video') < 10)
$$;

-- What the portal sends. p_pictures: [{"path", "alt", "coverMs"?}], where one entry may be a video.
create or replace function api.save_content_details(p_post_id text, p_caption text, p_send_time time, p_accounts text[], p_pictures jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_caption text; v_accounts text[]; v_new boolean; v_size bigint; r record;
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
    -- The bucket allows 50 MB for videos; a picture stays small.
    select (o.metadata ->> 'size')::bigint into v_size from storage.objects o where o.bucket_id = 'post-media' and o.name = r.path;
    perform app.require(app.post_media_kind(r.path) = 'video' or coalesce(v_size, 0) <= 3145728, 'IMAGE_TOO_LARGE');
  end loop;
  -- A video goes out alone: a Reel on Instagram, a video post on LinkedIn.
  perform app.require(jsonb_array_length(coalesce(p_pictures, '[]')) = 1
                      or not exists (select 1 from jsonb_array_elements(coalesce(p_pictures, '[]')) e where app.post_media_kind(e ->> 'path') = 'video'),
                      'CONTENT_VIDEO_ALONE');
  perform app.require((select count(distinct e ->> 'path') from jsonb_array_elements(coalesce(p_pictures, '[]')) e)
                      = jsonb_array_length(coalesce(p_pictures, '[]')), 'CONTENT_PICTURES_INVALID');
  delete from public.content_post_pictures where post_id = p_post_id;
  insert into public.content_post_pictures (path, post_id, position, alt_text, cover_ms)
  select e ->> 'path', p_post_id, n, app.clean_text(e ->> 'alt', 4, 400, 'CONTENT_ALT_REQUIRED'),
         case when app.post_media_kind(e ->> 'path') = 'video' and jsonb_typeof(e -> 'coverMs') = 'number'
              then least(greatest(round((e ->> 'coverMs')::numeric), 0), 3600000)::int end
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
                            case when v_new and v.consent_confirmed_at is not null then 'New pictures or video; consent cleared' end);
  return jsonb_build_object('ok', true, 'consentCleared', v_new and v.consent_confirmed_at is not null);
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
        'pictures', coalesce((select jsonb_agg(jsonb_build_object('path', x.path, 'alt', x.alt_text, 'kind', app.post_media_kind(x.path), 'coverMs', x.cover_ms) order by x.position)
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

create or replace function api.content_calendar()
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
             coalesce((select jsonb_agg(jsonb_build_object('path', x.path, 'alt', x.alt_text, 'kind', app.post_media_kind(x.path), 'coverMs', x.cover_ms) order by x.position)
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

revoke all on function app.post_media_kind(text) from public, anon, authenticated;
