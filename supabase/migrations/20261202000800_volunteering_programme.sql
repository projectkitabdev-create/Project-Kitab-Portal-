-- =============================================================================
-- Migration 0800: Volunteering Hours Programme (ported from Volunteering.gs and
-- AdministrationGovernance.gs apiAdminInitializeVolunteeringProgramme).
--
-- Same rules, numbers and error codes as the old build (rule version
-- PK-VOLUNTEERING-2025-v1):
--   * 7 department schedules, 34 activities; credit is calculated by the server.
--   * Late bands: on time ≤ 48 h; 48 h–7 days needs review; > 7 days capped at 80%.
--   * Review due in 5 working days (Mon–Fri, minus HR-published holidays, IST).
--   * Daily cap (outreach calls: 3 per day); one-time module bonus per reference.
--   * Routing: member → department manager; manager/director → Integrated
--     Operations; Integrated Operations or Executive Council → Executive Council.
--   * Legacy claims: one per member, during HR's window, credited at 75% capped at
--     60 h, counting towards milestone levels 1–3 only.
--   * Certificates: requested once a level is earned; dispatch due in 7 working days;
--     HR records the real signatory and dispatch (no generated signatures).
--   * Fraud removal voids every certificate request; portal membership is untouched.
--
-- New-build improvements (PARITY.md): the rule catalogue is DATA, and each department's
-- schedule can be set explicitly (audit DATA-007); when it is not set, the old build's
-- department-ID mapping applies, so behaviour is unchanged. Daily counts and one-time
-- module keys are derived from the entries themselves, so a rejection frees them with
-- no separate counter document to keep in step.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Rule catalogue (read-only to members; changed only by migrations)
-- -----------------------------------------------------------------------------
create table public.volunteering_rule_groups (
  rule_group text primary key,
  label      text not null,
  sort_order int  not null default 0
);

create table public.volunteering_activities (
  rule_group  text not null references public.volunteering_rule_groups(rule_group),
  activity_id text not null,
  label       text not null,
  credit_text text not null,
  calculation text not null check (calculation in ('duration', 'duration_cap_2', 'duration_scheduled', 'duration_coordinator',
                'teaching_prep', 'travel_half_cap', 'module_bonus', 'fixed', 'fixed_caption_batch', 'fixed_word_range',
                'per_1000_words', 'preapproved_range', 'preapproved_open', 'weekly_credit', 'community_session',
                'pr_event', 'pr_calls', 'interview_1_5x', 'hr_checkin')),
  params      jsonb not null default '{}'::jsonb,   -- fixedHours, minWords, maxWords, minHours, maxHours
  fields      jsonb not null default '[]'::jsonb,   -- form fields shown to the member (name, label, type, min, max, step)
  requires_output boolean not null default false,
  requires_pre_approval boolean not null default false,
  requires_unique_reference boolean not null default false,
  daily_max   int,
  daily_unit_hours numeric(4,2),
  note        text not null default '',
  rule_version text not null default 'PK-VOLUNTEERING-2025-v1',
  sort_order  int not null default 0,
  primary key (rule_group, activity_id)
);

alter table public.departments
  add constraint departments_volunteer_rule_group_fk foreign key (volunteer_rule_group)
  references public.volunteering_rule_groups(rule_group);

alter table public.volunteering_rule_groups enable row level security;
alter table public.volunteering_activities enable row level security;
create policy member_read on public.volunteering_rule_groups for select to authenticated using (app.is_active_member());
create policy member_read on public.volunteering_activities  for select to authenticated using (app.is_active_member());
grant select on public.volunteering_rule_groups, public.volunteering_activities to authenticated;

insert into public.volunteering_rule_groups (rule_group, label, sort_order) values
  ('field_teaching', 'Teaching and Field Work (Programs and Education)', 1),
  ('curriculum_development', 'Curriculum Development (Programs and Education)', 2),
  ('content_writing', 'Content Writing (Multimedia)', 3),
  ('graphic_designing', 'Graphic Design (Multimedia)', 4),
  ('social_media_marketing', 'Social Media Marketing (Multimedia)', 5),
  ('pr', 'PR and Outreach', 6),
  ('hr', 'Human Resources', 7);

insert into public.volunteering_activities (rule_group, activity_id, label, credit_text, calculation, params, fields,
       requires_output, requires_pre_approval, requires_unique_reference, daily_max, daily_unit_hours, note, sort_order) values
-- Teaching and Field Work
('field_teaching', 'teaching_direct', 'Direct teaching or facilitation', '1 hour = 1 hour', 'duration', '{}',
 $j$[{"name":"durationHours","label":"Session duration (hours)","type":"number","min":0.25,"max":24,"step":0.25,"required":true}]$j$, false, false, false, null, null, '', 1),
('field_teaching', 'teaching_preparation', 'Session preparation', 'Up to 0.5× teaching time', 'teaching_prep', '{}',
 $j$[{"name":"teachingHours","label":"Teaching session duration (hours)","type":"number","min":0.25,"max":24,"step":0.25,"required":true},{"name":"prepHours","label":"Preparation time claimed (hours)","type":"number","min":0.25,"max":12,"step":0.25,"required":true}]$j$,
 false, false, false, null, null, 'Preparation is capped at half the teaching session duration. Describe what you prepared.', 2),
('field_teaching', 'teaching_travel', 'Travel (one way, over 30 minutes)', '0.5× travel time, capped at 1 hour', 'travel_half_cap', '{}',
 $j$[{"name":"oneWayTravelMinutes","label":"One-way travel time (minutes)","type":"number","min":31,"max":600,"step":1,"required":true}]$j$, false, false, false, null, null, '', 3),
('field_teaching', 'teaching_logistics', 'On-ground coordination or logistics', '1 hour = 1 hour', 'duration_coordinator', '{}',
 $j$[{"name":"durationHours","label":"Time spent (hours)","type":"number","min":0.25,"max":24,"step":0.25,"required":true},{"name":"isCoordinator","label":"I was the designated coordinator for this activity","type":"checkbox","required":true}]$j$,
 false, false, false, null, null, 'For coordinators only. Covers setup, attendance coordination and materials.', 4),
-- Curriculum Development
('curriculum_development', 'curriculum_research', 'Research', '1 hour = 1 hour; maximum 2 hours per session', 'duration_cap_2', '{}',
 $j$[{"name":"durationHours","label":"Research time (hours)","type":"number","min":0.25,"max":2,"step":0.25,"required":true}]$j$,
 true, false, false, null, null, 'A tangible output such as notes or a source list is required.', 1),
('curriculum_development', 'curriculum_writing', 'Writing or drafting curriculum material', '1 hour = 1 hour', 'duration', '{}',
 $j$[{"name":"durationHours","label":"Time from first draft to submission (hours)","type":"number","min":0.25,"max":24,"step":0.25,"required":true}]$j$,
 true, false, false, null, null, 'Must be a full draft, not just an outline.', 2),
('curriculum_development', 'curriculum_review', 'Reviewing another person’s work', '1 hour = 1 hour', 'duration', '{}',
 $j$[{"name":"durationHours","label":"Time spent (hours)","type":"number","min":0.25,"max":24,"step":0.25,"required":true}]$j$,
 true, false, false, null, null, 'Written feedback only; verbal feedback does not count.', 3),
('curriculum_development', 'curriculum_meeting', 'Planning meetings', '1 hour = 1 hour', 'duration_scheduled', '{}',
 $j$[{"name":"durationHours","label":"Meeting duration (hours)","type":"number","min":0.25,"max":8,"step":0.25,"required":true},{"name":"scheduled","label":"This was a scheduled meeting with my manager or team","type":"checkbox","required":true}]$j$,
 false, false, false, null, null, '', 4),
('curriculum_development', 'curriculum_full_module', 'Completing a full module', '+2 bonus hours (one-time per approved module)', 'module_bonus', '{}',
 $j$[{"name":"moduleReference","label":"Unique module title or reference","type":"text","minLength":3,"maxLength":160,"required":true}]$j$,
 true, false, true, null, null, 'One-time bonus per approved, completed module.', 5),
-- Content Writing
('content_writing', 'content_caption_batch', 'Batch of 5+ social media captions or short copy', '1 hour per submitted batch', 'fixed_caption_batch', '{}',
 $j$[{"name":"captionCount","label":"Number of captions / copy items in batch","type":"number","min":5,"max":200,"step":1,"required":true}]$j$, true, false, false, null, null, '', 1),
('content_writing', 'content_blog_500_1000', 'Blog or article (500 to 1,000 words)', '2 hours', 'fixed_word_range', '{"fixedHours":2,"minWords":500,"maxWords":1000}',
 $j$[{"name":"wordCount","label":"Final word count","type":"number","min":500,"max":1000,"step":1,"required":true}]$j$, true, false, false, null, null, '', 2),
('content_writing', 'content_blog_1000_2000', 'Blog or article (1,001 to 2,000 words)', '3 hours', 'fixed_word_range', '{"fixedHours":3,"minWords":1001,"maxWords":2000}',
 $j$[{"name":"wordCount","label":"Final word count","type":"number","min":1001,"max":2000,"step":1,"required":true}]$j$, true, false, false, null, null, '', 3),
('content_writing', 'content_editing', 'Editing or proofreading someone else’s piece', '1 hour per 1,000 words', 'per_1000_words', '{}',
 $j$[{"name":"wordCount","label":"Word count edited / proofread","type":"number","min":1,"max":100000,"step":1,"required":true}]$j$,
 true, false, false, null, null, 'Tracked changes or a comment trail must be available.', 4),
('content_writing', 'content_script_copy', 'Script or campaign copy', '1 to 3 hours; agreed before starting', 'preapproved_range', '{"minHours":1,"maxHours":3}',
 $j$[{"name":"preApprovedHours","label":"Hours agreed with manager","type":"number","min":1,"max":3,"step":0.5,"required":true}]$j$, true, true, false, null, null, '', 5),
-- Graphic Design
('graphic_designing', 'design_static_post', 'Single static social media post', '0.5 hours', 'fixed', '{"fixedHours":0.5}', '[]',
 true, false, false, null, null, 'Polished, on-brand, final version; includes one revision round.', 1),
('graphic_designing', 'design_carousel_3_6', 'Carousel or infographic (3 to 6 frames)', '1.5 hours', 'fixed', '{"fixedHours":1.5}', '[]',
 true, false, false, null, null, 'One revision round included.', 2),
('graphic_designing', 'design_carousel_7_plus', 'Carousel or infographic (7+ frames)', '2.5 hours', 'fixed', '{"fixedHours":2.5}', '[]',
 true, false, false, null, null, '', 3),
('graphic_designing', 'design_collateral', 'Brochure, flyer or event collateral', '3 hours', 'fixed', '{"fixedHours":3}', '[]',
 true, false, false, null, null, 'Multi-section structured piece.', 4),
('graphic_designing', 'design_thumbnail', 'Video thumbnail or cover art', '0.5 to 1 hour; manager-assigned by complexity', 'preapproved_range', '{"minHours":0.5,"maxHours":1}',
 $j$[{"name":"preApprovedHours","label":"Hours assigned by manager","type":"number","min":0.5,"max":1,"step":0.25,"required":true}]$j$, true, true, false, null, null, '', 5),
('graphic_designing', 'design_brand_asset', 'Brand asset or logo', 'Hourly, pre-agreed; no retrospective claims', 'preapproved_open', '{}',
 $j$[{"name":"preApprovedHours","label":"Hours agreed with manager before starting","type":"number","min":0.25,"max":40,"step":0.25,"required":true}]$j$, true, true, false, null, null, '', 6),
-- Social Media Marketing
('social_media_marketing', 'smm_scheduling', 'Content scheduling and publishing', '1 hour per week', 'weekly_credit', '{}',
 $j$[{"name":"weeksCovered","label":"Number of publishing weeks","type":"number","min":1,"max":8,"step":1,"required":true}]$j$,
 true, false, false, null, null, 'Includes scheduling, captioning and publishing approved content. Publishing log required.', 1),
('social_media_marketing', 'smm_analytics', 'Monthly analytics report', '2 hours', 'fixed', '{"fixedHours":2}', '[]',
 true, false, false, null, null, 'Written report covering reach, engagement, growth and recommendations.', 2),
('social_media_marketing', 'smm_campaign_planning', 'Campaign planning and content calendar', '2 to 3 hours; agreed before starting', 'preapproved_range', '{"minHours":2,"maxHours":3}',
 $j$[{"name":"preApprovedHours","label":"Hours agreed with manager","type":"number","min":2,"max":3,"step":0.5,"required":true}]$j$, true, true, false, null, null, '', 3),
('social_media_marketing', 'smm_community', 'Community management (DMs / comments)', '0.5 hours per qualifying session', 'community_session', '{}',
 $j$[{"name":"sessionMinutes","label":"Active engagement session (minutes)","type":"number","min":30,"max":600,"step":5,"required":true}]$j$,
 false, false, false, null, null, 'Only sessions of 30 minutes or more of active engagement.', 4),
-- PR and Outreach
('pr', 'pr_event', 'Attending an outreach event or awareness session', '1:1 event duration + 0.5-hour travel bonus outside home area', 'pr_event', '{}',
 $j$[{"name":"eventDurationHours","label":"Full event duration (hours)","type":"number","min":0.25,"max":24,"step":0.25,"required":true},{"name":"outsideHomeArea","label":"Was the event outside your home area? (travel bonus)","type":"checkbox","required":true}]$j$,
 false, false, false, null, null, '', 1),
('pr', 'pr_partner_meeting', 'Meeting with external partner or stakeholder', '1 hour = 1 hour', 'duration', '{}',
 $j$[{"name":"durationHours","label":"Meeting duration (hours)","type":"number","min":0.25,"max":12,"step":0.25,"required":true}]$j$,
 false, false, false, null, null, 'Includes NGO tie-ups, school pitches and institutional presentations.', 2),
('pr', 'pr_calls', 'Outreach calls or follow-up communications', '0.5 hours per call; maximum 3 per day', 'pr_calls', '{}',
 $j$[{"name":"callCount","label":"Structured calls / follow-ups (daily maximum 3)","type":"number","min":1,"max":3,"step":1,"required":true}]$j$,
 false, false, false, 3, 0.5, 'Structured calls only. Daily cap is enforced across separate submissions.', 3),
('pr', 'pr_press_release', 'Drafting a press release or media communication', '1.5 hours per final piece', 'fixed', '{"fixedHours":1.5}', '[]',
 true, false, false, null, null, '', 4),
('pr', 'pr_strategy', 'PR strategy or campaign planning', '2 hours; scope agreed before starting', 'fixed', '{"fixedHours":2}',
 $j$[{"name":"preApprovalReference","label":"Manager-approved scope / reference","type":"text","minLength":3,"maxLength":160,"required":true}]$j$,
 false, true, false, null, null, '', 5),
-- Human Resources
('hr', 'hr_screening', 'Screening and shortlisting applications', '1 hour = 1 hour; maximum 2 hours per round', 'duration_cap_2', '{}',
 $j$[{"name":"durationHours","label":"Time spent on this screening round (hours)","type":"number","min":0.25,"max":2,"step":0.25,"required":true}]$j$,
 true, false, false, null, null, 'The shortlist must be submitted to the director.', 1),
('hr', 'hr_interview', 'Conducting an interview', '1.5× interview duration', 'interview_1_5x', '{}',
 $j$[{"name":"interviewDurationHours","label":"Interview duration (hours)","type":"number","min":0.25,"max":8,"step":0.25,"required":true}]$j$,
 false, false, false, null, null, 'Credit covers preparation, the interview and post-interview notes.', 2),
('hr', 'hr_onboarding', 'Running an onboarding or orientation session', '1 hour = 1 hour', 'duration', '{}',
 $j$[{"name":"durationHours","label":"Time spent, including preparation and follow-up (hours)","type":"number","min":0.25,"max":12,"step":0.25,"required":true}]$j$,
 false, false, false, null, null, '', 3),
('hr', 'hr_documentation', 'Documentation and administration', '1 hour = 1 hour', 'duration', '{}',
 $j$[{"name":"durationHours","label":"Time spent (hours)","type":"number","min":0.25,"max":12,"step":0.25,"required":true}]$j$,
 false, false, false, null, null, 'HR records, volunteer database updates and certificate preparation.', 4),
('hr', 'hr_checkin', 'Structured team check-ins', '0.5 hours per scheduled, documented session', 'hr_checkin', '{}',
 $j$[{"name":"sessionCount","label":"Number of scheduled check-in sessions","type":"number","min":1,"max":10,"step":1,"required":true}]$j$,
 false, false, false, null, null, 'Casual chats do not count.', 5);

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- volunteerRuleGroupForDepartment_: the old build's department-ID mapping.
create or replace function app.default_volunteer_rule_group(p_department text, p_division text)
returns text language sql immutable set search_path = '' as $$
  select case
    when lower(p_department) in ('field_teaching', 'teaching_field_work') then 'field_teaching'
    when lower(p_department) = 'curriculum_development' then 'curriculum_development'
    when lower(p_department) = 'content_writing' then 'content_writing'
    when lower(p_department) in ('graphic_designing', 'graphic_design') then 'graphic_designing'
    when lower(p_department) = 'social_media_marketing' then 'social_media_marketing'
    when lower(p_department) in ('pr', 'pr_outreach') then 'pr'
    when lower(p_department) = 'hr' then 'hr'
    when lower(coalesce(p_division, '')) = 'programs_education' and position('field' in lower(p_department)) > 0 then 'field_teaching'
  end
$$;

-- The schedule a department uses: an explicit HR setting, else the old mapping.
create or replace function app.department_rule_group(p_department text)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(d.volunteer_rule_group, app.default_volunteer_rule_group(d.department_id, d.division_id))
  from public.departments d where d.department_id = p_department
$$;

-- volunteerAddWorkingDays_: skip Saturdays, Sundays and holidays (dates in IST).
create or replace function app.add_working_days(p_from timestamptz, p_days int, p_holidays date[])
returns timestamptz language plpgsql immutable set search_path = '' as $$
declare v timestamptz := p_from; v_added int := 0; v_day date;
begin
  while v_added < p_days loop
    v := v + interval '1 day';
    v_day := (v at time zone 'Asia/Kolkata')::date;
    if extract(isodow from v_day) < 6 and not (v_day = any (coalesce(p_holidays, '{}'))) then
      v_added := v_added + 1;
    end if;
  end loop;
  return v;
end $$;

create or replace function app.ist_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- volunteerNumber_: a JSON number (or numeric string) within [min, max].
create or replace function app.vol_number(p_values jsonb, p_key text, p_min numeric, p_max numeric)
returns numeric language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_values ->> p_key, '')); n numeric;
begin
  if v !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception using errcode = 'P0001', message = 'VOLUNTEERING_ACTIVITY_VALUE_INVALID'; end if;
  n := v::numeric;
  if n < p_min or n > p_max then raise exception using errcode = 'P0001', message = 'VOLUNTEERING_ACTIVITY_VALUE_INVALID'; end if;
  return n;
end $$;

-- volunteerCalculateCredit_, case by case.
create or replace function app.volunteering_credit(p_calc text, p_params jsonb, p_values jsonb, p_pre_approval text)
returns numeric language plpgsql immutable set search_path = '' as $$
declare v numeric; w numeric; t numeric;
begin
  case p_calc
    when 'duration' then v := app.vol_number(p_values, 'durationHours', 0.25, 24);
    when 'duration_cap_2' then v := least(app.vol_number(p_values, 'durationHours', 0.25, 24), 2);
    when 'duration_scheduled' then
      perform app.require((p_values -> 'scheduled') = 'true'::jsonb, 'VOLUNTEERING_SCHEDULED_MEETING_REQUIRED');
      v := app.vol_number(p_values, 'durationHours', 0.25, 8);
    when 'duration_coordinator' then
      perform app.require((p_values -> 'isCoordinator') = 'true'::jsonb, 'VOLUNTEERING_COORDINATOR_ONLY');
      v := app.vol_number(p_values, 'durationHours', 0.25, 24);
    when 'teaching_prep' then
      t := app.vol_number(p_values, 'teachingHours', 0.25, 24);
      v := app.vol_number(p_values, 'prepHours', 0.25, 12);
      perform app.require(v <= t * 0.5 + 0.0001, 'VOLUNTEERING_PREP_EXCEEDS_HALF_SESSION');
    when 'travel_half_cap' then v := least(app.vol_number(p_values, 'oneWayTravelMinutes', 31, 600) / 60.0 * 0.5, 1);
    when 'module_bonus' then
      perform app.require(btrim(coalesce(p_values ->> 'moduleReference', '')) <> '', 'VOLUNTEERING_UNIQUE_REFERENCE_REQUIRED');
      v := 2;
    when 'fixed' then v := coalesce((p_params ->> 'fixedHours')::numeric, 0);
    when 'fixed_caption_batch' then perform app.vol_number(p_values, 'captionCount', 5, 200); v := 1;
    when 'fixed_word_range' then
      w := app.vol_number(p_values, 'wordCount', 1, 100000);
      perform app.require(w between (p_params ->> 'minWords')::numeric and (p_params ->> 'maxWords')::numeric, 'VOLUNTEERING_WORD_COUNT_OUT_OF_RANGE');
      v := (p_params ->> 'fixedHours')::numeric;
    when 'per_1000_words' then v := app.vol_number(p_values, 'wordCount', 1, 100000) / 1000.0;
    when 'preapproved_range' then
      perform app.require(coalesce(p_pre_approval, '') <> '', 'VOLUNTEERING_PREAPPROVAL_REQUIRED');
      v := app.vol_number(p_values, 'preApprovedHours', (p_params ->> 'minHours')::numeric, (p_params ->> 'maxHours')::numeric);
    when 'preapproved_open' then
      perform app.require(coalesce(p_pre_approval, '') <> '', 'VOLUNTEERING_PREAPPROVAL_REQUIRED');
      v := app.vol_number(p_values, 'preApprovedHours', 0.25, 40);
    when 'weekly_credit' then v := app.vol_number(p_values, 'weeksCovered', 1, 8);
    when 'community_session' then perform app.vol_number(p_values, 'sessionMinutes', 30, 600); v := 0.5;
    when 'pr_event' then v := app.vol_number(p_values, 'eventDurationHours', 0.25, 24)
                             + case when (p_values -> 'outsideHomeArea') = 'true'::jsonb then 0.5 else 0 end;
    when 'pr_calls' then v := app.vol_number(p_values, 'callCount', 1, 3) * 0.5;
    when 'interview_1_5x' then v := app.vol_number(p_values, 'interviewDurationHours', 0.25, 8) * 1.5;
    when 'hr_checkin' then v := app.vol_number(p_values, 'sessionCount', 1, 10) * 0.5;
    else raise exception using errcode = 'P0001', message = 'VOLUNTEERING_ACTIVITY_CALCULATION_NOT_SUPPORTED';
  end case;
  return trim_scale(round(v, 2));  -- 2, not 2.00 (matches the old build's numbers)
end $$;

-- Live hours, legacy credit and the milestone levels they unlock (volunteerApplyMilestones_):
-- levels 1–3 count live + legacy credit; levels 4–5 need live hours alone. Never move backwards.
create or replace function app.apply_volunteering_milestones(p_member text, p_source text)
returns int language plpgsql volatile security definer set search_path = '' as $$
declare v_live numeric; v_legacy numeric; v_name text; ms record; v_highest int;
begin
  select coalesce(sum(approved_hours), 0) into v_live from public.volunteering_entries
   where member_id = p_member and status in ('approved', 'adjusted');
  select coalesce(max(credited_hours_on_approval) filter (where status = 'approved'), 0) into v_legacy
    from public.volunteering_legacy_claims where member_id = p_member;
  select display_name into v_name from public.members where member_id = p_member;
  for ms in select * from public.volunteering_milestones order by level loop
    if v_live >= ms.hours or (ms.level <= 3 and v_live + v_legacy >= ms.hours) then
      insert into public.volunteering_milestone_events (member_id, level, source, announcement_text)
      values (p_member, ms.level, p_source, 'Project Kitab recognises ' || coalesce(v_name, 'a volunteer') || ' for reaching Level '
              || ms.level || ' (' || ms.title || ') in the Volunteering Hours Programme.')
      on conflict (member_id, level) do nothing;
    end if;
  end loop;
  select coalesce(max(level), 0) into v_highest from public.volunteering_milestone_events where member_id = p_member;
  return v_highest;
end $$;

create or replace function app.require_volunteering_hr_manage()
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.has_capability('hr.volunteering.manage'), 'VOLUNTEERING_HR_MANAGE_NOT_AUTHORISED');
  return v_actor;
end $$;

create or replace function app.volunteering_programme_removed(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.volunteering_enrolments where member_id = p_member and programme_status = 'removed')
$$;

-- -----------------------------------------------------------------------------
-- Programme launch (AdministrationGovernance.gs apiAdminInitializeVolunteeringProgramme)
-- -----------------------------------------------------------------------------
create or replace function api.admin_launch_volunteering_programme(p_confirmed boolean, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_volunteering_hr_manage(); v_reason text; v_cfg public.volunteering_config;
begin
  perform app.require(p_confirmed is true, 'ADMIN_PROGRAMME_LAUNCH_CONFIRM_REQUIRED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  select * into v_cfg from public.volunteering_config where singleton for update;
  if v_cfg.singleton is not null then
    return jsonb_build_object('ok', true, 'created', false, 'programmeLaunchAt', v_cfg.programme_launch_at);
  end if;
  insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id)
  values (now(), 'PK-VOLUNTEERING-2025-v1', v_actor) returning * into v_cfg;
  perform app.audit('administration', 'admin.volunteering_programme_initialised', null, 'current', null, v_reason,
                    jsonb_build_object('ruleVersion', v_cfg.rule_version));
  return jsonb_build_object('ok', true, 'created', true, 'programmeLaunchAt', v_cfg.programme_launch_at);
end $$;

-- New build (DATA-007): set a department's schedule explicitly, or clear it to use the old mapping.
create or replace function api.admin_set_department_rule_group(p_department_id text, p_rule_group text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_volunteering_hr_manage(); v_reason text; v_group text := nullif(btrim(coalesce(p_rule_group, '')), '');
begin
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  perform app.require(exists (select 1 from public.departments where department_id = p_department_id), 'ADMIN_STRUCTURE_RECORD_NOT_FOUND');
  perform app.require(v_group is null or exists (select 1 from public.volunteering_rule_groups where rule_group = v_group), 'VOLUNTEERING_RULE_GROUP_INVALID');
  update public.departments set volunteer_rule_group = v_group, updated_at = now() where department_id = p_department_id;
  perform app.audit('volunteering', 'volunteer.department_rule_group_set', null, p_department_id, p_department_id, v_reason,
                    jsonb_build_object('ruleGroup', v_group, 'effective', app.department_rule_group(p_department_id)));
  return jsonb_build_object('ok', true, 'ruleGroup', app.department_rule_group(p_department_id));
end $$;

-- The submission form: my active departments and the schedule each one uses
-- (the submissionDepartments part of apiGetVolunteeringDashboard).
create or replace function api.my_volunteering_departments()
returns table (department_id text, name text, rule_group text)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return query
    select d.department_id, d.name, app.department_rule_group(d.department_id)
    from public.member_departments md
    join public.departments d on d.department_id = md.department_id and d.status = 'active'
    where md.member_id = v_actor
    order by d.sort_order, d.name;
end $$;

-- -----------------------------------------------------------------------------
-- Live submission (apiSubmitVolunteeringEntry)
-- -----------------------------------------------------------------------------
create or replace function api.submit_volunteering_entry(
  p_department_id text, p_activity_id text, p_activity_completed_at timestamptz, p_values jsonb,
  p_output_description text, p_evidence_url text, p_pre_approval_reference text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_member public.members; v_dept public.departments;
  v_group text; v_rule public.volunteering_activities; v_cfg public.volunteering_config;
  v_values jsonb := case when jsonb_typeof(p_values) = 'object' then p_values else '{}'::jsonb end;
  v_output text; v_url text; v_pre text; v_hours numeric; v_late_hours numeric; v_band text; v_max numeric;
  v_route text; v_reference text; v_units int := 0; v_current int; v_date date; v_due timestamptz; v_id text; v_kept jsonb;
begin
  perform app.require(app.has_capability('volunteer.hours.submit.self') and app.has_capability('volunteer.hours.read.self'),
                      'VOLUNTEERING_SUBMIT_NOT_AUTHORISED');
  select * into v_member from public.members where member_id = v_actor;
  perform app.require(exists (select 1 from public.member_departments where member_id = v_actor and department_id = p_department_id),
                      'VOLUNTEERING_DEPARTMENT_NOT_ASSIGNED');
  select * into v_dept from public.departments where department_id = p_department_id;
  perform app.require(v_dept.status = 'active', 'VOLUNTEERING_DEPARTMENT_NOT_ACTIVE');
  v_group := app.department_rule_group(p_department_id);
  perform app.require(v_group is not null, 'VOLUNTEERING_RULES_NOT_PUBLISHED_FOR_DEPARTMENT');
  select * into v_rule from public.volunteering_activities where rule_group = v_group and activity_id = p_activity_id;
  perform app.require(v_rule.activity_id is not null, 'VOLUNTEERING_ACTIVITY_NOT_AVAILABLE');
  v_output := app.clean_text(p_output_description, 10, 1200, 'VOLUNTEERING_OUTPUT_DESCRIPTION_REQUIRED');
  v_url := app.https_url_or_null(p_evidence_url, 'VOLUNTEERING_EVIDENCE_URL_INVALID');
  -- The scope reference may arrive as its own argument or as the activity's form field.
  v_pre := nullif(left(btrim(regexp_replace(coalesce(nullif(p_pre_approval_reference, ''), v_values ->> 'preApprovalReference', ''),
                                            '[\x00-\x1f\x7f]', '', 'g')), 160), '');
  v_hours := app.volunteering_credit(v_rule.calculation, v_rule.params, v_values, v_pre);
  perform app.require(not v_rule.requires_pre_approval or v_pre is not null, 'VOLUNTEERING_PREAPPROVAL_REQUIRED');

  perform app.require(p_activity_completed_at is not null, 'VOLUNTEERING_ACTIVITY_TIME_REQUIRED');
  select * into v_cfg from public.volunteering_config where singleton;
  perform app.require(v_cfg.singleton is not null, 'VOLUNTEERING_PROGRAMME_NOT_INITIALISED');
  perform app.require(p_activity_completed_at >= v_cfg.programme_launch_at, 'VOLUNTEERING_PRE_LAUNCH_USE_LEGACY');
  perform app.require(p_activity_completed_at <= now() + interval '5 minutes', 'VOLUNTEERING_FUTURE_ACTIVITY_NOT_ALLOWED');
  perform app.require(not app.volunteering_programme_removed(v_actor), 'VOLUNTEERING_PROGRAMME_REMOVED');

  -- One submission at a time per member, so the daily cap cannot be raced.
  perform pg_advisory_xact_lock(hashtext('volunteering:' || v_actor));
  v_date := (p_activity_completed_at at time zone 'Asia/Kolkata')::date;

  v_late_hours := round(greatest(0, extract(epoch from (now() - p_activity_completed_at)) / 3600.0)::numeric, 2);
  v_band := case when v_late_hours <= 48 then 'on_time' when v_late_hours <= 168 then 'late_48h_to_7d' else 'over_7_days' end;
  v_max := case when v_band = 'over_7_days' then round(v_hours * 0.8, 2) else v_hours end;

  v_route := case
    when v_member.member_type = 'appointed_role' and exists (select 1 from public.role_assignments where member_id = v_actor and revoked_at is null
           and role_code in ('integrated_operations', 'executive_council')) then 'executive_council'
    when v_member.member_type = 'appointed_role' and exists (select 1 from public.role_assignments where member_id = v_actor and revoked_at is null
           and role_code in ('department_director', 'department_manager', 'acting_manager')) then 'integrated_operations'
    else 'department_manager' end;

  if v_rule.requires_unique_reference then
    v_reference := left(btrim(coalesce(v_values ->> 'moduleReference', '')), 160);
    perform app.require(length(v_reference) >= 3, 'VOLUNTEERING_UNIQUE_REFERENCE_REQUIRED');
    perform app.require(not exists (select 1 from public.volunteering_entries
                                     where member_id = v_actor and department_id = p_department_id and activity_id = p_activity_id
                                       and lower(unique_reference) = lower(v_reference) and status <> 'rejected'),
                        'VOLUNTEERING_ACTIVITY_ALREADY_LOGGED');
  end if;

  if coalesce(v_rule.daily_max, 0) > 0 then
    -- volunteerInteger_: whole units only, 1..dailyMax.
    perform app.require(btrim(coalesce(v_values ->> 'callCount', '')) ~ '^[0-9]+$', 'VOLUNTEERING_DAILY_ACTIVITY_LIMIT');
    v_units := (v_values ->> 'callCount')::int;
    perform app.require(v_units between 1 and v_rule.daily_max, 'VOLUNTEERING_DAILY_ACTIVITY_LIMIT');
    select coalesce(sum(daily_units), 0) into v_current from public.volunteering_entries
     where member_id = v_actor and activity_id = p_activity_id and activity_date = v_date and status <> 'rejected';
    perform app.require(v_current + v_units <= v_rule.daily_max, 'VOLUNTEERING_DAILY_ACTIVITY_LIMIT');
  end if;

  -- Keep only the activity's own form fields (volunteerSafeValues_).
  select coalesce(jsonb_object_agg(f ->> 'name', v_values -> (f ->> 'name')), '{}'::jsonb) into v_kept
    from jsonb_array_elements(v_rule.fields) f where v_values ? (f ->> 'name');
  v_due := app.add_working_days(now(), 5, v_cfg.holiday_dates);
  insert into public.volunteering_enrolments (member_id) values (v_actor) on conflict do nothing;
  insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date,
         activity_completed_at, calculated_hours, max_awarded_hours, output_description, evidence_url, pre_approval_reference,
         requires_output, requires_pre_approval, input_values, unique_reference, daily_units, review_route, late_band, review_due_at)
  values (v_actor, p_department_id, v_group, p_activity_id, v_rule.label, v_rule.rule_version, v_date, p_activity_completed_at,
          v_hours, v_max, v_output, v_url, v_pre, v_rule.requires_output, v_rule.requires_pre_approval, v_kept, v_reference, v_units,
          v_route, v_band, v_due)
  returning entry_id into v_id;

  perform app.audit('volunteering', 'volunteer.entry_submitted', v_actor, v_id, p_department_id, 'Volunteering entry submitted for verification.',
                    jsonb_build_object('calculatedHours', v_hours, 'lateBand', v_band, 'reviewRoute', v_route));
  perform app.notify(r, 'volunteering', 'volunteer.entry_pending_review', 'Volunteering entry awaiting review',
                     left(v_member.display_name, 100) || ' submitted a volunteering entry for ' || left(v_dept.name, 100) || '.',
                     'volunteering', v_id)
  from (select * from app.members_with_capability('volunteer.hours.review.department', array['department_manager', 'department_director', 'acting_manager'], p_department_id)
         where v_route = 'department_manager'
        union select * from app.members_with_capability('volunteer.hours.review.managers', array['integrated_operations'], null)
         where v_route = 'integrated_operations'
        union select * from app.members_with_capability('volunteer.hours.review.executive', array['executive_council'], null)
         where v_route = 'executive_council') x(r)
  where r <> v_actor;
  return jsonb_build_object('ok', true, 'entryId', v_id, 'status', 'pending_review', 'calculatedHours', v_hours,
                            'lateBand', v_band, 'maxAwardedHours', v_max, 'reviewDueAt', v_due, 'reviewRoute', v_route);
end $$;

-- -----------------------------------------------------------------------------
-- Review: unchanged rules; now uses the shared milestone helper (old announcement text)
-- and marks rejections as high priority, as the old build did.
-- -----------------------------------------------------------------------------
create or replace function api.review_volunteering_entry(
  p_entry_id text, p_decision text, p_awarded_hours numeric, p_note text, p_output_verified boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_e public.volunteering_entries; v_note text; v_award numeric; v_status text; v_level int;
begin
  perform app.require(p_decision in ('approve', 'adjust', 'reject'), 'VOLUNTEERING_REVIEW_DECISION_INVALID');
  v_note := app.clean_text(p_note, 0, 1000, 'VOLUNTEERING_REVIEW_NOTE_TOO_LONG');
  perform app.require(p_decision = 'approve' or length(v_note) >= 10, 'VOLUNTEERING_REVIEW_NOTE_REQUIRED');

  select * into v_e from public.volunteering_entries where entry_id = p_entry_id for update;
  perform app.require(v_e.entry_id is not null, 'VOLUNTEERING_ENTRY_NOT_FOUND');
  perform app.require(v_e.status = 'pending_review', 'VOLUNTEERING_ENTRY_NOT_PENDING');
  perform app.require(v_e.member_id <> v_actor, 'VOLUNTEERING_SELF_REVIEW_NOT_ALLOWED');
  perform app.require(case v_e.review_route
      when 'department_manager'    then app.has_department_capability('volunteer.hours.review.department', v_e.department_id)
      when 'integrated_operations' then app.has_capability('volunteer.hours.review.managers')
      when 'executive_council'     then app.has_capability('volunteer.hours.review.executive') end,
    'VOLUNTEERING_REVIEW_NOT_AUTHORISED');
  perform app.require(p_decision = 'reject' or not v_e.requires_output or p_output_verified is true, 'VOLUNTEERING_OUTPUT_NOT_VERIFIED');
  perform app.require(not app.volunteering_programme_removed(v_e.member_id), 'VOLUNTEERING_PROGRAMME_REMOVED');

  if p_decision = 'approve' then v_award := least(v_e.calculated_hours, v_e.max_awarded_hours); v_status := 'approved';
  elsif p_decision = 'adjust' then
    perform app.require(p_awarded_hours > 0 and p_awarded_hours <= v_e.max_awarded_hours, 'VOLUNTEERING_AWARD_OUT_OF_RANGE');
    perform app.require(p_awarded_hours < v_e.calculated_hours, 'VOLUNTEERING_ADJUSTMENT_MUST_REDUCE');
    v_award := round(p_awarded_hours, 2); v_status := 'adjusted';
  else v_award := 0; v_status := 'rejected';
  end if;

  update public.volunteering_entries
     set status = v_status, approved_hours = v_award, output_verified = coalesce(p_output_verified, false),
         reviewer_member_id = v_actor, reviewed_at = now(), review_decision = p_decision, review_note = nullif(v_note, '')
   where entry_id = p_entry_id;
  v_level := app.apply_volunteering_milestones(v_e.member_id, 'live');

  perform app.audit('volunteering', 'volunteer.entry_' || v_status, v_e.member_id, p_entry_id, v_e.department_id, nullif(v_note, ''),
                    jsonb_build_object('awardedHours', v_award, 'calculatedHours', v_e.calculated_hours));
  perform app.notify(v_e.member_id, 'volunteering', 'volunteer.entry_' || v_status,
                     case when v_status = 'rejected' then 'Volunteering entry not approved' else 'Volunteering hours verified' end,
                     case when v_status = 'rejected' then 'Your volunteering entry was rejected. Open Volunteering to review the manager note.'
                          else v_award || ' hours were added to your approved volunteering total.' end,
                     'volunteering', p_entry_id, case when v_status = 'rejected' then 'high' else 'normal' end);
  return jsonb_build_object('ok', true, 'status', v_status, 'approvedHours', v_award, 'milestoneLevel', v_level);
end $$;

-- -----------------------------------------------------------------------------
-- Legacy (pre-system) hours
-- -----------------------------------------------------------------------------
create or replace function app.legacy_window_open()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select legacy_window_open and legacy_window_start is not null and legacy_window_end is not null
                          and app.ist_today() between legacy_window_start and legacy_window_end
                     from public.volunteering_config where singleton), false)
$$;

create or replace function api.hr_set_volunteering_legacy_window(
  p_open boolean, p_start date, p_end date, p_notice text, p_holidays date[], p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_volunteering_hr_manage(); v_reason text; v_holidays date[];
begin
  v_reason := app.clean_text(p_reason, 0, 1000, 'VOLUNTEERING_REVIEW_NOTE_REQUIRED');
  perform app.require(length(v_reason) >= 10, 'VOLUNTEERING_REVIEW_NOTE_REQUIRED');
  perform app.require(exists (select 1 from public.volunteering_config where singleton), 'VOLUNTEERING_PROGRAMME_NOT_INITIALISED');
  perform app.require(not coalesce(p_open, false) or (p_start is not null and p_end is not null and p_end >= p_start),
                      'VOLUNTEERING_LEGACY_WINDOW_DATES_INVALID');
  v_holidays := array(select distinct h from unnest(coalesce(p_holidays, '{}')) h where h is not null order by h limit 50);
  update public.volunteering_config
     set legacy_window_open = coalesce(p_open, false), legacy_window_start = p_start, legacy_window_end = p_end,
         legacy_window_notice = left(btrim(regexp_replace(coalesce(p_notice, ''), '[\x00-\x1f\x7f]', '', 'g')), 300),
         holiday_dates = v_holidays, updated_by_member_id = v_actor, updated_at = now()
   where singleton;
  perform app.audit('volunteering', 'volunteer.legacy_window_' || case when coalesce(p_open, false) then 'opened' else 'closed' end,
                    null, 'legacy-window', null, v_reason,
                    jsonb_build_object('legacyWindowOpen', coalesce(p_open, false), 'startDate', p_start, 'endDate', p_end,
                                       'holidayCount', cardinality(v_holidays)));
  return jsonb_build_object('ok', true, 'legacyWindowOpen', coalesce(p_open, false), 'legacyWindowStartDate', p_start,
                            'legacyWindowEndDate', p_end, 'holidayCount', cardinality(v_holidays));
end $$;

create or replace function api.submit_legacy_volunteering_claim(p_estimated_hours numeric, p_explanation text, p_evidence_url text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_note text; v_url text; v_credit numeric; v_name text;
begin
  perform app.require(app.has_capability('volunteer.hours.submit.self') and app.has_capability('volunteer.hours.read.self'),
                      'VOLUNTEERING_SUBMIT_NOT_AUTHORISED');
  perform app.require(app.legacy_window_open(), 'VOLUNTEERING_LEGACY_WINDOW_CLOSED');
  perform app.require(p_estimated_hours between 0.5 and 10000, 'VOLUNTEERING_LEGACY_HOURS_INVALID');
  v_note := app.clean_text(p_explanation, 20, 1200, 'VOLUNTEERING_LEGACY_EXPLANATION_REQUIRED');
  v_url := app.https_url_or_null(p_evidence_url, 'VOLUNTEERING_EVIDENCE_URL_INVALID');
  perform app.require(not app.volunteering_programme_removed(v_actor), 'VOLUNTEERING_PROGRAMME_REMOVED');
  perform app.require(not exists (select 1 from public.volunteering_legacy_claims where member_id = v_actor),
                      'VOLUNTEERING_LEGACY_CLAIM_ALREADY_EXISTS');
  v_credit := round(least(p_estimated_hours * 0.75, 60), 2);
  insert into public.volunteering_enrolments (member_id) values (v_actor) on conflict do nothing;
  insert into public.volunteering_legacy_claims (member_id, estimated_hours, credit_rate, credited_hours_on_approval, explanation, evidence_url)
  values (v_actor, p_estimated_hours, 0.75, v_credit, v_note, v_url);
  perform app.audit('volunteering', 'volunteer.legacy_claim_submitted', v_actor, v_actor, null,
                    'Legacy hours estimate submitted for HR verification.', jsonb_build_object('estimatedHours', p_estimated_hours));
  select display_name into v_name from public.members where member_id = v_actor;
  perform app.notify(r, 'volunteering', 'volunteer.legacy_claim_pending', 'Legacy volunteering claim awaiting HR review',
                     left(v_name, 100) || ' submitted a legacy-hours estimate for review.', 'volunteering', v_actor)
  from app.members_with_capability('hr.volunteering.manage', array['hr_admin', 'executive_council'], null) r where r <> v_actor;
  return jsonb_build_object('ok', true, 'claimId', v_actor, 'status', 'pending_hr_review', 'creditedHoursOnApproval', v_credit);
end $$;

create or replace function api.hr_review_legacy_volunteering_claim(p_member_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_volunteering_hr_manage(); v_claim public.volunteering_legacy_claims; v_note text; v_level int;
begin
  perform app.require(p_member_id <> v_actor, 'VOLUNTEERING_SELF_REVIEW_NOT_ALLOWED');
  select * into v_claim from public.volunteering_legacy_claims where member_id = p_member_id for update;
  perform app.require(v_claim.member_id is not null, 'VOLUNTEERING_LEGACY_CLAIM_NOT_FOUND');
  perform app.require(v_claim.status = 'pending_hr_review', 'VOLUNTEERING_LEGACY_CLAIM_NOT_PENDING');
  perform app.require(p_decision in ('approve', 'reject'), 'VOLUNTEERING_LEGACY_DECISION_INVALID');
  v_note := app.clean_text(p_note, 0, 1000, 'VOLUNTEERING_REVIEW_NOTE_REQUIRED');
  perform app.require(p_decision = 'approve' or length(v_note) >= 10, 'VOLUNTEERING_REVIEW_NOTE_REQUIRED');
  perform app.require(not (p_decision = 'approve' and app.volunteering_programme_removed(p_member_id)), 'VOLUNTEERING_PROGRAMME_REMOVED');
  update public.volunteering_legacy_claims
     set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
         reviewed_at = now(), reviewed_by_member_id = v_actor, review_note = nullif(v_note, '')
   where member_id = p_member_id;
  if p_decision = 'approve' then v_level := app.apply_volunteering_milestones(p_member_id, 'legacy'); end if;
  perform app.audit('volunteering', 'volunteer.legacy_claim_' || p_decision, p_member_id, p_member_id, null,
                    coalesce(nullif(v_note, ''), 'Legacy claim reviewed.'),
                    jsonb_build_object('creditedHours', case when p_decision = 'approve' then v_claim.credited_hours_on_approval else 0 end));
  return jsonb_build_object('ok', true, 'status', case when p_decision = 'approve' then 'approved' else 'rejected' end,
                            'creditedHours', case when p_decision = 'approve' then v_claim.credited_hours_on_approval else 0 end,
                            'milestoneLevel', v_level);
end $$;

-- -----------------------------------------------------------------------------
-- Certificates
-- -----------------------------------------------------------------------------
create or replace function api.request_volunteering_certificate(p_level int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_ms public.volunteering_milestones; v_live numeric; v_legacy numeric;
  v_due timestamptz; v_id text; v_holidays date[];
begin
  perform app.require(app.has_capability('volunteer.hours.submit.self') and app.has_capability('volunteer.hours.read.self'),
                      'VOLUNTEERING_SUBMIT_NOT_AUTHORISED');
  select * into v_ms from public.volunteering_milestones where level = p_level;
  perform app.require(v_ms.level is not null, 'VOLUNTEERING_CERTIFICATE_LEVEL_INVALID');
  perform app.require(not app.volunteering_programme_removed(v_actor), 'VOLUNTEERING_PROGRAMME_REMOVED');
  select coalesce(sum(approved_hours), 0) into v_live from public.volunteering_entries
   where member_id = v_actor and status in ('approved', 'adjusted');
  select coalesce(max(credited_hours_on_approval) filter (where status = 'approved'), 0) into v_legacy
    from public.volunteering_legacy_claims where member_id = v_actor;
  -- volunteerIsMilestoneEarned_: by hours, or already recorded (milestones never expire).
  perform app.require(exists (select 1 from public.volunteering_milestone_events where member_id = v_actor and level >= p_level)
                      or v_live >= v_ms.hours or (p_level <= 3 and v_live + v_legacy >= v_ms.hours),
                      'VOLUNTEERING_MILESTONE_NOT_REACHED');
  select coalesce((select holiday_dates from public.volunteering_config where singleton), '{}') into v_holidays;
  v_due := app.add_working_days(now(), 7, v_holidays);
  insert into public.volunteering_certificate_requests (member_id, level, certificate_title, required_signatory, dispatch_due_at)
  values (v_actor, p_level, v_ms.title, v_ms.signer, v_due) returning request_id into v_id;
  perform app.audit('volunteering', 'volunteer.certificate_requested', v_actor, v_id, null, 'Requested ' || v_ms.title || '.');
  return jsonb_build_object('ok', true, 'requestId', v_id, 'status', 'requested', 'dispatchDueAt', v_due, 'title', v_ms.title);
end $$;

create or replace function api.hr_update_volunteering_certificate(
  p_request_id text, p_status text, p_signatory_name text, p_dispatch_method text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_volunteering_hr_manage(); v_r public.volunteering_certificate_requests;
  v_status text := lower(coalesce(p_status, ''));
  v_signer text := nullif(left(btrim(regexp_replace(coalesce(p_signatory_name, ''), '[\x00-\x1f\x7f]', '', 'g')), 160), '');
  v_method text := nullif(left(btrim(regexp_replace(coalesce(p_dispatch_method, ''), '[\x00-\x1f\x7f]', '', 'g')), 80), '');
  v_note text := left(btrim(regexp_replace(coalesce(p_note, ''), '[\x00-\x1f\x7f]', '', 'g')), 500);
begin
  select * into v_r from public.volunteering_certificate_requests where request_id = p_request_id for update;
  perform app.require(v_r.request_id is not null, 'VOLUNTEERING_CERTIFICATE_NOT_FOUND');
  perform app.require(v_status in ('preparing', 'dispatched', 'rejected'), 'VOLUNTEERING_CERTIFICATE_STATUS_INVALID');
  perform app.require(v_r.status in ('requested', 'preparing', 'dispatched'), 'VOLUNTEERING_CERTIFICATE_NOT_OPEN');
  perform app.require(v_status <> 'dispatched' or (v_signer is not null and v_method is not null), 'VOLUNTEERING_CERTIFICATE_DISPATCH_DETAILS_REQUIRED');
  perform app.require(v_status <> 'rejected' or length(v_note) >= 10, 'VOLUNTEERING_REVIEW_NOTE_REQUIRED');
  update public.volunteering_certificate_requests
     set status = v_status, signatory_name = v_signer, dispatch_method = v_method,
         dispatched_at = case when v_status = 'dispatched' then now() else dispatched_at end,
         hr_note = nullif(v_note, ''), processed_by_member_id = v_actor
   where request_id = p_request_id;
  perform app.audit('volunteering', 'volunteer.certificate_' || v_status, v_r.member_id, p_request_id, null,
                    coalesce(nullif(v_note, ''), 'Certificate request ' || v_status || '.'));
  return jsonb_build_object('ok', true, 'status', v_status);
end $$;

-- -----------------------------------------------------------------------------
-- Fraud removal (apiHRRemoveVolunteerFromProgramme). Portal membership is untouched.
-- -----------------------------------------------------------------------------
create or replace function api.hr_remove_volunteer_from_programme(p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_volunteering_hr_manage(); v_reason text; v_voided int;
begin
  perform app.require(p_member_id <> v_actor, 'VOLUNTEERING_SELF_REMOVAL_NOT_ALLOWED');
  v_reason := app.clean_text(p_reason, 20, 1000, 'VOLUNTEERING_REMOVAL_REASON_REQUIRED');
  perform app.require(exists (select 1 from public.members where member_id = p_member_id and auth_user_id is not null),
                      'VOLUNTEERING_LEDGER_NOT_FOUND');
  insert into public.volunteering_enrolments (member_id, programme_status, removal_reason, removed_at, removed_by_member_id)
  values (p_member_id, 'removed', v_reason, now(), v_actor)
  on conflict (member_id) do update set programme_status = 'removed', removal_reason = excluded.removal_reason,
         removed_at = excluded.removed_at, removed_by_member_id = excluded.removed_by_member_id;
  update public.volunteering_certificate_requests set status = 'voided', voided_at = now(), processed_by_member_id = v_actor,
         hr_note = left('Voided: ' || v_reason, 500)
   where member_id = p_member_id and status <> 'voided';
  get diagnostics v_voided = row_count;
  perform app.audit('volunteering', 'volunteer.member_removed_fraud', p_member_id, p_member_id, null, v_reason,
                    jsonb_build_object('certificatesVoided', v_voided));
  return jsonb_build_object('ok', true, 'memberId', p_member_id, 'programmeStatus', 'removed',
                            'certificatesVoided', v_voided, 'portalAccessChanged', false);
end $$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'api.admin_launch_volunteering_programme(boolean, text)',
    'api.admin_set_department_rule_group(text, text, text)',
    'api.submit_volunteering_entry(text, text, timestamptz, jsonb, text, text, text)',
    'api.review_volunteering_entry(text, text, numeric, text, boolean)',
    'api.hr_set_volunteering_legacy_window(boolean, date, date, text, date[], text)',
    'api.submit_legacy_volunteering_claim(numeric, text, text)',
    'api.hr_review_legacy_volunteering_claim(text, text, text)',
    'api.request_volunteering_certificate(int)',
    'api.hr_update_volunteering_certificate(text, text, text, text, text)',
    'api.hr_remove_volunteer_from_programme(text, text)', 'api.my_volunteering_departments()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- Pure helpers may be called inside RLS-filtered reads; mutating ones stay internal.
  foreach f in array array[
    'app.default_volunteer_rule_group(text, text)', 'app.department_rule_group(text)', 'app.add_working_days(timestamptz, int, date[])',
    'app.ist_today()', 'app.vol_number(jsonb, text, numeric, numeric)', 'app.volunteering_credit(text, jsonb, jsonb, text)',
    'app.legacy_window_open()', 'app.volunteering_programme_removed(text)', 'app.require_volunteering_hr_manage()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke all on function app.apply_volunteering_milestones(text, text) from public, anon, authenticated';
end $$;
