-- =============================================================================
-- OFFICIAL STRUCTURE (content, not schema). Applied once to the Supabase project
-- on the owner's instruction of 4 Dec 2026. It replaces every division and
-- department that exists with Project Kitab's official structure:
--
--   Executive Council            (members of the Board; membership follows the Council
--                                 appointments, checked in the member directory)
--   Integrated Operations
--   Campaigns Department         (cross-department; headed by the Campaign Director)
--   Multimedia and Visual Communications: Social Media Marketing, Graphic Design, Content Writing
--   Programs and Education:               Volunteer Management, Curriculum Development
--   Human Resources              (independent department)
--   PR and Outreach              (independent department)
--   Fundraising                  (independent department; inactive until the owner opens it)
--   Expansions:                           Mumbai Team, Bangalore Team (Volunteer Management's field
--                                         drives in other cities; same volunteering rules)
--
-- What happens to what is there now:
-- * The practice area is removed (app.remove_practice_data), if it is loaded.
-- * A department whose name matches an official one (for example the old
--   "Curriculum Development") is moved into the official department, with its
--   members, roles, invitations and work (app.retire_department(old, new)).
-- * Any other department is deleted with its work (app.retire_department(old)).
-- * Divisions left empty are deleted.
-- Leaders and heads are NOT set here: appoint them through the Executive Council,
-- as for every appointed role. No member data is in this file.
--
-- Safe to re-run: official rows are updated in place.
-- Apply:  npx supabase db query --linked --yes -f supabase/content/official_structure.sql
-- =============================================================================
begin;

do $$
begin
  if exists (select 1 from public.departments where department_id = any (app.practice_departments())) then
    perform app.remove_practice_data();
  end if;
end $$;

create temporary table official_divisions (division_id text primary key, name text, grouping_type text, sort_order int) on commit drop;
insert into official_divisions values
  ('executive_council',               'Executive Council',                    'administrative_grouping', 10),
  ('integrated_operations',           'Integrated Operations',                'administrative_grouping', 20),
  ('campaigns',                       'Campaigns',                            'separate_division',       30),
  ('multimedia_visual_communications','Multimedia and Visual Communications', 'division',                40),
  ('programs_education',              'Programs and Education',               'division',                50),
  ('human_resources',                 'Human Resources',                      'separate_division',       60),
  ('pr_outreach',                     'PR and Outreach',                      'separate_division',       70),
  ('fundraising',                     'Fundraising',                          'separate_division',       75),
  ('expansions',                      'Expansions',                           'division',                80);

create temporary table official_departments (department_id text primary key, division_id text, name text, description text,
  rule_group text, sort_order int) on commit drop;
insert into official_departments values
  ('executive_council', 'executive_council', 'Executive Council',
   'Members of the Board. Who belongs here follows the Council appointments; check them in the member directory.', null, 10),
  ('integrated_operations', 'integrated_operations', 'Integrated Operations',
   'Works across every department: analytics, reviews of managers'' hours and the running of the organisation.', null, 20),
  ('campaigns', 'campaigns', 'Campaigns Department',
   'A cross-department department, headed by the Campaign Director. Campaigns draw on every department.', null, 30),
  ('social_media_marketing', 'multimedia_visual_communications', 'Social Media Marketing', '', 'social_media_marketing', 41),
  ('graphic_design', 'multimedia_visual_communications', 'Graphic Design', '', 'graphic_designing', 42),
  ('content_writing', 'multimedia_visual_communications', 'Content Writing', '', 'content_writing', 43),
  ('volunteer_management', 'programs_education', 'Volunteer Management', '', 'field_teaching', 51),
  ('curriculum_development', 'programs_education', 'Curriculum Development', '', 'curriculum_development', 52),
  ('human_resources', 'human_resources', 'Human Resources', 'An independent department.', 'hr', 60),
  ('pr_outreach', 'pr_outreach', 'PR and Outreach', 'An independent department.', 'pr', 70),
  ('fundraising', 'fundraising', 'Fundraising', 'An independent department. Not open yet.', null, 75),
  ('mumbai_team', 'expansions', 'Mumbai Team', 'Volunteer Management''s field drives in Mumbai. Same volunteering rules as Volunteer Management.', 'field_teaching', 81),
  ('bangalore_team', 'expansions', 'Bangalore Team', 'Volunteer Management''s field drives in Bangalore. Same volunteering rules as Volunteer Management.', 'field_teaching', 82);

insert into public.divisions (division_id, name, grouping_type, status, sort_order)
select division_id, name, grouping_type, 'active', sort_order from official_divisions
on conflict (division_id) do update
   set name = excluded.name, grouping_type = excluded.grouping_type, status = 'active',
       sort_order = excluded.sort_order, updated_at = now();

insert into public.departments (department_id, division_id, name, description, status, sort_order, volunteer_rule_group)
-- Fundraising starts inactive, and a re-run keeps whatever the owner has set since.
select department_id, division_id, name, description, case department_id when 'fundraising' then 'inactive' else 'active' end, sort_order, rule_group from official_departments
on conflict (department_id) do update
   set division_id = excluded.division_id, name = excluded.name, description = excluded.description,
       status = case departments.department_id when 'fundraising' then departments.status else 'active' end,
       sort_order = excluded.sort_order, volunteer_rule_group = excluded.volunteer_rule_group, updated_at = now();

-- Everything else leaves the structure: into the official department of the same name, or out.
do $$
declare r record;
begin
  for r in
    select d.department_id old_id,
           (select o.department_id from official_departments o
             where lower(regexp_replace(o.name, '[^a-zA-Z]', '', 'g')) = lower(regexp_replace(d.name, '[^a-zA-Z]', '', 'g'))) new_id
      from public.departments d
     where d.department_id not in (select department_id from official_departments)
  loop
    perform app.retire_department(r.old_id, r.new_id);
  end loop;
end $$;

delete from public.divisions d
 where d.division_id not in (select division_id from official_divisions)
   and not exists (select 1 from public.departments x where x.division_id = d.division_id);

select app.audit('administration', 'admin.official_structure_applied', null, null, null,
                 -- reason, then details
                 'Official divisions and departments set on the owner''s instruction (4 Dec 2026).',
                 jsonb_build_object('divisions', (select count(*) from official_divisions),
                                    'departments', (select count(*) from official_departments)));

commit;
