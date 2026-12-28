-- Website blog: who writes, who publishes, and what the public can see. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1
grant select on storage.objects to anon;  -- as on the live service: the row rules decide
insert into public.divisions (division_id, name) values ('mvc', 'Media') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('mvc', 'content_writing', 'Content Writing', 'active'),
  ('mvc', 'social_media_marketing', 'Social Media Marketing', 'active'), ('mvc', 'graphic_design', 'Graphic Design', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
  select ('97259725-0000-0000-0000-00000000000' || n)::uuid, 'bl' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 9) n;
create temp table who (n int, code text, dept text);
insert into who values (1, 'WRITER', 'content_writing'), (2, 'OTHER', 'content_writing'), (3, 'HEAD', 'content_writing'), (4, 'HEADTWO', 'content_writing'),
  (5, 'SOCIAL', 'social_media_marketing'), (6, 'DESIGN', 'graphic_design'), (7, 'BOARD', null);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
  select 'PK-BL-' || code, ('97259725-0000-0000-0000-00000000000' || n)::uuid, 'Synthetic ' || code, 'bl' || n || '@example.org',
         case when n in (3, 4, 7) then 'appointed_role' else 'regular_member' end, 'active', case when n in (3, 4, 7) then null else 'tier_1' end, dept from who;
insert into public.member_departments (member_id, department_id) select 'PK-BL-' || code, dept from who where dept is not null;
insert into public.role_assignments (member_id, role_code) select 'PK-BL-' || code, 'regular_member' from who;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-BL-HEAD', 'department_manager', 'content_writing'), ('PK-BL-BOARD', 'executive_council', null);

create function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claims', '{"sub":"97259725-0000-0000-0000-00000000000' || n || '"}', false) $$;
create function pg_temp.photo(p_blog text, p_c text) returns text language sql as $$ select p_blog || '/00000000-0000-0000-0000-00000000000' || p_c || '.webp' $$;
-- A complete blog, with anything in p_more changed.
create function pg_temp.full(p_blog text, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('title', 'Synthetic play', 'summary', 'A synthetic summary of a blog.', 'slug', 'synthetic-play', 'coverPath', pg_temp.photo(p_blog, 'a'),
    'coverAlt', 'Synthetic cover', 'showsPeople', 'none', 'sources', '[{"url": "https://example.org/a", "title": "A source"}]'::jsonb,
    'body', '[{"t":"p","c":[{"x":"Four synthetic "},{"x":"words","b":true},{"x":" here"}]}]'::jsonb) || p_more $$;
create function pg_temp.rev(p text) returns int language sql security definer as $$ select rev from public.blogs where blog_id = p $$;
create function pg_temp.stage(p text) returns text language sql security definer as $$ select stage from public.blogs where blog_id = p $$;
create function pg_temp.notices(p text, e text) returns int language sql security definer as $$ select count(*)::int from public.notifications where recipient_member_id = 'PK-BL-' || p and event_type = e $$;
create function pg_temp.save(p text, p_more jsonb default '{}') returns jsonb language sql as $$ select api.blog_save(p, pg_temp.rev(p), pg_temp.full(p, p_more)) $$;
create function pg_temp.upload(p text, c text) returns void language sql as $$ insert into storage.objects (bucket_id, name) values ('blog-photos', pg_temp.photo(p, c)) $$;

-- ======================================================================= WHO
set role authenticated;
select pg_temp.be(1); select test.ok(api.blog_access(), 'blog: a Content Writing member has the page');
select pg_temp.be(5); select test.ok(api.blog_access(), 'blog: Social Media has the page');
select test.expect_error($$select api.blog_start('Synthetic social')$$, 'BLOG_NOT_AUTHORISED');
select pg_temp.be(7); select test.ok(api.blog_access(), 'blog: the board has the page');
select test.expect_error($$select api.blog_start('Synthetic board')$$, 'BLOG_NOT_AUTHORISED');
select pg_temp.be(6); select test.ok(not api.blog_access(), 'blog: another department does not');
select test.expect_error('select api.blog_desk()', 'BLOG_NOT_AUTHORISED');
select test.expect_error($$select api.blog_start('Synthetic outsider')$$, 'BLOG_NOT_AUTHORISED');

-- ===================================================================== DRAFT
select pg_temp.be(1);
select test.expect_error($$select api.blog_start('abc')$$, 'BLOG_TITLE_INVALID');
select api.blog_start('Synthetic play') ->> 'blogId' as b \gset
select test.expect_error('select * from public.blogs', 'permission denied');
select test.expect_error('select * from public.blog_versions', 'permission denied');
select test.expect_error($$update public.blogs set stage = 'published'$$, 'permission denied');
select test.expect_error(format('select pg_temp.save(%L)', :'b'), 'PHOTO_NOT_UPLOADED');
select pg_temp.upload(:'b', 'a');
select test.ok((pg_temp.save(:'b') ->> 'words')::int = 4, 'blog: words are counted across bold and plain text');
select test.expect_error(format('select api.blog_save(%L, 1, pg_temp.full(%L))', :'b', :'b'), 'BLOG_CHANGED_ELSEWHERE');
select test.expect_error(format('select pg_temp.save(%L, %L)', :'b', '{"slug": "Not An Address"}'), 'BLOG_ADDRESS_INVALID');
select test.expect_error(format('select pg_temp.save(%L, %L)', :'b', '{"coverPath": "BLG-OTHER/00000000-0000-0000-0000-00000000000a.webp"}'), 'PHOTO_PATH_INVALID');
select test.expect_error(format('select pg_temp.save(%L, %L)', :'b', '{"body": [{"t": "script", "c": [{"x": "a"}]}]}'), 'BLOG_TEXT_INVALID');
select test.expect_error(format('select pg_temp.save(%L, %L)', :'b', '{"body": [{"t": "p", "c": [{"x": "a", "a": "javascript:alert(1)"}]}]}'), 'BLOG_LINK_INVALID');
select test.expect_error(format('select pg_temp.save(%L, %L)', :'b', '{"sources": [{"url": "data:text/html,x"}]}'), 'BLOG_LINK_INVALID');
select pg_temp.save(:'b', '{"body": [{"t":"p","onclick":"x","c":[{"x":"Safe","style":"x"}]},{"t":"p","c":[{"x":"  "}]}]}');
select test.ok(api.blog_open(:'b') -> 'body' = '[{"t":"p","c":[{"x":"Safe"}]}]'::jsonb, 'blog: unknown parts and empty lines are dropped');

-- Nobody but the writer, the heads and the board knows about a draft.
select pg_temp.be(2);
select test.ok(api.blog_desk() -> 'blogs' = '[]'::jsonb, 'blog: another writer does not see a draft');
select test.expect_error(format('select api.blog_open(%L)', :'b'), 'BLOG_NOT_FOUND');
select test.expect_error(format('select pg_temp.save(%L)', :'b'), 'BLOG_NOT_FOUND');
select test.expect_error(format('select pg_temp.upload(%L, ''b'')', :'b'), 'row-level security');
select test.ok((select count(*) from storage.objects where bucket_id = 'blog-photos') = 0, 'blog: another writer does not see a draft''s photo');
select pg_temp.be(5); select test.expect_error(format('select api.blog_open(%L)', :'b'), 'BLOG_NOT_FOUND');
select pg_temp.be(3); select test.ok(jsonb_array_length(api.blog_desk() -> 'blogs') = 1, 'blog: a head sees every draft');
select pg_temp.be(7); select test.ok(api.blog_open(:'b') ->> 'stage' = 'draft', 'blog: the board reads a draft');
select test.expect_error(format('select pg_temp.save(%L)', :'b'), 'BLOG_NOT_OPEN_TO_CHANGE');
set role anon; select set_config('request.jwt.claims', '', false);
select test.ok(api.blog_list() = '[]'::jsonb and api.blog_page('synthetic-play') is null, 'blog: the public sees no draft');
select test.ok((select count(*) from storage.objects where bucket_id = 'blog-photos') = 0, 'blog: nor its photo');
select test.expect_error('select api.blog_desk()', 'permission denied');
select test.expect_error(format('select api.blog_open(%L)', :'b'), 'permission denied');
select test.expect_error('select app.blog_tick()', 'permission denied');
set role authenticated;

-- ====================================================================== SEND
select pg_temp.be(1);
select pg_temp.save(:'b', '{"summary": ""}');       select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), true)', :'b', :'b'), 'BLOG_SUMMARY_REQUIRED');
select pg_temp.save(:'b', '{"body": []}');          select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), true)', :'b', :'b'), 'BLOG_TEXT_REQUIRED');
select pg_temp.save(:'b', '{"coverPath": null}');   select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), true)', :'b', :'b'), 'BLOG_COVER_REQUIRED');
select pg_temp.save(:'b', '{"coverAlt": ""}');      select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), true)', :'b', :'b'), 'BLOG_PHOTO_WORDS_REQUIRED');
select pg_temp.save(:'b', '{"showsPeople": null}'); select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), true)', :'b', :'b'), 'BLOG_PEOPLE_REQUIRED');
select pg_temp.save(:'b', '{"sources": []}');       select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), true)', :'b', :'b'), 'BLOG_SOURCES_REQUIRED');
select pg_temp.save(:'b', '{"slug": ""}');          select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), true)', :'b', :'b'), 'BLOG_ADDRESS_INVALID');
select pg_temp.save(:'b', '{"showsPeople": "adults"}');
select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), false)', :'b', :'b'), 'BLOG_OWN_WORK_REQUIRED');
select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), true)', :'b', :'b'), 'BLOG_ADULTS_CONSENT_REQUIRED');
select test.expect_error(format('select api.blog_publish(%L, pg_temp.rev(%L))', :'b', :'b'), 'BLOG_OWN_BLOG');
select pg_temp.upload(:'b', 'c');
select test.ok(api.blog_send(:'b', pg_temp.rev(:'b'), true, true) -> 'unused' = jsonb_build_array(pg_temp.photo(:'b', 'c')), 'blog: sending names the photo nothing uses');
delete from storage.objects where name = pg_temp.photo(:'b', 'c');
delete from storage.objects where name = pg_temp.photo(:'b', 'a');
select test.ok((select array_agg(name) from storage.objects where bucket_id = 'blog-photos') = array[pg_temp.photo(:'b', 'a')], 'blog: only the unused photo can be deleted');
select test.ok(pg_temp.notices('HEAD', 'blog.review') = 1 and pg_temp.notices('BOARD', 'blog.review') = 0, 'blog: the head is told, the board is not');
select test.expect_error(format('select pg_temp.save(%L)', :'b'), 'BLOG_NOT_OPEN_TO_CHANGE');
select api.blog_take_back(:'b'); select test.ok(pg_temp.stage(:'b') = 'draft', 'blog: the writer can take it back');
select test.ok(api.blog_open(:'b') ->> 'consentAt' is not null, 'blog: an agreement stays while the photos do');
select pg_temp.save(:'b', '{"showsPeople": "children"}');
select test.ok(api.blog_open(:'b') ->> 'consentAt' is null, 'blog: other people in the photos clear the agreement');
select api.blog_send(:'b', pg_temp.rev(:'b'), true);

-- An address already taken.
select api.blog_start('Synthetic twin') ->> 'blogId' as twin \gset
select pg_temp.upload(:'twin', 'a'); select pg_temp.save(:'twin');
select test.expect_error(format('select api.blog_send(%L, pg_temp.rev(%L), true)', :'twin', :'twin'), 'BLOG_ADDRESS_TAKEN');
select api.blog_drop(:'twin'); select test.ok(pg_temp.stage(:'twin') = 'dropped', 'blog: a draft can be dropped');

-- ==================================================================== DECIDE
select pg_temp.be(2); select test.expect_error(format('select api.blog_publish(%L, pg_temp.rev(%L))', :'b', :'b'), 'BLOG_HEADS_ONLY');
select test.expect_error(format('select api.blog_send_back(%L, ''Synthetic note'')', :'b'), 'BLOG_HEADS_ONLY');
select pg_temp.be(7); select test.expect_error(format('select api.blog_publish(%L, pg_temp.rev(%L))', :'b', :'b'), 'BLOG_HEADS_ONLY');
select pg_temp.be(3);
select test.expect_error(format('select api.blog_send_back(%L, '''')', :'b'), 'BLOG_NOTE_INVALID');
select api.blog_send_back(:'b', 'Add a synthetic example.');
select test.ok(pg_temp.stage(:'b') = 'draft' and pg_temp.notices('WRITER', 'blog.sent_back') = 1, 'blog: a head sends it back and the writer is told');
select pg_temp.be(1); select test.ok(api.blog_open(:'b') ->> 'lastNote' = 'Add a synthetic example.' and (api.blog_desk() #>> '{blogs,0,sentBack}')::boolean, 'blog: the writer reads the note');
select api.blog_send(:'b', pg_temp.rev(:'b'), true);
select pg_temp.be(3);
select test.expect_error(format('select api.blog_publish(%L, pg_temp.rev(%L))', :'b', :'b'), 'BLOG_CHILDREN_CONSENT_REQUIRED');
select test.expect_error(format('select api.blog_publish(%L, pg_temp.rev(%L), null, true)', :'b', :'b'), 'BLOG_CONSENT_NOTE_REQUIRED');
select test.expect_error(format('select api.blog_publish(%L, 1, null, true, ''Synthetic folder'')', :'b'), 'BLOG_CHANGED_ELSEWHERE');
select test.expect_error(format('select api.blog_publish(%L, pg_temp.rev(%L), now() - interval ''1 minute'', true, ''Synthetic folder'')', :'b', :'b'), 'BLOG_TIME_INVALID');

-- Scheduled: Social Media sees it coming, the public does not.
select api.blog_publish(:'b', pg_temp.rev(:'b'), now() + interval '1 day', true, 'Synthetic folder');
select test.expect_error(format('select pg_temp.save(%L)', :'b'), 'BLOG_NOT_OPEN_TO_CHANGE');
select pg_temp.be(5);
select test.ok(api.blog_open(:'b') ->> 'stage' = 'scheduled' and api.blog_open(:'b') ->> 'consentNote' is null, 'blog: Social Media reads a scheduled blog, not the consent note');
select test.ok((select count(*) from storage.objects where bucket_id = 'blog-photos') = 1, 'blog: and sees its photo');
select pg_temp.be(2); select test.expect_error(format('select api.blog_open(%L)', :'b'), 'BLOG_NOT_FOUND');
select pg_temp.be(1); select test.expect_error(format('select api.blog_take_back(%L)', :'b'), 'BLOG_HEADS_ONLY');
reset role;
select test.ok(app.blog_tick() = 0 and api.blog_page('synthetic-play') is null, 'blog: nothing goes out early');
update public.blogs set publish_at = now() - interval '1 minute' where blog_id = :'b';
select set_config('request.jwt.claims', '', false);
select test.ok(app.blog_tick() = 1 and app.blog_tick() = 0, 'blog: it goes out once, when it is due');
select test.ok(pg_temp.notices('WRITER', 'blog.published') = 1, 'blog: the writer is told it is published');

-- ==================================================================== PUBLIC
set role anon;
select test.ok(api.blog_page('synthetic-play') ->> 'title' = 'Synthetic play' and jsonb_array_length(api.blog_list()) = 1, 'blog: the public reads it');
select test.ok(api.blog_page('synthetic-play') ->> 'by' = 'Project Kitab', 'blog: with no name unless the writer chose one');
select test.ok((api.blog_page('synthetic-play')::text || api.blog_list()::text) !~* 'PK-BL|consent|folder|WRITER|example.org', 'blog: no id, consent note, name or hidden source');
select test.ok((select count(*) from storage.objects where bucket_id = 'blog-photos') = 1, 'blog: the public sees its photo');
set role authenticated;
select pg_temp.be(3); select test.expect_error(format('select api.blog_set_name(%L, ''full'')', :'b'), 'BLOG_NAME_NOT_YOURS');
select pg_temp.be(1); select api.blog_set_name(:'b', 'first');
set role anon; select test.ok(api.blog_page('synthetic-play') ->> 'by' = 'Synthetic', 'blog: the writer can show a first name'); set role authenticated;
select pg_temp.be(2); select test.ok(api.blog_open(:'b') ->> 'stage' = 'published' and not (api.blog_open(:'b') ->> 'canEdit')::boolean, 'blog: another writer reads it once published');

-- =================================================================== CORRECT
select test.expect_error(format('select api.blog_correct(%L)', :'b'), 'BLOG_NOT_AUTHORISED');
select pg_temp.be(1); select api.blog_correct(:'b'); select pg_temp.upload(:'b', 'd');
select pg_temp.save(:'b', jsonb_build_object('title', 'Synthetic second', 'slug', 'another-address', 'showsPeople', 'children', 'coverPath', pg_temp.photo(:'b', 'd')));
select test.ok(api.blog_open(:'b') ->> 'slug' = 'synthetic-play', 'blog: the address stays the same for good');
select pg_temp.be(2); select test.ok(api.blog_open(:'b') ->> 'title' = 'Synthetic play' and api.blog_desk() #>> '{blogs,0,title}' = 'Synthetic play', 'blog: other writers still see what is live');
set role anon;
select test.ok(api.blog_page('synthetic-play') ->> 'title' = 'Synthetic play', 'blog: the live one stays until a head publishes');
select test.ok((select array_agg(name) from storage.objects where bucket_id = 'blog-photos') = array[pg_temp.photo(:'b', 'a')], 'blog: a new photo is private until then');
set role authenticated; select pg_temp.be(1); select api.blog_send(:'b', pg_temp.rev(:'b'), true);
select pg_temp.be(3); select api.blog_publish(:'b', pg_temp.rev(:'b'), null, true, 'Synthetic folder two');
set role anon;
select test.ok(api.blog_page('synthetic-play') ->> 'title' = 'Synthetic second', 'blog: then the new version shows');
select test.ok((select array_agg(name) from storage.objects where bucket_id = 'blog-photos') = array[pg_temp.photo(:'b', 'd')], 'blog: and the old photo is private again');
set role authenticated; select pg_temp.be(1);
select api.blog_correct(:'b'); select pg_temp.save(:'b', '{"title": "Synthetic mistake"}'); select api.blog_drop(:'b');
select test.ok(api.blog_open(:'b') ->> 'title' = 'Synthetic second' and pg_temp.stage(:'b') = 'published', 'blog: dropping changes brings back the live version');

-- ================================================================= TAKE DOWN
select test.expect_error(format('select api.blog_take_down(%L, ''Synthetic reason'')', :'b'), 'BLOG_HEADS_ONLY');
select pg_temp.be(7); select test.expect_error(format('select api.blog_take_down(%L, '''')', :'b'), 'BLOG_NOTE_INVALID');
select api.blog_take_down(:'b', 'Synthetic reason');
select test.ok(pg_temp.notices('WRITER', 'blog.taken_down') = 1 and pg_temp.notices('HEAD', 'blog.taken_down') = 1, 'blog: the writer and the heads hear why');
set role anon;
select test.ok(api.blog_page('synthetic-play') is null and api.blog_list() = '[]'::jsonb, 'blog: a taken-down blog stops answering');
select test.ok((select count(*) from storage.objects where bucket_id = 'blog-photos') = 0, 'blog: and so do its photos');
set role authenticated; select pg_temp.be(5); select test.expect_error(format('select api.blog_open(%L)', :'b'), 'BLOG_NOT_FOUND');
select pg_temp.be(1); select api.blog_correct(:'b'); select api.blog_send(:'b', pg_temp.rev(:'b'), true);
select pg_temp.be(3); select api.blog_publish(:'b', pg_temp.rev(:'b'), null, true, 'Synthetic folder');
-- Taken down while a correction is scheduled: nothing may bring it back by itself.
select api.blog_correct(:'b'); select api.blog_send(:'b', pg_temp.rev(:'b'), true);
select api.blog_publish(:'b', pg_temp.rev(:'b'), now() + interval '1 hour', true, 'Synthetic folder');
select api.blog_take_down(:'b', 'Synthetic again'); select test.ok(pg_temp.stage(:'b') = 'draft', 'blog: taking it down cancels a scheduled correction');

-- ============================================================ A HEAD'S OWN BLOG
select api.blog_start('Synthetic head blog') ->> 'blogId' as h \gset
select pg_temp.upload(:'h', 'a'); select pg_temp.save(:'h', '{"slug": "synthetic-head"}'); select api.blog_send(:'h', pg_temp.rev(:'h'), true);
select test.ok(pg_temp.notices('BOARD', 'blog.review') = 1, 'blog: with one head, the board is asked to publish the head''s own');
select test.expect_error(format('select api.blog_publish(%L, pg_temp.rev(%L))', :'h', :'h'), 'BLOG_OWN_BLOG');
reset role; insert into public.role_assignments (member_id, role_code, department_id) values ('PK-BL-HEADTWO', 'department_manager', 'content_writing'); set role authenticated;
select pg_temp.be(7); select test.expect_error(format('select api.blog_publish(%L, pg_temp.rev(%L))', :'h', :'h'), 'BLOG_HEADS_ONLY');
reset role; update public.role_assignments set revoked_at = now(), revoked_by_member_id = 'PK-BL-BOARD' where member_id = 'PK-BL-HEADTWO' and role_code = 'department_manager'; set role authenticated;
select pg_temp.be(7); select api.blog_publish(:'h', pg_temp.rev(:'h'));
select test.ok(pg_temp.stage(:'h') = 'published', 'blog: the board publishes it only while there is no other head');
reset role;
select test.ok((select count(*) from public.blog_versions where blog_id = :'b') = 3, 'blog: every published version is kept');
