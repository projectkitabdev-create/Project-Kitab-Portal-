-- =============================================================================
-- "Check Buffer for accounts" failed on the live portal. Supabase refuses an UPDATE without a WHERE that
-- comes through the website (its safeupdate guard), even on a table with one row. The same three functions
-- as before, with the row named. tests/99_updates_name_rows.sql now looks for this in every function.
-- =============================================================================

create or replace function api.social_save_accounts(p_accounts jsonb, p_problem text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_problem is null then
    insert into public.social_accounts (channel_id, org_id, service, name, disconnected)
    select e ->> 'channelId', e ->> 'orgId', e ->> 'service', left(coalesce(nullif(btrim(e ->> 'name'), ''), initcap(e ->> 'service')), 120),
           coalesce((e ->> 'disconnected')::boolean, false)
      from jsonb_array_elements(coalesce(p_accounts, '[]')) e where e ->> 'service' in ('instagram', 'linkedin')
    on conflict (channel_id) do update set org_id = excluded.org_id, name = excluded.name, disconnected = excluded.disconnected, updated_at = now();
    update public.social_accounts a set disconnected = true, updated_at = now()
     where not a.disconnected and not exists (select 1 from jsonb_array_elements(coalesce(p_accounts, '[]')) e where e ->> 'channelId' = a.channel_id);
  end if;
  update public.social_connection set checked_at = now(), problem = left(p_problem, 300) where singleton;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.check_social_accounts()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.rate_limit('social_check', 20, interval '1 hour');
  perform app.require(app.member_in_group(v_actor, 'board'), 'SOCIAL_BOARD_ONLY');
  update public.social_connection set asked_at = now() where singleton;
  return jsonb_build_object('ok', true, 'asked', app.social_wake('accounts'));
end $$;

create or replace function api.social_note_problem(p_problem text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.social_connection set problem = left(p_problem, 300) where singleton;
  return jsonb_build_object('ok', true);
end $$;

-- The scan found the same mistake in two older functions: the switch that opens volunteer sign-up, and the
-- one the owner runs to take fundraising out of practice. Neither is switched on here.

create or replace function api.set_volunteer_signup(p_open boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.volunteer_access() = 'manage' or app.has_role_group('board'), 'VOLUNTEERS_NOT_AUTHORISED');
  perform app.require(p_open is not null, 'VOLUNTEER_DECISION_STALE');
  update public.volunteer_settings set signup_open = p_open where only_row;
  perform app.audit('volunteers', case when p_open then 'volunteers.signup_opened' else 'volunteers.signup_closed' end, null, null, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'signupOpen', p_open);
end $$;

create or replace function app.fundraising_go_live()
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require(not (select live from public.fundraising_config for update), 'FUNDRAISING_ALREADY_LIVE');
  delete from public.donor_enquiries where is_practice;
  update public.donors set merged_into = null where is_practice;
  delete from public.donors where is_practice;
  update public.fundraising_config set live = true, live_at = now() where only_row;
  perform app.audit('fundraising', 'fundraising.live', null, null, null, null);
end $$;
