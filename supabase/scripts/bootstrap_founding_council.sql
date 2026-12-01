-- =============================================================================
-- ONE-TIME: create the founding Executive Council invitations.
--
-- Run this ONCE in the Supabase Dashboard → SQL Editor, AFTER migration 0500
-- has been pushed. Fill in the names and the EXACT Google account emails the
-- founders will sign in with. Do not commit the filled-in version to GitHub.
--
-- Safe by design:
--   * Refuses if the placeholders are left in (invalid email).
--   * Refuses once any Executive Council role has ever been assigned.
--   * Running it again BEFORE anyone signs in simply replaces the earlier
--     founding invitations (e.g. to fix a typo in an email).
--   * Invitations stay valid for 90 days. If they expire unclaimed, run it again.
-- =============================================================================
select app.bootstrap_founding_council(
  '[
     {"displayName": "FOUNDER ONE FULL NAME", "email": "REPLACE_WITH_FOUNDER_ONE_GOOGLE_EMAIL"},
     {"displayName": "FOUNDER TWO FULL NAME", "email": "REPLACE_WITH_FOUNDER_TWO_GOOGLE_EMAIL"}
   ]'::jsonb,
  90
);

-- Check (should list 2 rows with status 'invited'):
-- select display_name, email_lower, status, role_codes, expires_at
-- from public.member_invitations where is_founding order by created_at;
