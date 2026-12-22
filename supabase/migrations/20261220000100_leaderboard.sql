-- =============================================================================
-- Recognition and leaderboard (owner: 7 Dec 2026, confirmed 22 Dec 2026).
-- Verified hours only (approved or adjusted entries), one board per calendar month (IST),
-- organisation-wide or per department. Top 10 are shown; everyone else sees only their own rank.
-- Members are on it by default and can opt out. Spec: docs/LEADERBOARD.md.
-- =============================================================================

create table public.leaderboard_optouts (
  member_id    text primary key references public.members (member_id) on delete cascade,
  opted_out_at timestamptz not null default now()
);
alter table public.leaderboard_optouts enable row level security;
revoke all on public.leaderboard_optouts from anon, authenticated;

create or replace function api.set_leaderboard_optout(p_out boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  if coalesce(p_out, false) then
    insert into public.leaderboard_optouts (member_id) values (v_me) on conflict (member_id) do nothing;
  else
    delete from public.leaderboard_optouts where member_id = v_me;
  end if;
  return jsonb_build_object('ok', true, 'optedOut', coalesce(p_out, false));
end $$;

create or replace function api.leaderboard(p_month date default null, p_department text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := app.require_member();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_from date; v_to date; v_board jsonb; v_mine jsonb; v_count int; v_my_hours numeric;
begin
  v_from := date_trunc('month', coalesce(p_month, v_today))::date;
  perform app.require(v_from <= v_today and v_from >= (date_trunc('month', v_today) - interval '12 months')::date, 'MONTH_INVALID');
  v_to := (v_from + interval '1 month')::date;

  with hours as (
    select e.member_id, sum(e.approved_hours) as h
      from public.volunteering_entries e
     where e.status in ('approved', 'adjusted') and e.activity_date >= v_from and e.activity_date < v_to
       and (p_department is null or e.department_id = p_department)
     group by e.member_id
    having sum(e.approved_hours) > 0
  ), ranked as (
    select m.member_id, m.display_name, h.h, rank() over (order by h.h desc) as place
      from hours h
      join public.members m on m.member_id = h.member_id and m.status = 'active'
     where not exists (select 1 from public.leaderboard_optouts o where o.member_id = h.member_id)
       and not exists (select 1 from public.volunteering_enrolments v
                        where v.member_id = h.member_id and v.programme_status = 'removed')
  )
  select coalesce(jsonb_agg(jsonb_build_object('rank', r.place, 'memberId', r.member_id, 'name', r.display_name,
                                               'hours', r.h, 'me', r.member_id = v_me)
                            order by r.place, r.display_name) filter (where r.place <= 10), '[]'),
         count(*),
         (jsonb_agg(jsonb_build_object('rank', r.place, 'hours', r.h)) filter (where r.member_id = v_me)) -> 0
    into v_board, v_count, v_mine
    from ranked r;

  select coalesce(sum(e.approved_hours), 0) into v_my_hours from public.volunteering_entries e
   where e.member_id = v_me and e.status in ('approved', 'adjusted') and e.activity_date >= v_from and e.activity_date < v_to
     and (p_department is null or e.department_id = p_department);

  return jsonb_build_object(
    'month', v_from, 'department', p_department, 'top', v_board, 'people', v_count,
    'mine', v_mine, 'myHours', v_my_hours,
    'optedOut', exists (select 1 from public.leaderboard_optouts o where o.member_id = v_me),
    -- Milestones: verified hours ever (including approved past-hours credit) and drives attended.
    'totalHours', (select coalesce(sum(e.approved_hours), 0) from public.volunteering_entries e
                    where e.member_id = v_me and e.status in ('approved', 'adjusted'))
                + coalesce((select c.credited_hours_on_approval from public.volunteering_legacy_claims c
                             where c.member_id = v_me and c.status = 'approved'), 0),
    'drives', (select count(*) from public.drive_attendance a where a.member_id = v_me and a.outcome = 'counted'));
end $$;

revoke all on function api.set_leaderboard_optout(boolean), api.leaderboard(date, text) from public, anon;
grant execute on function api.set_leaderboard_optout(boolean), api.leaderboard(date, text) to authenticated;
