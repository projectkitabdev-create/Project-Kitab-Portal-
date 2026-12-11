-- =============================================================================
-- Bulk invite (HR feature, 11 Dec 2026)
-- -----------------------------------------------------------------------------
-- docs/departments/human-resources.md, "Bulk invite": whoever can invite one member
-- (hr.members.manage) can invite up to 40 at once. Every row goes through the single-invite
-- function api.admin_create_invitation, so the checks, the 40-a-day invitation limit and the
-- per-invite audit entry are exactly the same. One bad row never stops the others: each row
-- runs in its own savepoint and comes back as invited, reissued or skipped with a code.
-- No new table, no new role and no change to who can read member data.
-- =============================================================================

create or replace function api.admin_bulk_create_invitations(p_rows jsonb, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_reason text; v_row jsonb; v_i int := 0; v_email text; v_depts text[]; v_primary text;
  v_seen text[] := '{}'; v_res jsonb; v_code text; v_results jsonb := '[]'::jsonb;
  v_invited int := 0; v_reissued int := 0; v_skipped int := 0;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- the batch; each row also counts as an invitation
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  perform app.require(jsonb_typeof(p_rows) = 'array' and jsonb_array_length(p_rows) between 1 and 40, 'ADMIN_BULK_SIZE_INVALID');

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1; v_code := null; v_res := null;
    if jsonb_typeof(v_row) <> 'object' or jsonb_typeof(v_row -> 'departmentIds') is distinct from 'array' then
      v_code := 'ADMIN_BULK_ROW_INVALID';
    else
      v_email := lower(btrim(coalesce(v_row ->> 'email', '')));
      v_depts := array(select jsonb_array_elements_text(v_row -> 'departmentIds'));
      v_primary := coalesce(nullif(v_row ->> 'primaryDepartmentId', ''), v_depts[1]);
      if v_email <> '' and v_email = any (v_seen) then
        v_code := 'ADMIN_BULK_DUPLICATE_ROW';
      else
        v_seen := v_seen || v_email;
        begin
          v_res := api.admin_create_invitation(v_row ->> 'name', v_email, v_row ->> 'tier', v_depts, v_primary, v_reason);
        exception
          when raise_exception then v_code := sqlerrm;
          when unique_violation then v_code := 'ADMIN_INVITATION_ALREADY_EXISTS';
        end;
      end if;
    end if;

    if v_code is null then
      if (v_res ->> 'reissued')::boolean then v_reissued := v_reissued + 1; else v_invited := v_invited + 1; end if;
      v_results := v_results || jsonb_build_object('row', v_i, 'status', case when (v_res ->> 'reissued')::boolean then 'reissued' else 'invited' end,
                                                   'memberId', v_res ->> 'memberId');
    else
      v_skipped := v_skipped + 1;
      v_results := v_results || jsonb_build_object('row', v_i, 'status', 'skipped', 'code', v_code);
    end if;
  end loop;

  perform app.audit('administration', 'admin.members_bulk_invited', null, null, null, v_reason,
                    jsonb_build_object('rows', v_i, 'invited', v_invited, 'reissued', v_reissued, 'skipped', v_skipped));
  return jsonb_build_object('ok', true, 'invited', v_invited, 'reissued', v_reissued, 'skipped', v_skipped, 'results', v_results);
end $$;

revoke all on function api.admin_bulk_create_invitations(jsonb, text) from public, anon;
grant execute on function api.admin_bulk_create_invitations(jsonb, text) to authenticated;
