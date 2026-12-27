-- =============================================================================
-- Handbook shelf (docs/ROADMAP.md section 6, wanted by the owner on 7 Dec 2026, started on
-- 27 Dec 2026). Spec: docs/HANDBOOK.md.
--  - Documents are Google Drive links with a title and one or two lines. No files are stored here.
--  - Every active member sees the shelf. The Council, the Managing Trustee and HR keep it: the same
--    people who keep Meet the team (role group team_manager).
--  - "I've read this" is recorded per edition. A new edition asks everyone to read again; the old
--    reads stay on record.
--  - Reading is a reminder, never a lock.
--  - Nobody reads these tables directly. Every read and write is one of the api.* functions below.
-- =============================================================================

create table public.handbook_documents (
  document_id   text primary key default app.new_id('HBK-', 10),
  title         text not null check (length(title) between 3 and 60),
  summary       text not null default '' check (length(summary) <= 300),
  link          text not null check (link ~ '^https://(drive|docs)\.google\.com/' and length(link) <= 500),
  must_read     boolean not null default false,
  edition       int not null default 1 check (edition >= 1),
  edition_at    timestamptz not null default now(),
  retired_at    timestamptz,
  created_by_member_id text references public.members(member_id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.handbook_reads (
  document_id text not null references public.handbook_documents(document_id) on delete cascade,
  member_id   text not null references public.members(member_id) on delete cascade,
  edition     int not null,
  read_at     timestamptz not null default now(),
  primary key (document_id, member_id, edition)
);
create index handbook_reads_by_member on public.handbook_reads (member_id);

alter table public.handbook_documents enable row level security;
alter table public.handbook_reads enable row level security;
revoke all on public.handbook_documents, public.handbook_reads from anon, authenticated;

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('volunteers', 'home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages', 'press', 'kpis', 'meetings', 'fundraising', 'handbook'));

-- One unread alert at a time for each member, so filling the shelf is one line in the Inbox.
create or replace function app.tell_handbook_readers()
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify(m.member_id, 'handbook', 'handbook.must_read', 'There is something to read on the Handbook shelf',
                    'Open the shelf, read it, then press "I''ve read this".', 'handbook')
    from public.members m
   where m.status = 'active' and m.member_id is distinct from app.current_member_id()
     and not exists (select 1 from public.notifications n
                      where n.recipient_member_id = m.member_id and n.event_type = 'handbook.must_read' and not n.is_read)
$$;

create or replace function api.handbook()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_keeper boolean := app.is_team_manager(app.current_member_id()); v_active int;
begin
  select count(*) into v_active from public.members where status = 'active';
  return jsonb_build_object('canManage', v_keeper, 'documents', coalesce((
    select jsonb_agg(jsonb_build_object(
             'documentId', d.document_id, 'title', d.title, 'summary', d.summary, 'link', d.link, 'mustRead', d.must_read,
             'edition', d.edition, 'editionAt', d.edition_at, 'retired', d.retired_at is not null,
             'readAt', (select r.read_at from public.handbook_reads r
                         where r.document_id = d.document_id and r.member_id = v_me and r.edition = d.edition),
             'readBefore', exists (select 1 from public.handbook_reads r
                                    where r.document_id = d.document_id and r.member_id = v_me and r.edition < d.edition))
           || case when v_keeper then jsonb_build_object('activeMembers', v_active, 'readers',
                (select count(*) from public.handbook_reads r join public.members m on m.member_id = r.member_id and m.status = 'active'
                  where r.document_id = d.document_id and r.edition = d.edition)) else '{}'::jsonb end
           order by d.must_read desc, d.created_at, d.document_id)
      from public.handbook_documents d where d.retired_at is null or v_keeper), '[]'::jsonb));
end $$;

create or replace function api.handbook_mark_read(p_document_id text, p_edition int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_d public.handbook_documents;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_d from public.handbook_documents where document_id = p_document_id for share;
  perform app.require(found and v_d.retired_at is null, 'HANDBOOK_NOT_FOUND');
  -- The member may have an older edition open. They have not read the new one.
  perform app.require(v_d.edition = p_edition, 'HANDBOOK_NEW_EDITION');
  insert into public.handbook_reads (document_id, member_id, edition) values (v_d.document_id, v_me, v_d.edition)
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- p_document_id null adds a document. p_new_edition asks everyone to read it again.
create or replace function api.handbook_save(p_document_id text, p_title text, p_summary text, p_link text, p_must_read boolean, p_new_edition boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_d public.handbook_documents; v_title text; v_summary text; v_link text := btrim(coalesce(p_link, ''));
        v_must boolean := coalesce(p_must_read, false); v_new boolean := coalesce(p_new_edition, false); v_tell boolean;
begin
  perform app.require(app.is_team_manager(v_me), 'HANDBOOK_NOT_A_KEEPER');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_title := app.clean_text(p_title, 3, 60, 'HANDBOOK_TITLE_INVALID');
  v_summary := app.clean_text(p_summary, 0, 300, 'HANDBOOK_SUMMARY_INVALID');
  perform app.require(v_link ~ '^https://(drive|docs)\.google\.com/' and length(v_link) <= 500, 'LEARN_LINK_INVALID');
  if p_document_id is null then
    insert into public.handbook_documents (title, summary, link, must_read, created_by_member_id)
    values (v_title, v_summary, v_link, v_must, v_me) returning * into v_d;
    v_tell := v_must;
    perform app.audit('handbook', 'handbook.added', null, v_d.document_id, null, null, jsonb_build_object('mustRead', v_must));
  else
    select * into v_d from public.handbook_documents where document_id = p_document_id for update;
    perform app.require(found and v_d.retired_at is null, 'HANDBOOK_NOT_FOUND');
    v_tell := v_must and (v_new or not v_d.must_read);
    update public.handbook_documents
       set title = v_title, summary = v_summary, link = v_link, must_read = v_must, updated_at = now(),
           edition = edition + v_new::int, edition_at = case when v_new then now() else edition_at end
     where document_id = v_d.document_id returning * into v_d;
    perform app.audit('handbook', 'handbook.changed', null, v_d.document_id, null, null,
                      jsonb_build_object('mustRead', v_must, 'edition', v_d.edition, 'newEdition', v_new));
  end if;
  if v_tell then perform app.tell_handbook_readers(); end if;
  return jsonb_build_object('ok', true, 'documentId', v_d.document_id);
end $$;

-- Off the shelf, or back on it. Nothing is deleted: who read it stays on record.
create or replace function api.handbook_shelve(p_document_id text, p_on_shelf boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_on boolean := coalesce(p_on_shelf, false);
begin
  perform app.require(app.is_team_manager(v_me), 'HANDBOOK_NOT_A_KEEPER');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  update public.handbook_documents set retired_at = case when v_on then null else coalesce(retired_at, now()) end, updated_at = now()
   where document_id = p_document_id;
  perform app.require(found, 'HANDBOOK_NOT_FOUND');
  perform app.audit('handbook', case when v_on then 'handbook.returned' else 'handbook.taken_off' end, null, p_document_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- Who has not read the current edition, for the people who keep the shelf.
create or replace function api.handbook_unread(p_document_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_d public.handbook_documents;
begin
  perform app.require(app.is_team_manager(v_me), 'HANDBOOK_NOT_A_KEEPER');
  select * into v_d from public.handbook_documents where document_id = p_document_id;
  perform app.require(found, 'HANDBOOK_NOT_FOUND');
  return coalesce((select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name) order by m.display_name, m.member_id)
                     from public.members m
                    where m.status = 'active' and not exists (select 1 from public.handbook_reads r
                      where r.document_id = v_d.document_id and r.member_id = m.member_id and r.edition = v_d.edition)), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  revoke execute on function app.tell_handbook_readers() from public, anon, authenticated;
  foreach f in array array['api.handbook()', 'api.handbook_mark_read(text, int)', 'api.handbook_save(text, text, text, text, boolean, boolean)',
                           'api.handbook_shelve(text, boolean)', 'api.handbook_unread(text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
