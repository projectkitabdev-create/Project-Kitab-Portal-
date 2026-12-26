-- =============================================================================
-- The public donation page, part 4a: its state and Contact us. Spec: docs/departments/fundraising.md.
--
--   closed    visitors see "not open yet". This is how it starts.
--   contact   visitors see who we are and can send a question. Needs the desk open to real donors (gate A).
--   (open, for contributions, arrives with part 4b.)
--
-- Visitors read one function and write nothing themselves: a question goes through the "give" Edge
-- Function, which checks the bot test and calls api.give_enquiry, which only the server may call.
-- =============================================================================

create table public.give_page (
  only_row     boolean primary key default true check (only_row),
  state        text not null default 'closed' check (state in ('closed', 'contact')),
  legal_name   text check (length(legal_name) between 2 and 160),
  registration text check (length(registration) <= 120),
  address      text check (length(address) <= 400),
  contact_person text check (length(contact_person) <= 120),
  contact_email  text check (length(contact_email) <= 200),
  bot_site_key   text check (length(bot_site_key) <= 100),
  changed_by_member_id text references public.members(member_id) on delete set null,
  changed_at   timestamptz not null default now()
);
insert into public.give_page default values;

-- One row for each question sent, to limit how fast they can arrive. Kept for a day.
create table public.give_hits (bucket text not null, at timestamptz not null default now());
create index give_hits_bucket on public.give_hits (bucket, at);

alter table public.give_page enable row level security;
alter table public.give_hits enable row level security;
revoke all on public.give_page, public.give_hits from public, anon, authenticated;

-- What anyone may read. While closed, nothing but the fact that it is closed.
create or replace function api.give_public()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p.state = 'closed' then jsonb_build_object('state', 'closed')
    else jsonb_build_object('state', p.state, 'legalName', p.legal_name, 'registration', p.registration, 'address', p.address,
                            'contactPerson', p.contact_person, 'contactEmail', p.contact_email, 'botSiteKey', p.bot_site_key) end
    from public.give_page p
$$;

-- For the portal, and the gate for the preview.
create or replace function api.give_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  return (select jsonb_build_object('state', p.state, 'legalName', p.legal_name, 'registration', p.registration, 'address', p.address,
            'contactPerson', p.contact_person, 'contactEmail', p.contact_email, 'botSiteKey', p.bot_site_key,
            'deskLive', (select c.live from public.fundraising_config c), 'canChange', app.finance_council(v_actor)) from public.give_page p);
end $$;

create or replace function api.set_give_page(p_state text, p_legal_name text, p_registration text, p_address text,
                                             p_contact_person text, p_contact_email text, p_bot_site_key text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
        v_name text := nullif(btrim(coalesce(p_legal_name, '')), ''); v_address text := nullif(btrim(coalesce(p_address, '')), '');
        v_email text := nullif(lower(btrim(coalesce(p_contact_email, ''))), ''); v_key text := nullif(btrim(coalesce(p_bot_site_key, '')), '');
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.finance_council(v_actor), 'FINANCE_COUNCIL_ONLY');
  perform app.require(coalesce(p_state in ('closed', 'contact'), false), 'GIVE_STATE_INVALID');
  perform app.require(v_email is null or v_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$', 'DONOR_EMAIL_INVALID');
  if p_state = 'contact' then
    perform app.require((select c.live from public.fundraising_config c), 'GIVE_DESK_NOT_LIVE');
    perform app.require(v_name is not null and v_address is not null and v_email is not null and v_key is not null, 'GIVE_FACTS_REQUIRED');
  end if;
  update public.give_page set state = p_state, legal_name = v_name, registration = nullif(btrim(coalesce(p_registration, '')), ''), address = v_address,
         contact_person = nullif(btrim(coalesce(p_contact_person, '')), ''), contact_email = v_email, bot_site_key = v_key,
         changed_by_member_id = v_actor, changed_at = now() where only_row;
  perform app.audit('fundraising', 'give.page_' || p_state, null, v_actor, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- A visitor's question. Server only: the Edge Function has already checked the bot test.
create or replace function api.give_enquiry(p_topic text, p_name text, p_contact text, p_message text, p_ip_hash text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_contact text := btrim(coalesce(p_contact, '')); v_email text; v_phone text; c record; v_id text; v_holidays date[] := '{}';
        v_ip text := 'ip:' || left(coalesce(p_ip_hash, ''), 64); v_who text;
begin
  perform app.require((select p.state <> 'closed' from public.give_page p), 'GIVE_CLOSED');
  perform app.require(coalesce(p_topic in ('question', 'company', 'books', 'receipt', 'details', 'other'), false), 'ENQUIRY_TOPIC_INVALID');
  if position('@' in v_contact) > 0 then v_email := v_contact; else v_phone := v_contact; end if;
  select * into c from app.donor_contact_clean(v_email, v_phone);
  perform app.require(c.email is not null or c.phone is not null, 'ENQUIRY_CONTACT_REQUIRED');
  v_who := 'who:' || md5(coalesce(c.email, c.phone));
  delete from public.give_hits where at < now() - interval '1 day';
  perform app.require((select count(*) from public.give_hits h where h.bucket = v_ip and h.at > now() - interval '1 hour') < 5
                  and (select count(*) from public.give_hits h where h.bucket = v_who and h.at > now() - interval '1 hour') < 3, 'GIVE_TOO_MANY');
  perform app.require((select count(*) from public.give_hits h where h.bucket = 'all') < 200, 'GIVE_FULL_TODAY');
  insert into public.give_hits (bucket) values (v_ip), (v_who), ('all');
  -- Finished questions from people who never contributed are kept for 24 months (F9).
  delete from public.donor_enquiries where donor_id is null and status <> 'open' and created_at < now() - interval '24 months';
  insert into public.donor_enquiries (topic, name, message, email, phone, due_on, is_practice)
  values (p_topic, app.clean_text(p_name, 2, 160, 'DONOR_NAME_INVALID'), app.clean_text(p_message, 4, 2000, 'ENQUIRY_MESSAGE_REQUIRED'), c.email, c.phone,
          (app.add_working_days(now(), 2, v_holidays) at time zone 'Asia/Kolkata')::date, false)
  returning enquiry_id into v_id;
  perform app.audit('fundraising', 'enquiry.from_page', null, v_id, null, null);
  -- The notice names nobody.
  perform app.notify(m.member_id, 'fundraising', 'enquiry', 'A question came in from the donation page', 'Open Fundraising to see it.', 'fundraising', v_id)
     from public.members m where m.status = 'active' and app.fundraising_lead(m.member_id);
  return jsonb_build_object('ok', true, 'enquiryId', v_id);
end $$;

revoke all on function api.give_public(), api.give_settings(), api.set_give_page(text, text, text, text, text, text, text),
  api.give_enquiry(text, text, text, text, text) from public, anon, authenticated;
grant execute on function api.give_public() to anon, authenticated;
grant execute on function api.give_settings(), api.set_give_page(text, text, text, text, text, text, text) to authenticated;
grant usage on schema api to service_role;
grant execute on function api.give_enquiry(text, text, text, text, text) to service_role;
