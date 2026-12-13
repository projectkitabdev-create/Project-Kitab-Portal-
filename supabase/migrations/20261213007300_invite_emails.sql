-- =============================================================================
-- Invite emails (owner, 13 Dec 2026): the portal emails each new invitee, then reminds anyone who
-- has not signed in yet, from the admin Gmail account through a free hourly GitHub Action
-- (.github/workflows/invite-emails.yml, web/scripts/invite-mailer.mjs).
--  - First email as soon as the invite exists (within the hour).
--  - Reminders 2 days and 7 days after the invite, and 3 days before it expires; three at most.
--  - Stops when the invite is claimed, cancelled or expires, or when HR pauses it.
--  - HR can ask for one more email now ("Email again").
-- The mailer connects with the database URL secret and calls the app.* functions below; members
-- cannot call them. The log keeps no message text, only when each email went and a short error code.
-- =============================================================================

alter table public.member_invitations
  add column emails_paused        boolean not null default false,
  add column email_requested_at   timestamptz;

create table public.invitation_emails (
  email_id        text primary key default app.new_id('IEM-', 16),
  invitation_id   text not null references public.member_invitations(invitation_id),
  kind            text not null check (kind in ('invite', 'reminder')),
  sent_at         timestamptz,
  failed_at       timestamptz,
  error_code      text check (length(error_code) <= 60),
  check ((sent_at is null) <> (failed_at is null))
);
create index invitation_emails_by_invite on public.invitation_emails (invitation_id, sent_at desc);

alter table public.invitation_emails enable row level security;
create policy invitation_emails_read on public.invitation_emails for select to authenticated using (
  app.has_capability('hr.members.read') or app.has_capability('admin.members.read'));
grant select on public.invitation_emails to authenticated;

-- Which emails are due now. For the mailer only.
create or replace function app.invite_emails_due(p_limit int default 40)
returns table (invitation_id text, kind text, email text, display_name text, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with live as (
    select i.*,
           (select count(*) from public.invitation_emails e where e.invitation_id = i.invitation_id and e.sent_at is not null) as sent,
           (select max(e.sent_at) from public.invitation_emails e where e.invitation_id = i.invitation_id) as last_sent,
           (select max(e.failed_at) from public.invitation_emails e where e.invitation_id = i.invitation_id) as last_failed
      from public.member_invitations i
      join public.members m on m.member_id = i.member_id
     where i.status = 'invited' and i.expires_at > now() and not i.emails_paused
       and m.status = 'invited' and m.auth_user_id is null
  ), due as (
    select l.*,
           case
             when l.email_requested_at is not null and (l.last_sent is null or l.email_requested_at > l.last_sent) then true
             when l.sent = 0 then true
             when l.sent >= 4 or l.last_sent > now() - interval '36 hours' then false
             else now() >= case l.sent when 1 then l.created_at + interval '2 days'
                                       when 2 then l.created_at + interval '7 days'
                                       else l.expires_at - interval '3 days' end
           end as is_due
      from live l
  )
  select d.invitation_id, case when d.sent = 0 then 'invite' else 'reminder' end, d.email_lower, d.display_name, d.expires_at
    from due d
   where d.is_due and (d.last_failed is null or d.last_failed < now() - interval '6 hours')
   order by d.created_at
   limit greatest(1, least(p_limit, 100));
$$;

-- What happened to one email. For the mailer only.
create or replace function app.record_invite_email(p_invitation_id text, p_kind text, p_ok boolean, p_error text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_ok then
    insert into public.invitation_emails (invitation_id, kind, sent_at) values (p_invitation_id, p_kind, now());
    update public.member_invitations set email_requested_at = null where invitation_id = p_invitation_id;
  else
    insert into public.invitation_emails (invitation_id, kind, failed_at, error_code)
    values (p_invitation_id, p_kind, now(), left(coalesce(p_error, 'unknown'), 60));
  end if;
end $$;

revoke all on function app.invite_emails_due(int), app.record_invite_email(text, text, boolean, text) from public, anon, authenticated;

-- HR: send the invite email again at the next hourly run (also restarts paused emails).
create or replace function api.email_invite_again(p_member_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_n int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.rate_limit('invite_email_again', 30, interval '1 day');
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_NOT_AUTHORISED');
  update public.member_invitations set email_requested_at = now(), emails_paused = false
   where member_id = p_member_id and status = 'invited' and expires_at > now();
  get diagnostics v_n = row_count;
  perform app.require(v_n > 0, 'ADMIN_INVITATION_NOT_ACTIVE');
  perform app.audit('administration', 'admin.invite_email_requested', p_member_id, null, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- HR: stop or restart the automatic emails for one invitation.
create or replace function api.set_invite_emails_paused(p_member_id text, p_paused boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_n int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_NOT_AUTHORISED');
  perform app.require(p_paused is not null, 'ADMIN_INVITATION_NOT_ACTIVE');
  update public.member_invitations set emails_paused = p_paused, email_requested_at = case when p_paused then null else email_requested_at end
   where member_id = p_member_id and status = 'invited';
  get diagnostics v_n = row_count;
  perform app.require(v_n > 0, 'ADMIN_INVITATION_NOT_ACTIVE');
  perform app.audit('administration', case when p_paused then 'admin.invite_emails_paused' else 'admin.invite_emails_resumed' end,
                    p_member_id, null, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'paused', p_paused);
end $$;

revoke all on function api.email_invite_again(text), api.set_invite_emails_paused(text, boolean) from public, anon;
grant execute on function api.email_invite_again(text), api.set_invite_emails_paused(text, boolean) to authenticated;
