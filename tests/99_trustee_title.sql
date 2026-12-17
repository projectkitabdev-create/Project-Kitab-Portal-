-- =============================================================================
-- Migration 20261218000100: the CEO & Managing Trustee title. SYNTHETIC identities only.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.members (member_id, email_lower, display_name, member_type, status)
values ('PK-TT-1', 'tt1@example.test', 'Synthetic Trustee', 'appointed_role', 'invited');
insert into public.role_assignments (member_id, role_code) values ('PK-TT-1', 'managing_trustee'), ('PK-TT-1', 'hr_admin');
insert into public.member_council_titles (title_code, member_id, reason)
values ('ceo_managing_trustee', 'PK-TT-1', 'Synthetic reason for the test'),
       ('strategy_director', 'PK-TT-1', 'Synthetic reason for the test');

update public.role_assignments set revoked_at = now(), revoked_by_member_id = 'PK-TT-1', revoke_reason = 'Synthetic reason for the test' where member_id = 'PK-TT-1' and role_code = 'hr_admin';
select test.ok((select ended_at is null from public.member_council_titles where member_id = 'PK-TT-1' and title_code = 'ceo_managing_trustee'),
               'the trustee title stays when another role ends');
select test.ok((select ended_at is not null from public.member_council_titles where member_id = 'PK-TT-1' and title_code = 'strategy_director'),
               'a council title still ends without the Council role');
update public.role_assignments set revoked_at = now(), revoked_by_member_id = 'PK-TT-1', revoke_reason = 'Synthetic reason for the test' where member_id = 'PK-TT-1' and role_code = 'managing_trustee';
select test.ok((select ended_at is not null from public.member_council_titles where member_id = 'PK-TT-1' and title_code = 'ceo_managing_trustee'),
               'and ends with the Managing Trustee role');

-- The grant script, run twice on a synthetic account with the same member ID.
insert into public.members (member_id, email_lower, display_name, member_type, tier, status)
values ('PK-MBR-13517C8F6E', 'tt2@example.test', 'Synthetic Appointee', 'regular_member', 'tier_1', 'invited');
update public.member_council_titles set ended_at = now() where title_code = 'ceo_managing_trustee' and ended_at is null;
\i supabase/content/appoint_ceo_managing_trustee_PK-MBR-13517C8F6E.sql
\i supabase/content/appoint_ceo_managing_trustee_PK-MBR-13517C8F6E.sql
select test.ok((select count(*) from public.role_assignments where member_id = 'PK-MBR-13517C8F6E' and role_code = 'managing_trustee' and revoked_at is null) = 1
           and (select count(*) from public.member_council_titles where member_id = 'PK-MBR-13517C8F6E' and ended_at is null) = 1
           and (select member_type = 'appointed_role' and tier is null from public.members where member_id = 'PK-MBR-13517C8F6E'),
               'the grant script gives the role and title once');
