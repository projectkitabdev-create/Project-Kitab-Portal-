-- =============================================================================
-- PLACEHOLDER onboarding (content, not schema). Applied once to the draft Supabase
-- project so the onboarding book and its press-and-hold seal can be tried out.
--
-- * Organisation-wide ("Everyone"), five required steps, clearly marked placeholder.
-- * Uses template_id 'organisation_v1', the same ID HR's "Publish an onboarding
--   template" (organisation scope) writes. Publishing the final process from
--   Administration therefore REPLACES these steps and reopens affected inductions.
-- * Safe to re-run: it never overwrites a template that already exists.
-- * review_status 'starter_content_review_required' marks it as unapproved content.
-- * Not part of migrations (the tests create their own organisation_v1) and not part
--   of seed.sql (a new project should start without placeholder text).
--
-- Apply:  npx supabase db query --remote -f supabase/content/placeholder_onboarding.sql
-- Remove: see the bottom of this file.
-- =============================================================================
begin;

insert into public.onboarding_templates (template_id, scope_type, scope_id, title, description, version, status, review_status)
values ('organisation_v1', 'organisation', 'project_kitab', 'Welcome to Project Kitab (placeholder)',
        'Placeholder induction for trying out the onboarding book. The final induction for each tier and department will replace it.',
        1, 'published', 'starter_content_review_required')
on conflict (template_id) do nothing;

-- Steps are added only when this file created the template above (never into HR's own template).
insert into public.onboarding_template_items (template_id, item_id, title, description, required, completion_type, estimated_minutes, sort_order)
select 'organisation_v1', s.item_id, s.title, s.description, true, 'member_acknowledgement', s.minutes, s.sort_order
from (values
  (1, 'welcome', 'Welcome to Project Kitab',
      'Placeholder step. The final page will introduce Project Kitab: who we are, why we started, and what "Har Haath Mein Kitab" means. Read the page, then hold the seal to stamp it.', 5),
  (2, 'values_and_conduct', 'Our values and code of conduct',
      'Placeholder step. The final page will cover our values and the code of conduct every member agrees to, including how we work with children. Hold the seal to stamp it.', 10),
  (3, 'find_your_way', 'Find your way around the portal',
      'Placeholder step. The final page will show where your work, inbox, volunteering hours and profile live in the portal. Hold the seal to stamp it.', 5),
  (4, 'your_department', 'Meet your department',
      'Placeholder step. The final page will explain what your department does, who leads it and how its work flows. Each department will get its own pages later. Hold the seal to stamp it.', 10),
  (5, 'your_promise', 'Make your promise',
      'Placeholder step. The final page will ask you to commit to the role you are taking on. Holding the seal here stands for that promise. The last stamp sends your induction to HR for review.', 2)
) as s(sort_order, item_id, title, description, minutes)
where exists (select 1 from public.onboarding_templates
               where template_id = 'organisation_v1' and review_status = 'starter_content_review_required')
on conflict (template_id, item_id) do nothing;

commit;

-- To remove the placeholder before the final process exists (only if HR hasn't replaced it):
--   delete from public.onboarding_templates
--    where template_id = 'organisation_v1' and review_status = 'starter_content_review_required';
--   (its steps go with it; members' stamps on it should be cleared first:
--    delete from public.onboarding_item_completions where template_id = 'organisation_v1';)
