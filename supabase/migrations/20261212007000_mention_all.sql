-- =============================================================================
-- Messages: @all mentions everyone in the conversation (owner, 12 Dec 2026).
--  - The composer sends the word 'all' in p_mentions when the text says @all. Here it becomes
--    every active member of the channel except the author, so the message is marked as a
--    mention for each of them and each is notified, exactly like a named mention.
--  - Members who set the conversation to Nothing are still not notified (app.notify_mentions).
--  - Anyone who may post may use @all; each member may send it at most 6 times an hour,
--    so it stays a call for attention rather than a habit.
--  - clean_mentions is used only by api.send_message and api.edit_message. It becomes plpgsql
--    and volatile so it can apply that limit; its arguments and result are unchanged.
-- =============================================================================

create or replace function app.clean_mentions(p_me text, p_channel text, p_mentions text[])
returns text[] language plpgsql volatile security definer set search_path = '' as $$
begin
  if coalesce(array_length(p_mentions, 1), 0) > 20 then return '{}'; end if;
  if 'all' = any (p_mentions) then
    perform app.rate_limit('message_all', 6, interval '1 hour');
    return coalesce((select array_agg(m.member_id order by m.member_id) from public.members m
                      where m.status = 'active' and m.member_id <> p_me and app.is_channel_member(m.member_id, p_channel)), '{}');
  end if;
  -- Otherwise: mentions must be other people in this channel; anything else is dropped silently.
  return coalesce((select array_agg(distinct x) from unnest(p_mentions) x
                    where x <> p_me and app.is_channel_member(x, p_channel)), '{}');
end $$;

revoke all on function app.clean_mentions(text, text, text[]) from public, anon, authenticated;
