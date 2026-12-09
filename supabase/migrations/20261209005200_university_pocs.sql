-- =============================================================================
-- Migration 5200: University POCs (spec: "University POCs" in docs/departments/volunteer-management.md).
--
-- A University POC is a Volunteer Management member who looks after one or more partner colleges.
--   * partners.university_poc_member_id: set on a college partner from stage 5 (where Volunteer
--     Management heads already see it), by a Volunteer Management head or a partner head.
--   * The POC reads the colleges they look after, and their contacts from stage 7 while open: the
--     same rule as Volunteer Management heads (owner, 9 Dec 2026). No other partner.
--   * api.university_partners(): the colleges by city with their POC, for VM heads, the register,
--     its heads and readers (every college from stage 5) and for each POC (their own).
-- =============================================================================

alter table public.partners add column university_poc_member_id text references public.members(member_id) on delete set null;
alter table public.partners add constraint partners_university_poc_college
  check (university_poc_member_id is null or kind = 'college');
create index partners_university_poc_idx on public.partners (university_poc_member_id) where university_poc_member_id is not null;

alter table public.partner_events drop constraint partner_events_kind_check;
alter table public.partner_events add constraint partner_events_kind_check
  check (kind in ('added', 'stage', 'handover', 'closed', 'reopened', 'capacity', 'agreement',
                  'mou_sent', 'mou_signed', 'launch', 'linked', 'edited', 'university_poc'));

-- A partner that stops being a college loses its POC, so editing the type never fails on the check.
create or replace function app.partner_clear_university_poc()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind <> 'college' then new.university_poc_member_id := null; end if;
  return new;
end $$;
create trigger partners_clear_university_poc before update of kind on public.partners
  for each row execute function app.partner_clear_university_poc();

-- Who can be a University POC: an active member of Volunteer Management.
create or replace function app.university_poc_member(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and exists (
    select 1 from public.members m join public.member_departments md on md.member_id = m.member_id
     where m.member_id = p_member and m.status = 'active' and md.department_id = any (app.partner_capacity_departments()))
$$;
revoke execute on function app.university_poc_member(text) from public, anon, authenticated;

-- Who assigns: Volunteer Management heads and partner heads.
create or replace function app.university_poc_lead(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.partner_capacity_head(p_member) or app.partner_head(p_member)
$$;
revoke execute on function app.university_poc_lead(text) from public, anon, authenticated;

-- The read rules from migration 4400, with the POC added.
create or replace function app.partner_can_read(p_partner text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partners p where p.partner_id = p_partner and (
           app.partner_register_member(app.current_member_id()) or app.partner_head(app.current_member_id())
        or app.has_role_group('partner_reader')
        or (app.partner_capacity_head(app.current_member_id())
            and (p.stage >= 5 or exists (select 1 from public.department_requests r
                                          where r.partner_id = p.partner_id
                                            and r.to_department_id = any (app.partner_capacity_departments()))))
        or (p.university_poc_member_id is not null and p.university_poc_member_id = app.current_member_id())))
$$;

create or replace function app.partner_can_read_contacts(p_partner text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partners p where p.partner_id = p_partner and (
           p.owner_member_id = app.current_member_id() or app.partner_head(app.current_member_id())
        or app.has_role_group('partner_reader')
        or ((app.partner_capacity_head(app.current_member_id())
             or (p.university_poc_member_id is not null and p.university_poc_member_id = app.current_member_id()))
            and p.stage >= 7 and p.closed_at is null)))
$$;

-- -----------------------------------------------------------------------------
-- Assign or clear a college's POC.
-- -----------------------------------------------------------------------------
create or replace function api.set_university_poc(p_partner_id text, p_member_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.partners; v_poc text; v_name text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.university_poc_lead(v_actor), 'UNIVERSITY_POC_NOT_AUTHORISED');
  select * into v from public.partners where partner_id = p_partner_id for update;
  perform app.require(found and app.partner_can_read(p_partner_id), 'PARTNER_NOT_FOUND');
  perform app.require(v.kind = 'college', 'UNIVERSITY_POC_NOT_COLLEGE');
  perform app.require(v.closed_at is null and v.stage >= 5, 'UNIVERSITY_POC_TOO_EARLY');
  v_poc := nullif(upper(btrim(coalesce(p_member_id, ''))), '');
  perform app.require(v_poc is null or app.university_poc_member(v_poc), 'UNIVERSITY_POC_INVALID');
  if v_poc is not distinct from v.university_poc_member_id then
    return jsonb_build_object('ok', true, 'unchanged', true);
  end if;
  update public.partners set university_poc_member_id = v_poc, updated_at = now() where partner_id = p_partner_id;
  select display_name into v_name from public.members where member_id = v_poc;
  perform app.partner_event(p_partner_id, 'university_poc', v_actor,
                            case when v_poc is null then 'University POC cleared' else 'University POC: ' || v_name end);
  if v_poc is not null and v_poc <> v_actor then
    perform app.notify(v_poc, 'partners', 'partner.university_poc', 'You look after a college',
                       'You are now the University POC for ' || left(v.name, 100) || ', ' || left(v.city, 60) || '.',
                       'drives', p_partner_id);
  end if;
  if v.university_poc_member_id is not null and v.university_poc_member_id <> v_actor then
    perform app.notify(v.university_poc_member_id, 'partners', 'partner.university_poc_ended', 'A college has a new POC',
                       'You no longer look after ' || left(v.name, 100) || '.', 'drives', p_partner_id);
  end if;
  return jsonb_build_object('ok', true, 'pocName', v_name);
end $$;

-- -----------------------------------------------------------------------------
-- The colleges and their POCs (the Volunteer Management view).
-- -----------------------------------------------------------------------------
create or replace function api.university_partners()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_all boolean;
begin
  v_all := app.partner_capacity_head(v_actor) or app.partner_head(v_actor) or app.partner_register_member(v_actor)
        or app.has_role_group('partner_reader');
  perform app.require(v_all or exists (select 1 from public.partners p where p.university_poc_member_id = v_actor),
                      'UNIVERSITY_POC_NOT_AUTHORISED');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'partnerId', p.partner_id, 'name', p.name, 'city', p.city, 'stage', p.stage,
             'ownerName', o.display_name, 'pocMemberId', p.university_poc_member_id, 'pocName', poc.display_name,
             'isMine', p.university_poc_member_id = v_actor,
             'nextStep', p.next_step, 'nextStepDue', p.next_step_due, 'lastContactOn', p.last_contact_on,
             'volunteersNeeded', p.volunteers_needed, 'preferredDays', p.preferred_days,
             'drivesDone', (select count(*) from public.drives d where d.partner_id = p.partner_id and d.status = 'completed'),
             'nextDriveAt', (select min(d.starts_at) from public.drives d
                              where d.partner_id = p.partner_id and d.starts_at > now() and d.status not in ('cancelled', 'completed')),
             'contacts', case when app.partner_can_read_contacts(p.partner_id) then
                           coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'role', c.role, 'phone', c.phone, 'email', c.email)
                                                      order by c.is_site_coordinator desc, c.name)
                                       from public.partner_contacts c where c.partner_id = p.partner_id), '[]') end)
           order by p.city, p.name)
      from public.partners p
      left join public.members o on o.member_id = p.owner_member_id
      left join public.members poc on poc.member_id = p.university_poc_member_id
     where p.kind = 'college' and p.closed_at is null
       and ((v_all and p.stage >= 5 and app.partner_can_read(p.partner_id)) or p.university_poc_member_id = v_actor)), '[]');
end $$;

-- Who can be picked as a POC (for the assign form): leads only.
create or replace function api.university_poc_candidates()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.university_poc_lead(v_actor), 'UNIVERSITY_POC_NOT_AUTHORISED');
  return coalesce((select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name) order by m.display_name)
                     from public.members m where app.university_poc_member(m.member_id)), '[]');
end $$;

revoke all on function api.set_university_poc(text, text), api.university_partners(), api.university_poc_candidates() from public, anon;
grant execute on function api.set_university_poc(text, text), api.university_partners(), api.university_poc_candidates() to authenticated;
