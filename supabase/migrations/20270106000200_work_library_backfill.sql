-- Owner, 24 Dec 2026: work finished before the Work library existed belongs in it too.
-- Adds every approved task that has a file link. Reviewers can remove any of them.
insert into public.work_library (assignment_id, kind, added_by_member_id)
select w.assignment_id, 'other', coalesce(s.reviewed_by_member_id, w.assigned_by_member_id)
  from public.work_assignments w
  join lateral (select x.evidence_url, x.reviewed_by_member_id from public.work_submissions x
                 where x.assignment_id = w.assignment_id and x.review_status = 'approved'
                 order by x.revision_number desc limit 1) s on true
 where w.status = 'approved' and not w.is_demo and s.evidence_url is not null
on conflict (assignment_id) do nothing;
