-- =============================================================================
-- Migration 2100: owner decision of 2026-12-03 (third round). The member is also told
-- when they are taken off the no-show list, with the reason. Rules are unchanged from 2000.
-- =============================================================================

create or replace function api.remove_from_no_show_list(p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text;
begin
  perform app.require(app.can_manage_no_show_list(p_member_id), 'NO_SHOW_LIST_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 500, 'NO_SHOW_REASON_REQUIRED');
  update public.no_show_list set removed_at = now(), removed_by_member_id = v_actor, removal_reason = v_reason
   where member_id = p_member_id and removed_at is null;
  perform app.require(found, 'NO_SHOW_NOT_LISTED');
  perform app.audit('drives', 'drive.no_show_list_removed', p_member_id, p_member_id, null, v_reason, '{}');
  perform app.notify(p_member_id, 'drives', 'drive.no_show_unlisted', 'You’re off the no-show list',
                     'You were taken off the no-show list. Reason: ' || left(v_reason, 200)
                       || ' Drive POCs no longer see it on their register.',
                     'drives', null, 'normal');
  return jsonb_build_object('ok', true);
end $$;
