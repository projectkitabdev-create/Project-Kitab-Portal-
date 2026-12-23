-- =============================================================================
-- Fundraising: the duplicate check compares names word by word, so "Anita Sample" and
-- "Anita S. Sample" are caught, as are a middle name, a title and a changed word order.
-- Replaces api.donor_duplicates from 20261231000100; its answer and its grants do not change.
-- =============================================================================

-- A name's words, without single letters (initials).
create or replace function app.donor_words(p_name text)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct w), '{}')
    from regexp_split_to_table(lower(coalesce(p_name, '')), '[[:space:][:punct:]]+') w
   where length(w) > 1
$$;
revoke all on function app.donor_words(text) from public, anon, authenticated;

create or replace function api.donor_duplicates(p_name text, p_email text default null, p_phone text default null)
returns table (donor_id text, name text, city text, owner_name text, matched text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor text := app.fundraising_require(); v_name text := app.donor_key(p_name);
  v_words text[] := app.donor_words(p_name);
  v_email text := lower(nullif(btrim(coalesce(p_email, '')), '')); v_phone text := right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 10);
begin
  perform app.require(app.fundraising_works(v_actor), 'FUNDRAISING_NOT_AUTHORISED');
  return query
    select coalesce(d.merged_into, d.donor_id), case when o.can then d.name else 'Private donor' end, case when o.can then d.city end, m.display_name,
           case when d.name_key = v_name then 'name' when p.email = v_email then 'email'
                when length(v_phone) = 10 and right(regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g'), 10) = v_phone then 'phone' else 'similar name' end
      from public.donors d
      cross join lateral (select app.donor_can_open(v_actor, d) as can) o
      left join public.donor_private p on p.donor_id = d.donor_id
      left join public.members m on m.member_id = d.owner_member_id
     where d.erased_at is null
       and (p.email = v_email
            or (length(v_phone) = 10 and right(regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g'), 10) = v_phone)
            -- A private donor never matches on a name: that would confirm who they are.
            or (o.can and length(v_name) >= 3 and (d.name_key = v_name
                or (length(v_name) >= 5 and length(d.name_key) >= 5 and (position(v_name in d.name_key) > 0 or position(d.name_key in v_name) > 0))
                -- The same words in any order, with extra words or initials on either side. Two words at least,
                -- so a shared first name alone is not a match.
                or (cardinality(v_words) >= 2 and cardinality(app.donor_words(d.name)) >= 2
                    and (v_words <@ app.donor_words(d.name) or app.donor_words(d.name) <@ v_words)))))
     order by 2 limit 10;
end $$;
