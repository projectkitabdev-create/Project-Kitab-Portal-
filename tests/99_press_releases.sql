-- =============================================================================
-- Migration 9200: press releases and the media coverage log. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values
  ('pr_outreach', 'PR and Outreach'), ('mvc', 'Media'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('pr_outreach', 'pr_outreach', 'PR and Outreach', 'active'), ('mvc', 'content_writing', 'Content Writing', 'active'),
  ('mvc', 'social_media_marketing', 'Social Media Marketing', 'active'), ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('92009200-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'pr' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 8) n;
-- 1 PR member, 2 PR member, 3 Content Writing, 4 Social Media, 5 Council, 6 Managing Trustee, 7 HR, 8 outsider.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('92009200-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'pr' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-PS1', 'regular_member', 'pr_outreach'), (2, 'PK-PS2', 'regular_member', 'pr_outreach'),
             (3, 'PK-CW', 'regular_member', 'content_writing'), (4, 'PK-SM', 'regular_member', 'social_media_marketing'),
             (5, 'PK-EC', 'appointed_role', null), (6, 'PK-MT', 'appointed_role', null),
             (7, 'PK-HRA', 'appointed_role', 'hr'), (8, 'PK-OUT', 'regular_member', 'hr')) v(n, m, t, d);
insert into public.member_departments (member_id, department_id) values
  ('PK-PS1', 'pr_outreach'), ('PK-PS2', 'pr_outreach'), ('PK-CW', 'content_writing'), ('PK-SM', 'social_media_marketing'),
  ('PK-HRA', 'hr'), ('PK-OUT', 'hr');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-PS1', 'PK-PS2', 'PK-CW', 'PK-SM', 'PK-EC', 'PK-MT', 'PK-HRA', 'PK-OUT']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-EC', 'executive_council', null), ('PK-MT', 'managing_trustee', null), ('PK-HRA', 'hr_admin', null);

create function pg_temp.as_member(n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"92009200-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}', false) $$;
create function pg_temp.status(p_title text) returns text language sql security definer as $$
  select status from public.press_releases where title = p_title $$;
create function pg_temp.rid(p_title text) returns text language sql security definer as $$
  select release_id from public.press_releases where title = p_title $$;
grant execute on function pg_temp.status(text), pg_temp.rid(text) to authenticated;

-- ================================================================== WHO ==
select test.ok(app.press_writer('PK-PS1') and not app.press_writer('PK-CW') and not app.press_writer('PK-OUT'),
               'press: PR and Outreach members write; others do not');
select test.ok(app.press_editor('PK-CW') and not app.press_editor('PK-PS1'), 'press: Content Writing members edit');
select test.ok(app.press_approver('PK-EC') and app.press_approver('PK-MT') and not app.press_approver('PK-HRA'),
               'press: the Council and the Trustee approve; HR does not');
select test.ok(app.press_reader('PK-HRA') and not app.press_reader('PK-SM') and not app.press_reader('PK-OUT'),
               'press: HR reads releases; Social Media and outsiders do not');
select test.ok(app.coverage_reader('PK-SM') and not app.coverage_reader('PK-OUT'), 'press: Social Media reads the coverage log');

-- ================================================================ DRAFT ==
select pg_temp.as_member(1); set role authenticated;
select api.save_press_release(null, 'Synthetic library opens', 'A synthetic summary of the opening.', 'https://example.org/draft1');
select test.ok(pg_temp.status('Synthetic library opens') = 'draft', 'press: a PR member adds a draft');
select test.expect_error($$select api.save_press_release(null, 'Bad link', 'A synthetic summary here.', 'http://example.org/x')$$, 'PRESS_LINK_INVALID');
select test.expect_error($$select api.distribute_press_release(pg_temp.rid('Synthetic library opens'), current_date)$$, 'PRESS_NOT_APPROVED');
reset role;

select pg_temp.as_member(8); set role authenticated;
select test.expect_error($$select api.save_press_release(null, 'Outsider draft', 'A synthetic summary here.', 'https://example.org/x')$$, 'PRESS_NOT_AUTHORISED');
select test.ok((select count(*) from public.press_releases) = 0, 'press: an outsider sees no releases');
select test.expect_error($$select api.press_board()$$, 'PRESS_NOT_AUTHORISED');
reset role;

select pg_temp.as_member(2); set role authenticated;
select test.expect_error($$select api.send_press_release_for_editing(pg_temp.rid('Synthetic library opens'))$$, 'PRESS_NOT_AUTHORISED');
reset role;

select pg_temp.as_member(1); set role authenticated;
select api.save_press_release(pg_temp.rid('Synthetic library opens'), 'Synthetic library opens', 'A better synthetic summary.', 'https://example.org/draft2');
select api.send_press_release_for_editing(pg_temp.rid('Synthetic library opens'));
select test.ok(pg_temp.status('Synthetic library opens') = 'editing', 'press: the author sends the draft for editing');
select test.expect_error($$select api.save_press_release(pg_temp.rid('Synthetic library opens'), 'Synthetic library opens', 'Changed while editing.', 'https://example.org/d')$$, 'PRESS_NOT_A_DRAFT');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CW' and event_type = 'press.editing'),
               'press: Content Writing is told there is a release to edit');

-- ============================================================== EDITING ==
select pg_temp.as_member(5); set role authenticated;
select test.expect_error($$select api.edit_press_release(pg_temp.rid('Synthetic library opens'), true)$$, 'PRESS_NOT_AUTHORISED');
reset role;
select pg_temp.as_member(3); set role authenticated;
select test.expect_error($$select api.edit_press_release(pg_temp.rid('Synthetic library opens'), false)$$, 'PRESS_NOTE_REQUIRED');
select api.edit_press_release(pg_temp.rid('Synthetic library opens'), false, 'Check the opening date.');
select test.ok(pg_temp.status('Synthetic library opens') = 'draft', 'press: an editor sends it back with a note');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-PS1' and event_type = 'press.sent_back'),
               'press: the author hears it came back');

select pg_temp.as_member(1); set role authenticated;
select api.send_press_release_for_editing(pg_temp.rid('Synthetic library opens'));
reset role;
select pg_temp.as_member(3); set role authenticated;
select api.edit_press_release(pg_temp.rid('Synthetic library opens'), true);
select test.ok(pg_temp.status('Synthetic library opens') = 'approval', 'press: an editor passes it to the Council');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-EC' and event_type = 'press.approval')
           and exists (select 1 from public.notifications where recipient_member_id = 'PK-MT' and event_type = 'press.approval'),
               'press: the Council and the Trustee are told to approve');

-- ============================================================= APPROVAL ==
select pg_temp.as_member(7); set role authenticated;
select test.expect_error($$select api.decide_press_release(pg_temp.rid('Synthetic library opens'), true)$$, 'PRESS_NOT_AUTHORISED');
select test.ok((select count(*) from public.press_releases) = 1, 'press: HR reads the release');
reset role;
select pg_temp.as_member(6); set role authenticated;
select api.decide_press_release(pg_temp.rid('Synthetic library opens'), true);
select test.ok(pg_temp.status('Synthetic library opens') = 'approved', 'press: the Trustee approves');
select test.expect_error($$select api.decide_press_release(pg_temp.rid('Synthetic library opens'), true)$$, 'PRESS_NOT_AWAITING_APPROVAL');
reset role;

-- ========================================================== DISTRIBUTION ==
select pg_temp.as_member(1); set role authenticated;
select test.expect_error($$select api.distribute_press_release(pg_temp.rid('Synthetic library opens'), current_date + 1)$$, 'PRESS_DATE_INVALID');
select api.distribute_press_release(pg_temp.rid('Synthetic library opens'), current_date, 'Sent to five outlets.');
select test.ok(pg_temp.status('Synthetic library opens') = 'distributed', 'press: the author marks it distributed');
select test.expect_error($$select api.withdraw_press_release(pg_temp.rid('Synthetic library opens'), 'Too late now.')$$, 'PRESS_CANNOT_WITHDRAW');

-- A second release, withdrawn before it goes out.
select api.save_press_release(null, 'Synthetic second release', 'Another synthetic summary.', 'https://example.org/draft3');
select api.withdraw_press_release(pg_temp.rid('Synthetic second release'), 'The event moved.');
select test.ok(pg_temp.status('Synthetic second release') = 'withdrawn', 'press: the author withdraws a draft');

-- ============================================================= COVERAGE ==
select test.expect_error($$select api.log_media_coverage('Synthetic Daily', current_date, 'https://example.org/story', 'glowing')$$, 'COVERAGE_TONE_INVALID');
select test.expect_error($$select api.log_media_coverage('Synthetic Daily', current_date, 'https://example.org/story', 'positive', pg_temp.rid('Synthetic second release'))$$, 'COVERAGE_RELEASE_INVALID');
select api.log_media_coverage('Synthetic Daily', current_date, 'https://example.org/story', 'positive', pg_temp.rid('Synthetic library opens'));
select test.ok((select count(*) from public.media_coverage) = 1, 'press: a PR member logs coverage of a distributed release');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-SM' and event_type = 'coverage.logged'),
               'press: Social Media is told about new coverage');

select pg_temp.as_member(4); set role authenticated;
select test.ok((select count(*) from public.media_coverage) = 1 and (select count(*) from public.press_releases) = 0,
               'press: Social Media reads coverage but not the releases');
select test.ok(jsonb_array_length(api.press_board() -> 'coverage') = 1 and jsonb_array_length(api.press_board() -> 'releases') = 0
           and api.press_access(), 'press: the board gives Social Media the coverage only');
select test.expect_error($$select api.log_media_coverage('Synthetic Weekly', current_date, 'https://example.org/s2', 'neutral')$$, 'PRESS_NOT_AUTHORISED');
reset role;

select pg_temp.as_member(2); set role authenticated;
select test.expect_error($$select api.remove_media_coverage((select coverage_id from public.media_coverage limit 1))$$, 'COVERAGE_NOT_FOUND');
reset role;
select pg_temp.as_member(1); set role authenticated;
select test.ok((api.press_board() -> 'releases' -> 0 ->> 'canSteer')::boolean and (api.press_board() ->> 'canWrite')::boolean,
               'press: the board tells the author what they may do');
select api.remove_media_coverage((select coverage_id from public.media_coverage limit 1));
select test.ok((select count(*) from public.media_coverage) = 0, 'press: whoever logged coverage can remove it');
reset role;

select pg_temp.as_member(8); set role authenticated;
select test.ok(not api.press_access(), 'press: an outsider has no Press page');
reset role;
