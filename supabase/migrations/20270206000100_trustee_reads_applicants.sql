-- =============================================================================
-- The Managing Trustee works with applicants like the HR Lead and the Executive Council do
-- (owner decision, 1 Jan 2027). The approved table in 20270203000100 had left the role out.
-- Every applicant function asks app.recruits_everywhere(), so this is the only change.
-- =============================================================================
create or replace function app.recruits_everywhere()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role('hr_admin') or app.has_role('executive_council') or app.has_role('managing_trustee')
$$;
revoke all on function app.recruits_everywhere() from public, anon, authenticated;
