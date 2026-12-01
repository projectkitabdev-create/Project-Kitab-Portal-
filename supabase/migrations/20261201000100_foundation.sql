-- =============================================================================
-- Project Kitab IT AM Portal — Postgres/Supabase DRAFT
-- Migration 0100: schemas, catalogues, organisation, identity, access, helpers
--
-- Design rules (see README.md):
--   * Tables live in `public` and are READ-ONLY to signed-in users (SELECT + RLS).
--   * Every write goes through a SECURITY DEFINER function in schema `api`
--     (one transaction, explicit permission check, audit row, notification).
--   * Permission helpers live in schema `app` (not exposed through the API).
--   * Capabilities are derived from active role assignments + role templates.
--     No client ever supplies a role, capability, member ID or reviewer ID.
--   * Department MEMBERSHIP (HR) is separate from appointed-role SCOPE (Council).
--     This closes audit finding SEC-001.
-- =============================================================================

create extension if not exists pgcrypto;  -- gen_random_bytes for IDs (core gen_random_uuid also used)

create schema if not exists app;
create schema if not exists api;

revoke all on schema app from public;
revoke all on schema api from public;
revoke create on schema public from public;

-- Short prefixed IDs compatible with the current Firestore document IDs ------
create or replace function app.new_id(prefix text, len int default 24)
returns text language sql volatile set search_path = '' as $$
  select prefix || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, len));
$$;

-- -----------------------------------------------------------------------------
-- Catalogues (seeded by seed.sql; changed only through governed RPCs)
-- -----------------------------------------------------------------------------
create table public.capabilities (
  capability_code  text primary key check (capability_code ~ '^[a-z]+(\.[a-z_]+)+$'),
  label            text not null,
  capability_group text not null,
  regular_allowed  boolean not null default false   -- may appear on the regular_member template
);

create table public.role_definitions (
  role_code        text primary key check (role_code ~ '^[a-z_]+$'),
  name             text not null,
  description      text not null default '',
  member_type      text not null check (member_type in ('regular_member', 'appointed_role')),
  scope_kind       text not null check (scope_kind in ('organisation', 'department')),
  is_protected     boolean not null default true,   -- changes need Executive Council approval
  is_council_role  boolean not null default false,  -- executive_council / managing_trustee
  template_version int not null default 1,
  updated_at       timestamptz not null default now(),
  updated_by_member_id text
);

-- "Access template": the capabilities a role grants. Replaces adminAccessTemplates
-- and the per-member capabilityCodes arrays (see README §Decisions D1).
create table public.role_capabilities (
  role_code       text not null references public.role_definitions(role_code) on delete cascade,
  capability_code text not null references public.capabilities(capability_code),
  primary key (role_code, capability_code)
);

-- -----------------------------------------------------------------------------
-- Organisation structure (archive, never delete)
-- -----------------------------------------------------------------------------
create table public.divisions (
  division_id   text primary key check (division_id ~ '^[a-z0-9]+(_[a-z0-9]+)*$' and length(division_id) <= 60),
  name          text not null check (length(name) between 3 and 120),
  grouping_type text not null default 'division'
                check (grouping_type in ('division', 'separate_division', 'administrative_grouping')),
  status        text not null default 'active' check (status in ('active', 'inactive')),
  sort_order    int  not null default 0 check (sort_order between 0 and 999),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.departments (
  department_id text primary key check (department_id ~ '^[a-z0-9]+(_[a-z0-9]+)*$' and length(department_id) <= 60),
  division_id   text not null references public.divisions(division_id),
  name          text not null check (length(name) between 3 and 120),
  description   text not null default '' check (length(description) <= 500),
  status        text not null default 'active' check (status in ('active', 'inactive')),
  sort_order    int  not null default 0 check (sort_order between 0 and 999),
  -- Volunteering credit schedule for this department. NULL = no approved schedule,
  -- submissions blocked. Replaces the hard-coded ID mapping (audit DATA-007).
  volunteer_rule_group text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index departments_division_idx on public.departments (division_id);

-- -----------------------------------------------------------------------------
-- Identity & membership
-- -----------------------------------------------------------------------------
-- auth.users is provided by Supabase Auth (Google provider only).
create table public.members (
  member_id      text primary key default app.new_id('PK-MBR-', 10),
  auth_user_id   uuid unique references auth.users(id) on delete set null,
  display_name   text not null check (length(display_name) between 2 and 100),
  email_lower    text not null unique check (email_lower = lower(email_lower) and email_lower ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  member_type    text not null check (member_type in ('regular_member', 'appointed_role')),
  status         text not null check (status in ('invited', 'active', 'inactive', 'suspended')),
  tier           text check (tier in ('tier_1', 'tier_2', 'tier_3')),
  primary_department_id text references public.departments(department_id),
  linked_at      timestamptz,
  created_at     timestamptz not null default now(),
  created_by_member_id text,
  updated_at     timestamptz not null default now(),
  row_version    int not null default 1,
  -- an invited record is never linked; an active record is always linked
  constraint members_invited_unlinked check (status <> 'invited' or auth_user_id is null),
  constraint members_active_linked    check (status <> 'active' or auth_user_id is not null),
  -- tier only exists for regular members (appointed roles use role templates)
  constraint members_tier_regular_only check (member_type = 'regular_member' or tier is null),
  constraint members_regular_active_tier check (not (member_type = 'regular_member' and status = 'active') or tier is not null)
);
create index members_status_idx on public.members (status, display_name);

-- Department membership: managed by HR. Does NOT grant management authority.
create table public.member_departments (
  member_id     text not null references public.members(member_id) on delete cascade,
  department_id text not null references public.departments(department_id),
  assigned_at   timestamptz not null default now(),
  assigned_by_member_id text,
  primary key (member_id, department_id)
);
create index member_departments_dept_idx on public.member_departments (department_id);

-- Appointed and regular roles. Department-scoped roles carry one row per department.
-- Managed ONLY by the Executive Council appointment workflow (and invitation linking
-- for regular_member).
create table public.role_assignments (
  assignment_id   uuid primary key default gen_random_uuid(),
  member_id       text not null references public.members(member_id) on delete cascade,
  role_code       text not null references public.role_definitions(role_code),
  department_id   text references public.departments(department_id),
  granted_at      timestamptz not null default now(),
  granted_by_member_id text,
  source_request_id text,
  revoked_at      timestamptz,
  revoked_by_member_id text,
  revoke_reason   text,
  constraint role_assignments_revocation_complete check (revoked_at is null or revoked_by_member_id is not null)
);
create unique index role_assignments_active_uq
  on public.role_assignments (member_id, role_code, coalesce(department_id, ''))
  where revoked_at is null;
create index role_assignments_member_idx on public.role_assignments (member_id) where revoked_at is null;

-- Department-scoped roles must name a department; organisation roles must not.
create or replace function app.trg_role_assignment_scope()
returns trigger language plpgsql set search_path = '' as $$
declare v_scope text;
begin
  select scope_kind into v_scope from public.role_definitions where role_code = new.role_code;
  if v_scope = 'department' and new.department_id is null then
    raise exception 'ROLE_DEPARTMENT_SCOPE_REQUIRED';
  elsif v_scope = 'organisation' and new.department_id is not null then
    raise exception 'ROLE_SCOPE_MUST_BE_ORGANISATION';
  end if;
  return new;
end $$;
create trigger role_assignment_scope before insert or update on public.role_assignments
  for each row execute function app.trg_role_assignment_scope();

-- Invitations: one pending invitation per email (replaces SHA-256 document IDs).
create table public.member_invitations (
  invitation_id   text primary key default app.new_id('INV-'),
  member_id       text not null references public.members(member_id),
  email_lower     text not null check (email_lower = lower(email_lower)),
  display_name    text not null,
  tier            text not null check (tier in ('tier_1', 'tier_2', 'tier_3')),
  department_ids  text[] not null check (cardinality(department_ids) between 1 and 10),
  primary_department_id text not null,
  status          text not null default 'invited' check (status in ('invited', 'linked', 'cancelled', 'expired')),
  reason          text not null check (length(reason) between 10 and 1000),
  expires_at      timestamptz not null,
  created_at      timestamptz not null default now(),
  created_by_member_id text not null,
  linked_at       timestamptz,
  cancelled_at    timestamptz,
  cancelled_by_member_id text,
  cancellation_reason text,
  constraint invitation_primary_in_departments check (primary_department_id = any (department_ids))
);
create unique index member_invitations_pending_email_uq on public.member_invitations (email_lower) where status = 'invited';

-- -----------------------------------------------------------------------------
-- Append-only audit log (replaces auditLogs, tierHistory, membershipHistory)
-- -----------------------------------------------------------------------------
create table public.audit_log (
  event_id        uuid primary key default gen_random_uuid(),
  module          text not null,
  event_type      text not null,
  actor_member_id text,
  target_member_id text,
  target_id       text,
  department_id   text,
  reason          text,
  details         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);
create index audit_log_module_idx  on public.audit_log (module, created_at desc);
create index audit_log_target_idx  on public.audit_log (target_member_id, created_at desc);

create or replace function app.trg_audit_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'AUDIT_LOG_IS_APPEND_ONLY';
end $$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function app.trg_audit_append_only();

-- -----------------------------------------------------------------------------
-- Permission helpers. SECURITY DEFINER so they can read access tables without
-- recursive RLS; they only ever answer questions about the CURRENT user.
-- -----------------------------------------------------------------------------

-- Active, linked member for the signed-in Supabase user (NULL otherwise).
create or replace function app.current_member_id()
returns text language sql stable security definer set search_path = '' as $$
  select m.member_id
  from public.members m
  where m.auth_user_id = auth.uid()
    and m.status = 'active'
$$;

create or replace function app.is_active_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.current_member_id() is not null
$$;

create or replace function app.has_role(p_role text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments ra
    where ra.member_id = app.current_member_id()
      and ra.role_code = p_role
      and ra.revoked_at is null)
$$;

-- Capability held through any active role assignment (organisation-wide meaning).
-- Department-scoped roles do NOT satisfy organisation-wide checks.
create or replace function app.has_capability(p_capability text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.role_assignments ra
    join public.role_capabilities rc on rc.role_code = ra.role_code
    join public.role_definitions rd on rd.role_code = ra.role_code
    where ra.member_id = app.current_member_id()
      and ra.revoked_at is null
      and rd.scope_kind = 'organisation'
      and rc.capability_code = p_capability)
$$;

-- Capability held through a department-scoped role FOR THAT department.
create or replace function app.has_department_capability(p_capability text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.role_assignments ra
    join public.role_capabilities rc on rc.role_code = ra.role_code
    where ra.member_id = app.current_member_id()
      and ra.revoked_at is null
      and ra.department_id = p_department
      and rc.capability_code = p_capability)
$$;

create or replace function app.is_department_member(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.member_departments md
    where md.member_id = app.current_member_id() and md.department_id = p_department)
$$;

-- Executive Council Centre readers (Council or Managing Trustee with admin read).
create or replace function app.can_read_council()
returns boolean language sql stable security definer set search_path = '' as $$
  select (app.has_role('executive_council') or app.has_role('managing_trustee'))
     and app.has_capability('admin.members.read')
$$;

-- A Council VOTER: executive_council role specifically (never Managing Trustee alone).
create or replace function app.is_council_voter(p_member text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.role_assignments ra
    join public.members m on m.member_id = ra.member_id and m.status = 'active'
    join public.role_capabilities rc on rc.role_code = ra.role_code and rc.capability_code = 'admin.members.manage'
    where ra.member_id = coalesce(p_member, app.current_member_id())
      and ra.role_code = 'executive_council'
      and ra.revoked_at is null)
$$;

-- Raise a stable error code the client maps to a message (same pattern as today).
create or replace function app.require(p_condition boolean, p_code text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_condition is not true then
    raise exception using errcode = 'P0001', message = p_code;
  end if;
end $$;

create or replace function app.require_member()
returns text language plpgsql stable security definer set search_path = '' as $$
declare v text := app.current_member_id();
begin
  if v is null then
    raise exception using errcode = 'P0001', message = 'NOT_AN_ACTIVE_MEMBER';
  end if;
  return v;
end $$;

-- Validated free text: control characters stripped, trimmed, length-checked.
create or replace function app.clean_text(p_value text, p_min int, p_max int, p_code text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text := btrim(regexp_replace(coalesce(p_value, ''), '[\x00-\x1f\x7f]', ' ', 'g'));
begin
  if length(v) < p_min or length(v) > p_max then
    raise exception using errcode = 'P0001', message = p_code;
  end if;
  return v;
end $$;

create or replace function app.https_url_or_null(p_value text, p_code text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  if v = '' then return null; end if;
  if length(v) > 1000 or v !~* '^https://[^\s]+$' then
    raise exception using errcode = 'P0001', message = p_code;
  end if;
  return v;
end $$;

create or replace function app.audit(
  p_module text, p_event_type text, p_target_member text, p_target_id text,
  p_department text, p_reason text, p_details jsonb default '{}'::jsonb)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.audit_log (module, event_type, actor_member_id, target_member_id, target_id, department_id, reason, details)
  values (p_module, p_event_type, app.current_member_id(), p_target_member, p_target_id, p_department, p_reason, coalesce(p_details, '{}'::jsonb));
$$;
