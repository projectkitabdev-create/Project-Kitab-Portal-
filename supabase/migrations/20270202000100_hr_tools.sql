-- =============================================================================
-- HR tools (owner, 31 Dec 2026). Spec: docs/departments/human-resources.md, "HR tools".
--  1. Quick check: five questions after the induction. It never blocks an induction. The person's
--     HR (the same people as the onboarding_runs policy) see whether it was passed, not the answers.
--  2. Team pulse: three questions, open for 7 days when HR starts one. Answers are added straight
--     into group totals. No row ever says who answered what; only that a person has answered.
--     Results open when the pulse closes, and only for groups of 5 or more.
-- The certificate and letter maker needs nothing here: it reads what HR can already read.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Quick check
-- -----------------------------------------------------------------------------
create table public.quick_check_questions (
  position int primary key check (position between 1 and 20),
  question text not null,
  options  text[] not null check (cardinality(options) between 2 and 5),
  answer   int not null,
  why      text not null,
  constraint quick_check_answer_exists check (answer between 1 and cardinality(options))
);
alter table public.quick_check_questions enable row level security;
revoke all on public.quick_check_questions from anon, authenticated;

create table public.quick_check_results (
  member_id text primary key references public.members(member_id),
  tries     int not null default 1 check (tries > 0),
  passed_at timestamptz,
  last_at   timestamptz not null default now()
);
alter table public.quick_check_results enable row level security;
revoke all on public.quick_check_results from anon, authenticated;
grant select on public.quick_check_results to authenticated;
create policy self_or_hr on public.quick_check_results for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.onboarding.read') or app.department_hr_covers(member_id));

insert into public.quick_check_questions (position, question, options, answer, why) values
  (1, 'You took a lovely photo of a child reading at a drive. Where may you post it?',
      array['On my own Instagram, if the child’s face looks happy', 'Nowhere personal. Photos stay in the shared folder', 'In my status, if I remove it after a day'], 2,
      'Never post children or beneficiaries on personal social media. Photos stay in the NGO’s shared folder.'),
  (2, 'You said you would come to a drive tomorrow, but now you cannot. What do you do?',
      array['Press “Can’t come” on the drive as early as I can', 'Nothing. They will notice', 'Tell a friend who is going'], 1,
      'Pressing “Can’t come” early lets the POC fill your place. If you say nothing, you are recorded as a no-show.'),
  (3, 'How soon should you log volunteering that did not come from a drive?',
      array['Any time in the year', 'Within 48 hours of finishing', 'Only when I want a certificate'], 2,
      'Log within 48 hours. Entries more than 7 days late can earn at most 80% of the credit.'),
  (4, 'Something at a drive made you worried about how someone behaved. How can you tell HR in confidence?',
      array['Write it in the group chat', 'Wait to see if it happens again', 'File it under Complaints'], 3,
      'Only HR reads a complaint. If it is about someone in HR, the Executive Council handles it instead. The person named is never told.'),
  (5, 'You will be late to a drive. What keeps it counted?',
      array['Pressing “Running late” before 15 minutes have passed', 'Staying longer at the end', 'Explaining it the next day'], 1,
      'Arriving more than 15 minutes late, without pressing “Running late” before then, means the drive does not count for you.');

create or replace function api.quick_check()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  return jsonb_build_object(
    'passedAt', (select passed_at from public.quick_check_results where member_id = v_me),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('position', q.position, 'question', q.question, 'options', to_jsonb(q.options)) order by q.position), '[]'::jsonb)
                    from public.quick_check_questions q));
end $$;

-- p_answers: the option chosen for each question, in order, counted from 1.
create or replace function api.answer_quick_check(p_answers int[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_total int; v_right int; v_results jsonb; v_passed timestamptz;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select count(*) into v_total from public.quick_check_questions;
  perform app.require(coalesce(cardinality(p_answers) = v_total and array_position(p_answers, null) is null, false), 'QUICK_CHECK_INCOMPLETE');
  select count(*) filter (where q.answer = p_answers[q.n]),
         jsonb_agg(jsonb_build_object('position', q.position, 'right', q.answer = p_answers[q.n], 'why', q.why) order by q.n)
    into v_right, v_results
    from (select *, row_number() over (order by position)::int as n from public.quick_check_questions) q;
  insert into public.quick_check_results as r (member_id, passed_at) values (v_me, case when v_right = v_total then now() end)
  on conflict (member_id) do update set tries = r.tries + 1, last_at = now(), passed_at = coalesce(r.passed_at, excluded.passed_at)
  returning passed_at into v_passed;
  return jsonb_build_object('ok', true, 'right', v_right, 'total', v_total, 'passedAt', v_passed, 'results', v_results);
end $$;

-- -----------------------------------------------------------------------------
-- 2. Team pulse
-- -----------------------------------------------------------------------------
-- An Inbox notice may lead to the pulse page: the list from 20270125000100 with 'pulse' added.
alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('volunteers', 'home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages', 'press', 'kpis', 'meetings', 'fundraising', 'handbook', 'blog', 'pulse'));

create table public.pulse_rounds (
  round_id  text primary key default app.new_id('PLS-', 10),
  opened_at timestamptz not null default now(),
  closes_at timestamptz not null default now() + interval '7 days',
  opened_by_member_id text references public.members(member_id)
);
-- Only that someone has answered, so nobody answers twice. No time is kept.
create table public.pulse_answered (
  round_id  text not null references public.pulse_rounds(round_id),
  member_id text not null references public.members(member_id),
  primary key (round_id, member_id)
);
-- Group totals. An answer adds to these; it is never stored on its own.
create table public.pulse_totals (
  round_id      text not null references public.pulse_rounds(round_id),
  department_id text not null default '',
  answers       int not null default 0,
  enjoy_sum     int not null default 0,
  load_sum      int not null default 0,
  support_sum   int not null default 0,
  primary key (round_id, department_id)
);
alter table public.pulse_rounds enable row level security;
alter table public.pulse_answered enable row level security;
alter table public.pulse_totals enable row level security;
revoke all on public.pulse_rounds, public.pulse_answered, public.pulse_totals from anon, authenticated;

-- Organisation-wide HR, the Council and the Managing Trustee: the people who already read every member record.
create or replace function app.can_read_pulse()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_capability('hr.members.read') or app.has_capability('admin.members.read')
$$;

create or replace function api.pulse()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_open public.pulse_rounds; v_reader boolean := app.can_read_pulse(); v_last timestamptz; v_rounds jsonb;
begin
  select * into v_open from public.pulse_rounds where closes_at > now() order by opened_at desc limit 1;
  select max(opened_at) into v_last from public.pulse_rounds;
  if v_reader then
    with closed as (select * from public.pulse_rounds where closes_at <= now() order by opened_at desc limit 12),
    -- The groups too small to show, together. If they come to 1 to 4 answers, the overall figure is held
    -- back as well: taking the shown groups away from it would reveal them.
    summed as (
      select c.round_id, c.opened_at, c.closes_at, coalesce(sum(t.answers), 0)::int as n,
             coalesce(sum(t.answers) filter (where t.answers < 5), 0)::int as small,
             sum(t.enjoy_sum) as e, sum(t.load_sum) as l, sum(t.support_sum) as s
        from closed c left join public.pulse_totals t on t.round_id = c.round_id group by 1, 2, 3)
    select jsonb_agg(jsonb_build_object('roundId', x.round_id, 'openedAt', x.opened_at, 'closedAt', x.closes_at, 'answers', x.n,
             'overall', case when x.n >= 5 and (x.small = 0 or x.small >= 5) then jsonb_build_object(
               'enjoy', round(x.e::numeric / x.n, 1), 'load', round(x.l::numeric / x.n, 1), 'support', round(x.s::numeric / x.n, 1)) end,
             'departments', (select coalesce(jsonb_agg(jsonb_build_object('departmentId', nullif(t.department_id, ''), 'answers', t.answers,
                 'enjoy', round(t.enjoy_sum::numeric / t.answers, 1), 'load', round(t.load_sum::numeric / t.answers, 1),
                 'support', round(t.support_sum::numeric / t.answers, 1)) order by t.department_id), '[]'::jsonb)
               from public.pulse_totals t where t.round_id = x.round_id and t.answers >= 5)) order by x.opened_at desc)
      into v_rounds from summed x;
  end if;
  return jsonb_build_object(
    'open', case when v_open.round_id is not null then jsonb_build_object('roundId', v_open.round_id, 'closesAt', v_open.closes_at,
              'answered', exists (select 1 from public.pulse_answered a where a.round_id = v_open.round_id and a.member_id = v_me)) end,
    'canRead', v_reader, 'canStart', app.has_capability('hr.members.manage'),
    'nextFrom', v_last + interval '28 days', 'rounds', coalesce(v_rounds, '[]'::jsonb));
end $$;

create or replace function api.start_pulse()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_id text; v_closes timestamptz;
begin
  perform app.require(app.has_capability('hr.members.manage'), 'PULSE_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform pg_advisory_xact_lock(hashtext('pulse_rounds'));   -- two people pressing at once start one pulse
  perform app.require(not exists (select 1 from public.pulse_rounds where opened_at > now() - interval '28 days'), 'PULSE_TOO_SOON');
  insert into public.pulse_rounds (opened_by_member_id) values (v_me) returning round_id, closes_at into v_id, v_closes;
  perform app.notify(m.member_id, 'hr', 'hr.pulse_opened', 'Team pulse: three quick questions',
                     'How is Project Kitab going for you? It takes under a minute. HR sees group averages only, never your answers.', 'pulse', v_id)
     from public.members m where m.status = 'active';
  perform app.audit('hr', 'hr.pulse_started', null, v_id, null, null);
  return jsonb_build_object('ok', true, 'roundId', v_id, 'closesAt', v_closes);
end $$;

-- Each answer is 1 to 5. Not audited on purpose: the audit log would record who answered when.
create or replace function api.answer_pulse(p_round_id text, p_enjoy int, p_load int, p_support int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_dept text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(coalesce(p_enjoy between 1 and 5 and p_load between 1 and 5 and p_support between 1 and 5, false), 'PULSE_INCOMPLETE');
  perform app.require(exists (select 1 from public.pulse_rounds where round_id = p_round_id and closes_at > now()), 'PULSE_CLOSED');
  insert into public.pulse_answered (round_id, member_id) values (p_round_id, v_me) on conflict do nothing;
  perform app.require(found, 'PULSE_ALREADY_ANSWERED');
  select coalesce(primary_department_id, '') into v_dept from public.members where member_id = v_me;
  insert into public.pulse_totals as t (round_id, department_id, answers, enjoy_sum, load_sum, support_sum)
  values (p_round_id, v_dept, 1, p_enjoy, p_load, p_support)
  on conflict (round_id, department_id) do update set answers = t.answers + 1, enjoy_sum = t.enjoy_sum + excluded.enjoy_sum,
    load_sum = t.load_sum + excluded.load_sum, support_sum = t.support_sum + excluded.support_sum;
  return jsonb_build_object('ok', true);
end $$;

do $$
declare f text;
begin
  revoke all on function app.can_read_pulse() from public, anon, authenticated;
  foreach f in array array['api.quick_check()', 'api.answer_quick_check(int[])', 'api.pulse()', 'api.start_pulse()', 'api.answer_pulse(text, int, int, int)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
