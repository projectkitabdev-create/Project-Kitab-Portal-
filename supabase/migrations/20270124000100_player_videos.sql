-- =============================================================================
-- Player: videos every member can watch while they move around the portal (owner, 28 Dec 2026).
-- Spec: docs/PLAYER.md.
--  - A video is a title and a YouTube or Google Drive link. No files are stored here.
--  - Every active member sees the list. The Council, the Managing Trustee and HR keep it: the same
--    people who keep Meet the team and the Handbook shelf (role group team_manager).
--  - Nobody reads the table directly. Every read and write is one of the api.* functions below.
-- =============================================================================

create table public.portal_videos (
  video_id   text primary key default app.new_id('VID-', 10),
  title      text not null check (length(title) between 3 and 80),
  link       text not null check (length(link) <= 500),
  added_by_member_id text references public.members(member_id),
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
alter table public.portal_videos enable row level security;
revoke all on public.portal_videos from anon, authenticated;

create or replace function api.portal_videos()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  return jsonb_build_object('canManage', app.is_team_manager(v_me), 'videos', coalesce((
    select jsonb_agg(jsonb_build_object('videoId', v.video_id, 'title', v.title, 'link', v.link) order by v.created_at desc, v.video_id)
      from public.portal_videos v where v.removed_at is null), '[]'::jsonb));
end $$;

create or replace function api.portal_video_add(p_title text, p_link text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_title text; v_link text := btrim(coalesce(p_link, '')); v_id text;
begin
  perform app.require(app.is_team_manager(v_me), 'VIDEO_NOT_A_KEEPER');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_title := app.clean_text(p_title, 3, 80, 'VIDEO_TITLE_INVALID');
  perform app.require(length(v_link) <= 500 and v_link !~ '\s'
    and v_link ~ '^https://((www\.|m\.)?youtube\.com/(watch\?([^#]*&)?v=|shorts/|live/)|youtu\.be/|drive\.google\.com/file/d/)[A-Za-z0-9_-]{6,}', 'VIDEO_LINK_INVALID');
  insert into public.portal_videos (title, link, added_by_member_id) values (v_title, v_link, v_me) returning video_id into v_id;
  perform app.audit('player', 'player.video_added', null, v_id, null, null);
  return jsonb_build_object('ok', true, 'videoId', v_id);
end $$;

create or replace function api.portal_video_remove(p_video_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_team_manager(v_me), 'VIDEO_NOT_A_KEEPER');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  update public.portal_videos set removed_at = now() where video_id = p_video_id and removed_at is null;
  perform app.require(found, 'VIDEO_NOT_FOUND');
  perform app.audit('player', 'player.video_removed', null, p_video_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

do $$
declare f text;
begin
  foreach f in array array['api.portal_videos()', 'api.portal_video_add(text, text)', 'api.portal_video_remove(text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
