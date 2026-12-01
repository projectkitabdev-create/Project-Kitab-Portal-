-- =============================================================================
-- Migration 1500: read-only Member Registry export for the private Google Sheet.
--
-- Replaces MemberRegistry.gs's direct Firestore → Sheet writes. The Sheet's own Apps
-- Script (integrations/member-registry/MemberRegistrySync.gs) PULLS this export on a
-- timer and updates the "Master Registry" tab exactly as the old build did.
--
-- Least privilege: the script never holds the Supabase service_role key. It presents
-- a dedicated REGISTRY TOKEN that can only call api.member_registry_export. Only a hash
-- of the token is stored; tokens are created and revoked in the SQL Editor:
--     select app.create_member_registry_token('Master Registry sheet');   -- shown once
--     select app.revoke_member_registry_tokens();                          -- revoke all
-- Like the old module this never provisions, activates or changes anything: read only.
-- =============================================================================
create table app.member_registry_tokens (
  token_hash   text primary key,
  label        text not null check (length(label) between 3 and 100),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
revoke all on app.member_registry_tokens from public, anon, authenticated;

create or replace function app.create_member_registry_token(p_label text)
returns text language plpgsql volatile set search_path = '' as $$
declare v_token text := 'pkreg_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into app.member_registry_tokens (token_hash, label)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), app.clean_text(p_label, 3, 100, 'REGISTRY_TOKEN_LABEL_INVALID'));
  return v_token;   -- shown once; store it only in the Sheet's Apps Script properties
end $$;

create or replace function app.revoke_member_registry_tokens()
returns int language sql volatile set search_path = '' as $$
  with r as (update app.member_registry_tokens set revoked_at = now() where revoked_at is null returning 1) select count(*)::int from r
$$;
revoke all on function app.create_member_registry_token(text) from public, anon, authenticated;
revoke all on function app.revoke_member_registry_tokens() from public, anon, authenticated;

-- One row per member, with the fields memberRegistryUpsertSnapshot_ wrote.
create or replace function api.member_registry_export(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_hash text := encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
begin
  update app.member_registry_tokens set last_used_at = now() where token_hash = v_hash and revoked_at is null;
  if not found then raise exception using errcode = 'P0001', message = 'REGISTRY_NOT_AUTHORISED'; end if;
  return jsonb_build_object(
    'ok', true, 'schemaVersion', '2.0', 'generatedAt', now(),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'memberId', m.member_id, 'fullName', m.display_name, 'email', m.email_lower, 'memberType', m.member_type,
        'status', m.status, 'linked', m.auth_user_id is not null, 'joinedAt', m.linked_at,   -- no raw auth IDs leave the database
        'departmentIds', coalesce(d.ids, i.department_ids, '{}'),
        'primaryDepartmentId', coalesce(m.primary_department_id, i.primary_department_id, (coalesce(d.ids, i.department_ids))[1]),
        'primaryDepartmentName', (select name from public.departments where department_id =
                                  coalesce(m.primary_department_id, i.primary_department_id, (coalesce(d.ids, i.department_ids))[1])),
        'tier', coalesce(m.tier, i.tier),
        'invitationExpiresAt', i.expires_at,
        -- The old sync flagged these as 'Error' rows with a code in Data Quality Notes.
        'syncError', case
          when m.auth_user_id is not null and (u.id is null or lower(coalesce(u.email, '')) <> m.email_lower
               or not exists (select 1 from public.role_assignments ra where ra.member_id = m.member_id
                                and ra.role_code = 'regular_member' and ra.revoked_at is null) and m.status = 'active')
            then 'LINKED_IDENTITY_ACCESS_MISMATCH'
          when m.auth_user_id is null and m.status = 'active' then 'ACTIVE_MEMBER_MISSING_UID'
          when m.status = 'invited' and (i.status is distinct from 'invited') then 'INVITATION_RECORD_MISSING'
        end) order by m.member_id)
      from public.members m
      left join auth.users u on u.id = m.auth_user_id
      left join lateral (select array_agg(md.department_id order by md.department_id) as ids
                           from public.member_departments md where md.member_id = m.member_id) d on d.ids is not null
      left join lateral (select * from public.member_invitations x where x.member_id = m.member_id
                          order by x.created_at desc limit 1) i on true), '[]'::jsonb));
end $$;

-- The Sheet's script calls with the public anon key, so anon may use the api schema —
-- but ONLY this one function. Re-assert that no other api function is open to anon.
grant usage on schema api to anon;
revoke all on all functions in schema api from public, anon;
grant execute on function api.member_registry_export(text) to anon;
revoke all on function api.member_registry_export(text) from authenticated;
