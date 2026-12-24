-- Work library: approved work a reviewer has shared with every member.
-- Spec: docs/WORK-LIBRARY.md. Volunteers are not members, so they cannot read it.
create table public.work_library (
  assignment_id      text primary key references public.work_assignments(assignment_id) on delete cascade,
  kind               text not null check (kind in ('lesson_plan', 'volunteer_guide', 'article', 'design', 'other')),
  age_group          text not null default '' check (age_group in ('', '5-7', '8-10', '11-14')),
  tags               text[] not null default '{}' check (cardinality(tags) <= 8),
  added_by_member_id text not null references public.members(member_id),
  added_at           timestamptz not null default now()
);
comment on table public.work_library is 'Approved tasks shared with all members. Read and written only through api functions.';
alter table public.work_library enable row level security;
revoke all on public.work_library from anon, authenticated;

-- The people who can review a department's work also decide what joins the library.
create function app.library_curates(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_department_capability('work.review.department', p_department) or app.has_capability('work.review.all')
$$;

create function api.work_library()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'assignmentId', w.assignment_id, 'ref', w.ref, 'title', w.title, 'description', w.description,
             'departmentId', w.department_id, 'department', d.name, 'doneBy', m.display_name,
             'signedOffBy', r.display_name, 'signedOffAt', s.reviewed_at, 'note', s.note, 'link', s.evidence_url,
             'kind', l.kind, 'ageGroup', l.age_group, 'tags', to_jsonb(l.tags), 'canEdit', app.library_curates(w.department_id))
           order by s.reviewed_at desc nulls last)
      from public.work_library l
      join public.work_assignments w on w.assignment_id = l.assignment_id and w.status = 'approved'
      join public.departments d on d.department_id = w.department_id
      join public.members m on m.member_id = w.member_id
      left join lateral (select x.note, x.evidence_url, x.reviewed_at, x.reviewed_by_member_id from public.work_submissions x
                          where x.assignment_id = w.assignment_id and x.review_status = 'approved'
                          order by x.revision_number desc limit 1) s on true
      left join public.members r on r.member_id = s.reviewed_by_member_id), '[]');
end $$;

create function api.add_to_library(p_assignment_id text, p_kind text, p_age_group text, p_tags text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_a public.work_assignments; v_tags text[];
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_a from public.work_assignments where assignment_id = p_assignment_id;
  perform app.require(found and app.library_curates(v_a.department_id), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(v_a.status = 'approved', 'LIBRARY_NEEDS_APPROVED_WORK');
  perform app.require(p_kind in ('lesson_plan', 'volunteer_guide', 'article', 'design', 'other')
                      and coalesce(p_age_group, '') in ('', '5-7', '8-10', '11-14'), 'LIBRARY_DETAILS_INVALID');
  select coalesce(array_agg(distinct t), '{}') into v_tags
    from (select lower(btrim(x)) as t from unnest(coalesce(p_tags, '{}')) x) q where t <> '';
  perform app.require(cardinality(v_tags) <= 8 and not exists (select 1 from unnest(v_tags) x where length(x) > 30),
                      'LIBRARY_DETAILS_INVALID');
  insert into public.work_library (assignment_id, kind, age_group, tags, added_by_member_id)
  values (p_assignment_id, p_kind, coalesce(p_age_group, ''), v_tags, v_me)
  on conflict (assignment_id) do update set kind = excluded.kind, age_group = excluded.age_group, tags = excluded.tags;
  perform app.audit('work', 'work.library_added', v_a.member_id, v_a.assignment_id, v_a.department_id, null);
  return jsonb_build_object('ok', true);
end $$;

create function api.remove_from_library(p_assignment_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_a public.work_assignments;
begin
  perform app.require_member();
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_a from public.work_assignments where assignment_id = p_assignment_id;
  perform app.require(found and app.library_curates(v_a.department_id), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  delete from public.work_library where assignment_id = p_assignment_id;
  perform app.audit('work', 'work.library_removed', v_a.member_id, v_a.assignment_id, v_a.department_id, null);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function app.library_curates(text) from public, anon;
revoke all on function api.work_library(), api.add_to_library(text, text, text, text[]), api.remove_from_library(text) from public, anon;
grant execute on function api.work_library(), api.add_to_library(text, text, text, text[]), api.remove_from_library(text) to authenticated;
