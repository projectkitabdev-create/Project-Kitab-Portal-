-- =============================================================================
-- Migration 2400: owner decision of 2026-12-03. The Friday digest is emailed.
--
-- Free route, same pattern as the Member Registry export (migration 1500): an Apps Script
-- (integrations/friday-digest/FridayDigest.gs) runs every Friday afternoon on a Google
-- account, PULLS the digest with a DIGEST TOKEN that can only call api.friday_digest_mail,
-- and sends it with that account's mail quota. The script never holds the service_role key;
-- only a hash of the token is stored. Tokens are created and revoked in the SQL Editor:
--     select app.create_digest_token('Friday digest script');   -- shown once
--     select app.revoke_digest_tokens();                         -- revoke all
-- Recipients: the board (Executive Council, trustees, founders) and Integrated Operations.
-- =============================================================================
create table app.digest_tokens (
  token_hash   text primary key,
  label        text not null check (length(label) between 3 and 100),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
revoke all on app.digest_tokens from public, anon, authenticated;

create or replace function app.create_digest_token(p_label text)
returns text language plpgsql volatile set search_path = '' as $$
declare v_token text := 'pkdig_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into app.digest_tokens (token_hash, label)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), app.clean_text(p_label, 3, 100, 'DIGEST_TOKEN_LABEL_INVALID'));
  return v_token;   -- shown once; store it only in the script's Script Properties
end $$;

create or replace function app.revoke_digest_tokens()
returns int language sql volatile set search_path = '' as $$
  with r as (update app.digest_tokens set revoked_at = now() where revoked_at is null returning 1) select count(*)::int from r
$$;

-- The digest content, shared by the page (api.issue_digest) and the email (api.friday_digest_mail).
create or replace function app.issue_digest_data(p_week_end timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'weekStart', p_week_end - interval '7 days', 'weekEnd', p_week_end,
    'decisionsNeeded', coalesce((select jsonb_agg(jsonb_build_object('issueId', i.issue_id, 'title', i.title, 'departmentId', i.department_id,
                                   'departmentName', d.name, 'category', i.category, 'since', i.level_entered_at, 'tag', i.board_tag) order by i.level_entered_at)
                                 from public.issues i join public.departments d using (department_id)
                                 where i.status = 'open' and i.level = 'board'), '[]'),
    'settled', coalesce((select jsonb_agg(jsonb_build_object('issueId', i.issue_id, 'title', i.title, 'departmentId', i.department_id,
                           'departmentName', d.name, 'level', i.level, 'outcome', i.outcome, 'settledAt', i.settled_at) order by i.settled_at)
                         from public.issues i join public.departments d using (department_id)
                         where i.status = 'settled' and i.settled_at >= p_week_end - interval '7 days' and i.settled_at < p_week_end), '[]'),
    'open', coalesce((select jsonb_agg(jsonb_build_object('issueId', i.issue_id, 'title', i.title, 'departmentId', i.department_id,
                        'departmentName', d.name, 'level', i.level, 'raisedAt', i.raised_at,
                        'overdue', i.level_entered_at < p_week_end - interval '48 hours') order by i.raised_at)
                      from public.issues i join public.departments d using (department_id)
                      where i.status = 'open' and i.level <> 'board'), '[]'),
    'unauthorised', (select count(*) from public.issues where board_tag = 'unauthorised'
                       and board_tagged_at >= p_week_end - interval '7 days' and board_tagged_at < p_week_end),
    'raised', (select count(*) from public.issues where raised_at >= p_week_end - interval '7 days' and raised_at < p_week_end),
    'respondedIn24h', (select count(*) from public.issues where raised_at >= p_week_end - interval '7 days' and raised_at < p_week_end
                          and first_response_at is not null and first_response_at <= raised_at + interval '24 hours'))
$$;

create or replace function api.issue_digest(p_week_end timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.has_role('integrated_operations') or app.is_board(), 'ISSUE_DIGEST_NOT_AUTHORISED');
  return app.issue_digest_data(coalesce(p_week_end, now()));
end $$;

-- Called by the Friday digest script with its token: the digest plus who it goes to.
create or replace function api.friday_digest_mail(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_hash text := encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex'); v_to jsonb;
begin
  update app.digest_tokens set last_used_at = now() where token_hash = v_hash and revoked_at is null;
  if not found then raise exception using errcode = 'P0001', message = 'DIGEST_NOT_AUTHORISED'; end if;
  select coalesce(jsonb_agg(distinct m.email_lower), '[]') into v_to
  from public.role_assignments ra join public.members m on m.member_id = ra.member_id
  where ra.revoked_at is null and m.status = 'active' and m.email_lower is not null
    and ra.role_code in ('executive_council', 'managing_trustee', 'integrated_operations', 'integrated_operations_director');
  perform app.audit('issues', 'issue.digest_mailed', null, null, null, 'Friday digest pulled for email', jsonb_build_object('recipients', jsonb_array_length(v_to)));
  return jsonb_build_object('ok', true, 'generatedAt', now(), 'recipients', v_to, 'digest', app.issue_digest_data(now()));
end $$;

revoke all on function app.create_digest_token(text) from public, anon, authenticated;
revoke all on function app.revoke_digest_tokens() from public, anon, authenticated;
revoke all on function app.issue_digest_data(timestamptz) from public, anon, authenticated;
revoke all on function api.issue_digest(timestamptz) from public, anon;
grant execute on function api.issue_digest(timestamptz) to authenticated;
-- The script calls with the public anon key: anon may call this one function and the registry export only.
revoke all on function api.friday_digest_mail(text) from public, authenticated;
grant execute on function api.friday_digest_mail(text) to anon;
