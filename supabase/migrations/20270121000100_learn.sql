-- =============================================================================
-- Learn: teaching modules and pre-drive instructions for volunteers (owner approved the plan on
-- 26 Dec 2026). Spec: docs/LEARN.md.
--  - Curriculum Development writes modules; its heads and the Programs and Education director approve.
--    Volunteer Management writes instructions; its heads and HR approve.
--  - The writer never approves their own version. A check on the table holds it.
--  - An approved version is never changed. A change is a new version, and the old one stays in use until
--    the new one is approved. A past drive keeps the version it was taught from.
--  - Steps are text, so a phone keeps them. The full version is a Google Drive link. No files here.
--  - Nobody reads these tables directly. Every read and write is one of the api.* functions below.
-- =============================================================================

create table public.learn_items (
  item_id    text primary key default app.new_id('LRN-', 10),
  kind       text not null check (kind in ('module', 'instruction')),
  live_version_id text,
  retired_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.learn_versions (
  version_id text primary key default app.new_id('LRV-', 12),
  item_id    text not null references public.learn_items(item_id) on delete cascade,
  status     text not null default 'draft' check (status in ('draft', 'submitted', 'returned', 'approved')),
  title      text not null check (length(title) between 3 and 100),
  topic      text not null default '' check (length(topic) <= 40),
  -- Null: any age, and always for instructions.
  age_group  text check (age_group in ('5-7', '8-10', '11-14')),
  goal       text not null check (length(goal) between 5 and 400),
  bring      text not null default '' check (length(bring) <= 400),
  -- [{"name": "Show", "minutes": 5, "text": "…"}]
  steps      jsonb not null check (jsonb_typeof(steps) = 'array'),
  -- The same in Hindi: {"title", "goal", "bring", "steps": ["…"]}
  hindi      jsonb check (jsonb_typeof(hindi) = 'object'),
  drive_url  text check (drive_url ~ '^https://(drive|docs)\.google\.com/' and length(drive_url) <= 500),
  own_words  boolean not null default false,
  written_by_member_id text not null references public.members(member_id),
  -- Everyone who has written any of it. None of them may approve it.
  writers    text[] not null,
  written_at timestamptz not null default now(),
  decided_by_member_id text references public.members(member_id),
  decided_at timestamptz,
  note       text not null default '' check (length(note) <= 500),
  constraint learn_two_people check (status <> 'approved' or (decided_by_member_id is not null and decided_by_member_id <> written_by_member_id and not decided_by_member_id = any (writers))),
  constraint learn_own_words check (status in ('draft', 'returned') or own_words)
);
-- One change of an item at a time.
create unique index learn_one_open_version on public.learn_versions (item_id) where status <> 'approved';
create index learn_versions_by_item on public.learn_versions (item_id);
alter table public.learn_items add constraint learn_items_live foreign key (live_version_id) references public.learn_versions(version_id);

create table public.learn_reads (
  version_id   text not null references public.learn_versions(version_id) on delete cascade,
  volunteer_id text references public.volunteers(volunteer_id) on delete cascade,
  member_id    text references public.members(member_id) on delete cascade,
  read_at      timestamptz not null default now(),
  check (num_nonnulls(volunteer_id, member_id) = 1),
  unique (version_id, volunteer_id),
  unique (version_id, member_id)
);
create index learn_reads_by_volunteer on public.learn_reads (volunteer_id);
create index learn_reads_by_member on public.learn_reads (member_id);

alter table public.drives add column learn_version_id text references public.learn_versions(version_id);
create index drives_by_learn_version on public.drives (learn_version_id) where learn_version_id is not null;
alter table public.volunteer_feedback
  add column module_worked text check (module_worked in ('yes', 'partly', 'no')),
  add column module_hard   text not null default '' check (length(module_hard) <= 500);

alter table public.learn_items enable row level security;
alter table public.learn_versions enable row level security;
alter table public.learn_reads enable row level security;
revoke all on public.learn_items, public.learn_versions, public.learn_reads from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Who may do what
-- ---------------------------------------------------------------------------
-- approve: writes and decides. write: writes. see: looks, with use and feedback. Null: nothing.
create or replace function app.learn_is_director()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra join public.departments d on d.department_id = ra.department_id
                  where ra.member_id = app.current_member_id() and ra.revoked_at is null and ra.role_code = 'division_director' and d.division_id = 'programs_education')
$$;

create or replace function app.learn_access(p_kind text)
returns text language sql stable security definer set search_path = '' as $$
  with me as (select app.current_member_id() as id)
  select case
    when me.id is null or not app.is_active_member() then null
    when p_kind = 'module' and (app.has_role_group('department_head', 'curriculum_development') or app.learn_is_director()) then 'approve'
    when p_kind = 'instruction' and app.volunteer_access() = 'manage' then 'approve'
    when exists (select 1 from public.member_departments d where d.member_id = me.id
                  and d.department_id = case p_kind when 'module' then 'curriculum_development' else 'volunteer_management' end) then 'write'
    when app.volunteer_overview_access() is not null then 'see'
    when exists (select 1 from public.member_departments d where d.member_id = me.id and d.department_id in ('curriculum_development', 'volunteer_management')) then 'see'
  end from me
$$;

-- Who has read a module is for the lead of that drive and the heads of Volunteer Management.
create or replace function app.sees_drive_readers(p_drive_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_member() and (app.has_role_group('department_head', 'volunteer_management')
      or exists (select 1 from public.drives where drive_id = p_drive_id and poc_member_id = app.current_member_id()))
$$;

create or replace function app.tell_learn_approvers(p_kind text, p_but text[], p_title text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify(r.member_id, 'volunteers', 'learn.submitted', case p_kind when 'module' then 'A module is ready to check' else 'Volunteer instructions are ready to check' end,
                    '"' || left(p_title, 80) || '" is waiting for approval, under Learn on the Volunteers page.', 'volunteers', 'learn')
    from (select distinct ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
            left join public.departments d on d.department_id = ra.department_id
           where ra.revoked_at is null and not ra.member_id = any (p_but)
             and case p_kind
                   when 'module' then (ra.department_id = 'curriculum_development' and ra.role_code = any (app.role_group_roles('department_head')))
                                   or (ra.role_code = 'division_director' and d.division_id = 'programs_education')
                   else ra.role_code = 'hr_admin' or (ra.department_id = 'volunteer_management' and ra.role_code = any (app.role_group_roles('department_head'))) end) r
$$;

-- What a reader sees of one version.
create or replace function app.learn_view(v public.learn_versions, p_kind text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('versionId', v.version_id, 'itemId', v.item_id, 'kind', p_kind, 'title', v.title, 'topic', v.topic, 'ageGroup', v.age_group,
    'goal', v.goal, 'bring', v.bring, 'steps', v.steps, 'hindi', v.hindi, 'driveUrl', v.drive_url)
$$;

-- Checks the steps and keeps only what belongs in them.
create or replace function app.learn_steps(p_kind text, p_steps jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare s jsonb; v_out jsonb := '[]'::jsonb; v_n int := 0; v_names text[] := array['Show', 'Try', 'Apply', 'Share']; v_text text; v_minutes text;
begin
  if jsonb_typeof(p_steps) is distinct from 'array' or jsonb_array_length(p_steps) not between 1 and 8 or (p_kind = 'module' and jsonb_array_length(p_steps) <> 4) then
    raise exception using errcode = 'P0001', message = 'LEARN_STEPS_INCOMPLETE';
  end if;
  for s in select e from jsonb_array_elements(p_steps) with ordinality x(e, i) order by i loop
    v_n := v_n + 1;
    v_text := btrim(coalesce(s ->> 'text', '')); v_minutes := nullif(s ->> 'minutes', '');
    if length(v_text) not between 3 and 800 or (p_kind = 'module' and v_minutes is null) or (v_minutes is not null and v_minutes !~ '^[1-9][0-9]?$') then
      raise exception using errcode = 'P0001', message = 'LEARN_STEPS_INCOMPLETE';
    end if;
    v_out := v_out || jsonb_build_object('name', case when p_kind = 'module' then v_names[v_n] else left(btrim(coalesce(s ->> 'name', '')), 60) end, 'minutes', v_minutes::int, 'text', v_text);
  end loop;
  return v_out;
end $$;

create or replace function app.learn_hindi(p_hindi jsonb, p_steps int)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare v_steps jsonb;
begin
  if p_hindi is null or jsonb_typeof(p_hindi) = 'null' then return null; end if;
  if jsonb_typeof(p_hindi) = 'object' and jsonb_typeof(p_hindi -> 'steps') = 'array' then
    select jsonb_agg(btrim(e) order by i) into v_steps from jsonb_array_elements_text(p_hindi -> 'steps') with ordinality x(e, i) where length(btrim(e)) between 3 and 1000;
  end if;
  -- All of it or none: half a module in Hindi would leave out a step.
  if coalesce(jsonb_array_length(v_steps), 0) <> p_steps or jsonb_array_length(p_hindi -> 'steps') <> p_steps
     or length(btrim(coalesce(p_hindi ->> 'title', ''))) not between 3 and 140
     or length(btrim(coalesce(p_hindi ->> 'goal', ''))) not between 5 and 500 or length(coalesce(p_hindi ->> 'bring', '')) > 500 then
    raise exception using errcode = 'P0001', message = 'LEARN_HINDI_INCOMPLETE';
  end if;
  return jsonb_build_object('title', btrim(p_hindi ->> 'title'), 'goal', btrim(p_hindi ->> 'goal'), 'bring', btrim(coalesce(p_hindi ->> 'bring', '')), 'steps', v_steps);
end $$;

-- ---------------------------------------------------------------------------
-- Reading: volunteers, and members who go on drives
-- ---------------------------------------------------------------------------
-- Approved volunteers and members: everything in use, and the version their own drive is taught from
-- even when it has since been replaced. Waiting volunteers: instructions only.
create or replace function api.learn()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_vol text := app.current_volunteer_id(); v_me text; v_status text;
begin
  if v_vol is null then v_me := app.require_member();
  else
    select status into v_status from public.volunteers where volunteer_id = v_vol;
    perform app.require(v_status in ('approved', 'waiting'), 'VOLUNTEER_NOT_APPROVED');
  end if;
  return jsonb_build_object('items', coalesce((
    select jsonb_agg(app.learn_view(v, i.kind) || jsonb_build_object('live', i.live_version_id = v.version_id and i.retired_at is null,
             'read', exists (select 1 from public.learn_reads r where r.version_id = v.version_id and (r.volunteer_id = v_vol or r.member_id = v_me)))
             order by i.kind, v.title, v.version_id)
      from public.learn_versions v join public.learn_items i using (item_id)
     where v.status = 'approved'
       and (v_me is not null or v_status = 'approved' or i.kind = 'instruction')
       and ((i.live_version_id = v.version_id and i.retired_at is null)
            or exists (select 1 from public.drives d where d.learn_version_id = v.version_id
                        and (exists (select 1 from public.volunteer_signups s where s.drive_id = d.drive_id and s.volunteer_id = v_vol and s.status = 'going' and not s.standby)
                             or exists (select 1 from public.drive_rsvps s where s.drive_id = d.drive_id and s.member_id = v_me and s.status = 'going' and not s.standby))))), '[]'::jsonb));
end $$;

create or replace function api.learn_read(p_version_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_vol text := app.current_volunteer_id(); v_me text;
begin
  if v_vol is null then v_me := app.require_member(); end if;
  perform app.require(exists (select 1 from jsonb_array_elements(api.learn() -> 'items') e where e ->> 'versionId' = p_version_id), 'LEARN_NOT_FOUND');
  insert into public.learn_reads (version_id, volunteer_id, member_id) values (p_version_id, v_vol, v_me) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Writing and approving
-- ---------------------------------------------------------------------------
create or replace function api.learn_desk()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_mod text := app.learn_access('module'); v_ins text := app.learn_access('instruction');
begin
  perform app.require(coalesce(v_mod, v_ins) is not null, 'LEARN_NOT_AUTHORISED');
  return jsonb_build_object('modules', v_mod, 'instructions', v_ins, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('itemId', i.item_id, 'kind', i.kind, 'retired', i.retired_at is not null,
             'live', case when l.version_id is not null then app.learn_view(l, i.kind) || jsonb_build_object('writtenBy', lw.display_name, 'approvedBy', la.display_name, 'approvedAt', l.decided_at) end,
             'open', case when o.version_id is not null and x.access in ('approve', 'write') then app.learn_view(o, i.kind) || jsonb_build_object('status', o.status, 'writtenAt', o.written_at,
                       'writtenBy', ow.display_name, 'mine', v_me = any (o.writers), 'note', o.note, 'ownWords', o.own_words) end,
             'drives', (select count(*) from public.drives d join public.learn_versions v on v.version_id = d.learn_version_id where v.item_id = i.item_id and d.status <> 'cancelled'),
             'readers', (select count(distinct coalesce(r.volunteer_id, r.member_id)) from public.learn_reads r join public.learn_versions v using (version_id) where v.item_id = i.item_id),
             -- What volunteers said, without a name, a drive or a day.
             'worked', case when i.kind = 'module' then (select jsonb_build_object('yes', count(*) filter (where f.module_worked = 'yes'), 'partly', count(*) filter (where f.module_worked = 'partly'), 'no', count(*) filter (where f.module_worked = 'no'))
                         from public.volunteer_feedback f join public.drives d using (drive_id) join public.learn_versions v on v.version_id = d.learn_version_id where v.item_id = i.item_id) end,
             'hard', case when i.kind = 'module' then coalesce((select jsonb_agg(q.module_hard order by q.submitted_at desc) from (
                         select f.module_hard, f.submitted_at from public.volunteer_feedback f join public.drives d using (drive_id) join public.learn_versions v on v.version_id = d.learn_version_id
                          where v.item_id = i.item_id and f.module_hard <> '' order by f.submitted_at desc limit 20) q), '[]'::jsonb) end)
             order by coalesce(o.title, l.title), i.item_id)
      from public.learn_items i
      cross join lateral (select case i.kind when 'module' then v_mod else v_ins end as access) x
      left join public.learn_versions l on l.version_id = i.live_version_id
      left join public.members lw on lw.member_id = l.written_by_member_id left join public.members la on la.member_id = l.decided_by_member_id
      left join public.learn_versions o on o.item_id = i.item_id and o.status <> 'approved'
      left join public.members ow on ow.member_id = o.written_by_member_id
     where x.access in ('approve', 'write') or (x.access = 'see' and l.version_id is not null)), '[]'::jsonb));
end $$;

-- p_item_id null starts a new item. Saving a change to an approved one starts its next version.
create or replace function api.learn_save(p_item_id text, p_kind text, p_content jsonb, p_submit boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_item public.learn_items; v_open public.learn_versions; v_steps jsonb; v_hindi jsonb; v_id text; v_kind text := p_kind;
        v_title text := btrim(coalesce(p_content ->> 'title', '')); v_topic text := btrim(coalesce(p_content ->> 'topic', '')); v_goal text := btrim(coalesce(p_content ->> 'goal', ''));
        v_bring text := btrim(coalesce(p_content ->> 'bring', '')); v_url text := nullif(btrim(coalesce(p_content ->> 'driveUrl', '')), ''); v_age text := nullif(p_content ->> 'ageGroup', '');
        v_own boolean := coalesce((p_content ->> 'ownWords') = 'true', false); v_status text := case when p_submit then 'submitted' else 'draft' end;
begin
  if p_item_id is not null then
    select * into v_item from public.learn_items where item_id = p_item_id for update;
    perform app.require(found, 'LEARN_NOT_FOUND');
    v_kind := v_item.kind;
  end if;
  perform app.require(v_kind in ('module', 'instruction'), 'LEARN_NOT_FOUND');
  perform app.require(app.learn_access(v_kind) in ('approve', 'write'), 'LEARN_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(length(v_title) between 3 and 100 and length(v_goal) between 5 and 400 and length(v_bring) <= 400 and length(v_topic) <= 40, 'LEARN_INCOMPLETE');
  perform app.require(v_kind = 'instruction' or v_topic <> '', 'LEARN_INCOMPLETE');
  perform app.require(v_age is null or (v_kind = 'module' and v_age in ('5-7', '8-10', '11-14')), 'LEARN_INCOMPLETE');
  perform app.require(v_url is null or (v_url ~ '^https://(drive|docs)\.google\.com/' and length(v_url) <= 500), 'LEARN_LINK_INVALID');
  perform app.require(v_own or not p_submit, 'LEARN_OWN_WORDS');
  v_steps := app.learn_steps(v_kind, p_content -> 'steps');
  v_hindi := app.learn_hindi(p_content -> 'hindi', jsonb_array_length(v_steps));
  if p_item_id is null then
    insert into public.learn_items (kind) values (v_kind) returning * into v_item;
  else
    select * into v_open from public.learn_versions where item_id = v_item.item_id and status <> 'approved' for update;
  end if;
  if v_open.version_id is null then
    insert into public.learn_versions (item_id, status, title, topic, age_group, goal, bring, steps, hindi, drive_url, own_words, written_by_member_id, writers)
    values (v_item.item_id, v_status, v_title, v_topic, v_age, v_goal, v_bring, v_steps, v_hindi, v_url, v_own, v_me, array[v_me]) returning version_id into v_id;
  else
    v_id := v_open.version_id;
    update public.learn_versions set status = v_status, title = v_title, topic = v_topic, age_group = v_age, goal = v_goal, bring = v_bring, steps = v_steps, hindi = v_hindi, drive_url = v_url,
           own_words = v_own, written_by_member_id = v_me, written_at = now(), writers = case when v_me = any (writers) then writers else writers || v_me end
     where version_id = v_id;
  end if;
  if p_submit then perform app.tell_learn_approvers(v_kind, coalesce(v_open.writers, '{}') || v_me, v_title); end if;
  perform app.audit('volunteers', case when p_submit then 'learn.submitted' else 'learn.saved' end, null, v_id, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'itemId', v_item.item_id, 'versionId', v_id);
end $$;

-- approve, return (with a note) or discard. p_written_at is the text the person read: if somebody has
-- changed it since, they are asked to read it again.
create or replace function api.learn_decide(p_version_id text, p_decision text, p_written_at timestamptz, p_note text default '')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.learn_versions; v_i public.learn_items; v_note text := btrim(coalesce(p_note, '')); w text;
begin
  -- The item first, as api.learn_save does, so the two can never wait for each other.
  select i.* into v_i from public.learn_items i join public.learn_versions x using (item_id) where x.version_id = p_version_id for update of i;
  perform app.require(found, 'LEARN_NOT_FOUND');
  select * into v from public.learn_versions where version_id = p_version_id for update;
  perform app.require(found and v.status <> 'approved' and p_decision in ('approve', 'return', 'discard'), 'LEARN_NOT_FOUND');
  perform app.require(app.learn_access(v_i.kind) = 'approve' or (p_decision = 'discard' and app.learn_access(v_i.kind) = 'write' and v_me = any (v.writers)), 'LEARN_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(v.written_at = p_written_at, 'LEARN_CHANGED');
  if p_decision = 'discard' then
    delete from public.learn_versions where version_id = v.version_id;
    if v_i.live_version_id is null then delete from public.learn_items where item_id = v_i.item_id; end if;
  else
    perform app.require(v.status = 'submitted', 'LEARN_NOT_FOUND');
    perform app.require(not v_me = any (v.writers), 'LEARN_OWN_VERSION');
    perform app.require(length(v_note) <= 500 and (p_decision = 'approve' or length(v_note) >= 3), 'LEARN_NOTE_REQUIRED');
    update public.learn_versions set status = case p_decision when 'approve' then 'approved' else 'returned' end, decided_by_member_id = v_me, decided_at = now(), note = v_note where version_id = v.version_id;
    if p_decision = 'approve' then
      update public.learn_items set live_version_id = v.version_id, retired_at = null where item_id = v_i.item_id;
      -- A drive still to come is taught from the new version. A past one keeps its own.
      update public.drives d set learn_version_id = v.version_id
        from public.learn_versions o where o.version_id = d.learn_version_id and o.item_id = v_i.item_id and d.status = 'open' and d.starts_at > now();
    end if;
    foreach w in array v.writers loop
      perform app.notify(w, 'volunteers', 'learn.' || p_decision, case p_decision when 'approve' then 'Approved: ' else 'Sent back: ' end || left(v.title, 80),
        case p_decision when 'approve' then 'Volunteers can read it now.' else left(v_note, 300) end, 'volunteers', 'learn');
    end loop;
  end if;
  perform app.audit('volunteers', 'learn.' || case p_decision when 'approve' then 'approved' when 'return' then 'returned' else 'discarded' end, null, v.version_id, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.learn_retire(p_item_id text, p_retired boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_i public.learn_items;
begin
  select * into v_i from public.learn_items where item_id = p_item_id for update;
  perform app.require(found and v_i.live_version_id is not null and p_retired is not null, 'LEARN_NOT_FOUND');
  perform app.require(app.learn_access(v_i.kind) = 'approve', 'LEARN_NOT_AUTHORISED');
  update public.learn_items set retired_at = case when p_retired then coalesce(retired_at, now()) end where item_id = p_item_id;
  perform app.audit('volunteers', case when p_retired then 'learn.retired' else 'learn.back_in_use' end, null, p_item_id, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- A module on a drive
-- ---------------------------------------------------------------------------
create or replace function api.drive_learn(p_drive_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_d public.drives; v_item text;
begin
  perform app.require(app.can_manage_drive(p_drive_id) or app.sees_drive_readers(p_drive_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  select * into v_d from public.drives where drive_id = p_drive_id;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  select item_id into v_item from public.learn_versions where version_id = v_d.learn_version_id;
  return jsonb_build_object('canChoose', app.can_manage_drive(p_drive_id) and v_d.status = 'open' and v_d.ends_at > now(),
    'module', (select app.learn_view(v, 'module') from public.learn_versions v where v.version_id = v_d.learn_version_id),
    'choices', coalesce((select jsonb_agg(jsonb_build_object('itemId', i.item_id, 'title', v.title, 'topic', v.topic, 'ageGroup', v.age_group) order by v.topic, v.title)
        from public.learn_items i join public.learn_versions v on v.version_id = i.live_version_id where i.kind = 'module' and i.retired_at is null), '[]'::jsonb),
    -- Reading an earlier version of the same module counts.
    'readers', case when v_item is not null and app.sees_drive_readers(p_drive_id) then coalesce((select jsonb_agg(jsonb_build_object('name', q.name, 'read', q.read) order by q.read, q.name) from (
        select o.display_name as name, exists (select 1 from public.learn_reads r join public.learn_versions x using (version_id) where x.item_id = v_item and r.volunteer_id = s.volunteer_id) as read
          from public.volunteer_signups s join public.volunteers o using (volunteer_id) where s.drive_id = p_drive_id and s.status = 'going' and not s.standby
        union all
        select m.display_name, exists (select 1 from public.learn_reads r join public.learn_versions x using (version_id) where x.item_id = v_item and r.member_id = s.member_id)
          from public.drive_rsvps s join public.members m using (member_id) where s.drive_id = p_drive_id and s.status = 'going' and not s.standby) q), '[]'::jsonb) end);
end $$;

-- p_item_id null takes the module off the drive.
create or replace function api.set_drive_module(p_drive_id text, p_item_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_d public.drives; v public.learn_versions; v_body text; s record;
begin
  perform app.require(app.can_manage_drive(p_drive_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  if p_item_id is not null then
    select x.* into v from public.learn_items i join public.learn_versions x on x.version_id = i.live_version_id where i.item_id = p_item_id and i.kind = 'module' and i.retired_at is null for share of i;
    perform app.require(found, 'LEARN_NOT_FOUND');
  end if;
  select * into v_d from public.drives where drive_id = p_drive_id for update;
  perform app.require(v_d.status = 'open' and v_d.ends_at > now(), 'DRIVE_NOT_OPEN');
  if v_d.learn_version_id is distinct from v.version_id then
    update public.drives set learn_version_id = v.version_id where drive_id = p_drive_id;
    if v.version_id is not null and v_d.starts_at > now() then
      v_body := '"' || left(v.title, 80) || '" for "' || left(v_d.title, 80) || '". Read it before you go.';
      for s in select volunteer_id from public.volunteer_signups where drive_id = p_drive_id and status = 'going' and not standby loop
        perform app.volunteer_notify(s.volunteer_id, 'module', 'Your drive has a module', v_body, p_drive_id, 'set ' || p_drive_id || ' ' || v.version_id);
      end loop;
      for s in select member_id from public.drive_rsvps where drive_id = p_drive_id and status = 'going' and not standby and member_id <> v_me loop
        perform app.notify(s.member_id, 'drives', 'drive.module', 'Your drive has a module', v_body, 'drives', p_drive_id);
      end loop;
    end if;
    perform app.audit('drives', case when v.version_id is null then 'drives.module_removed' else 'drives.module_set' end, null, p_drive_id, v_d.department_id, null, '{}'::jsonb);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- The volunteer's own list gains the module of each drive they have, or had, a place on.
do $$
declare v_src text := replace(pg_get_functiondef('api.volunteer_drives()'::regprocedure), E'\r\n', E'\n'); v_old text := $a$'cancelReason', d.cancel_reason,$a$;
begin
  if position(v_old in v_src) = 0 then raise exception 'anchor not found in api.volunteer_drives'; end if;
  execute replace(v_src, v_old, $b$'cancelReason', d.cancel_reason,
               'module', case when s.status = 'going' and not s.standby then (
                 select jsonb_build_object('versionId', lv.version_id, 'title', lv.title, 'read', exists (
                          select 1 from public.learn_reads lr join public.learn_versions lx using (version_id) where lx.item_id = lv.item_id and lr.volunteer_id = v_id))
                   from public.learn_versions lv where lv.version_id = d.learn_version_id) end,$b$);
end $$;

-- "Drive reminders" off mutes these too.
do $$
declare v_src text := replace(pg_get_functiondef('app.push_on_volunteer_notice()'::regprocedure), E'\r\n', E'\n'); v_old text := $a$'briefing', 'hours')$a$;
begin
  if position(v_old in v_src) = 0 then raise exception 'anchor not found in app.push_on_volunteer_notice'; end if;
  execute replace(v_src, v_old, $b$'briefing', 'hours', 'module')$b$);
end $$;

-- The evening before, for those who have not read it.
create or replace function app.learn_tick(p_now timestamptz default now())
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_now timestamp := p_now at time zone 'Asia/Kolkata';
begin
  if extract(hour from v_now) not between 18 and 20 then return; end if;
  perform app.volunteer_notify(s.volunteer_id, 'module', 'Read your module tonight', '"' || left(v.title, 80) || '", for your drive tomorrow. It takes a few minutes.', d.drive_id, 'eve ' || d.drive_id)
    from public.volunteer_signups s join public.drives d using (drive_id) join public.learn_versions v on v.version_id = d.learn_version_id
   where s.status = 'going' and not s.standby and d.status = 'open' and (d.starts_at at time zone 'Asia/Kolkata')::date = v_now::date + 1
     and not exists (select 1 from public.learn_reads r join public.learn_versions x using (version_id) where x.item_id = v.item_id and r.volunteer_id = s.volunteer_id);
end $$;
do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('kitab-learn-tick', '35 * * * *', 'select app.learn_tick()');
  end if;
end $do$;

-- ---------------------------------------------------------------------------
-- Feedback: two more answers, both optional
-- ---------------------------------------------------------------------------
-- Replaced, not added to: two functions of this name would leave an app that sends four answers unsure which to call.
drop function api.volunteer_send_feedback(text, int, text, text);
create function api.volunteer_send_feedback(p_drive_id text, p_rating int, p_went_well text, p_improve text, p_module_worked text default null, p_module_hard text default '')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives := app.volunteer_on_drive(p_drive_id); v_id text := app.current_volunteer_id();
begin
  perform app.require(exists (select 1 from public.volunteer_attendance where drive_id = p_drive_id and volunteer_id = v_id), 'DRIVE_FEEDBACK_ATTENDEES_ONLY');
  perform app.require(now() >= v_d.ends_at or v_d.status = 'completed', 'DRIVE_NOT_FINISHED');
  perform app.require(p_rating between 1 and 5, 'DRIVE_FEEDBACK_RATING_INVALID');
  perform app.require(p_module_worked is null or p_module_worked in ('yes', 'partly', 'no'), 'DRIVE_FEEDBACK_RATING_INVALID');
  perform app.require(not exists (select 1 from public.volunteer_feedback where drive_id = p_drive_id and volunteer_id = v_id), 'DRIVE_FEEDBACK_ALREADY_SENT');
  insert into public.volunteer_feedback (drive_id, volunteer_id, rating, went_well, improve, module_worked, module_hard)
  values (p_drive_id, v_id, p_rating, app.clean_text(p_went_well, 0, 1000, 'DRIVE_FEEDBACK_TOO_LONG'), app.clean_text(p_improve, 0, 1000, 'DRIVE_FEEDBACK_TOO_LONG'),
          case when v_d.learn_version_id is not null then p_module_worked end,
          case when v_d.learn_version_id is not null then app.clean_text(p_module_hard, 0, 500, 'DRIVE_FEEDBACK_TOO_LONG') else '' end);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function app.learn_is_director(), app.learn_access(text), app.sees_drive_readers(text), app.tell_learn_approvers(text, text[], text), app.learn_view(public.learn_versions, text),
  app.learn_steps(text, jsonb), app.learn_hindi(jsonb, int), app.learn_tick(timestamptz) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['api.learn()', 'api.learn_read(text)', 'api.learn_desk()', 'api.learn_save(text, text, jsonb, boolean)', 'api.learn_decide(text, text, timestamptz, text)',
    'api.learn_retire(text, boolean)', 'api.drive_learn(text)', 'api.set_drive_module(text, text)', 'api.volunteer_send_feedback(text, int, text, text, text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
