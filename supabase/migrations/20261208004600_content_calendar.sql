-- =============================================================================
-- Migration 4600: Feature H, the content calendar (spec: the "Feature H" section of
-- docs/departments/social-media-marketing.md, 8 Dec 2026).
--
-- What this adds:
--   * content_posts: one planned post with a date, platform, pillar, goal, who it shows, an owner,
--     its copy and design requests (feature B), the consent check, the post link and its results.
--     Planned -> Approved -> Scheduled -> Published, or Dropped.
--   * content_post_events: every step, kept for good.
--   * content_calendar_locks: the weeks the SMM Lead locked (each lock covers a week and the next).
--
-- Who (app.content_departments(); heads from the department_head group, the board from board):
--   * Members and heads of Social Media Marketing, Content Writing and Graphic Design, and the
--     board, see every post. CW and GD only read: their work arrives as requests.
--   * SMM members plan, brief, schedule, publish and record results for the posts they own.
--   * SMM heads (the "SMM Lead") and the board do all of that on any post, and approve, send back,
--     lock weeks, plan or move posts in locked weeks, and confirm consent for posts showing children.
--
-- The consent rule: a post that shows people can't be scheduled until consent is confirmed.
-- =============================================================================

create or replace function app.content_departments()
returns text[] language sql immutable set search_path = '' as $$
  select array['social_media_marketing', 'content_writing', 'graphic_design']
$$;
-- The department that plans posts and sends their requests.
create or replace function app.content_planning_department()
returns text language sql immutable set search_path = '' as $$
  select 'social_media_marketing'::text
$$;

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar'));

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.content_posts (
  post_id            text primary key default app.new_id('CAL-', 12),
  planned_on         date not null,
  platform           text not null check (platform in ('instagram', 'linkedin', 'website', 'other')),
  pillar             text not null check (pillar in ('impact', 'learn', 'join', 'partners', 'campaigns')),
  goal               text not null check (goal in ('recruit', 'inform', 'impact', 'thank', 'announce')),
  title              text not null check (length(title) between 4 and 120),
  notes              text check (notes is null or length(notes) <= 1000),
  -- Who the post shows. Never a child's name or details anywhere in the post record.
  shows_people       text not null check (shows_people in ('none', 'adults', 'children')),
  owner_member_id    text not null references public.members(member_id),
  status             text not null default 'planned' check (status in ('planned', 'approved', 'scheduled', 'published', 'dropped')),
  copy_request_id    text references public.department_requests(request_id),
  design_request_id  text references public.department_requests(request_id),
  copy_not_needed    boolean not null default false,
  design_not_needed  boolean not null default false,
  consent_confirmed_by text references public.members(member_id),
  consent_confirmed_at timestamptz,
  consent_note       text check (consent_note is null or length(consent_note) <= 300),
  consent_link       text check (consent_link is null or consent_link ~* '^https://[^\s]+$'),
  approved_by        text references public.members(member_id),
  approved_at        timestamptz,
  scheduled_at       timestamptz,
  published_at       timestamptz,
  post_url           text check (post_url is null or post_url ~* '^https://[^\s]+$'),
  dropped_reason     text check (dropped_reason is null or length(dropped_reason) <= 300),
  reach              int check (reach is null or reach between 0 and 100000000),
  saves              int check (saves is null or saves between 0 and 100000000),
  shares             int check (shares is null or shares between 0 and 100000000),
  profile_visits     int check (profile_visits is null or profile_visits between 0 and 100000000),
  form_clicks        int check (form_clicks is null or form_clicks between 0 and 100000000),
  results_note       text check (results_note is null or length(results_note) <= 500),
  results_by         text references public.members(member_id),
  results_recorded_at timestamptz,
  created_by_member_id text not null references public.members(member_id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint content_consent_pair check ((consent_confirmed_at is null) = (consent_confirmed_by is null)),
  constraint content_no_consent_needed check (shows_people <> 'none' or consent_confirmed_at is null),
  constraint content_copy_one_way check (not (copy_not_needed and copy_request_id is not null)),
  constraint content_design_one_way check (not (design_not_needed and design_request_id is not null)),
  constraint content_scheduled_consent check (status not in ('scheduled', 'published') or shows_people = 'none'
                                              or consent_confirmed_at is not null),
  constraint content_published_link check (status <> 'published' or post_url is not null)
);
create index content_posts_date_idx on public.content_posts (planned_on);
create index content_posts_copy_idx on public.content_posts (copy_request_id) where copy_request_id is not null;
create index content_posts_design_idx on public.content_posts (design_request_id) where design_request_id is not null;

create table public.content_post_events (
  event_id        bigint generated always as identity primary key,
  post_id         text not null references public.content_posts(post_id) on delete cascade,
  kind            text not null check (kind in ('planned', 'edited', 'briefed', 'linked', 'approved', 'sent_back', 'consent',
                                                'scheduled', 'published', 'results', 'dropped')),
  actor_member_id text not null references public.members(member_id),
  note            text,
  created_at      timestamptz not null default now()
);
create index content_post_events_post_idx on public.content_post_events (post_id, created_at);

create table public.content_calendar_locks (
  week_start        date primary key check (extract(isodow from week_start) = 1),
  locked_by         text not null references public.members(member_id),
  locked_at         timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
create or replace function app.content_lead(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and (app.member_in_group(p_member, 'board')
                                   or app.member_in_group(p_member, 'department_head', app.content_planning_department()))
$$;

create or replace function app.content_planner(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (app.is_department_member(p_member, app.content_planning_department()) or app.content_lead(p_member))
$$;

create or replace function app.content_reader(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (exists (select 1 from public.member_departments md where md.member_id = p_member
                     and md.department_id = any (app.content_departments()))
          or exists (select 1 from unnest(app.content_departments()) d where app.member_in_group(p_member, 'department_head', d))
          or app.member_in_group(p_member, 'board'))
$$;

create or replace function app.content_can_edit(p_actor text, p_post text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_actor is not null and exists (select 1 from public.content_posts p where p.post_id = p_post
           and ((p.owner_member_id = p_actor and app.content_planner(p_actor)) or app.content_lead(p_actor)))
$$;

create or replace function app.content_week_start(p_day date)
returns date language sql immutable set search_path = '' as $$
  select p_day - (extract(isodow from p_day)::int - 1)
$$;

create or replace function app.content_week_locked(p_day date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.content_calendar_locks l where l.week_start = app.content_week_start(p_day))
$$;

-- -----------------------------------------------------------------------------
-- RLS: select only; every write is an api.* function.
-- -----------------------------------------------------------------------------
alter table public.content_posts enable row level security;
alter table public.content_post_events enable row level security;
alter table public.content_calendar_locks enable row level security;
create policy content_posts_read on public.content_posts for select to authenticated
  using (app.content_reader(app.current_member_id()));
create policy content_post_events_read on public.content_post_events for select to authenticated
  using (app.content_reader(app.current_member_id()));
create policy content_calendar_locks_read on public.content_calendar_locks for select to authenticated
  using (app.content_reader(app.current_member_id()));
revoke all on public.content_posts, public.content_post_events, public.content_calendar_locks from anon, authenticated;
grant select on public.content_posts, public.content_post_events, public.content_calendar_locks to authenticated;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function app.content_event(p_post text, p_kind text, p_actor text, p_note text)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.content_post_events (post_id, kind, actor_member_id, note) values (p_post, p_kind, p_actor, p_note);
  select app.audit('calendar', 'content.' || p_kind, null, p_post, app.content_planning_department(), p_note, '{}'::jsonb);
$$;

create or replace function app.content_lock(p_actor text, p_post text)
returns public.content_posts language plpgsql volatile security definer set search_path = '' as $$
declare v public.content_posts;
begin
  select * into v from public.content_posts where post_id = p_post for update;
  perform app.require(found and app.content_can_edit(p_actor, p_post), 'CONTENT_POST_NOT_FOUND');
  return v;
end $$;

create or replace function app.content_optional_text(p_value text, p_min int, p_max int, p_code text)
returns text language sql immutable set search_path = '' as $$
  select case when nullif(btrim(coalesce(p_value, '')), '') is null then null else app.clean_text(p_value, p_min, p_max, p_code) end
$$;

create or replace function app.content_check_fields(p_platform text, p_pillar text, p_goal text, p_shows text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  perform app.require(p_platform in ('instagram', 'linkedin', 'website', 'other'), 'CONTENT_PLATFORM_INVALID');
  perform app.require(p_pillar in ('impact', 'learn', 'join', 'partners', 'campaigns'), 'CONTENT_PILLAR_INVALID');
  perform app.require(p_goal in ('recruit', 'inform', 'impact', 'thank', 'announce'), 'CONTENT_GOAL_INVALID');
  perform app.require(p_shows in ('none', 'adults', 'children'), 'CONTENT_SHOWS_PEOPLE_REQUIRED');
end $$;

-- A date in the plan: today up to 8 weeks out; a locked week only for the Lead.
create or replace function app.content_check_date(p_actor text, p_day date)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require(p_day is not null and p_day >= app.ist_today() and p_day <= app.ist_today() + 56, 'CONTENT_DATE_INVALID');
  perform app.require(not app.content_week_locked(p_day) or app.content_lead(p_actor), 'CONTENT_WEEK_LOCKED');
end $$;

-- -----------------------------------------------------------------------------
-- api: planning and editing
-- -----------------------------------------------------------------------------
create or replace function api.plan_content_post(p_planned_on date, p_platform text, p_pillar text, p_goal text, p_title text,
                                                 p_shows_people text, p_notes text default null, p_owner_member_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_owner text; v_id text; v_title text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.content_planner(v_actor), 'CONTENT_NOT_AUTHORISED');
  perform app.content_check_fields(p_platform, p_pillar, p_goal, p_shows_people);
  perform app.content_check_date(v_actor, p_planned_on);
  v_title := app.clean_text(p_title, 4, 120, 'CONTENT_TITLE_INVALID');
  -- The owner: the planner, or (Lead only) another SMM member.
  v_owner := coalesce(p_owner_member_id, v_actor);
  perform app.require(v_owner = v_actor or (app.content_lead(v_actor) and app.content_planner(v_owner)
                                           and app.is_department_member(v_owner, app.content_planning_department())),
                      'CONTENT_OWNER_INVALID');
  insert into public.content_posts (planned_on, platform, pillar, goal, title, notes, shows_people, owner_member_id, created_by_member_id)
  values (p_planned_on, p_platform, p_pillar, p_goal, v_title, app.content_optional_text(p_notes, 1, 1000, 'CONTENT_NOTES_INVALID'),
          p_shows_people, v_owner, v_actor)
  returning post_id into v_id;
  perform app.content_event(v_id, 'planned', v_actor, null);
  if v_owner <> v_actor then
    perform app.notify(v_owner, 'calendar', 'content.owner', 'A post is yours',
                       left(v_title, 100) || ', planned for ' || to_char(p_planned_on, 'DD Mon') || '.', 'calendar', v_id);
  end if;
  return jsonb_build_object('ok', true, 'postId', v_id);
end $$;

-- Edits happen only while Planned. Changing who the post shows clears the consent check.
create or replace function api.update_content_post(p_post_id text, p_planned_on date, p_platform text, p_pillar text, p_goal text,
                                                   p_title text, p_shows_people text, p_notes text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_shows_changed boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'planned', 'CONTENT_NOT_PLANNED');
  perform app.content_check_fields(p_platform, p_pillar, p_goal, p_shows_people);
  if p_planned_on is distinct from v.planned_on then
    perform app.require(not app.content_week_locked(v.planned_on) or app.content_lead(v_actor), 'CONTENT_WEEK_LOCKED');
    perform app.content_check_date(v_actor, p_planned_on);
  end if;
  v_shows_changed := p_shows_people <> v.shows_people;
  update public.content_posts
     set planned_on = p_planned_on, platform = p_platform, pillar = p_pillar, goal = p_goal,
         title = app.clean_text(p_title, 4, 120, 'CONTENT_TITLE_INVALID'),
         notes = app.content_optional_text(p_notes, 1, 1000, 'CONTENT_NOTES_INVALID'),
         shows_people = p_shows_people,
         consent_confirmed_by = case when v_shows_changed then null else consent_confirmed_by end,
         consent_confirmed_at = case when v_shows_changed then null else consent_confirmed_at end,
         consent_note = case when v_shows_changed then null else consent_note end,
         consent_link = case when v_shows_changed then null else consent_link end,
         updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'edited', v_actor, case when v_shows_changed then 'Who it shows changed; consent cleared' end);
  return jsonb_build_object('ok', true, 'consentCleared', v_shows_changed and v.consent_confirmed_at is not null);
end $$;

-- -----------------------------------------------------------------------------
-- api: copy and design (feature B requests)
-- -----------------------------------------------------------------------------
-- Link a request already sent, unlink (null), or mark copy or design not needed.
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
                      and r.from_department_id = app.content_planning_department() and r.status <> 'withdrawn')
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

-- Send the copy or design request from the post (from Social Media Marketing) and link it.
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
  v_res := api.send_department_request(app.content_planning_department(),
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
-- api: approval, consent, scheduling, publishing, results, dropping
-- -----------------------------------------------------------------------------
create or replace function api.approve_content_post(p_post_id text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(app.content_lead(v_actor), 'CONTENT_LEAD_ONLY');
  perform app.require(v.status = 'planned', 'CONTENT_NOT_PLANNED');
  perform app.require(v.copy_not_needed or exists (select 1 from public.department_requests r
                                                    where r.request_id = v.copy_request_id and r.status = 'delivered'),
                      'CONTENT_COPY_NOT_DELIVERED');
  perform app.require(v.design_not_needed or exists (select 1 from public.department_requests r
                                                      where r.request_id = v.design_request_id and r.status = 'delivered'),
                      'CONTENT_DESIGN_NOT_DELIVERED');
  update public.content_posts set status = 'approved', approved_by = v_actor, approved_at = now(), updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'approved', v_actor, app.content_optional_text(p_note, 1, 300, 'CONTENT_NOTE_INVALID'));
  if v.owner_member_id <> v_actor then
    perform app.notify(v.owner_member_id, 'calendar', 'content.approved', 'Post approved',
                       left(v.title, 100) || case when v.shows_people <> 'none' and v.consent_confirmed_at is null
                                                  then '. Confirm consent before scheduling.' else '. Ready to schedule.' end,
                       'calendar', p_post_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.send_back_content_post(p_post_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(app.content_lead(v_actor), 'CONTENT_LEAD_ONLY');
  perform app.require(v.status in ('approved', 'scheduled'), 'CONTENT_NOT_APPROVED');
  v_note := app.clean_text(p_note, 4, 300, 'CONTENT_SEND_BACK_NOTE_REQUIRED');
  update public.content_posts set status = 'planned', approved_by = null, approved_at = null, scheduled_at = null, updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'sent_back', v_actor, v_note);
  if v.owner_member_id <> v_actor then
    perform app.notify(v.owner_member_id, 'calendar', 'content.sent_back', 'Post sent back',
                       left(v.title, 80) || ': ' || left(v_note, 200), 'calendar', p_post_id, 'high');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Consent: where it is held (a note, optionally a link). Posts showing children: the Lead or the
-- board only, and they confirm the post shows no child's name, school name or exact location.
create or replace function api.confirm_content_consent(p_post_id text, p_note text, p_link text default null,
                                                       p_no_child_details boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_link text;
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
  update public.content_posts
     set consent_confirmed_by = v_actor, consent_confirmed_at = now(),
         consent_note = app.clean_text(p_note, 4, 300, 'CONTENT_CONSENT_NOTE_REQUIRED'), consent_link = v_link, updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'consent', v_actor, v.shows_people);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.schedule_content_post(p_post_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'approved', 'CONTENT_NOT_APPROVED');
  perform app.require(v.shows_people = 'none' or v.consent_confirmed_at is not null, 'CONTENT_CONSENT_REQUIRED');
  update public.content_posts set status = 'scheduled', scheduled_at = now(), updated_at = now() where post_id = p_post_id;
  perform app.content_event(p_post_id, 'scheduled', v_actor, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.publish_content_post(p_post_id text, p_post_url text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts; v_url text := btrim(coalesce(p_post_url, ''));
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'scheduled', 'CONTENT_NOT_SCHEDULED');
  perform app.require(v_url ~* '^https://[^\s]+$' and length(v_url) <= 500, 'CONTENT_LINK_INVALID');
  update public.content_posts set status = 'published', published_at = now(), post_url = v_url, updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'published', v_actor, null);
  return jsonb_build_object('ok', true);
end $$;

-- Results after posting (asked for at 7 days); can be updated. Reach is required, the rest optional.
create or replace function api.record_content_results(p_post_id text, p_reach int, p_saves int default null, p_shares int default null,
                                                      p_profile_visits int default null, p_form_clicks int default null,
                                                      p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.content_posts;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.content_lock(v_actor, p_post_id);
  perform app.require(v.status = 'published', 'CONTENT_NOT_PUBLISHED');
  perform app.require(p_reach is not null and p_reach between 0 and 100000000
                      and coalesce(p_saves, 0) between 0 and 100000000 and coalesce(p_shares, 0) between 0 and 100000000
                      and coalesce(p_profile_visits, 0) between 0 and 100000000 and coalesce(p_form_clicks, 0) between 0 and 100000000,
                      'CONTENT_RESULTS_INVALID');
  update public.content_posts
     set reach = p_reach, saves = p_saves, shares = p_shares, profile_visits = p_profile_visits, form_clicks = p_form_clicks,
         results_note = app.content_optional_text(p_note, 1, 500, 'CONTENT_NOTE_INVALID'),
         results_by = v_actor, results_recorded_at = now(), updated_at = now()
   where post_id = p_post_id;
  perform app.content_event(p_post_id, 'results', v_actor, null);
  return jsonb_build_object('ok', true);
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
  update public.content_posts set status = 'dropped', dropped_reason = v_reason, updated_at = now() where post_id = p_post_id;
  perform app.content_event(p_post_id, 'dropped', v_actor, v_reason);
  return jsonb_build_object('ok', true);
end $$;

-- The Lead locks a week (a Monday, this week or later) and the week after it.
create or replace function api.lock_content_weeks(p_week_start date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.content_lead(v_actor), 'CONTENT_LEAD_ONLY');
  perform app.require(p_week_start is not null and extract(isodow from p_week_start) = 1
                      and p_week_start >= app.content_week_start(app.ist_today())
                      and p_week_start <= app.content_week_start(app.ist_today()) + 28, 'CONTENT_WEEK_INVALID');
  insert into public.content_calendar_locks (week_start, locked_by)
  values (p_week_start, v_actor), (p_week_start + 7, v_actor)
  on conflict (week_start) do nothing;
  perform app.audit('calendar', 'content.locked', null, p_week_start::text, app.content_planning_department(), null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: reading. Names come only through here (members' names are not readable through RLS).
-- -----------------------------------------------------------------------------
-- The rolling plan: from a week ago to 8 weeks out, plus posts that slipped (date passed, not
-- published) and published posts still waiting for results.
create or replace function api.content_calendar()
returns table (post_id text, planned_on date, platform text, pillar text, goal text, title text, notes text, shows_people text,
               status text, owner_member_id text, owner_name text, is_mine boolean, can_edit boolean,
               copy_request_id text, copy_status text, copy_needed_by date, copy_not_needed boolean,
               design_request_id text, design_status text, design_needed_by date, design_not_needed boolean,
               consent_confirmed boolean, consent_note text, consent_link text, consent_by_name text,
               post_url text, published_at timestamptz, dropped_reason text,
               reach int, saves int, shares int, profile_visits int, form_clicks int, results_note text,
               results_recorded_at timestamptz, week_locked boolean, slipped boolean, results_due boolean)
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
           p.status = 'published' and p.results_recorded_at is null and p.published_at < now() - interval '7 days'
      from public.content_posts p
      join public.members o on o.member_id = p.owner_member_id
      left join public.members cb on cb.member_id = p.consent_confirmed_by
      left join public.department_requests cr on cr.request_id = p.copy_request_id
      left join public.department_requests dr on dr.request_id = p.design_request_id
     where (p.planned_on between v_today - 7 and v_today + 56)
        or (p.status in ('planned', 'approved', 'scheduled') and p.planned_on < v_today)
        or (p.status = 'published' and p.results_recorded_at is null)
     order by p.planned_on, p.created_at
     limit 500;
end $$;

-- What the page needs besides the posts: who the member is here, the locked weeks, the SMM
-- members a Lead can name as owner, and requests from SMM not yet linked to a post.
create or replace function api.content_calendar_context()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_lead boolean;
begin
  perform app.require(app.content_reader(v_actor), 'CONTENT_NOT_AUTHORISED');
  v_lead := app.content_lead(v_actor);
  return jsonb_build_object(
    'ok', true,
    'canPlan', app.content_planner(v_actor),
    'canLead', v_lead,
    'today', app.ist_today(),
    'lockedWeeks', coalesce((select jsonb_agg(l.week_start order by l.week_start) from public.content_calendar_locks l
                              where l.week_start >= app.content_week_start(app.ist_today()) - 7), '[]'::jsonb),
    'owners', case when v_lead then coalesce((
                select jsonb_agg(jsonb_build_object('member_id', m.member_id, 'display_name', m.display_name) order by m.display_name)
                  from public.members m
                  join public.member_departments md on md.member_id = m.member_id and md.department_id = app.content_planning_department()
                 where m.status = 'active'), '[]'::jsonb) else '[]'::jsonb end,
    'linkable', case when app.content_planner(v_actor) then coalesce((
                select jsonb_agg(jsonb_build_object('request_id', r.request_id, 'kind', r.kind, 'title', r.title,
                                                    'status', r.status, 'needed_by', r.needed_by) order by r.sent_at desc)
                  from public.department_requests r
                 where r.from_department_id = app.content_planning_department()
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
revoke all on function app.content_event(text, text, text, text) from public, anon, authenticated;
revoke all on function app.content_lock(text, text) from public, anon, authenticated;
revoke all on function app.content_check_date(text, date) from public, anon, authenticated;
revoke all on function app.content_lead(text) from public, anon;
revoke all on function app.content_planner(text) from public, anon;
revoke all on function app.content_reader(text) from public, anon;
revoke all on function app.content_can_edit(text, text) from public, anon;
revoke all on function app.content_week_locked(date) from public, anon;
grant execute on function app.content_lead(text), app.content_planner(text), app.content_reader(text),
  app.content_can_edit(text, text), app.content_week_locked(date) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'api.plan_content_post(date, text, text, text, text, text, text, text)',
    'api.update_content_post(text, date, text, text, text, text, text, text)',
    'api.link_content_request(text, text, text, boolean)',
    'api.brief_content_post(text, text, text, date, text)',
    'api.approve_content_post(text, text)',
    'api.send_back_content_post(text, text)',
    'api.confirm_content_consent(text, text, text, boolean)',
    'api.schedule_content_post(text)',
    'api.publish_content_post(text, text)',
    'api.record_content_results(text, int, int, int, int, int, text)',
    'api.drop_content_post(text, text)',
    'api.lock_content_weeks(date)',
    'api.content_calendar()',
    'api.content_calendar_context()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
