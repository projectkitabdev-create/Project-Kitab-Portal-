-- Website blog: Content Writing drafts, a Content Writing head publishes (owner, 28 Dec 2026).
-- Spec: docs/departments/website-blog.md.
--   * blogs: the copy being worked on, and which version is live. blog_versions: every version that
--     went live, kept for good. blog_events: every step.
--   * No account reads these tables directly. api.blog_desk and api.blog_open decide who sees what.
--   * The public gets the live version only, from api.blog_list and api.blog_page, and only the
--     photos that version uses.

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('volunteers', 'home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages', 'press', 'kpis', 'meetings', 'fundraising', 'handbook', 'blog'));

create table public.blogs (
  blog_id            text primary key default app.new_id('BLG-', 12),
  author_member_id   text not null references public.members(member_id),
  stage              text not null default 'draft' check (stage in ('draft', 'review', 'scheduled', 'published', 'taken_down', 'dropped')),
  -- The writer's name on the website: full, first name only, or none ("Project Kitab").
  name_shown         text not null default 'none' check (name_shown in ('full', 'first', 'none')),
  title              text not null check (length(title) <= 120),
  summary            text not null default '' check (length(summary) <= 200),
  slug               text not null default '' check (slug = '' or (length(slug) between 3 and 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')),
  body               jsonb not null default '[]',
  cover_path         text,
  cover_alt          text not null default '' check (length(cover_alt) <= 300),
  shows_people       text check (shows_people in ('none', 'adults', 'children')),
  sources            jsonb not null default '[]',
  own_experience     boolean not null default false,
  show_sources       boolean not null default false,
  words              int not null default 0,
  photos             text[] not null default '{}',
  -- Goes up with every save, so two people cannot overwrite each other.
  rev                int not null default 1,
  consent_by         text references public.members(member_id),
  consent_at         timestamptz,
  consent_note       text check (length(consent_note) <= 300),
  sent_at            timestamptz,
  publish_at         timestamptz,
  scheduled_by       text references public.members(member_id),
  live_version       int,
  first_published_at timestamptz,
  last_note          text check (length(last_note) between 4 and 500),
  last_note_by       text references public.members(member_id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint blogs_scheduled_has_time check ((stage = 'scheduled') = (publish_at is not null and scheduled_by is not null)),
  constraint blogs_published_is_live check (stage <> 'published' or live_version is not null),
  constraint blogs_down_is_not_live check (stage not in ('taken_down', 'dropped') or live_version is null)
);
-- An address belongs to one blog from the day it is sent for review, and for good once published.
create unique index blogs_slug_taken on public.blogs (slug) where first_published_at is not null or stage in ('review', 'scheduled');
create index blogs_due on public.blogs (publish_at) where stage = 'scheduled';

create table public.blog_versions (
  blog_id        text not null references public.blogs(blog_id),
  number         int not null,
  title          text not null,
  summary        text not null,
  body           jsonb not null,
  cover_path     text not null,
  cover_alt      text not null,
  shows_people   text not null,
  sources        jsonb not null,
  own_experience boolean not null,
  show_sources   boolean not null,
  words          int not null,
  photos         text[] not null,
  consent_by     text references public.members(member_id),
  consent_at     timestamptz,
  consent_note   text,
  published_by   text not null references public.members(member_id),
  published_at   timestamptz not null default now(),
  primary key (blog_id, number)
);
alter table public.blogs add constraint blogs_live_version_exists foreign key (blog_id, live_version) references public.blog_versions(blog_id, number);

create table public.blog_events (
  event_id  bigint generated always as identity primary key,
  blog_id   text not null references public.blogs(blog_id),
  event     text not null,
  member_id text references public.members(member_id),
  note      text,
  at        timestamptz not null default now()
);
create index blog_events_blog on public.blog_events (blog_id, event_id desc);

alter table public.blogs enable row level security;
alter table public.blog_versions enable row level security;
alter table public.blog_events enable row level security;
revoke all on public.blogs, public.blog_versions, public.blog_events from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
create or replace function app.blog_head(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and exists (select 1 from app.department_heads('content_writing') h where h = p_member)
$$;
create or replace function app.blog_in_department(p_member text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and exists (
    select 1 from public.member_departments md join public.members m on m.member_id = md.member_id and m.status = 'active'
     where md.member_id = p_member and md.department_id = p_department)
$$;
create or replace function app.blog_writer(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.blog_in_department(p_member, 'content_writing') or app.blog_head(p_member)
$$;
create or replace function app.blog_social(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.blog_in_department(p_member, 'social_media_marketing')
$$;
create or replace function app.blog_board(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and app.member_in_group(p_member, 'board')
$$;
-- Never the writer. A head; or the board, only while no other head could do it.
create or replace function app.blog_can_publish(p_member text, p_author text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is distinct from p_author and (
       app.blog_head(p_member)
    or (app.blog_board(p_member) and not exists (select 1 from app.department_heads('content_writing') h where h <> p_author)))
$$;
-- Reads the copy being worked on, notes and history.
create or replace function app.blog_reads_all(p_member text, p_author text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.blog_head(p_member) or app.blog_board(p_member) or (p_member = p_author and app.blog_writer(p_member))
$$;
create or replace function app.blog_can_edit(p_member text, p_author text, p_stage text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case p_stage when 'draft' then app.blog_head(p_member) or (p_member = p_author and app.blog_writer(p_member))
                      when 'review' then p_member <> p_author and app.blog_head(p_member)
                      else false end
$$;

-- -----------------------------------------------------------------------------
-- Text. A blog is stored as plain blocks, never as web code:
--   {"t": "p" | "h" | "s" | "q" | "ul" | "ol", "c": [{"x": "text", "b": true, "i": true, "a": "https://..."}]}
--   {"t": "img", "path": "BLG-.../<uuid>.webp", "alt": "..."}
-- Each list item is its own block. Everything else sent in is dropped or refused.
-- -----------------------------------------------------------------------------
create or replace function app.blog_url(p_value text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  perform app.require(length(v) <= 500 and v ~* '^https?://[^\s"''<>\\]+\.[^\s"''<>\\]+$', 'BLOG_LINK_INVALID');
  return v;
end $$;

create or replace function app.blog_photo_path(p_blog text, p_path text)
returns text language plpgsql immutable set search_path = '' as $$
begin
  perform app.require(coalesce(split_part(p_path, '/', 1) = p_blog
                      and p_path ~ '^[A-Z0-9-]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$', false), 'PHOTO_PATH_INVALID');
  return p_path;
end $$;

create or replace function app.blog_clean_body(p_blog text, p_body jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare v_out jsonb := '[]'; b jsonb; s jsonb; v_spans jsonb; v_span jsonb; v_text text; v_kind text; v_total int := 0;
begin
  perform app.require(jsonb_typeof(p_body) = 'array', 'BLOG_TEXT_INVALID');
  perform app.require(jsonb_array_length(p_body) <= 600, 'BLOG_TOO_LONG');
  for b in select * from jsonb_array_elements(p_body) loop
    v_kind := b ->> 't';
    perform app.require(coalesce(v_kind in ('p', 'h', 's', 'q', 'ul', 'ol', 'img'), false), 'BLOG_TEXT_INVALID');
    if v_kind = 'img' then
      v_out := v_out || jsonb_build_array(jsonb_build_object('t', 'img', 'path', app.blog_photo_path(p_blog, b ->> 'path'),
                 'alt', app.clean_text(b ->> 'alt', 0, 300, 'BLOG_PHOTO_WORDS_INVALID')));
      continue;
    end if;
    perform app.require(jsonb_typeof(b -> 'c') = 'array', 'BLOG_TEXT_INVALID');
    v_spans := '[]';
    for s in select * from jsonb_array_elements(b -> 'c') loop
      perform app.require(jsonb_typeof(s -> 'x') = 'string', 'BLOG_TEXT_INVALID');
      v_text := regexp_replace(s ->> 'x', '[\x01-\x1f\x7f]+', ' ', 'g');
      continue when v_text = '';
      v_total := v_total + length(v_text);
      perform app.require(v_total <= 60000, 'BLOG_TOO_LONG');
      v_span := jsonb_build_object('x', v_text);
      if s -> 'b' = 'true'::jsonb then v_span := v_span || '{"b": true}'; end if;
      if s -> 'i' = 'true'::jsonb then v_span := v_span || '{"i": true}'; end if;
      if nullif(s ->> 'a', '') is not null then v_span := v_span || jsonb_build_object('a', app.blog_url(s ->> 'a')); end if;
      v_spans := v_spans || jsonb_build_array(v_span);
    end loop;
    -- An empty line is not a paragraph.
    continue when not exists (select 1 from jsonb_array_elements(v_spans) x where x ->> 'x' ~ '\S');
    v_out := v_out || jsonb_build_array(jsonb_build_object('t', v_kind, 'c', v_spans));
  end loop;
  return v_out;
end $$;

create or replace function app.blog_words(p_body jsonb)
returns int language sql immutable set search_path = '' as $$
  select coalesce(sum(regexp_count(t.line, '\S+')), 0)::int
    from (select (select string_agg(s ->> 'x', '' order by o) from jsonb_array_elements(b -> 'c') with ordinality x(s, o)) as line
            from jsonb_array_elements(p_body) b where b ->> 't' <> 'img') t
$$;

create or replace function app.blog_clean_sources(p_sources jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare v_out jsonb := '[]'; s jsonb;
begin
  perform app.require(jsonb_typeof(p_sources) = 'array' and jsonb_array_length(p_sources) <= 20, 'BLOG_SOURCES_INVALID');
  for s in select * from jsonb_array_elements(p_sources) loop
    v_out := v_out || jsonb_build_array(jsonb_build_object('url', app.blog_url(s ->> 'url'), 'title', app.clean_text(s ->> 'title', 0, 160, 'BLOG_SOURCES_INVALID')));
  end loop;
  return v_out;
end $$;

-- -----------------------------------------------------------------------------
-- Steps shared by the functions below
-- -----------------------------------------------------------------------------
create or replace function app.blog_lock(p_blog text)
returns public.blogs language plpgsql volatile security definer set search_path = '' as $$
declare v public.blogs;
begin
  select * into v from public.blogs where blog_id = p_blog for update;
  perform app.require(found, 'BLOG_NOT_FOUND');
  return v;
end $$;

create or replace function app.blog_step(p_blog text, p_event text, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into public.blog_events (blog_id, event, member_id, note) values (p_blog, p_event, app.current_member_id(), p_note);
  perform app.audit('blog', 'blog.' || p_event, null, p_blog, 'content_writing', p_note, '{}'::jsonb);
end $$;

create or replace function app.blog_tell(p_members text[], p_event text, p_title text, p_body text, p_blog text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify(m, 'blog', p_event, p_title, p_body, 'blog', p_blog)
    from (select distinct unnest(p_members) as m) t
   where m is not null and m is distinct from app.current_member_id();
$$;

create or replace function app.blog_require_ready(b public.blogs)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require(length(b.title) >= 4, 'BLOG_TITLE_INVALID');
  perform app.require(length(b.summary) >= 10, 'BLOG_SUMMARY_REQUIRED');
  perform app.require(b.words > 0, 'BLOG_TEXT_REQUIRED');
  perform app.require(b.cover_path is not null, 'BLOG_COVER_REQUIRED');
  perform app.require(length(b.cover_alt) >= 3 and not exists (
    select 1 from jsonb_array_elements(b.body) x where x ->> 't' = 'img' and length(x ->> 'alt') < 3), 'BLOG_PHOTO_WORDS_REQUIRED');
  perform app.require(b.shows_people is not null, 'BLOG_PEOPLE_REQUIRED');
  perform app.require(b.own_experience or jsonb_array_length(b.sources) > 0, 'BLOG_SOURCES_REQUIRED');
  perform app.require(b.slug <> '', 'BLOG_ADDRESS_INVALID');
  perform app.require(not exists (select 1 from public.blogs o where o.slug = b.slug and o.blog_id <> b.blog_id
                        and (o.first_published_at is not null or o.stage in ('review', 'scheduled'))), 'BLOG_ADDRESS_TAKEN');
end $$;

-- Copies the finished text into a new version and makes that version the live one.
create or replace function app.blog_go_live(p_blog text, p_by text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare b public.blogs; v_n int;
begin
  select * into b from public.blogs where blog_id = p_blog;
  select coalesce(max(number), 0) + 1 into v_n from public.blog_versions where blog_id = p_blog;
  insert into public.blog_versions (blog_id, number, title, summary, body, cover_path, cover_alt, shows_people, sources, own_experience,
                                    show_sources, words, photos, consent_by, consent_at, consent_note, published_by)
  values (p_blog, v_n, b.title, b.summary, b.body, b.cover_path, b.cover_alt, b.shows_people, b.sources, b.own_experience,
          b.show_sources, b.words, b.photos, b.consent_by, b.consent_at, b.consent_note, p_by);
  update public.blogs set stage = 'published', live_version = v_n, first_published_at = coalesce(first_published_at, now()),
         publish_at = null, scheduled_by = null, last_note = null, last_note_by = null, updated_at = now() where blog_id = p_blog;
  perform app.blog_step(p_blog, 'published');
  perform app.blog_tell(array[b.author_member_id, p_by], 'blog.published',
    case when b.live_version is null then 'A blog is published' else 'A corrected blog is published' end,
    '"' || b.title || '" is published.', p_blog);
end $$;

-- Every 5 minutes: publishes what is due.
create or replace function app.blog_tick()
returns int language plpgsql volatile security definer set search_path = '' as $$
declare b record; v_n int := 0;
begin
  for b in select blog_id, scheduled_by from public.blogs where stage = 'scheduled' and publish_at <= now() order by publish_at for update skip locked loop
    perform app.blog_go_live(b.blog_id, b.scheduled_by);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- -----------------------------------------------------------------------------
-- Photos
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('blog-photos', 'blog-photos', false, 409600, array['image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function app.blog_photo_public(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blogs b join public.blog_versions v on v.blog_id = b.blog_id and v.number = b.live_version
                  where b.blog_id = split_part(p_path, '/', 1) and p_path = any (v.photos))
$$;
create or replace function app.blog_photo_seen(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blogs b where b.blog_id = split_part(p_path, '/', 1)
                    and (app.blog_reads_all(app.current_member_id(), b.author_member_id)
                         or (b.stage = 'scheduled' and p_path = any (b.photos) and app.blog_social(app.current_member_id()))))
$$;
create or replace function app.blog_photo_mine(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blogs b where b.blog_id = split_part(p_path, '/', 1)
                    and app.blog_can_edit(app.current_member_id(), b.author_member_id, b.stage))
$$;
create or replace function app.blog_photo_unused(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.blogs b where b.blog_id = split_part(p_path, '/', 1) and p_path = any (b.photos))
     and not exists (select 1 from public.blog_versions v where v.blog_id = split_part(p_path, '/', 1) and p_path = any (v.photos))
$$;
create policy blog_photos_public on storage.objects for select to anon, authenticated using (
  bucket_id = 'blog-photos' and app.blog_photo_public(name));
create policy blog_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'blog-photos' and app.blog_photo_seen(name));
create policy blog_photos_add on storage.objects for insert to authenticated with check (
  bucket_id = 'blog-photos' and app.blog_photo_mine(name));
create policy blog_photos_remove on storage.objects for delete to authenticated using (
  bucket_id = 'blog-photos' and app.blog_photo_seen(name) and app.blog_photo_unused(name));

-- -----------------------------------------------------------------------------
-- Writing
-- -----------------------------------------------------------------------------
create or replace function api.blog_start(p_title text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_id text;
begin
  perform app.require(app.blog_writer(v_me), 'BLOG_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  insert into public.blogs (author_member_id, title) values (v_me, app.clean_text(p_title, 4, 120, 'BLOG_TITLE_INVALID')) returning blog_id into v_id;
  perform app.blog_step(v_id, 'started');
  return jsonb_build_object('ok', true, 'blogId', v_id);
end $$;

-- Saves unfinished work as it is typed; api.blog_send checks that it is complete.
create or replace function api.blog_save(p_blog_id text, p_rev int, p_content jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs; v_body jsonb; v_cover text; v_people text; v_photos text[]; v_slug text; v_clear boolean; v_rev int;
begin
  perform app.rate_limit('blog_save', 900, interval '1 hour');
  b := app.blog_lock(p_blog_id);
  perform app.require(app.blog_reads_all(v_me, b.author_member_id), 'BLOG_NOT_FOUND');
  perform app.require(app.blog_can_edit(v_me, b.author_member_id, b.stage), 'BLOG_NOT_OPEN_TO_CHANGE');
  perform app.require(p_rev = b.rev, 'BLOG_CHANGED_ELSEWHERE');
  perform app.require(jsonb_typeof(p_content) = 'object' and pg_column_size(p_content) <= 400000, 'BLOG_TOO_LONG');
  v_body := app.blog_clean_body(p_blog_id, p_content -> 'body');
  v_cover := nullif(p_content ->> 'coverPath', '');
  if v_cover is not null then v_cover := app.blog_photo_path(p_blog_id, v_cover); end if;
  v_people := nullif(p_content ->> 'showsPeople', '');
  perform app.require(v_people is null or v_people in ('none', 'adults', 'children'), 'BLOG_PEOPLE_REQUIRED');
  -- The address is fixed once the blog has been published.
  v_slug := case when b.first_published_at is not null then b.slug else coalesce(p_content ->> 'slug', '') end;
  perform app.require(v_slug = '' or (length(v_slug) between 3 and 80 and v_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), 'BLOG_ADDRESS_INVALID');
  select coalesce(array_agg(distinct p order by p), '{}') into v_photos
    from (select x ->> 'path' as p from jsonb_array_elements(v_body) x where x ->> 't' = 'img' union select v_cover) t where p is not null;
  perform app.require((select count(*) from jsonb_array_elements(v_body) x where x ->> 't' = 'img') <= 6, 'BLOG_TOO_MANY_PHOTOS');
  perform app.require(not exists (select 1 from unnest(v_photos) p where not exists (
    select 1 from storage.objects o where o.bucket_id = 'blog-photos' and o.name = p)), 'PHOTO_NOT_UPLOADED');
  -- Other photos, or other people in them, need a new confirmation.
  v_clear := v_photos is distinct from b.photos or v_people is distinct from b.shows_people;
  update public.blogs set
    title = app.clean_text(p_content ->> 'title', 0, 120, 'BLOG_TITLE_INVALID'),
    summary = app.clean_text(p_content ->> 'summary', 0, 200, 'BLOG_SUMMARY_REQUIRED'),
    slug = v_slug, body = v_body, words = app.blog_words(v_body), cover_path = v_cover,
    cover_alt = app.clean_text(p_content ->> 'coverAlt', 0, 300, 'BLOG_PHOTO_WORDS_INVALID'),
    shows_people = v_people, photos = v_photos, sources = app.blog_clean_sources(coalesce(p_content -> 'sources', '[]')),
    own_experience = coalesce((p_content ->> 'ownExperience')::boolean, false), show_sources = coalesce((p_content ->> 'showSources')::boolean, false),
    consent_by = case when v_clear then null else consent_by end, consent_at = case when v_clear then null else consent_at end,
    consent_note = case when v_clear then null else consent_note end,
    rev = rev + 1, updated_at = now()
  where blog_id = p_blog_id returning rev into v_rev;
  return jsonb_build_object('ok', true, 'rev', v_rev, 'words', app.blog_words(v_body));
end $$;

-- Only the writer decides how their name shows, at any time; it changes on the website at once.
create or replace function api.blog_set_name(p_blog_id text, p_shown text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  b := app.blog_lock(p_blog_id);
  perform app.require(b.author_member_id = v_me, 'BLOG_NAME_NOT_YOURS');
  perform app.require(coalesce(p_shown in ('full', 'first', 'none'), false), 'BLOG_NAME_INVALID');
  update public.blogs set name_shown = p_shown where blog_id = p_blog_id;
  perform app.audit('blog', 'blog.name_shown', null, p_blog_id, 'content_writing', null, jsonb_build_object('shown', p_shown));
  return jsonb_build_object('ok', true);
end $$;

-- Draft -> in review. Returns uploaded photos that nothing uses, so the browser can delete them.
create or replace function api.blog_send(p_blog_id text, p_rev int, p_wrote_it boolean, p_people_agreed boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  b := app.blog_lock(p_blog_id);
  perform app.require(app.blog_reads_all(v_me, b.author_member_id), 'BLOG_NOT_FOUND');
  perform app.require(b.stage = 'draft' and app.blog_can_edit(v_me, b.author_member_id, b.stage), 'BLOG_NOT_OPEN_TO_CHANGE');
  perform app.require(p_rev = b.rev, 'BLOG_CHANGED_ELSEWHERE');
  perform app.blog_require_ready(b);
  perform app.require(coalesce(p_wrote_it, false), 'BLOG_OWN_WORK_REQUIRED');
  if b.shows_people = 'adults' and b.consent_at is null then
    perform app.require(coalesce(p_people_agreed, false), 'BLOG_ADULTS_CONSENT_REQUIRED');
    update public.blogs set consent_by = v_me, consent_at = now() where blog_id = p_blog_id;
  end if;
  update public.blogs set stage = 'review', sent_at = now(), updated_at = now() where blog_id = p_blog_id;
  perform app.blog_step(p_blog_id, 'sent');
  perform app.blog_tell((select array_agg(m.member_id) from public.members m where m.status = 'active' and app.blog_can_publish(m.member_id, b.author_member_id)),
    'blog.review', 'A blog to review', '"' || b.title || '" is ready to read. Publish it or send it back.', p_blog_id);
  return jsonb_build_object('ok', true, 'unused', (select coalesce(jsonb_agg(o.name), '[]') from storage.objects o
    where o.bucket_id = 'blog-photos' and o.name like b.blog_id || '/%' and app.blog_photo_unused(o.name)));
end $$;

-- In review -> draft, by the writer or a head. Scheduled -> in review, by a head.
create or replace function api.blog_take_back(p_blog_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  b := app.blog_lock(p_blog_id);
  perform app.require(app.blog_reads_all(v_me, b.author_member_id), 'BLOG_NOT_FOUND');
  if b.stage = 'scheduled' then
    perform app.require(app.blog_head(v_me) or app.blog_can_publish(v_me, b.author_member_id), 'BLOG_HEADS_ONLY');
    update public.blogs set stage = 'review', publish_at = null, scheduled_by = null, updated_at = now() where blog_id = p_blog_id;
    perform app.blog_step(p_blog_id, 'unscheduled');
    perform app.blog_tell(array[b.author_member_id], 'blog.unscheduled', 'Your blog is no longer scheduled', '"' || b.title || '" is back in review.', p_blog_id);
  else
    perform app.require(b.stage = 'review' and (b.author_member_id = v_me or app.blog_head(v_me)), 'BLOG_NOT_IN_REVIEW');
    update public.blogs set stage = 'draft', updated_at = now() where blog_id = p_blog_id;
    perform app.blog_step(p_blog_id, 'taken_back');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Deciding
-- -----------------------------------------------------------------------------
create or replace function api.blog_send_back(p_blog_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs; v_note text := app.clean_text(p_note, 4, 500, 'BLOG_NOTE_INVALID');
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  b := app.blog_lock(p_blog_id);
  perform app.require(app.blog_can_publish(v_me, b.author_member_id), 'BLOG_HEADS_ONLY');
  perform app.require(b.stage in ('review', 'scheduled'), 'BLOG_NOT_IN_REVIEW');
  update public.blogs set stage = 'draft', publish_at = null, scheduled_by = null, last_note = v_note, last_note_by = v_me, updated_at = now() where blog_id = p_blog_id;
  perform app.blog_step(p_blog_id, 'sent_back', v_note);
  perform app.blog_tell(array[b.author_member_id], 'blog.sent_back', 'Your blog came back', '"' || left(b.title, 100) || '": ' || left(v_note, 200), p_blog_id);
  return jsonb_build_object('ok', true);
end $$;

-- Publishes now, or at p_at. p_rev is the copy the person read, so nothing unread goes out.
create or replace function api.blog_publish(p_blog_id text, p_rev int, p_at timestamptz default null, p_people_agreed boolean default false,
                                            p_consent_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  b := app.blog_lock(p_blog_id);
  perform app.require(b.author_member_id <> v_me, 'BLOG_OWN_BLOG');
  perform app.require(app.blog_can_publish(v_me, b.author_member_id), 'BLOG_HEADS_ONLY');
  perform app.require(b.stage in ('review', 'scheduled'), 'BLOG_NOT_IN_REVIEW');
  perform app.require(p_rev = b.rev, 'BLOG_CHANGED_ELSEWHERE');
  perform app.blog_require_ready(b);
  if b.shows_people = 'children' then
    -- Asked every time, because the words may have changed since.
    perform app.require(coalesce(p_people_agreed, false), 'BLOG_CHILDREN_CONSENT_REQUIRED');
    update public.blogs set consent_by = v_me, consent_at = now(), consent_note = app.clean_text(p_consent_note, 4, 300, 'BLOG_CONSENT_NOTE_REQUIRED') where blog_id = p_blog_id;
  elsif b.shows_people = 'adults' and b.consent_at is null then
    perform app.require(coalesce(p_people_agreed, false), 'BLOG_ADULTS_CONSENT_REQUIRED');
    update public.blogs set consent_by = v_me, consent_at = now() where blog_id = p_blog_id;
  end if;
  if p_at is null then
    perform app.blog_go_live(p_blog_id, v_me);
  else
    perform app.require(p_at > now() and p_at <= now() + interval '180 days', 'BLOG_TIME_INVALID');
    update public.blogs set stage = 'scheduled', publish_at = p_at, scheduled_by = v_me, updated_at = now() where blog_id = p_blog_id;
    perform app.blog_step(p_blog_id, 'scheduled', to_char(p_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, HH24:MI'));
    perform app.blog_tell(array[b.author_member_id], 'blog.scheduled', 'Your blog is scheduled',
      '"' || b.title || '" goes out on ' || to_char(p_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY "at" HH24:MI') || '.', p_blog_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Opens a published or taken-down blog for changes. What is live stays live until the next publish.
create or replace function api.blog_correct(p_blog_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  b := app.blog_lock(p_blog_id);
  perform app.require(app.blog_can_edit(v_me, b.author_member_id, 'draft'), 'BLOG_NOT_AUTHORISED');
  perform app.require(b.stage in ('published', 'taken_down'), 'BLOG_NOT_PUBLISHED');
  update public.blogs set stage = 'draft', updated_at = now() where blog_id = p_blog_id;
  perform app.blog_step(p_blog_id, 'correcting');
  return jsonb_build_object('ok', true);
end $$;

-- Off the website at once. Changes being written are kept as a draft.
create or replace function api.blog_take_down(p_blog_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs; v_note text := app.clean_text(p_reason, 4, 500, 'BLOG_NOTE_INVALID');
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  b := app.blog_lock(p_blog_id);
  perform app.require(app.blog_head(v_me) or app.blog_board(v_me), 'BLOG_HEADS_ONLY');
  perform app.require(b.live_version is not null, 'BLOG_NOT_PUBLISHED');
  update public.blogs set live_version = null, stage = case when stage = 'published' then 'taken_down' else 'draft' end,
         publish_at = null, scheduled_by = null, last_note = v_note, last_note_by = v_me, updated_at = now() where blog_id = p_blog_id;
  perform app.blog_step(p_blog_id, 'taken_down', v_note);
  perform app.blog_tell(array[b.author_member_id] || array(select h from app.department_heads('content_writing') h), 'blog.taken_down', 'A blog was taken down',
    '"' || left(b.title, 100) || '": ' || left(v_note, 200), p_blog_id);
  return jsonb_build_object('ok', true);
end $$;

-- Drops a blog that was never published. For one that was, drops only the changes.
create or replace function api.blog_drop(p_blog_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs; v public.blog_versions;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  b := app.blog_lock(p_blog_id);
  perform app.require(app.blog_can_edit(v_me, b.author_member_id, 'draft'), 'BLOG_NOT_AUTHORISED');
  perform app.require(b.stage = 'draft', 'BLOG_NOT_OPEN_TO_CHANGE');
  if b.first_published_at is null then
    update public.blogs set stage = 'dropped', updated_at = now() where blog_id = p_blog_id;
  else
    select * into v from public.blog_versions where blog_id = p_blog_id order by number desc limit 1;
    update public.blogs set stage = case when live_version is null then 'taken_down' else 'published' end,
           title = v.title, summary = v.summary, body = v.body, cover_path = v.cover_path, cover_alt = v.cover_alt, shows_people = v.shows_people,
           sources = v.sources, own_experience = v.own_experience, show_sources = v.show_sources, words = v.words, photos = v.photos,
           consent_by = v.consent_by, consent_at = v.consent_at, consent_note = v.consent_note, rev = rev + 1, updated_at = now()
     where blog_id = p_blog_id;
  end if;
  perform app.blog_step(p_blog_id, case when b.first_published_at is null then 'dropped' else 'changes_dropped' end);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Reading in the portal
-- -----------------------------------------------------------------------------
create or replace function api.blog_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.blog_writer(app.current_member_id()) or app.blog_social(app.current_member_id()) or app.blog_board(app.current_member_id())
$$;

create or replace function api.blog_desk()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_all boolean; v_social boolean;
begin
  perform app.require(api.blog_access(), 'BLOG_NOT_AUTHORISED');
  v_all := app.blog_head(v_me) or app.blog_board(v_me);
  v_social := app.blog_social(v_me);
  return jsonb_build_object('canWrite', app.blog_writer(v_me), 'isHead', app.blog_head(v_me), 'blogs', coalesce((
    select jsonb_agg(jsonb_build_object(
      'blogId', b.blog_id, 'stage', case when s.full_view or b.stage = 'scheduled' then b.stage else 'published' end, 'live', b.live_version is not null,
      'title', case when s.full_view or v.number is null then b.title else v.title end,
      'summary', case when s.full_view or v.number is null then b.summary else v.summary end,
      'cover', case when s.full_view or v.number is null then b.cover_path else v.cover_path end,
      'words', case when s.full_view or v.number is null then b.words else v.words end,
      'writer', m.display_name, 'mine', b.author_member_id = v_me, 'updatedAt', b.updated_at, 'sentAt', b.sent_at,
      'publishAt', b.publish_at, 'publishedAt', b.first_published_at, 'corrected', b.first_published_at is not null and b.stage in ('draft', 'review', 'scheduled'),
      'sentBack', s.full_view and b.stage = 'draft' and (select e.event from public.blog_events e where e.blog_id = b.blog_id order by e.event_id desc limit 1) = 'sent_back',
      'canDecide', b.stage = 'review' and app.blog_can_publish(v_me, b.author_member_id)
    ) order by coalesce(b.publish_at, b.updated_at) desc)
    from public.blogs b
    join public.members m on m.member_id = b.author_member_id
    left join public.blog_versions v on v.blog_id = b.blog_id and v.number = b.live_version
    cross join lateral (select v_all or b.author_member_id = v_me as full_view) s
    where b.stage <> 'dropped' and (s.full_view or b.live_version is not null or (v_social and b.stage = 'scheduled'))), '[]'::jsonb));
end $$;

create or replace function api.blog_open(p_blog_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); b public.blogs; v public.blog_versions; v_full boolean; v_work boolean; v_edit boolean;
begin
  select * into b from public.blogs where blog_id = p_blog_id;
  perform app.require(found and api.blog_access(), 'BLOG_NOT_FOUND');
  v_full := app.blog_reads_all(v_me, b.author_member_id);
  v_work := v_full or (b.stage = 'scheduled' and app.blog_social(v_me));
  perform app.require(v_work or b.live_version is not null, 'BLOG_NOT_FOUND');
  v_edit := app.blog_can_edit(v_me, b.author_member_id, 'draft');
  if not v_work then
    -- Everyone else reads what the public reads.
    select * into v from public.blog_versions where blog_id = b.blog_id and number = b.live_version;
    b.title := v.title; b.summary := v.summary; b.body := v.body; b.cover_path := v.cover_path; b.cover_alt := v.cover_alt;
    b.shows_people := v.shows_people; b.sources := case when v.show_sources then v.sources else '[]' end; b.own_experience := v.own_experience;
    b.show_sources := v.show_sources; b.words := v.words; b.stage := 'published';
  end if;
  return jsonb_build_object(
    'blogId', b.blog_id, 'stage', b.stage, 'rev', b.rev, 'live', b.live_version is not null, 'title', b.title, 'summary', b.summary, 'slug', b.slug,
    'slugFixed', b.first_published_at is not null, 'body', b.body, 'coverPath', b.cover_path, 'coverAlt', b.cover_alt, 'showsPeople', b.shows_people,
    'sources', b.sources, 'ownExperience', b.own_experience, 'showSources', b.show_sources, 'words', b.words,
    'nameShown', b.name_shown, 'byline', app.blog_byline(b.author_member_id, b.name_shown),
    'writer', (select display_name from public.members where member_id = b.author_member_id), 'mine', b.author_member_id = v_me,
    'updatedAt', b.updated_at, 'publishAt', b.publish_at, 'publishedAt', b.first_published_at,
    'lastNote', case when v_full then b.last_note end, 'lastNoteBy', case when v_full then (select display_name from public.members where member_id = b.last_note_by) end,
    'consentAt', case when v_full then b.consent_at end, 'consentNote', case when v_full then b.consent_note end,
    'consentBy', case when v_full then (select display_name from public.members where member_id = b.consent_by) end,
    'canEdit', v_full and app.blog_can_edit(v_me, b.author_member_id, b.stage),
    'canSend', b.stage = 'draft' and v_edit,
    'canTakeBack', (b.stage = 'review' and v_edit) or (b.stage = 'scheduled' and (app.blog_head(v_me) or app.blog_can_publish(v_me, b.author_member_id))),
    'canPublish', b.stage in ('review', 'scheduled') and app.blog_can_publish(v_me, b.author_member_id),
    'canCorrect', v_full and b.stage in ('published', 'taken_down') and v_edit,
    'canTakeDown', b.live_version is not null and (app.blog_head(v_me) or app.blog_board(v_me)),
    'canDrop', b.stage = 'draft' and v_edit,
    'history', case when v_full then coalesce((select jsonb_agg(jsonb_build_object('event', e.event, 'at', e.at, 'by', m.display_name, 'note', e.note) order by e.event_id desc)
                  from (select * from public.blog_events where blog_id = b.blog_id order by event_id desc limit 60) e
                  left join public.members m on m.member_id = e.member_id), '[]'::jsonb) else '[]'::jsonb end);
end $$;

create or replace function app.blog_byline(p_author text, p_shown text)
returns text language sql stable security definer set search_path = '' as $$
  select case p_shown when 'full' then m.display_name when 'first' then split_part(btrim(m.display_name), ' ', 1) else 'Project Kitab' end
    from public.members m where m.member_id = p_author
$$;

-- -----------------------------------------------------------------------------
-- The website. Published blogs only; never a member's id, note, consent record or unpublished word.
-- -----------------------------------------------------------------------------
create or replace function api.blog_list()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(t.j order by t.at desc), '[]'::jsonb) from (
    select b.first_published_at as at, jsonb_build_object('address', b.slug, 'title', v.title, 'summary', v.summary, 'cover', v.cover_path, 'coverAlt', v.cover_alt,
             'by', app.blog_byline(b.author_member_id, b.name_shown), 'words', v.words, 'publishedAt', b.first_published_at) as j
      from public.blogs b join public.blog_versions v on v.blog_id = b.blog_id and v.number = b.live_version
     order by b.first_published_at desc limit 300) t
$$;
create or replace function api.blog_page(p_address text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('address', b.slug, 'title', v.title, 'summary', v.summary, 'body', v.body, 'cover', v.cover_path, 'coverAlt', v.cover_alt,
           'by', app.blog_byline(b.author_member_id, b.name_shown), 'words', v.words, 'publishedAt', b.first_published_at, 'updatedAt', v.published_at,
           'sources', case when v.show_sources then v.sources else '[]'::jsonb end)
    from public.blogs b join public.blog_versions v on v.blog_id = b.blog_id and v.number = b.live_version
   where b.slug = p_address and b.first_published_at is not null
$$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('app', 'api') and p.proname like 'blog\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text like 'api.%' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
grant execute on function api.blog_list(), api.blog_page(text) to anon;
grant execute on function app.blog_photo_public(text) to anon, authenticated;
grant execute on function app.blog_photo_seen(text), app.blog_photo_mine(text), app.blog_photo_unused(text) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kitab-blog-tick', '*/5 * * * *', 'select app.blog_tick()');
  end if;
end $$;
