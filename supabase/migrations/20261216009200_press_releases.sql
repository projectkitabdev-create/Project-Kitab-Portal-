-- =============================================================================
-- Migration 9200: press releases and the media coverage log.
--
-- The follow-up to the partner register (docs/departments/partner-register.md, decision 5, accepted
-- 8 Dec 2026) and the flow in docs/departments/pr-outreach.md:
--   PR drafts -> Content Writing edits and fact-checks -> the Executive Council approves
--   -> PR distributes -> coverage is logged (outlet, date, link, tone) and shared with Social Media.
--
-- Who does what:
--   * Writers: members of PR and Outreach, and the register's heads (app.partner_head). They draft,
--     send for editing, distribute what was approved, and withdraw.
--   * Editors: members of Content Writing. They pass a draft on to the Council or send it back.
--   * Approvers: the Executive Council and the Managing Trustee (app.is_resolution_voter). They
--     approve or send back.
--   * Coverage: writers log it; Social Media members read it (that is how it is shared with them).
--   * The board and HR (role group partner_reader) read everything.
-- A release cannot be distributed before it is approved (PR's KPI "100% of press items approved
-- before release"). The draft itself stays a link in the shared drive, as MoUs do.
-- =============================================================================

create or replace function app.press_departments(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'writer' then 'pr_outreach' when 'editor' then 'content_writing'
                     when 'social' then 'social_media_marketing' end
$$;

create or replace function app.press_in_department(p_member text, p_kind text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and exists (
    select 1 from public.member_departments md join public.members m on m.member_id = md.member_id and m.status = 'active'
     where md.member_id = p_member and md.department_id = app.press_departments(p_kind))
$$;

create or replace function app.press_writer(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.press_in_department(p_member, 'writer') or coalesce(app.partner_head(p_member), false)
$$;

create or replace function app.press_editor(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.press_in_department(p_member, 'editor')
$$;

create or replace function app.press_approver(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and app.is_resolution_voter(p_member)
$$;

create or replace function app.press_reader(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.press_writer(p_member) or app.press_editor(p_member) or app.press_approver(p_member)
      or app.member_in_group(p_member, 'partner_reader')
$$;

create or replace function app.coverage_reader(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.press_reader(p_member) or app.press_in_department(p_member, 'social')
$$;

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages', 'press'));

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.press_releases (
  release_id          text primary key default 'PRS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  title               text not null check (length(title) between 4 and 160),
  summary             text not null check (length(summary) between 10 and 600),
  draft_link          text not null check (draft_link ~* '^https://[^\s]+$'),
  partner_id          text references public.partners(partner_id),
  status              text not null default 'draft'
                        check (status in ('draft', 'editing', 'approval', 'approved', 'distributed', 'withdrawn')),
  author_member_id    text not null references public.members(member_id),
  editor_member_id    text references public.members(member_id),
  edited_at           timestamptz,
  approver_member_id  text references public.members(member_id),
  decided_at          timestamptz,
  -- The last note from whoever sent it back (or approved it); shown on the draft.
  last_note           text check (last_note is null or length(last_note) between 4 and 500),
  last_note_by        text references public.members(member_id),
  distributed_on      date,
  distributed_note    text check (distributed_note is null or length(distributed_note) between 4 and 500),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index press_releases_status_idx on public.press_releases (status, updated_at desc);

create table public.media_coverage (
  coverage_id         text primary key default 'COV-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  outlet              text not null check (length(outlet) between 2 and 120),
  published_on        date not null,
  link                text not null check (link ~* '^https://[^\s]+$'),
  tone                text not null check (tone in ('positive', 'neutral', 'negative')),
  release_id          text references public.press_releases(release_id),
  partner_id          text references public.partners(partner_id),
  note                text check (note is null or length(note) between 4 and 500),
  logged_by_member_id text not null references public.members(member_id),
  created_at          timestamptz not null default now()
);
create index media_coverage_published_idx on public.media_coverage (published_on desc);

alter table public.press_releases enable row level security;
alter table public.media_coverage enable row level security;
create policy press_releases_read on public.press_releases for select to authenticated
  using (app.press_reader(app.current_member_id()));
create policy media_coverage_read on public.media_coverage for select to authenticated
  using (app.coverage_reader(app.current_member_id()));
grant select on public.press_releases, public.media_coverage to authenticated;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function app.press_lock(p_release text)
returns public.press_releases language plpgsql volatile security definer set search_path = '' as $$
declare v public.press_releases;
begin
  select * into v from public.press_releases where release_id = p_release for update;
  perform app.require(found, 'PRESS_NOT_FOUND');
  return v;
end $$;

-- The author, or a head of the register, steers a release.
create or replace function app.press_can_steer(p_actor text, p public.press_releases)
returns boolean language sql stable security definer set search_path = '' as $$
  select (p.author_member_id = p_actor and app.press_writer(p_actor)) or coalesce(app.partner_head(p_actor), false)
$$;

create or replace function app.press_notify_many(p_members text[], p_event text, p_title text, p_body text, p_release text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify(m, 'press', p_event, p_title, p_body, 'press', p_release)
    from unnest(p_members) as m
   where m is distinct from app.current_member_id();
$$;

create or replace function app.press_members(p_kind text)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct m.member_id), '{}')
    from public.members m
   where m.status = 'active' and case p_kind
           when 'approver' then app.press_approver(m.member_id)
           when 'editor' then app.press_editor(m.member_id)
           when 'social' then app.press_in_department(m.member_id, 'social')
           else false end
$$;

-- -----------------------------------------------------------------------------
-- Writes
-- -----------------------------------------------------------------------------
-- Add a draft, or change one that is still a draft.
create or replace function api.save_press_release(p_release_id text, p_title text, p_summary text, p_draft_link text,
                                                  p_partner_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.press_releases; v_id text;
        v_title text; v_summary text; v_link text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.press_writer(v_actor), 'PRESS_NOT_AUTHORISED');
  v_title := app.clean_text(p_title, 4, 160, 'PRESS_TITLE_INVALID');
  v_summary := app.clean_text(p_summary, 10, 600, 'PRESS_SUMMARY_INVALID');
  v_link := app.https_url_or_null(p_draft_link, 'PRESS_LINK_INVALID');
  perform app.require(v_link is not null, 'PRESS_LINK_INVALID');
  perform app.require(p_partner_id is null or exists (select 1 from public.partners where partner_id = p_partner_id), 'PRESS_PARTNER_INVALID');
  if p_release_id is null then
    insert into public.press_releases (title, summary, draft_link, partner_id, author_member_id)
    values (v_title, v_summary, v_link, p_partner_id, v_actor) returning release_id into v_id;
    perform app.audit('press', 'press.added', null, v_id, null, v_title, '{}'::jsonb);
  else
    v := app.press_lock(p_release_id);
    perform app.require(app.press_can_steer(v_actor, v), 'PRESS_NOT_AUTHORISED');
    perform app.require(v.status = 'draft', 'PRESS_NOT_A_DRAFT');
    update public.press_releases set title = v_title, summary = v_summary, draft_link = v_link, partner_id = p_partner_id,
           updated_at = now() where release_id = v.release_id;
    v_id := v.release_id;
    perform app.audit('press', 'press.edited', null, v_id, null, v_title, '{}'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'releaseId', v_id);
end $$;

-- Draft -> with Content Writing.
create or replace function api.send_press_release_for_editing(p_release_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.press_releases;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.press_lock(p_release_id);
  perform app.require(app.press_can_steer(v_actor, v), 'PRESS_NOT_AUTHORISED');
  perform app.require(v.status = 'draft', 'PRESS_NOT_A_DRAFT');
  update public.press_releases set status = 'editing', updated_at = now() where release_id = v.release_id;
  perform app.audit('press', 'press.sent_for_editing', null, v.release_id, null, null, '{}'::jsonb);
  perform app.press_notify_many(app.press_members('editor'), 'press.editing', 'A press release to edit',
    'Edit and fact-check "' || left(v.title, 120) || '", then pass it to the Council or send it back.', v.release_id);
  return jsonb_build_object('ok', true);
end $$;

-- Content Writing: edited and fact-checked -> to the Council; or back to PR with a note.
create or replace function api.edit_press_release(p_release_id text, p_pass boolean, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.press_releases; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.press_editor(v_actor), 'PRESS_NOT_AUTHORISED');
  v := app.press_lock(p_release_id);
  perform app.require(v.status = 'editing', 'PRESS_NOT_WITH_EDITORS');
  v_note := app.partner_optional_text(p_note, 4, 500, 'PRESS_NOTE_INVALID');
  perform app.require(coalesce(p_pass, false) or v_note is not null, 'PRESS_NOTE_REQUIRED');
  update public.press_releases
     set status = case when p_pass then 'approval' else 'draft' end, editor_member_id = v_actor, edited_at = now(),
         last_note = coalesce(v_note, last_note), last_note_by = case when v_note is null then last_note_by else v_actor end,
         updated_at = now()
   where release_id = v.release_id;
  perform app.audit('press', case when p_pass then 'press.edited_ok' else 'press.sent_back' end, null, v.release_id, null, v_note, '{}'::jsonb);
  if p_pass then
    perform app.press_notify_many(app.press_members('approver'), 'press.approval', 'A press release to approve',
      '"' || left(v.title, 120) || '" is edited and fact-checked, and waits for the Council''s approval.', v.release_id);
  else
    perform app.notify(v.author_member_id, 'press', 'press.sent_back', 'Your press release came back',
      'Content Writing sent "' || left(v.title, 100) || '" back: ' || left(v_note, 160), 'press', v.release_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- The Council (or the Trustee): approve, or send back with a note.
create or replace function api.decide_press_release(p_release_id text, p_approve boolean, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.press_releases; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.press_approver(v_actor), 'PRESS_NOT_AUTHORISED');
  v := app.press_lock(p_release_id);
  perform app.require(v.status = 'approval', 'PRESS_NOT_AWAITING_APPROVAL');
  v_note := app.partner_optional_text(p_note, 4, 500, 'PRESS_NOTE_INVALID');
  perform app.require(coalesce(p_approve, false) or v_note is not null, 'PRESS_NOTE_REQUIRED');
  update public.press_releases
     set status = case when p_approve then 'approved' else 'draft' end, approver_member_id = v_actor, decided_at = now(),
         last_note = coalesce(v_note, last_note), last_note_by = case when v_note is null then last_note_by else v_actor end,
         updated_at = now()
   where release_id = v.release_id;
  perform app.audit('press', case when p_approve then 'press.approved' else 'press.declined' end, null, v.release_id, null, v_note, '{}'::jsonb);
  perform app.notify(v.author_member_id, 'press', case when p_approve then 'press.approved' else 'press.sent_back' end,
    case when p_approve then 'Your press release is approved' else 'Your press release came back' end,
    case when p_approve then '"' || left(v.title, 120) || '" is approved. Send it out, then mark it distributed.'
         else 'The Council sent "' || left(v.title, 100) || '" back: ' || left(v_note, 160) end,
    'press', v.release_id);
  return jsonb_build_object('ok', true);
end $$;

-- Approved -> distributed. Only an approved release can go out.
create or replace function api.distribute_press_release(p_release_id text, p_on date, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.press_releases;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.press_lock(p_release_id);
  perform app.require(app.press_can_steer(v_actor, v), 'PRESS_NOT_AUTHORISED');
  perform app.require(v.status = 'approved', 'PRESS_NOT_APPROVED');
  perform app.require(p_on is not null and p_on <= current_date and p_on >= v.decided_at::date, 'PRESS_DATE_INVALID');
  update public.press_releases set status = 'distributed', distributed_on = p_on,
         distributed_note = app.partner_optional_text(p_note, 4, 500, 'PRESS_NOTE_INVALID'), updated_at = now()
   where release_id = v.release_id;
  perform app.audit('press', 'press.distributed', null, v.release_id, null, p_note, jsonb_build_object('on', p_on));
  perform app.press_notify_many(app.press_members('social'), 'press.distributed', 'A press release went out',
    '"' || left(v.title, 120) || '" was distributed. Its coverage will show in the coverage log.', v.release_id);
  return jsonb_build_object('ok', true);
end $$;

-- Withdraw a release that has not gone out.
create or replace function api.withdraw_press_release(p_release_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.press_releases; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.press_lock(p_release_id);
  perform app.require(app.press_can_steer(v_actor, v), 'PRESS_NOT_AUTHORISED');
  perform app.require(v.status in ('draft', 'editing', 'approval', 'approved'), 'PRESS_CANNOT_WITHDRAW');
  v_note := app.clean_text(p_note, 4, 500, 'PRESS_NOTE_INVALID');
  update public.press_releases set status = 'withdrawn', last_note = v_note, last_note_by = v_actor, updated_at = now()
   where release_id = v.release_id;
  perform app.audit('press', 'press.withdrawn', null, v.release_id, null, v_note, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- Log a piece of coverage. Social Media hears about it, for reposting.
create or replace function api.log_media_coverage(p_outlet text, p_published_on date, p_link text, p_tone text,
                                                  p_release_id text default null, p_partner_id text default null,
                                                  p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text; v_outlet text; v_link text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.press_writer(v_actor), 'PRESS_NOT_AUTHORISED');
  v_outlet := app.clean_text(p_outlet, 2, 120, 'COVERAGE_OUTLET_INVALID');
  v_link := app.https_url_or_null(p_link, 'COVERAGE_LINK_INVALID');
  perform app.require(v_link is not null, 'COVERAGE_LINK_INVALID');
  perform app.require(p_tone in ('positive', 'neutral', 'negative'), 'COVERAGE_TONE_INVALID');
  perform app.require(p_published_on is not null and p_published_on <= current_date and p_published_on > current_date - 3650,
                      'COVERAGE_DATE_INVALID');
  perform app.require(p_release_id is null or exists (select 1 from public.press_releases where release_id = p_release_id and status = 'distributed'),
                      'COVERAGE_RELEASE_INVALID');
  perform app.require(p_partner_id is null or exists (select 1 from public.partners where partner_id = p_partner_id), 'PRESS_PARTNER_INVALID');
  insert into public.media_coverage (outlet, published_on, link, tone, release_id, partner_id, note, logged_by_member_id)
  values (v_outlet, p_published_on, v_link, p_tone, p_release_id, p_partner_id,
          app.partner_optional_text(p_note, 4, 500, 'COVERAGE_NOTE_INVALID'), v_actor)
  returning coverage_id into v_id;
  perform app.audit('press', 'coverage.logged', null, v_id, null, v_outlet, jsonb_build_object('tone', p_tone));
  perform app.press_notify_many(app.press_members('social'), 'coverage.logged', 'New coverage to repost',
    v_outlet || ' covered Project Kitab (' || p_tone || '). The link is in the coverage log.', v_id);
  return jsonb_build_object('ok', true, 'coverageId', v_id);
end $$;

-- Remove a coverage entry logged by mistake: the person who logged it, or a head of the register.
create or replace function api.remove_media_coverage(p_coverage_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.media_coverage;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.media_coverage where coverage_id = p_coverage_id for update;
  perform app.require(found and ((v.logged_by_member_id = v_actor and app.press_writer(v_actor)) or coalesce(app.partner_head(v_actor), false)),
                      'COVERAGE_NOT_FOUND');
  delete from public.media_coverage where coverage_id = v.coverage_id;
  perform app.audit('press', 'coverage.removed', null, v.coverage_id, null, v.outlet, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Reads
-- -----------------------------------------------------------------------------
-- Everything the Press page shows, with what the caller may do.
create or replace function api.press_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.coverage_reader(v_actor), 'PRESS_NOT_AUTHORISED');
  return jsonb_build_object(
    'canWrite', app.press_writer(v_actor),
    'canEdit', app.press_editor(v_actor),
    'canApprove', app.press_approver(v_actor),
    'releases', case when app.press_reader(v_actor) then coalesce((
      select jsonb_agg(jsonb_build_object(
        'releaseId', p.release_id, 'title', p.title, 'summary', p.summary, 'draftLink', p.draft_link,
        'partnerId', p.partner_id, 'partnerName', pt.name, 'status', p.status,
        'authorId', p.author_member_id, 'authorName', a.display_name,
        'editorName', e.display_name, 'editedAt', p.edited_at, 'approverName', d.display_name, 'decidedAt', p.decided_at,
        'lastNote', p.last_note, 'lastNoteBy', n.display_name, 'distributedOn', p.distributed_on,
        'distributedNote', p.distributed_note, 'updatedAt', p.updated_at,
        'canSteer', app.press_can_steer(v_actor, p),
        'canEdit', p.status = 'editing' and app.press_editor(v_actor),
        'canDecide', p.status = 'approval' and app.press_approver(v_actor)
      ) order by p.updated_at desc)
      from public.press_releases p
      join public.members a on a.member_id = p.author_member_id
      left join public.members e on e.member_id = p.editor_member_id
      left join public.members d on d.member_id = p.approver_member_id
      left join public.members n on n.member_id = p.last_note_by
      left join public.partners pt on pt.partner_id = p.partner_id), '[]'::jsonb) else '[]'::jsonb end,
    'coverage', coalesce((
      select jsonb_agg(jsonb_build_object(
        'coverageId', c.coverage_id, 'outlet', c.outlet, 'publishedOn', c.published_on, 'link', c.link, 'tone', c.tone,
        'releaseId', c.release_id, 'releaseTitle', r.title, 'partnerName', pt.name, 'note', c.note,
        'loggedByName', l.display_name,
        'canRemove', (c.logged_by_member_id = v_actor and app.press_writer(v_actor)) or coalesce(app.partner_head(v_actor), false)
      ) order by c.published_on desc, c.created_at desc)
      from public.media_coverage c
      join public.members l on l.member_id = c.logged_by_member_id
      left join public.press_releases r on r.release_id = c.release_id
      left join public.partners pt on pt.partner_id = c.partner_id), '[]'::jsonb)
  );
end $$;

-- Whether the Press page belongs in the caller's navigation.
create or replace function api.press_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.coverage_reader(app.current_member_id())
$$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function app.press_departments(text), app.press_in_department(text, text), app.press_writer(text),
  app.press_editor(text), app.press_approver(text), app.press_reader(text), app.coverage_reader(text),
  app.press_lock(text), app.press_can_steer(text, public.press_releases),
  app.press_notify_many(text[], text, text, text, text), app.press_members(text) from public, anon;
grant execute on function app.press_reader(text), app.coverage_reader(text), app.press_writer(text), app.press_editor(text),
  app.press_approver(text), app.press_in_department(text, text), app.press_departments(text) to authenticated;
revoke all on function app.press_lock(text), app.press_notify_many(text[], text, text, text, text), app.press_members(text),
  app.press_can_steer(text, public.press_releases) from authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'api.save_press_release(text, text, text, text, text)',
    'api.send_press_release_for_editing(text)',
    'api.edit_press_release(text, boolean, text)',
    'api.decide_press_release(text, boolean, text)',
    'api.distribute_press_release(text, date, text)',
    'api.withdraw_press_release(text, text)',
    'api.log_media_coverage(text, date, text, text, text, text, text)',
    'api.remove_media_coverage(text)',
    'api.press_board()',
    'api.press_access()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
