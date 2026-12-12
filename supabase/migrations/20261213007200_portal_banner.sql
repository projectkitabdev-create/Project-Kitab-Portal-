-- =============================================================================
-- Portal banner (owner, 13 Dec 2026): a short announcement that scrolls across the top of every
-- page of the portal for 24 hours.
--  - Integrated Operations (and its director), department and division directors, the Executive
--    Council and the Managing Trustee may put one up or take it down (role group banner_poster).
--  - One banner at a time: a new one replaces the one showing.
--  - Every active member reads banners; the text is public to the organisation, nothing else is.
-- =============================================================================

insert into public.role_groups (group_code, role_code)
select 'banner_poster', r from unnest(array['integrated_operations', 'integrated_operations_director', 'department_director',
                                            'division_director', 'executive_council', 'managing_trustee']) r;

create table public.portal_banners (
  banner_id       text primary key,
  body            text not null check (length(body) between 1 and 200),
  posted_by       text not null references public.members(member_id),
  starts_at       timestamptz not null default now(),
  ends_at         timestamptz not null default now() + interval '24 hours',
  taken_down_at   timestamptz,
  taken_down_by   text references public.members(member_id),
  check (ends_at > starts_at)
);
create index portal_banners_live on public.portal_banners (ends_at) where taken_down_at is null;

alter table public.portal_banners enable row level security;
create policy portal_banners_read on public.portal_banners for select to authenticated using (app.is_active_member());
grant select on public.portal_banners to authenticated;

-- Put up a banner for 24 hours. Any banner showing now is taken down first.
create or replace function api.post_banner(p_body text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_body text; v_id text := app.new_id('BNR-', 12);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.rate_limit('banner_post', 10, interval '1 day');
  perform app.require(app.member_in_group(v_me, 'banner_poster'), 'BANNER_NOT_ALLOWED');
  v_body := app.clean_text(p_body, 1, 200, 'BANNER_TEXT_REQUIRED');
  update public.portal_banners set taken_down_at = now(), taken_down_by = v_me
   where taken_down_at is null and ends_at > now();
  insert into public.portal_banners (banner_id, body, posted_by) values (v_id, v_body, v_me);
  perform app.audit('banner', 'banner.posted', null, v_id, null, null, jsonb_build_object('length', length(v_body)));
  return jsonb_build_object('ok', true, 'bannerId', v_id);
end $$;

-- Take down the banner showing now, before its 24 hours are up.
create or replace function api.take_down_banner()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_n int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.member_in_group(v_me, 'banner_poster'), 'BANNER_NOT_ALLOWED');
  update public.portal_banners set taken_down_at = now(), taken_down_by = v_me
   where taken_down_at is null and ends_at > now();
  get diagnostics v_n = row_count;
  perform app.require(v_n > 0, 'BANNER_NOT_FOUND');
  perform app.audit('banner', 'banner.taken_down', null, null, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function api.post_banner(text), api.take_down_banner() from public, anon;
grant execute on function api.post_banner(text), api.take_down_banner() to authenticated;
