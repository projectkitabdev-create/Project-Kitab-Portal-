-- =============================================================================
-- Kipo, step 1: approved answers, emergency contacts and questions sent to the team (owner approved
-- the plan on 24 Dec 2026). Spec: docs/KIPO-CHATBOT.md. There is no AI in this step.
--  - An approved volunteer's phone downloads the approved answers and searches them itself, so what
--    they ask never leaves the phone unless they tap "Send to the team".
--  - One person writes an answer and a different person approves it. A check on the table holds it.
--  - A sent question is cleaned of phone numbers and emails, carries no account, and goes after 30 days.
--  - Nobody reads these tables directly. Every read and write is one of the api.* functions below.
-- =============================================================================

create table public.kipo_entries (
  entry_id    text primary key default app.new_id('KIP-', 10),
  -- A draft that changes an approved answer. The approved one stays in use until the draft is approved.
  replaces_id text unique references public.kipo_entries(entry_id) on delete cascade,
  status      text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  question    text not null check (length(question) between 5 and 160),
  -- Other ways people ask it, one a line, in any language.
  also_asked  text not null default '' check (length(also_asked) <= 1500),
  answer      text not null check (length(answer) between 5 and 1200),
  answer_hi   text check (length(answer_hi) between 5 and 1600),
  source      text not null check (length(source) between 3 and 120),
  source_url  text check (source_url ~ '^https://' and length(source_url) <= 500),
  -- Offered as a ready question when the chat opens.
  starter     boolean not null default false,
  review_on   date not null,
  written_by_member_id  text references public.members(member_id),
  written_at  timestamptz not null default now(),
  approved_by_member_id text references public.members(member_id),
  approved_at timestamptz,
  helpful     int not null default 0,
  unhelpful   int not null default 0,
  constraint kipo_two_people check (status = 'draft' or (written_by_member_id is not null and approved_by_member_id is not null and written_by_member_id <> approved_by_member_id)),
  constraint kipo_only_drafts_replace check (replaces_id is null or status = 'draft')
);
comment on table public.kipo_entries is 'What Kipo may say. written_by is null only on the first drafts, taken from the Volunteer Guidelines: somebody has to check and save one before it can be approved.';

create table public.kipo_contacts (
  contact_id text primary key default app.new_id('KIC-', 10),
  -- Null: shown everywhere.
  city       text check (length(city) between 2 and 60),
  name       text not null check (length(name) between 2 and 80),
  detail     text not null default '' check (length(detail) <= 120),
  phone      text not null check (phone ~ '^\+?[0-9]{3,13}$'),
  is_backup  boolean not null default false,
  updated_by_member_id text references public.members(member_id),
  updated_at timestamptz not null default now()
);
insert into public.kipo_contacts (name, detail, phone) values
  ('Emergency services', 'Police, fire or ambulance, day or night', '112'),
  ('Childline', 'For a child in danger, day or night', '1098');

-- No account and no time of day, only the date, so a question cannot be matched to a person.
create table public.kipo_questions (
  question_id text primary key default app.new_id('KIQ-', 12),
  question    text not null check (length(question) between 5 and 400),
  asked_on    date not null default (now() at time zone 'Asia/Kolkata')::date
);

-- Stops overuse. Rows are deleted the next day.
create table public.kipo_daily_use (
  volunteer_id text not null references public.volunteers(volunteer_id) on delete cascade,
  used_on      date not null,
  sent         int not null default 0,
  votes        int not null default 0,
  primary key (volunteer_id, used_on)
);

alter table public.kipo_entries enable row level security;
alter table public.kipo_contacts enable row level security;
alter table public.kipo_questions enable row level security;
alter table public.kipo_daily_use enable row level security;
revoke all on public.kipo_entries, public.kipo_contacts, public.kipo_questions, public.kipo_daily_use from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The volunteer's side
-- ---------------------------------------------------------------------------
create or replace function app.require_approved_volunteer()
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id();
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  perform app.require((select status = 'approved' from public.volunteers where volunteer_id = v_id), 'VOLUNTEER_NOT_APPROVED');
  return v_id;
end $$;

-- Counts one use today and refuses past the limit. The upsert locks the row, so parallel calls add up.
create or replace function app.kipo_count(p_volunteer_id text, p_sent int, p_votes int)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare r public.kipo_daily_use;
begin
  insert into public.kipo_daily_use (volunteer_id, used_on, sent, votes) values (p_volunteer_id, (now() at time zone 'Asia/Kolkata')::date, p_sent, p_votes)
    on conflict (volunteer_id, used_on) do update set sent = public.kipo_daily_use.sent + excluded.sent, votes = public.kipo_daily_use.votes + excluded.votes
    returning * into r;
  perform app.require(r.sent <= 10 and r.votes <= 40, 'KIPO_DAILY_LIMIT');
end $$;

create or replace function app.kipo_clean(p text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''),
    '[^[:space:]@]+@[^[:space:]@]+', '[email removed]', 'g'),
    '[+]?[0-9०-९][0-9०-९[:space:]().-]{5,}[0-9०-९]', '[number removed]', 'g'), '[[:space:]]+', ' ', 'g'))
$$;

create or replace function api.kipo()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_id text := app.require_approved_volunteer(); v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  return jsonb_build_object(
    'entries', coalesce((select jsonb_agg(jsonb_build_object('id', entry_id, 'question', question, 'also', also_asked, 'answer', answer, 'answerHi', answer_hi,
                 'source', source, 'sourceUrl', source_url, 'starter', starter) order by starter desc, question)
        from public.kipo_entries where status = 'approved' and review_on + 30 >= v_today), '[]'::jsonb),
    'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'detail', c.detail, 'phone', c.phone, 'backup', c.is_backup, 'local', c.city is not null)
                 order by c.city is null, c.is_backup, c.name)
        from public.kipo_contacts c join public.volunteers v on v.volunteer_id = v_id
       where c.city is null or lower(btrim(c.city)) = lower(btrim(v.city))), '[]'::jsonb));
end $$;

create or replace function api.kipo_send_question(p_question text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.require_approved_volunteer(); v_text text := app.kipo_clean(left(p_question, 1000));
begin
  perform app.require(length(v_text) between 5 and 400, 'KIPO_QUESTION_REQUIRED');
  perform app.kipo_count(v_id, 1, 0);
  insert into public.kipo_questions (question) values (v_text);
  perform app.tell_volunteer_team('volunteers.kipo_question', 'A volunteer asked something Kipo can’t answer', 'Read new questions under Kipo on the Volunteers page.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.kipo_vote(p_entry_id text, p_helpful boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.require_approved_volunteer();
begin
  perform app.require(p_helpful is not null, 'KIPO_ENTRY_NOT_FOUND');
  perform app.kipo_count(v_id, 0, 1);
  update public.kipo_entries set helpful = helpful + p_helpful::int, unhelpful = unhelpful + (not p_helpful)::int where entry_id = p_entry_id and status = 'approved';
  perform app.require(found, 'KIPO_ENTRY_NOT_FOUND');
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- The team's side
-- ---------------------------------------------------------------------------
-- manage (HR and the heads of Volunteer Management) writes, approves and sets contacts. totals (the
-- heads of Programs and Education) may write drafts. read (Integrated Operations, Campaigns
-- leadership and the board) looks.
create or replace function api.kipo_desk()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_access text := app.volunteer_overview_access(); v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform app.require(v_access is not null, 'VOLUNTEERS_NOT_AUTHORISED');
  return jsonb_build_object('access', v_access,
    'entries', coalesce((select jsonb_agg(jsonb_build_object('id', e.entry_id, 'replacesId', e.replaces_id, 'status', e.status, 'question', e.question, 'also', e.also_asked,
                 'answer', e.answer, 'answerHi', e.answer_hi, 'source', e.source, 'sourceUrl', e.source_url, 'starter', e.starter, 'reviewOn', e.review_on,
                 'writtenBy', w.display_name, 'mine', e.written_by_member_id is not distinct from v_me, 'approvedBy', a.display_name, 'helpful', e.helpful, 'unhelpful', e.unhelpful,
                 'state', case when e.status <> 'approved' then null when e.review_on + 30 < v_today then 'stopped' when e.review_on < v_today then 'due' end) order by e.question, e.entry_id)
        from public.kipo_entries e left join public.members w on w.member_id = e.written_by_member_id left join public.members a on a.member_id = e.approved_by_member_id), '[]'::jsonb),
    'questions', case when v_access <> 'totals' then coalesce((select jsonb_agg(jsonb_build_object('id', question_id, 'question', question, 'askedOn', asked_on) order by asked_on desc, question_id) from public.kipo_questions), '[]'::jsonb) end,
    'contacts', case when v_access <> 'totals' then coalesce((select jsonb_agg(jsonb_build_object('id', contact_id, 'city', city, 'name', name, 'detail', detail, 'phone', phone, 'backup', is_backup) order by city nulls first, is_backup, name) from public.kipo_contacts), '[]'::jsonb) end);
end $$;

create or replace function api.kipo_save_entry(p_entry_id text, p_question text, p_also text, p_answer text, p_answer_hi text, p_source text, p_source_url text, p_starter boolean, p_review_on date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_access text := app.volunteer_overview_access(); v_old public.kipo_entries; v_id text; v_replaces text;
        v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform app.require(v_access in ('manage', 'totals'), 'VOLUNTEERS_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(length(btrim(p_question)) between 5 and 160 and length(btrim(p_answer)) between 5 and 1200 and length(btrim(p_source)) between 3 and 120, 'KIPO_ENTRY_INCOMPLETE');
  perform app.require(length(coalesce(p_also, '')) <= 1500 and length(coalesce(p_answer_hi, '')) <= 1600 and (nullif(btrim(p_answer_hi), '') is null or length(btrim(p_answer_hi)) >= 5), 'KIPO_ENTRY_INCOMPLETE');
  perform app.require(nullif(btrim(p_source_url), '') is null or (btrim(p_source_url) ~ '^https://' and length(btrim(p_source_url)) <= 500), 'KIPO_LINK_INVALID');
  perform app.require(p_review_on between v_today + 1 and v_today + 366, 'KIPO_REVIEW_DATE');
  if p_entry_id is not null then
    select * into v_old from public.kipo_entries where entry_id = p_entry_id for update;
    perform app.require(found and v_old.status <> 'retired', 'KIPO_ENTRY_NOT_FOUND');
    if v_old.status = 'approved' then
      v_replaces := v_old.entry_id;
      select entry_id into v_id from public.kipo_entries where replaces_id = v_replaces;
    else v_id := v_old.entry_id; end if;
  end if;
  if v_id is null then
    insert into public.kipo_entries (replaces_id, question, also_asked, answer, answer_hi, source, source_url, starter, review_on, written_by_member_id)
    values (v_replaces, btrim(p_question), btrim(coalesce(p_also, '')), btrim(p_answer), nullif(btrim(p_answer_hi), ''), btrim(p_source), nullif(btrim(p_source_url), ''), coalesce(p_starter, false), p_review_on, v_me)
    returning entry_id into v_id;
  else
    update public.kipo_entries set question = btrim(p_question), also_asked = btrim(coalesce(p_also, '')), answer = btrim(p_answer), answer_hi = nullif(btrim(p_answer_hi), ''),
           source = btrim(p_source), source_url = nullif(btrim(p_source_url), ''), starter = coalesce(p_starter, false), review_on = p_review_on, written_by_member_id = v_me, written_at = now()
     where entry_id = v_id;
  end if;
  perform app.audit('volunteers', 'kipo.answer_written', null, v_id, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- approve: a draft goes into use. retire: an approved answer stops. discard: a draft is thrown away.
create or replace function api.kipo_decide_entry(p_entry_id text, p_decision text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.kipo_entries; v_id text;
begin
  perform app.require(app.volunteer_access() = 'manage', 'VOLUNTEERS_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.kipo_entries where entry_id = p_entry_id for update;
  perform app.require(found and p_decision in ('approve', 'retire', 'discard') and v.status = case when p_decision = 'retire' then 'approved' else 'draft' end, 'KIPO_ENTRY_NOT_FOUND');
  v_id := v.entry_id;
  if p_decision = 'approve' then
    perform app.require(v.written_by_member_id is not null, 'KIPO_NOT_CHECKED');
    perform app.require(v.written_by_member_id <> v_me, 'KIPO_OWN_ANSWER');
    perform app.require(v.review_on > (now() at time zone 'Asia/Kolkata')::date, 'KIPO_REVIEW_DATE');
    if v.replaces_id is null then
      update public.kipo_entries set status = 'approved', approved_by_member_id = v_me, approved_at = now() where entry_id = v.entry_id;
    else
      v_id := v.replaces_id;
      delete from public.kipo_entries where entry_id = v.entry_id;
      update public.kipo_entries set status = 'approved', question = v.question, also_asked = v.also_asked, answer = v.answer, answer_hi = v.answer_hi, source = v.source, source_url = v.source_url,
             starter = v.starter, review_on = v.review_on, written_by_member_id = v.written_by_member_id, written_at = v.written_at, approved_by_member_id = v_me, approved_at = now()
       where entry_id = v_id;
    end if;
  elsif p_decision = 'retire' then
    delete from public.kipo_entries where replaces_id = v.entry_id;
    update public.kipo_entries set status = 'retired' where entry_id = v.entry_id;
  else
    delete from public.kipo_entries where entry_id = v.entry_id;
  end if;
  perform app.audit('volunteers', 'kipo.answer_' || case p_decision when 'approve' then 'approved' when 'retire' then 'retired' else 'discarded' end, null, v_id, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function api.kipo_close_question(p_question_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.volunteer_access() = 'manage', 'VOLUNTEERS_NOT_AUTHORISED');
  delete from public.kipo_questions where question_id = p_question_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.kipo_save_contact(p_contact_id text, p_city text, p_name text, p_detail text, p_phone text, p_backup boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_phone text := regexp_replace(coalesce(p_phone, ''), '[[:space:]().-]', '', 'g'); v_city text := nullif(btrim(p_city), ''); v_id text;
begin
  perform app.require(app.volunteer_access() = 'manage', 'VOLUNTEERS_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(length(btrim(p_name)) between 2 and 80 and length(coalesce(p_detail, '')) <= 120 and (v_city is null or length(v_city) between 2 and 60), 'KIPO_CONTACT_INCOMPLETE');
  perform app.require(v_phone ~ '^\+?[0-9]{3,13}$', 'KIPO_PHONE_INVALID');
  if p_contact_id is null then
    insert into public.kipo_contacts (city, name, detail, phone, is_backup, updated_by_member_id) values (v_city, btrim(p_name), btrim(coalesce(p_detail, '')), v_phone, coalesce(p_backup, false), v_me) returning contact_id into v_id;
  else
    update public.kipo_contacts set city = v_city, name = btrim(p_name), detail = btrim(coalesce(p_detail, '')), phone = v_phone, is_backup = coalesce(p_backup, false), updated_by_member_id = v_me, updated_at = now()
     where contact_id = p_contact_id returning contact_id into v_id;
    perform app.require(v_id is not null, 'KIPO_ENTRY_NOT_FOUND');
  end if;
  perform app.audit('volunteers', 'kipo.contact_saved', null, v_id, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function api.kipo_remove_contact(p_contact_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.volunteer_access() = 'manage', 'VOLUNTEERS_NOT_AUTHORISED');
  -- Somebody hurt on a drive must always find a number.
  perform app.require(exists (select 1 from public.kipo_contacts where city is null and contact_id <> p_contact_id), 'KIPO_LAST_CONTACT');
  delete from public.kipo_contacts where contact_id = p_contact_id;
  perform app.require(found, 'KIPO_ENTRY_NOT_FOUND');
  perform app.audit('volunteers', 'kipo.contact_removed', null, p_contact_id, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Once a day
-- ---------------------------------------------------------------------------
create or replace function app.kipo_tick()
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  delete from public.kipo_questions where asked_on < v_today - 30;
  delete from public.kipo_daily_use where used_on < v_today;
  if exists (select 1 from public.kipo_entries where status = 'approved' and review_on = v_today - 1) then
    perform app.tell_volunteer_team('volunteers.kipo_review', 'Kipo’s answers need a check', 'Some are past their review date. Kipo stops using them 30 days after it.');
  end if;
end $$;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('kitab-kipo-tick', '40 20 * * *', 'select app.kipo_tick()');   -- 2:10 am in India
  end if;
end $do$;

revoke all on function app.require_approved_volunteer(), app.kipo_count(text, int, int), app.kipo_clean(text), app.kipo_tick() from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['api.kipo()', 'api.kipo_send_question(text)', 'api.kipo_vote(text, boolean)', 'api.kipo_desk()',
    'api.kipo_save_entry(text, text, text, text, text, text, text, boolean, date)', 'api.kipo_decide_entry(text, text)', 'api.kipo_close_question(text)',
    'api.kipo_save_contact(text, text, text, text, text, boolean)', 'api.kipo_remove_contact(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
