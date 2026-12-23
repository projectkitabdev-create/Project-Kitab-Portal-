-- The Coming Soon page at volunteer.projectkitab.org (docs/VOLUNTEER-PORTAL.md).
-- Visitors who are not signed in must know whether to see it, so this one answer is public:
-- yes or no, nothing else. It is "no" once sign-up opens. It stays "no" if sign-up is later
-- switched off while there are volunteers, who still need the page they sign in on.
create or replace function api.volunteer_coming_soon()
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.volunteer_settings where signup_open)
     and not exists (select 1 from public.volunteers)
$$;
revoke all on function api.volunteer_coming_soon() from public;
grant execute on function api.volunteer_coming_soon() to anon, authenticated;
