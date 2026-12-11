-- =============================================================================
-- Migration 6700: Executive Council titles (owner, 11 Dec 2026).
-- A title, such as Chief Executive Officer, is a name only. It shows on the member's profile, the
-- Members list and the member card, and grants nothing: no capability, no role group, no RLS change.
-- Titles live in their own tables, apart from role_definitions and role_assignments, so no check
-- that reads roles or capabilities can ever see them.
-- Owner's decisions: any Executive Council member creates, assigns and removes titles directly (with a
-- reason, audited); only Executive Council members can hold a title; each title has one holder at a time.
-- Ending someone's Executive Council role, or their membership, ends their titles.
-- =============================================================================

create table public.council_titles (
  title_code           text primary key check (title_code ~ '^[a-z][a-z_]*$'),
  name                 text not null check (char_length(btrim(name)) between 2 and 60),
  description          text not null default '' check (char_length(description) <= 300),
  status               text not null default 'active' check (status in ('active', 'retired')),
  created_at           timestamptz not null default now(),
  created_by_member_id text references public.members(member_id),
  retired_at           timestamptz,
  retired_by_member_id text references public.members(member_id)
);
create unique index council_titles_name_unique on public.council_titles (lower(btrim(name)));

create table public.member_council_titles (
  assignment_id         bigint generated always as identity primary key,
  title_code            text not null references public.council_titles(title_code),
  member_id             text not null references public.members(member_id),
  assigned_at           timestamptz not null default now(),
  assigned_by_member_id text references public.members(member_id),
  reason                text not null,
  ended_at              timestamptz,
  ended_by_member_id    text references public.members(member_id),
  end_reason            text
);
-- One holder per title at a time.
create unique index member_council_titles_one_holder on public.member_council_titles (title_code) where ended_at is null;
create index member_council_titles_member on public.member_council_titles (member_id) where ended_at is null;

insert into public.council_titles (title_code, name, description) values
  ('chief_executive_officer', 'Chief Executive Officer', 'An Executive Council title. It is a name only and grants no powers.'),
  ('strategy_director', 'Strategy Director', 'An Executive Council title. It is a name only and grants no powers.'),
  ('general_secretary', 'General Secretary', 'An Executive Council title. It is a name only and grants no powers.')
on conflict (title_code) do nothing;

-- Reads: every active member may see titles and who holds them. No write policies: writes go through api.*.
alter table public.council_titles enable row level security;
alter table public.member_council_titles enable row level security;
create policy council_titles_read on public.council_titles for select to authenticated using (app.is_active_member());
create policy member_council_titles_read on public.member_council_titles for select to authenticated using (app.is_active_member());
revoke all on public.council_titles, public.member_council_titles from anon;
grant select on public.council_titles, public.member_council_titles to authenticated;

-- An active Executive Council member (the role, not Managing Trustees).
create or replace function app.is_council_title_holder_eligible(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra join public.members m on m.member_id = ra.member_id
                  where ra.member_id = p_member and ra.role_code = 'executive_council' and ra.revoked_at is null
                    and m.status = 'active')
$$;
revoke all on function app.is_council_title_holder_eligible(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Create a title.
create or replace function api.council_create_title(p_name text, p_description text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_name text; v_desc text; v_reason text; v_code text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_role('executive_council'), 'COUNCIL_TITLE_NOT_AUTHORISED');
  v_name := regexp_replace(app.clean_text(p_name, 2, 60, 'COUNCIL_TITLE_NAME_INVALID'), '\s+', ' ', 'g');
  v_desc := coalesce(btrim(p_description), '');
  perform app.require(char_length(v_desc) <= 300, 'COUNCIL_TITLE_DESCRIPTION_TOO_LONG');
  v_reason := app.clean_text(p_reason, 10, 1000, 'COUNCIL_TITLE_REASON_REQUIRED');
  v_code := btrim(regexp_replace(lower(v_name), '[^a-z]+', '_', 'g'), '_');
  perform app.require(v_code <> '', 'COUNCIL_TITLE_NAME_INVALID');
  perform app.require(not exists (select 1 from public.council_titles
                                   where title_code = v_code or lower(btrim(name)) = lower(v_name)), 'COUNCIL_TITLE_EXISTS');
  insert into public.council_titles (title_code, name, description, created_by_member_id)
  values (v_code, v_name, v_desc, v_actor);
  perform app.audit('executive_council', 'executive.title_created', null, v_code, null, v_reason,
                    jsonb_build_object('name', v_name));
  return jsonb_build_object('ok', true, 'titleCode', v_code);
end $$;

-- Retire a title that is no longer used. Its holder, if any, stops holding it.
create or replace function api.council_retire_title(p_title_code text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_reason text; v_title public.council_titles; v_holder text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_role('executive_council'), 'COUNCIL_TITLE_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'COUNCIL_TITLE_REASON_REQUIRED');
  select * into v_title from public.council_titles where title_code = p_title_code for update;
  perform app.require(found and v_title.status = 'active', 'COUNCIL_TITLE_NOT_FOUND');
  update public.member_council_titles set ended_at = now(), ended_by_member_id = v_actor, end_reason = v_reason
   where title_code = p_title_code and ended_at is null
  returning member_id into v_holder;
  update public.council_titles set status = 'retired', retired_at = now(), retired_by_member_id = v_actor
   where title_code = p_title_code;
  perform app.audit('executive_council', 'executive.title_retired', v_holder, p_title_code, null, v_reason,
                    jsonb_build_object('name', v_title.name));
  if v_holder is not null then
    perform app.notify(v_holder, 'executive', 'executive.title_changed', 'Your Council title ended',
                       'The Executive Council retired the title ' || v_title.name || '.', 'profile', v_holder, 'normal');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Give a title to an Executive Council member. The title's current holder, if any, stops holding it.
create or replace function api.council_assign_title(p_title_code text, p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_reason text; v_title public.council_titles; v_previous text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_role('executive_council'), 'COUNCIL_TITLE_NOT_AUTHORISED');
  perform app.require(p_member_id is distinct from v_actor, 'COUNCIL_TITLE_SELF_BLOCKED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'COUNCIL_TITLE_REASON_REQUIRED');
  select * into v_title from public.council_titles where title_code = p_title_code for update;
  perform app.require(found and v_title.status = 'active', 'COUNCIL_TITLE_NOT_FOUND');
  perform app.require(app.is_council_title_holder_eligible(p_member_id), 'COUNCIL_TITLE_HOLDER_NOT_COUNCIL');
  select member_id into v_previous from public.member_council_titles where title_code = p_title_code and ended_at is null;
  perform app.require(v_previous is distinct from p_member_id, 'COUNCIL_TITLE_UNCHANGED');

  update public.member_council_titles set ended_at = now(), ended_by_member_id = v_actor, end_reason = v_reason
   where title_code = p_title_code and ended_at is null;
  insert into public.member_council_titles (title_code, member_id, assigned_by_member_id, reason)
  values (p_title_code, p_member_id, v_actor, v_reason);

  perform app.audit('executive_council', 'executive.title_assigned', p_member_id, p_title_code, null, v_reason,
                    jsonb_build_object('name', v_title.name, 'previousHolder', v_previous));
  perform app.notify(p_member_id, 'executive', 'executive.title_changed', 'You have a Council title',
                     'The Executive Council named you ' || v_title.name || '. It is a title only and does not change what you can do.',
                     'profile', p_member_id, 'normal');
  if v_previous is not null then
    perform app.notify(v_previous, 'executive', 'executive.title_changed', 'Your Council title ended',
                       'The Executive Council gave the title ' || v_title.name || ' to another member.', 'profile', v_previous, 'normal');
  end if;
  return jsonb_build_object('ok', true, 'previousHolder', v_previous);
end $$;

-- Take a title away from its holder. The title stays and can be given again.
create or replace function api.council_remove_title(p_title_code text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_reason text; v_title public.council_titles; v_holder text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_role('executive_council'), 'COUNCIL_TITLE_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'COUNCIL_TITLE_REASON_REQUIRED');
  select * into v_title from public.council_titles where title_code = p_title_code;
  perform app.require(found, 'COUNCIL_TITLE_NOT_FOUND');
  update public.member_council_titles set ended_at = now(), ended_by_member_id = v_actor, end_reason = v_reason
   where title_code = p_title_code and ended_at is null
  returning member_id into v_holder;
  perform app.require(v_holder is not null, 'COUNCIL_TITLE_NOT_HELD');
  perform app.audit('executive_council', 'executive.title_removed', v_holder, p_title_code, null, v_reason,
                    jsonb_build_object('name', v_title.name));
  perform app.notify(v_holder, 'executive', 'executive.title_changed', 'Your Council title ended',
                     'The Executive Council ended your title ' || v_title.name || '.', 'profile', v_holder, 'normal');
  return jsonb_build_object('ok', true, 'memberId', v_holder);
end $$;

revoke all on function api.council_create_title(text, text, text) from public, anon;
revoke all on function api.council_retire_title(text, text) from public, anon;
revoke all on function api.council_assign_title(text, text, text) from public, anon;
revoke all on function api.council_remove_title(text, text) from public, anon;
grant execute on function api.council_create_title(text, text, text) to authenticated;
grant execute on function api.council_retire_title(text, text) to authenticated;
grant execute on function api.council_assign_title(text, text, text) to authenticated;
grant execute on function api.council_remove_title(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- A title follows the Executive Council role: when a member loses the role (and holds it no other
-- way), or stops being an active member, their titles end.
create or replace function app.end_titles_without_council()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_member text := case when tg_op = 'DELETE' then old.member_id else new.member_id end;
begin
  update public.member_council_titles t
     set ended_at = now(), ended_by_member_id = app.current_member_id(),
         end_reason = 'The holder is no longer an active Executive Council member.'
   where t.member_id = v_member and t.ended_at is null
     and not app.is_council_title_holder_eligible(v_member);
  return null;
end $$;
revoke all on function app.end_titles_without_council() from public, anon, authenticated;

create trigger role_assignments_end_council_titles
  after update of revoked_at or delete on public.role_assignments
  for each row execute function app.end_titles_without_council();
create trigger members_end_council_titles
  after update of status on public.members
  for each row when (new.status is distinct from 'active') execute function app.end_titles_without_council();
