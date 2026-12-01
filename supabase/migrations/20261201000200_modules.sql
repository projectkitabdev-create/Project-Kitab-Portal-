-- =============================================================================
-- Migration 0200: module tables
-- Firestore collection → table mapping is in README.md §3.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Onboarding
-- -----------------------------------------------------------------------------
create table public.onboarding_templates (
  template_id   text primary key,
  scope_type    text not null check (scope_type in ('organisation', 'department', 'tier', 'role')),
  scope_id      text not null,
  title         text not null check (length(title) between 3 and 140),
  description   text not null default '',
  version       int  not null default 1 check (version >= 1),
  status        text not null default 'published' check (status in ('draft', 'published')),
  review_status text not null default 'starter_content_review_required',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by_member_id text,
  unique (scope_type, scope_id)
);

create table public.onboarding_template_items (
  template_id   text not null references public.onboarding_templates(template_id) on delete cascade,
  item_id       text not null check (item_id ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
  title         text not null check (length(title) between 3 and 160),
  description   text not null check (length(description) between 8 and 800),
  required      boolean not null default true,
  completion_type text not null default 'member_acknowledgement',
  estimated_minutes int not null check (estimated_minutes between 1 and 240),
  sort_order    int not null default 0,
  primary key (template_id, item_id)
);

create table public.onboarding_runs (
  member_id     text primary key references public.members(member_id) on delete cascade,
  status        text not null default 'not_started'
                check (status in ('not_started', 'in_progress', 'member_completed_pending_review', 'completed')),
  review_status text not null default 'not_requested'
                check (review_status in ('not_requested', 'pending_hr_or_department_review', 'changes_requested', 'approved')),
  member_completed_at timestamptz,
  reviewed_at   timestamptz,
  reviewed_by_member_id text,
  review_note   text,
  reopened_at   timestamptz,
  reopen_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Completed item IDs are stable across template versions (no FK to items on purpose).
create table public.onboarding_item_completions (
  member_id     text not null references public.members(member_id) on delete cascade,
  template_id   text not null references public.onboarding_templates(template_id),
  item_id       text not null,
  template_version int not null,
  completed_at  timestamptz not null default now(),
  primary key (member_id, template_id, item_id)
);

create table public.onboarding_reviews (
  review_id     uuid primary key default gen_random_uuid(),
  member_id     text not null references public.members(member_id),
  decision      text not null check (decision in ('approve', 'request_changes')),
  note          text,
  reviewer_member_id text not null references public.members(member_id),
  created_at    timestamptz not null default now(),
  constraint onboarding_review_not_self check (reviewer_member_id <> member_id)
);

-- -----------------------------------------------------------------------------
-- My Work / Department Management
-- -----------------------------------------------------------------------------
create table public.work_assignments (
  assignment_id   text primary key default app.new_id('WA-', 32),
  member_id       text not null references public.members(member_id),
  department_id   text not null references public.departments(department_id),
  title           text not null check (length(title) between 4 and 160),
  description     text not null check (length(description) between 8 and 1200),
  priority        text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status          text not null default 'assigned'
                  check (status in ('assigned', 'in_progress', 'submitted', 'changes_requested', 'approved', 'cancelled')),
  due_date        date,
  assigned_by_member_id text not null references public.members(member_id),
  assigned_at     timestamptz not null default now(),
  started_at      timestamptz,
  submission_count int not null default 0,
  cancelled_at    timestamptz,
  cancelled_by_member_id text,
  cancel_reason   text,
  is_demo         boolean not null default false,
  updated_at      timestamptz not null default now(),
  constraint work_not_self_assigned check (assigned_by_member_id <> member_id),
  constraint work_cancel_complete check ((status = 'cancelled') = (cancelled_at is not null))
);
create index work_assignments_member_idx on public.work_assignments (member_id, status, due_date);
create index work_assignments_dept_idx   on public.work_assignments (department_id, status, due_date);
create index work_assignments_updated_idx on public.work_assignments (updated_at desc);

-- Submissions and their reviews (merges workSubmissions + workReviews).
create table public.work_submissions (
  submission_id   uuid primary key default gen_random_uuid(),
  assignment_id   text not null references public.work_assignments(assignment_id),
  member_id       text not null references public.members(member_id),
  department_id   text not null references public.departments(department_id),
  revision_number int  not null check (revision_number >= 1),
  note            text check (length(note) <= 1500),
  evidence_url    text check (evidence_url ~* '^https://[^\s]+$'),
  submitted_at    timestamptz not null default now(),
  review_status   text not null default 'pending_review'
                  check (review_status in ('pending_review', 'approved', 'changes_requested', 'superseded')),
  reviewed_by_member_id text references public.members(member_id),
  reviewed_at     timestamptz,
  review_note     text,
  unique (assignment_id, revision_number),
  constraint submission_has_content check (coalesce(note, '') <> '' or evidence_url is not null),
  constraint submission_review_not_self check (reviewed_by_member_id is null or reviewed_by_member_id <> member_id)
);
-- At most ONE pending submission per assignment: double-clicks can no longer
-- create orphaned pending submissions (audit DATA-004).
create unique index work_submissions_one_pending_uq on public.work_submissions (assignment_id) where review_status = 'pending_review';

-- -----------------------------------------------------------------------------
-- Campaigns Division
-- -----------------------------------------------------------------------------
create table public.campaigns (
  campaign_id   text primary key default ('cmp_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24)),
  title         text not null check (length(title) between 3 and 120),
  summary       text not null default '' check (length(summary) <= 1500),
  status        text not null default 'planning' check (status in ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  stage         text not null default 'ideation'
                check (stage in ('ideation', 'planning', 'approval', 'execution', 'monitoring', 'evaluation', 'closed')),
  start_date    date,
  target_date   date not null,
  created_by_member_id text not null,
  updated_by_member_id text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint campaign_dates check (start_date is null or target_date >= start_date)
);

-- Proposed lifecycle (audit DATA-006). Owner to confirm.
create table public.campaign_status_transitions (
  from_status text not null,
  to_status   text not null,
  primary key (from_status, to_status)
);

create table public.campaign_departments (
  campaign_id   text not null references public.campaigns(campaign_id) on delete cascade,
  department_id text not null references public.departments(department_id),
  primary key (campaign_id, department_id)
);

-- Composite FK: a milestone/workstream can only reference a PARTICIPATING
-- department, and a department cannot be removed while referenced (RESTRICT).
create table public.campaign_milestones (
  milestone_id  text primary key default ('cms_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24)),
  campaign_id   text not null references public.campaigns(campaign_id),
  department_id text,
  title         text not null check (length(title) between 3 and 160),
  description   text not null default '',
  status        text not null default 'pending' check (status in ('pending', 'in_progress', 'blocked', 'completed')),
  due_date      date,
  created_by_member_id text not null,
  updated_by_member_id text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (campaign_id, department_id) references public.campaign_departments(campaign_id, department_id) on delete restrict
);
create index campaign_milestones_campaign_idx on public.campaign_milestones (campaign_id, due_date);

create table public.campaign_workstreams (
  workstream_id text primary key default ('cws_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24)),
  campaign_id   text not null references public.campaigns(campaign_id),
  department_id text not null,
  title         text not null check (length(title) between 3 and 160),
  description   text not null default '',
  status        text not null default 'planned' check (status in ('planned', 'in_progress', 'blocked', 'completed')),
  due_date      date,
  created_by_member_id text not null,
  updated_by_member_id text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (campaign_id, department_id) references public.campaign_departments(campaign_id, department_id) on delete restrict
);
create index campaign_workstreams_campaign_idx on public.campaign_workstreams (campaign_id, due_date);

create table public.campaign_activity (
  activity_id   uuid primary key default gen_random_uuid(),
  campaign_id   text not null references public.campaigns(campaign_id),
  event_type    text not null,
  summary       text not null,
  actor_member_id text not null,
  created_at    timestamptz not null default now()
);
create index campaign_activity_idx on public.campaign_activity (campaign_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Volunteering Hours Programme
-- -----------------------------------------------------------------------------
create table public.volunteering_config (
  singleton             boolean primary key default true check (singleton),
  programme_launch_at   timestamptz not null,
  rule_version          text not null,
  legacy_window_open    boolean not null default false,
  legacy_window_start   date,
  legacy_window_end     date,
  legacy_window_notice  text not null default 'Legacy hours can only be submitted during the HR-published legacy window.',
  holiday_dates         date[] not null default '{}',
  launched_by_member_id text not null,
  updated_by_member_id  text,
  updated_at            timestamptz not null default now(),
  constraint legacy_window_dates check (not legacy_window_open or (legacy_window_start is not null and legacy_window_end >= legacy_window_start))
);

create table public.volunteering_milestones (
  level   int primary key check (level between 1 and 5),
  hours   numeric(6,2) not null,
  title   text not null,
  signer  text not null,
  meaning text not null
);

-- Programme membership status (fraud removal). The LEDGER itself is a view.
create table public.volunteering_enrolments (
  member_id         text primary key references public.members(member_id),
  programme_status  text not null default 'active' check (programme_status in ('active', 'removed')),
  removal_reason    text,
  removed_at        timestamptz,
  removed_by_member_id text,
  created_at        timestamptz not null default now()
);

create table public.volunteering_entries (
  entry_id          text primary key default app.new_id('VH-', 32),
  member_id         text not null references public.members(member_id),
  department_id     text not null references public.departments(department_id),
  rule_group        text not null,
  activity_id       text not null,
  activity_label    text not null,
  rule_version      text not null,
  activity_date     date not null,
  activity_completed_at timestamptz not null,
  submitted_at      timestamptz not null default now(),
  calculated_hours  numeric(6,2) not null check (calculated_hours >= 0),
  max_awarded_hours numeric(6,2) not null check (max_awarded_hours >= 0),
  approved_hours    numeric(6,2) not null default 0 check (approved_hours >= 0),
  output_description text not null check (length(output_description) between 10 and 1200),
  evidence_url      text check (evidence_url ~* '^https://[^\s]+$'),
  pre_approval_reference text,
  requires_output   boolean not null default false,
  requires_pre_approval boolean not null default false,
  output_verified   boolean not null default false,
  input_values      jsonb not null default '{}'::jsonb,
  unique_reference  text,                    -- e.g. module reference for one-off outputs
  daily_units       int not null default 0,  -- replaces volunteeringDailyCounters
  status            text not null default 'pending_review' check (status in ('pending_review', 'approved', 'adjusted', 'rejected')),
  review_route      text not null check (review_route in ('department_manager', 'integrated_operations', 'executive_council')),
  late_band         text not null,
  review_due_at     timestamptz not null,
  reviewer_member_id text references public.members(member_id),
  reviewed_at       timestamptz,
  review_decision   text check (review_decision in ('approve', 'adjust', 'reject')),
  review_note       text,
  constraint vol_award_within_max check (approved_hours <= max_awarded_hours),
  constraint vol_review_not_self check (reviewer_member_id is null or reviewer_member_id <> member_id),
  constraint vol_reviewed_complete check ((status = 'pending_review') = (reviewed_at is null))
);
-- Replaces volunteeringActivityKeys: a unique one-off output may only be claimed once
-- unless the earlier claim was rejected.
create unique index volunteering_unique_activity_uq
  on public.volunteering_entries (member_id, department_id, activity_id, lower(unique_reference))
  where unique_reference is not null and status <> 'rejected';
-- Review queues are filtered AND ordered in the index (audit DATA-001).
create index volunteering_queue_dept_idx  on public.volunteering_entries (department_id, review_due_at) where status = 'pending_review';
create index volunteering_queue_route_idx on public.volunteering_entries (review_route, review_due_at) where status = 'pending_review';
create index volunteering_member_idx      on public.volunteering_entries (member_id, submitted_at desc);

create table public.volunteering_legacy_claims (
  member_id         text primary key references public.members(member_id),
  estimated_hours   numeric(8,2) not null check (estimated_hours between 0.5 and 10000),
  credit_rate       numeric(4,2) not null,
  credited_hours_on_approval numeric(6,2) not null,
  explanation       text not null check (length(explanation) between 20 and 1200),
  evidence_url      text check (evidence_url ~* '^https://[^\s]+$'),
  status            text not null default 'pending_hr_review' check (status in ('pending_hr_review', 'approved', 'rejected')),
  submitted_at      timestamptz not null default now(),
  reviewed_at       timestamptz,
  reviewed_by_member_id text,
  review_note       text,
  constraint legacy_review_not_self check (reviewed_by_member_id is null or reviewed_by_member_id <> member_id)
);

create table public.volunteering_certificate_requests (
  request_id        text primary key default app.new_id('VCR-', 32),
  member_id         text not null references public.members(member_id),
  level             int not null references public.volunteering_milestones(level),
  certificate_title text not null,
  required_signatory text not null,
  status            text not null default 'requested' check (status in ('requested', 'preparing', 'dispatched', 'rejected', 'voided')),
  requested_at      timestamptz not null default now(),
  dispatch_due_at   timestamptz not null,
  signatory_name    text,
  dispatch_method   text,
  dispatched_at     timestamptz,
  hr_note           text,
  processed_by_member_id text,
  voided_at         timestamptz,
  constraint cert_dispatch_complete check (status <> 'dispatched' or (signatory_name is not null and dispatch_method is not null and dispatched_at is not null))
);
create index volunteering_certificates_member_idx on public.volunteering_certificate_requests (member_id, requested_at desc);

create table public.volunteering_milestone_events (
  event_id          uuid primary key default gen_random_uuid(),
  member_id         text not null references public.members(member_id),
  level             int not null references public.volunteering_milestones(level),
  source            text not null check (source in ('live', 'legacy')),
  announcement_text text not null,
  created_at        timestamptz not null default now(),
  unique (member_id, level)
);
create index volunteering_milestone_events_recent_idx on public.volunteering_milestone_events (created_at desc);

-- Derived ledger: never drifts from the entries that produced it.
-- security_invoker = true means the caller's RLS on the base tables applies.
create view public.volunteering_ledgers with (security_invoker = true) as
select
  m.member_id,
  m.display_name                                  as member_name,
  coalesce(e.programme_status, 'active')          as programme_status,
  coalesce(live.live_hours, 0)                    as live_approved_hours,
  case when lc.status = 'approved' then lc.credited_hours_on_approval else 0 end as legacy_credited_hours,
  coalesce(live.live_hours, 0)
    + case when lc.status = 'approved' then lc.credited_hours_on_approval else 0 end as total_approved_hours,
  coalesce(live.submitted, 0)                     as submitted_entries,
  coalesce(live.approved, 0)                      as approved_entries,
  coalesce(ms.highest_level, 0)                   as highest_milestone_level,
  live.last_approved_at
from public.members m
left join public.volunteering_enrolments e on e.member_id = m.member_id
left join public.volunteering_legacy_claims lc on lc.member_id = m.member_id
left join lateral (
  select sum(ve.approved_hours) filter (where ve.status in ('approved', 'adjusted')) as live_hours,
         count(*) as submitted,
         count(*) filter (where ve.status in ('approved', 'adjusted')) as approved,
         max(ve.reviewed_at) filter (where ve.status in ('approved', 'adjusted')) as last_approved_at
  from public.volunteering_entries ve where ve.member_id = m.member_id) live on true
left join lateral (
  select max(level) as highest_level from public.volunteering_milestone_events me where me.member_id = m.member_id) ms on true;

-- -----------------------------------------------------------------------------
-- Executive Council governance
-- -----------------------------------------------------------------------------
-- Immutable policy history: the current policy is the highest version.
create table public.governance_policies (
  version     int primary key check (version >= 1),
  appointment_approvals_required          int not null check (appointment_approvals_required between 1 and 10),
  council_appointment_approvals_required  int not null check (council_appointment_approvals_required between 2 and 10),
  decision_quorum_percent                 int not null check (decision_quorum_percent between 1 and 100),
  decision_approval_percent               int not null check (decision_approval_percent between 51 and 100),
  founder_signoff_major_decisions         boolean not null default false,
  founder_signoff_council_appointments    boolean not null default false,
  minimum_voting_days                     int not null default 0 check (minimum_voting_days between 0 and 30), -- new, audit SEC-004
  proposal_id text not null,
  approved_by_member_id text not null,
  approved_at timestamptz not null default now()
);

create table public.governance_policy_proposals (
  proposal_id   text primary key default app.new_id('EGP-'),
  base_policy_version int not null default 0,
  appointment_approvals_required          int not null check (appointment_approvals_required between 1 and 10),
  council_appointment_approvals_required  int not null check (council_appointment_approvals_required between 2 and 10),
  decision_quorum_percent                 int not null check (decision_quorum_percent between 1 and 100),
  decision_approval_percent               int not null check (decision_approval_percent between 51 and 100),
  founder_signoff_major_decisions         boolean not null default false,
  founder_signoff_council_appointments    boolean not null default false,
  minimum_voting_days                     int not null default 0 check (minimum_voting_days between 0 and 30),
  status        text not null default 'pending_approval' check (status in ('pending_approval', 'approved', 'rejected', 'withdrawn')),
  requested_by_member_id text not null references public.members(member_id),
  reason        text not null,
  reviewed_by_member_id text references public.members(member_id),
  reviewed_at   timestamptz,
  review_note   text,
  created_at    timestamptz not null default now(),
  constraint policy_review_not_self check (reviewed_by_member_id is null or reviewed_by_member_id <> requested_by_member_id)
);
create unique index governance_one_pending_proposal_uq on public.governance_policy_proposals ((true)) where status = 'pending_approval';

-- Appointments AND revocations (audit SEC-002) share one approval workflow.
create table public.appointment_requests (
  request_id      text primary key default app.new_id('EAP-'),
  action          text not null check (action in ('appoint', 'revoke')),
  target_member_id text not null references public.members(member_id),
  role_code       text not null references public.role_definitions(role_code),
  department_ids  text[] not null default '{}',
  -- For a revocation that removes the member's last appointed role: the regular tier they return to.
  return_tier     text check (return_tier in ('tier_1', 'tier_2', 'tier_3')),
  policy_version  int not null references public.governance_policies(version),
  required_approvals int not null check (required_approvals >= 1),
  trustee_signoff_required boolean not null default false,
  status          text not null default 'pending_approval'
                  check (status in ('pending_approval', 'awaiting_trustee_signoff', 'applied', 'rejected', 'withdrawn')),
  requested_by_member_id text not null references public.members(member_id),
  reason          text not null,
  decided_by_member_id text,
  decided_at      timestamptz,
  decision_note   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint appointment_not_self check (requested_by_member_id <> target_member_id)
);
create unique index appointment_one_open_uq on public.appointment_requests (target_member_id, role_code, action)
  where status in ('pending_approval', 'awaiting_trustee_signoff');

create table public.appointment_approvals (
  request_id    text not null references public.appointment_requests(request_id),
  member_id     text not null references public.members(member_id),
  note          text not null,
  approved_at   timestamptz not null default now(),
  primary key (request_id, member_id)
);

-- Role-template (capability) change requests. Replaces adminAccessRequests.
create table public.role_template_change_requests (
  request_id    text primary key default app.new_id('ACR-'),
  role_code     text not null references public.role_definitions(role_code),
  base_template_version int not null,
  proposed_capability_codes text[] not null,
  status        text not null default 'pending_approval' check (status in ('pending_approval', 'approved', 'rejected', 'withdrawn')),
  requested_by_member_id text not null references public.members(member_id),
  reason        text not null,
  reviewed_by_member_id text references public.members(member_id),
  reviewed_at   timestamptz,
  review_note   text,
  created_at    timestamptz not null default now(),
  constraint template_review_not_self check (reviewed_by_member_id is null or reviewed_by_member_id <> requested_by_member_id)
);

create table public.council_decisions (
  decision_id   text primary key default app.new_id('ECD-'),
  title         text not null check (length(title) between 5 and 180),
  summary       text not null check (length(summary) between 20 and 3000),
  category      text not null check (category in ('strategic', 'organisational', 'policy', 'financial', 'partnership', 'major_campaign', 'other')),
  is_major      boolean not null default false,
  status        text not null default 'open_for_vote'
                check (status in ('open_for_vote', 'awaiting_trustee_signoff', 'approved', 'not_approved', 'withdrawn')),
  policy_version int not null references public.governance_policies(version),
  quorum_percent int not null,
  approval_percent int not null,
  founder_signoff_required boolean not null default false,
  voting_opens_at  timestamptz not null default now(),
  earliest_resolution_at timestamptz not null default now(),   -- audit SEC-004
  requested_by_member_id text not null references public.members(member_id),
  council_size_at_resolution int,
  votes_approve int, votes_reject int, votes_abstain int,
  resolved_by_member_id text,
  resolved_at   timestamptz,
  resolution_note text,
  trustee_signed_by_member_id text,
  trustee_signed_at timestamptz,
  trustee_note  text,
  created_at    timestamptz not null default now()
);

create table public.council_votes (
  decision_id   text not null references public.council_decisions(decision_id),
  voter_member_id text not null references public.members(member_id),
  vote          text not null check (vote in ('approve', 'reject', 'abstain')),
  note          text not null check (length(note) between 10 and 1000),
  created_at    timestamptz not null default now(),
  primary key (decision_id, voter_member_id)       -- one vote per member, enforced by the DB
);

-- -----------------------------------------------------------------------------
-- Notifications (Inbox)
-- -----------------------------------------------------------------------------
create table public.notifications (
  notification_id text primary key default app.new_id('NTF-', 32),
  recipient_member_id text not null references public.members(member_id) on delete cascade,
  module        text not null,
  event_type    text not null,
  title         text not null check (length(title) between 1 and 120),
  body          text not null check (length(body) between 1 and 320),
  action_view   text check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                                            'hr', 'administration', 'executive', 'onboarding', 'profile')),
  related_record_id text,
  priority      text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  is_read       boolean not null default false,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
-- Newest-first paging with an exact unread count (audit DATA-001).
create index notifications_inbox_idx  on public.notifications (recipient_member_id, created_at desc);
create index notifications_unread_idx on public.notifications (recipient_member_id) where not is_read;

create or replace function app.notify(
  p_recipient text, p_module text, p_event_type text, p_title text, p_body text,
  p_action_view text default null, p_related text default null, p_priority text default 'normal')
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.notifications (recipient_member_id, module, event_type, title, body, action_view, related_record_id, priority)
  select p_recipient, p_module, p_event_type, left(p_title, 120), left(p_body, 320), p_action_view, p_related, p_priority
  where p_recipient is not null
    and exists (select 1 from public.members m where m.member_id = p_recipient);
$$;

-- Members holding an organisation-wide capability via a given role (recipient lookup).
create or replace function app.members_with_capability(p_capability text, p_roles text[], p_department text default null)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id
  from public.role_assignments ra
  join public.role_capabilities rc on rc.role_code = ra.role_code and rc.capability_code = p_capability
  join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null
    and ra.role_code = any (p_roles)
    and (p_department is null or ra.department_id = p_department)
$$;
