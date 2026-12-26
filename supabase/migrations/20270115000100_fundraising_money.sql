-- =============================================================================
-- Fundraising, release 3: money, in rehearsal. Spec: docs/departments/fundraising.md (F4, F5).
--
-- Everything here is practice. Money can only be recorded for practice donors, bank references must
-- start with 0000, and payment details must be made-up ones. A later release lifts that, after gate C.
--
--   finance officers  named by the Council or a Managing Trustee from people who already use
--                     Fundraising. Never yourself.
--   two people        whoever records or matches a gift cannot confirm it.
--   the extra code    an officer confirms, rejects, reverses, loads statements and matches only in a
--                     session opened with an authenticator code (the token says aal2).
--   receipts          numbered without gaps, the wording kept exactly as issued.
-- =============================================================================

create table public.finance_officers (
  member_id text primary key references public.members(member_id) on delete cascade,
  added_by_member_id text references public.members(member_id) on delete set null,
  added_at  timestamptz not null default now()
);

create table public.gift_pledges (
  pledge_id   text primary key default app.new_id('PLG-', 8),
  donor_id    text not null references public.donors(donor_id) on delete cascade,
  amount_paise bigint not null check (amount_paise between 100 and 1000000000),
  purpose     text not null check (purpose in ('general', 'books', 'library', 'events')),
  status      text not null default 'waiting' check (status in ('waiting', 'received', 'dropped')),
  recorded_by_member_id text references public.members(member_id) on delete set null,
  created_at  timestamptz not null default now()
);

-- One line of a bank statement. The reference is accepted once, so a gift cannot be counted twice.
create table public.bank_entries (
  entry_id    text primary key default app.new_id('BNK-', 10),
  happened_on date not null,
  amount_paise bigint not null check (amount_paise between 1 and 100000000000),
  reference   text not null unique,
  note        text check (length(note) <= 200),
  status      text not null default 'unmatched' check (status in ('unmatched', 'matched', 'held')),
  loaded_by_member_id text references public.members(member_id) on delete set null,
  loaded_at   timestamptz not null default now()
);

create table public.gifts (
  gift_id     text primary key default app.new_id('GFT-', 8),
  donor_id    text not null references public.donors(donor_id) on delete cascade,
  amount_paise bigint not null check (amount_paise between 100 and 100000000000),
  received_on date not null,
  method      text not null check (method in ('bank', 'cash', 'cheque')),
  purpose     text not null check (purpose in ('general', 'books', 'library', 'events')),
  entry_id    text references public.bank_entries(entry_id) on delete set null,
  pledge_id   text references public.gift_pledges(pledge_id) on delete set null,
  status      text not null default 'waiting' check (status in ('waiting', 'confirmed', 'rejected', 'reversed')),
  recorded_by_member_id text references public.members(member_id) on delete set null,
  recorded_at timestamptz not null default now(),
  decided_by_member_id text references public.members(member_id) on delete set null,
  decided_at  timestamptz,
  reason      text check (length(reason) between 10 and 500),
  check (status <> 'confirmed' or decided_by_member_id is distinct from recorded_by_member_id)
);
create index gifts_donor on public.gifts (donor_id);
-- One bank line pays for one gift that still stands.
create unique index gifts_entry_once on public.gifts (entry_id) where status in ('waiting', 'confirmed');

create table public.gift_receipts (
  number     text primary key,
  gift_id    text not null unique references public.gifts(gift_id) on delete cascade,
  wording    text not null,
  issued_at  timestamptz not null default now(),
  cancelled_at timestamptz
);
create table public.receipt_counter (only_row boolean primary key default true check (only_row), last int not null default 0);
insert into public.receipt_counter default values;

create table public.payment_details (
  detail_id  text primary key default app.new_id('PAY-', 8),
  upi_id     text not null,
  payee_name text not null,
  account_number text not null,
  ifsc       text not null,
  status     text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected', 'replaced')),
  proposed_by_member_id text references public.members(member_id) on delete set null,
  proposed_at timestamptz not null default now(),
  decided_by_member_id text references public.members(member_id) on delete set null,
  decided_at timestamptz,
  check (status <> 'approved' or decided_by_member_id is distinct from proposed_by_member_id)
);
create unique index payment_details_one_live on public.payment_details (status) where status in ('proposed', 'approved');

do $$
declare t text;
begin
  foreach t in array array['finance_officers', 'gift_pledges', 'bank_entries', 'gifts', 'gift_receipts', 'receipt_counter', 'payment_details'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- A confirmed gift cannot be edited, only reversed with a reason; a finished one not at all.
create or replace function app.trg_gift_frozen()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status in ('rejected', 'reversed')
     or (old.status = 'confirmed' and (new.status <> 'reversed' or new.reason is null
         or (new.donor_id, new.amount_paise, new.received_on, new.method) is distinct from (old.donor_id, old.amount_paise, old.received_on, old.method))) then
    -- Removing a member only blanks who did what.
    if (to_jsonb(new) - 'recorded_by_member_id' - 'decided_by_member_id') = (to_jsonb(old) - 'recorded_by_member_id' - 'decided_by_member_id') then return new; end if;
    raise exception 'GIFT_IS_FINAL';
  end if;
  return new;
end $$;
create trigger gift_frozen before update on public.gifts for each row execute function app.trg_gift_frozen();

-- Removing a practice donor, or going live, clears the rehearsal money with it.
create or replace function app.trg_donor_erased_money()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.gifts where donor_id = new.donor_id;
  delete from public.gift_pledges where donor_id = new.donor_id;
  return new;
end $$;
create trigger donor_erased_money after update of erased_at on public.donors
  for each row when (new.erased_at is not null) execute function app.trg_donor_erased_money();

create or replace function app.trg_fundraising_live_money()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.gifts where true;
  delete from public.gift_pledges where true;
  delete from public.bank_entries where true;
  delete from public.payment_details where true;
  update public.receipt_counter set last = 0 where only_row;
  return new;
end $$;
create trigger fundraising_live_money after update of live on public.fundraising_config
  for each row when (new.live and not old.live) execute function app.trg_fundraising_live_money();

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
create or replace function app.finance_officer(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.finance_officers f where f.member_id = p_member) and app.fundraising_level(p_member) is not null
$$;

create or replace function app.finance_council(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and app.member_in_group(p_member, 'fundraising_lead')
$$;

create or replace function app.finance_has_code()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', '') = 'aal2'
$$;

-- A finance officer in a session opened with the authenticator code.
create or replace function app.finance_require_officer()
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  perform app.require(app.finance_officer(v_actor), 'FINANCE_OFFICER_ONLY');
  perform app.require(app.finance_has_code(), 'FINANCE_CODE_REQUIRED');
  return v_actor;
end $$;

-- May write down money: finance officers (with the code) and the head of Fundraising.
create or replace function app.finance_require_record()
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  if app.member_in_group(v_actor, 'department_head', 'fundraising') then return v_actor; end if;
  return app.finance_require_officer();
end $$;

create or replace function app.finance_practice_donor(p_donor text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require(exists (select 1 from public.donors d where d.donor_id = p_donor and d.merged_into is null and d.erased_at is null and d.is_practice),
                      'GIFT_PRACTICE_DONOR_ONLY');
end $$;

-- 'exact', 'own' (only donors they look after), 'band' or 'totals', as in the spec's table.
create or replace function app.finance_amounts(p_member text)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when app.finance_officer(p_member) or app.fundraising_lead(p_member)
         or exists (select 1 from public.role_assignments r where r.member_id = p_member and r.revoked_at is null
                     and r.role_code in ('integrated_operations', 'integrated_operations_director', 'campaigns_leadership')) then 'exact'
    when app.fundraising_team(p_member) and exists (select 1 from public.member_departments md where md.member_id = p_member and md.department_id = 'fundraising') then 'own'
    when app.fundraising_team(p_member) then 'band'
    else 'totals' end
$$;

create or replace function app.finance_rupees(p_paise bigint)
returns text language sql immutable set search_path = '' as $$
  select '₹' || case when p_paise % 100 = 0 then (p_paise / 100)::text else to_char(p_paise / 100.0, 'FM999999999990.00') end
$$;

create or replace function app.finance_tell(p_members text[], p_title text, p_related text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify(m, 'fundraising', 'money', p_title, 'Open Fundraising to see it.', 'fundraising', p_related) from unnest(p_members) m;
$$;

-- -----------------------------------------------------------------------------
-- api
-- -----------------------------------------------------------------------------
create or replace function api.money_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor text := app.fundraising_require(); v_officer boolean := app.finance_officer(v_actor); v_amounts text := app.finance_amounts(v_actor);
  v_record boolean := v_officer or app.member_in_group(v_actor, 'department_head', 'fundraising'); v_council boolean := app.finance_council(v_actor);
begin
  return jsonb_build_object(
    'me', jsonb_build_object('officer', v_officer, 'hasCode', app.finance_has_code(), 'canRecord', v_record, 'canName', v_council, 'amounts', v_amounts,
                             'canPropose', v_record, 'canApprove', v_council, 'id', v_actor),
    'totals', jsonb_build_object(
      'confirmed', (select coalesce(sum(amount_paise), 0) from public.gifts where status = 'confirmed'),
      'waiting', (select count(*) from public.gifts where status = 'waiting'),
      'unmatched', (select count(*) from public.bank_entries where status = 'unmatched')),
    'gifts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'gift_id', g.gift_id, 'donor_id', coalesce(d.merged_into, d.donor_id),
               'donor', case when v_officer or app.donor_can_open(v_actor, d) then d.name else 'Private donor' end,
               'amount', case when v_amounts = 'exact' or (v_amounts = 'own' and d.owner_member_id = v_actor) then app.finance_rupees(g.amount_paise)
                              when v_amounts = 'band' then case when g.amount_paise < 100000 then 'under ₹1,000' when g.amount_paise < 1000000 then '₹1,000 to ₹9,999'
                                                                when g.amount_paise < 5000000 then '₹10,000 to ₹49,999' else '₹50,000 or more' end end,
               'received_on', g.received_on, 'method', g.method, 'purpose', g.purpose, 'status', g.status, 'reason', g.reason,
               'recorded_by', a.display_name, 'decided_by', b.display_name,
               'can_confirm', v_officer and g.status = 'waiting' and g.recorded_by_member_id is distinct from v_actor,
               'receipt', case when v_record or v_amounts = 'exact' then
                   (select jsonb_build_object('number', r.number, 'wording', r.wording, 'cancelled', r.cancelled_at is not null) from public.gift_receipts r where r.gift_id = g.gift_id) end)
               order by (g.status = 'waiting') desc, g.received_on desc, g.recorded_at desc)
        from public.gifts g join public.donors d on d.donor_id = g.donor_id
        left join public.members a on a.member_id = g.recorded_by_member_id
        left join public.members b on b.member_id = g.decided_by_member_id
       where v_amounts <> 'totals' and (v_amounts <> 'own' or d.owner_member_id = v_actor)), '[]'),
    'pledges', coalesce((
      select jsonb_agg(jsonb_build_object('pledge_id', p.pledge_id, 'donor_id', coalesce(d.merged_into, d.donor_id),
               'donor', case when v_officer or app.donor_can_open(v_actor, d) then d.name else 'Private donor' end,
               'amount', app.finance_rupees(p.amount_paise), 'purpose', p.purpose, 'created_at', p.created_at) order by p.created_at desc)
        from public.gift_pledges p join public.donors d on d.donor_id = p.donor_id
       where p.status = 'waiting' and (v_record or v_amounts = 'exact' or (v_amounts = 'own' and d.owner_member_id = v_actor))), '[]'),
    'entries', case when v_officer then coalesce((
      select jsonb_agg(jsonb_build_object('entry_id', e.entry_id, 'happened_on', e.happened_on, 'amount', app.finance_rupees(e.amount_paise),
               'reference', e.reference, 'note', e.note, 'status', e.status,
               -- Suggestions only: a pledge of the same amount, or a donor named in the note.
               'suggested', (select p.pledge_id from public.gift_pledges p where p.status = 'waiting' and p.amount_paise = e.amount_paise
                              order by (position(p.pledge_id in upper(coalesce(e.note, ''))) > 0) desc, p.created_at limit 1)) order by e.happened_on desc)
        from public.bank_entries e where e.status <> 'matched'), '[]') else '[]' end,
    'details', coalesce((
      select jsonb_agg(jsonb_build_object('detail_id', p.detail_id, 'upi_id', p.upi_id, 'payee_name', p.payee_name,
               'account_number', p.account_number, 'ifsc', p.ifsc, 'status', p.status, 'proposed_by', a.display_name, 'decided_by', b.display_name,
               'can_decide', v_council and p.status = 'proposed' and p.proposed_by_member_id is distinct from v_actor) order by p.proposed_at desc)
        from public.payment_details p left join public.members a on a.member_id = p.proposed_by_member_id
        left join public.members b on b.member_id = p.decided_by_member_id
       where v_record or v_council), '[]'),
    'officers', coalesce((select jsonb_agg(jsonb_build_object('member_id', m.member_id, 'name', m.display_name) order by m.display_name)
                            from public.finance_officers f join public.members m on m.member_id = f.member_id where app.finance_officer(m.member_id)), '[]'),
    'candidates', case when v_council then coalesce((select jsonb_agg(jsonb_build_object('member_id', m.member_id, 'name', m.display_name) order by m.display_name)
                            from public.members m where m.status = 'active' and m.member_id <> v_actor and app.fundraising_level(m.member_id) is not null
                             and not exists (select 1 from public.finance_officers f where f.member_id = m.member_id)), '[]') else '[]' end);
end $$;

create or replace function api.set_finance_officer(p_member_id text, p_on boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.finance_council(v_actor), 'FINANCE_COUNCIL_ONLY');
  if coalesce(p_on, false) then
    perform app.require(p_member_id <> v_actor, 'FINANCE_NOT_YOURSELF');
    perform app.require(app.fundraising_level(p_member_id) is not null, 'FUNDRAISING_PERSON_INVALID');
    insert into public.finance_officers (member_id, added_by_member_id) values (p_member_id, v_actor) on conflict do nothing;
    if found then perform app.finance_tell(array[p_member_id], 'You are now a finance officer for Fundraising', p_member_id); end if;
  else
    delete from public.finance_officers where member_id = p_member_id;
    perform app.require(found, 'FUNDRAISING_PERSON_INVALID');
  end if;
  perform app.audit('fundraising', case when p_on then 'finance.officer_added' else 'finance.officer_removed' end, p_member_id, p_member_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.record_pledge(p_donor_id text, p_amount_paise bigint, p_purpose text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); d public.donors; v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into d from public.donors where donor_id = p_donor_id;
  perform app.require(found and (app.donor_can_edit(v_actor, d) or app.finance_officer(v_actor)), 'DONOR_NOT_FOUND');
  perform app.finance_practice_donor(p_donor_id);
  perform app.require(coalesce(p_amount_paise between 100 and 1000000000, false), 'GIFT_AMOUNT_INVALID');
  perform app.require(coalesce(p_purpose in ('general', 'books', 'library', 'events'), false), 'GIFT_PURPOSE_INVALID');
  insert into public.gift_pledges (donor_id, amount_paise, purpose, recorded_by_member_id) values (p_donor_id, p_amount_paise, p_purpose, v_actor)
  returning pledge_id into v_id;
  perform app.audit('fundraising', 'money.pledged', null, v_id, null, null);
  return jsonb_build_object('ok', true, 'pledgeId', v_id);
end $$;

create or replace function api.drop_pledge(p_pledge_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.finance_require_record();
  perform app.rate_limit('api_write', 300, interval '1 hour');
  update public.gift_pledges set status = 'dropped' where pledge_id = p_pledge_id and status = 'waiting';
  perform app.require(found, 'PLEDGE_NOT_FOUND');
  perform app.audit('fundraising', 'money.pledge_dropped', null, p_pledge_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- Cash or a cheque. It waits for a second person.
create or replace function api.record_gift(p_donor_id text, p_amount_paise bigint, p_method text, p_received_on date, p_purpose text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.finance_require_record(); v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.finance_practice_donor(p_donor_id);
  perform app.require(coalesce(p_amount_paise between 100 and 100000000000, false), 'GIFT_AMOUNT_INVALID');
  perform app.require(coalesce(p_method in ('cash', 'cheque'), false), 'GIFT_METHOD_INVALID');
  perform app.require(coalesce(p_received_on between app.ist_today() - 365 and app.ist_today(), false), 'GIFT_DATE_INVALID');
  perform app.require(coalesce(p_purpose in ('general', 'books', 'library', 'events'), false), 'GIFT_PURPOSE_INVALID');
  insert into public.gifts (donor_id, amount_paise, received_on, method, purpose, recorded_by_member_id)
  values (p_donor_id, p_amount_paise, p_received_on, p_method, p_purpose, v_actor) returning gift_id into v_id;
  perform app.audit('fundraising', 'money.gift_recorded', null, v_id, null, null);
  perform app.finance_tell(array(select f.member_id from public.finance_officers f where f.member_id <> v_actor and app.finance_officer(f.member_id)), 'A gift needs confirming', v_id);
  return jsonb_build_object('ok', true, 'giftId', v_id);
end $$;

-- Rows read from the statement on the officer's own computer: date, amount in paise, reference, note.
create or replace function api.load_bank_entries(p_rows jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.finance_require_officer(); r record; v_added int := 0; v_seen int := 0;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(coalesce(jsonb_typeof(p_rows) = 'array' and jsonb_array_length(p_rows) between 1 and 500, false), 'STATEMENT_ROWS_INVALID');
  for r in select * from jsonb_to_recordset(p_rows) as x(happened_on date, amount_paise bigint, reference text, note text) loop
    perform app.require(coalesce(r.happened_on between app.ist_today() - 365 and app.ist_today() and r.amount_paise between 1 and 100000000000, false), 'STATEMENT_ROWS_INVALID');
    -- A real statement must never be loaded in rehearsal.
    perform app.require(coalesce(upper(btrim(r.reference)) ~ '^0000[0-9A-Z]{4,30}$', false), 'STATEMENT_PRACTICE_ONLY');
    insert into public.bank_entries (happened_on, amount_paise, reference, note, loaded_by_member_id)
    values (r.happened_on, r.amount_paise, upper(btrim(r.reference)), left(nullif(btrim(coalesce(r.note, '')), ''), 200), v_actor)
    on conflict (reference) do nothing;
    if found then v_added := v_added + 1; else v_seen := v_seen + 1; end if;
  end loop;
  perform app.audit('fundraising', 'money.statement_loaded', null, v_actor, null, null);
  return jsonb_build_object('ok', true, 'added', v_added, 'alreadyThere', v_seen);
end $$;

create or replace function api.match_bank_entry(p_entry_id text, p_donor_id text, p_purpose text, p_pledge_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.finance_require_officer(); e public.bank_entries; v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into e from public.bank_entries where entry_id = p_entry_id for update;
  perform app.require(found and e.status = 'unmatched', 'STATEMENT_ENTRY_NOT_OPEN');
  perform app.finance_practice_donor(p_donor_id);
  perform app.require(e.amount_paise >= 100, 'GIFT_AMOUNT_INVALID');
  perform app.require(coalesce(p_purpose in ('general', 'books', 'library', 'events'), false), 'GIFT_PURPOSE_INVALID');
  if p_pledge_id is not null then
    update public.gift_pledges set status = 'received' where pledge_id = p_pledge_id and donor_id = p_donor_id and status = 'waiting';
    perform app.require(found, 'PLEDGE_NOT_FOUND');
  end if;
  insert into public.gifts (donor_id, amount_paise, received_on, method, purpose, entry_id, pledge_id, recorded_by_member_id)
  values (p_donor_id, e.amount_paise, e.happened_on, 'bank', p_purpose, p_entry_id, p_pledge_id, v_actor) returning gift_id into v_id;
  update public.bank_entries set status = 'matched' where entry_id = p_entry_id;
  perform app.audit('fundraising', 'money.gift_matched', null, v_id, null, null);
  perform app.finance_tell(array(select f.member_id from public.finance_officers f where f.member_id <> v_actor and app.finance_officer(f.member_id)), 'A gift needs confirming', v_id);
  return jsonb_build_object('ok', true, 'giftId', v_id);
end $$;

-- Held: money that should not be counted or spent yet, such as a gift from a foreign account.
create or replace function api.hold_bank_entry(p_entry_id text, p_held boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.finance_require_officer();
  perform app.rate_limit('api_write', 300, interval '1 hour');
  update public.bank_entries set status = case when p_held then 'held' else 'unmatched' end
   where entry_id = p_entry_id and status = case when p_held then 'unmatched' else 'held' end;
  perform app.require(found, 'STATEMENT_ENTRY_NOT_OPEN');
  perform app.audit('fundraising', case when p_held then 'money.entry_held' else 'money.entry_released' end, null, p_entry_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.confirm_gift(p_gift_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.finance_require_officer(); g public.gifts; d public.donors; v_n int; v_number text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into g from public.gifts where gift_id = p_gift_id for update;
  perform app.require(found and g.status = 'waiting', 'GIFT_NOT_WAITING');
  perform app.require(g.recorded_by_member_id is distinct from v_actor, 'GIFT_SECOND_PERSON_REQUIRED');
  update public.gifts set status = 'confirmed', decided_by_member_id = v_actor, decided_at = now() where gift_id = p_gift_id;
  select * into d from public.donors where donor_id = g.donor_id;
  update public.receipt_counter set last = last + 1 where only_row returning last into v_n;
  v_number := 'PRACTICE-' || lpad(v_n::text, 4, '0');
  insert into public.gift_receipts (number, gift_id, wording) values (v_number, p_gift_id,
    'PRACTICE RECEIPT. No money was received.' || E'\n' || 'Receipt ' || v_number || E'\n' || 'Received from: ' || d.name || E'\n'
    || 'Amount: ' || app.finance_rupees(g.amount_paise) || E'\n' || 'Date: ' || to_char(g.received_on, 'FMDD Mon YYYY') || E'\n'
    || 'Paid by: ' || case g.method when 'bank' then 'bank or UPI' else g.method end || E'\n' || 'For: ' || g.purpose || E'\n'
    || 'This receipt does not give a tax deduction.');
  perform app.audit('fundraising', 'money.gift_confirmed', null, p_gift_id, null, null);
  return jsonb_build_object('ok', true, 'receipt', v_number);
end $$;

-- Before it is confirmed: the bank line becomes free again and the pledge waits again.
create or replace function api.reject_gift(p_gift_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.finance_require_officer(); g public.gifts;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into g from public.gifts where gift_id = p_gift_id for update;
  perform app.require(found and g.status = 'waiting', 'GIFT_NOT_WAITING');
  update public.gifts set status = 'rejected', decided_by_member_id = v_actor, decided_at = now(),
         reason = app.clean_text(p_reason, 10, 500, 'GIFT_REASON_REQUIRED') where gift_id = p_gift_id;
  update public.bank_entries set status = 'unmatched' where entry_id = g.entry_id;
  update public.gift_pledges set status = 'waiting' where pledge_id = g.pledge_id;
  perform app.audit('fundraising', 'money.gift_rejected', null, p_gift_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- The gift and its receipt stay, marked. The Council is told.
create or replace function api.reverse_gift(p_gift_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.finance_require_officer(); g public.gifts;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into g from public.gifts where gift_id = p_gift_id for update;
  perform app.require(found and g.status = 'confirmed', 'GIFT_NOT_CONFIRMED');
  update public.gifts set status = 'reversed', decided_by_member_id = v_actor, decided_at = now(),
         reason = app.clean_text(p_reason, 10, 500, 'GIFT_REASON_REQUIRED') where gift_id = p_gift_id;
  update public.gift_receipts set cancelled_at = now() where gift_id = p_gift_id;
  update public.bank_entries set status = 'unmatched' where entry_id = g.entry_id;
  perform app.audit('fundraising', 'money.gift_reversed', null, p_gift_id, null, null);
  perform app.finance_tell(array(select c from app.council_member_ids() c where c <> v_actor), 'A confirmed gift was reversed', p_gift_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.propose_payment_details(p_upi_id text, p_payee_name text, p_account_number text, p_ifsc text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.finance_require_record(); v_upi text := lower(btrim(coalesce(p_upi_id, ''))); v_account text := btrim(coalesce(p_account_number, ''));
        v_ifsc text := upper(btrim(coalesce(p_ifsc, ''))); v_id text;
begin
  perform app.rate_limit('payment_details', 20, interval '1 day');
  -- Real bank details must never be entered in rehearsal.
  perform app.require(v_upi ~ '^[a-z0-9._-]{2,60}@example$' and v_account ~ '^0000[0-9]{4,14}$', 'PAYMENT_PRACTICE_ONLY');
  perform app.require(v_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$', 'PAYMENT_IFSC_INVALID');
  perform app.require(not exists (select 1 from public.payment_details where status = 'proposed'), 'PAYMENT_ALREADY_PROPOSED');
  insert into public.payment_details (upi_id, payee_name, account_number, ifsc, proposed_by_member_id)
  values (v_upi, app.clean_text(p_payee_name, 2, 100, 'PAYMENT_NAME_INVALID'), v_account, v_ifsc, v_actor) returning detail_id into v_id;
  perform app.audit('fundraising', 'money.details_proposed', null, v_id, null, null);
  perform app.finance_tell(array(select c from app.council_member_ids() c where c <> v_actor), 'New donation payment details were proposed', v_id);
  return jsonb_build_object('ok', true, 'detailId', v_id);
end $$;

create or replace function api.decide_payment_details(p_detail_id text, p_approve boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.fundraising_require(); p public.payment_details;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.finance_council(v_actor), 'FINANCE_COUNCIL_ONLY');
  select * into p from public.payment_details where detail_id = p_detail_id for update;
  perform app.require(found and p.status = 'proposed' and p_approve is not null, 'PAYMENT_NOT_PROPOSED');
  perform app.require(p.proposed_by_member_id is distinct from v_actor, 'GIFT_SECOND_PERSON_REQUIRED');
  if p_approve then update public.payment_details set status = 'replaced' where status = 'approved'; end if;
  update public.payment_details set status = case when p_approve then 'approved' else 'rejected' end, decided_by_member_id = v_actor, decided_at = now()
   where detail_id = p_detail_id;
  perform app.audit('fundraising', case when p_approve then 'money.details_approved' else 'money.details_rejected' end, null, p_detail_id, null, null);
  perform app.finance_tell(array(select c from app.council_member_ids() c where c <> v_actor), 'Donation payment details were decided', p_detail_id);
  return jsonb_build_object('ok', true);
end $$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, n.nspname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'app' and (p.proname like 'finance\_%' or p.proname in ('trg_gift_frozen', 'trg_donor_erased_money', 'trg_fundraising_live_money')))
        or (n.nspname = 'api' and p.proname in ('money_board', 'set_finance_officer', 'record_pledge', 'drop_pledge', 'record_gift', 'load_bank_entries',
              'match_bank_entry', 'hold_bank_entry', 'confirm_gift', 'reject_gift', 'reverse_gift', 'propose_payment_details', 'decide_payment_details'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'api' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
