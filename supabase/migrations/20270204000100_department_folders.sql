-- =============================================================================
-- Tailored Today (owner approved the prototype on 1 Jan 2027). Spec: docs/TAILORED-TODAY.md.
-- Everything on the page reads what the member can already open. The one new thing stored is each
-- department's folders: up to four Google Drive links with a name, shown on that department's Today.
--  - Read through RLS: the department's own members and heads, organisation leads, the Managing Trustee.
--  - Written only by api.save_department_folders: the department's heads; for the four organisation-wide
--    teams, the people who lead them. Saving replaces the department's whole set.
--  - Links only. Who can open a folder is still decided in Google Drive.
-- =============================================================================

create table public.department_folders (
  department_id text not null references public.departments(department_id) on delete cascade,
  position      int not null check (position between 1 and 4),
  title         text not null check (length(title) between 2 and 40),
  link          text not null check (link ~ '^https://(drive|docs)\.google\.com/' and length(link) <= 500),
  updated_by_member_id text references public.members(member_id),
  updated_at    timestamptz not null default now(),
  primary key (department_id, position)
);

create or replace function app.keeps_department_folders(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.current_member_id() is not null
     and (app.is_department_head(p_department)
          or app.member_holds_role(app.current_member_id(), case p_department
               when 'executive_council'     then array['executive_council', 'managing_trustee']
               when 'integrated_operations' then array['integrated_operations', 'integrated_operations_director']
               when 'campaigns'             then array['campaigns_leadership']
               when 'human_resources'       then array['hr_admin']
               else array[]::text[] end))
$$;

create or replace function app.sees_department_folders(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.current_member_id() is not null
     and (exists (select 1 from public.member_departments md
                   where md.member_id = app.current_member_id() and md.department_id = p_department)
          or app.keeps_department_folders(p_department)
          or app.is_org_lead()
          or app.member_holds_role(app.current_member_id(), array['managing_trustee']))
$$;

revoke all on function app.keeps_department_folders(text), app.sees_department_folders(text) from public, anon;
grant execute on function app.keeps_department_folders(text), app.sees_department_folders(text) to authenticated;

alter table public.department_folders enable row level security;
revoke all on public.department_folders from anon, authenticated;
grant select on public.department_folders to authenticated;
create policy department_folders_read on public.department_folders for select to authenticated
  using (app.sees_department_folders(department_id));

-- p_folders: an array of up to four {"title", "link"}, in order. An empty array clears the set.
create or replace function api.save_department_folders(p_department_id text, p_folders jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_item jsonb; v_n int := 0; v_link text; v_title text;
begin
  perform app.require(app.keeps_department_folders(p_department_id), 'FOLDERS_NOT_A_HEAD');
  perform app.require(exists (select 1 from public.departments d where d.department_id = p_department_id and d.status = 'active'), 'FOLDERS_NOT_A_HEAD');
  perform app.require(jsonb_typeof(p_folders) = 'array', 'FOLDERS_INVALID');
  perform app.require(jsonb_array_length(p_folders) <= 4, 'FOLDERS_TOO_MANY');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  delete from public.department_folders where department_id = p_department_id;
  for v_item in select x from jsonb_array_elements(p_folders) with ordinality as e(x, n) order by n loop
    v_n := v_n + 1;
    v_title := app.clean_text(v_item ->> 'title', 2, 40, 'FOLDERS_TITLE_INVALID');
    v_link := btrim(coalesce(v_item ->> 'link', ''));
    perform app.require(v_link ~ '^https://(drive|docs)\.google\.com/' and length(v_link) <= 500, 'LEARN_LINK_INVALID');
    insert into public.department_folders (department_id, position, title, link, updated_by_member_id)
    values (p_department_id, v_n, v_title, v_link, v_me);
  end loop;
  perform app.audit('work', 'department_folders.saved', null, p_department_id, p_department_id, null, jsonb_build_object('folders', v_n));
  return jsonb_build_object('ok', true, 'folders', v_n);
end $$;
revoke all on function api.save_department_folders(text, jsonb) from public, anon;
grant execute on function api.save_department_folders(text, jsonb) to authenticated;
