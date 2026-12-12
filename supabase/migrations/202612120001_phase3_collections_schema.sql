-- ============================================================================
-- RecoverIQ 3.1 - Phase 3: Intelligent Collections, Activities & PTP Schema
-- Migration: 202612120001_phase3_collections_schema.sql
--
-- Prerequisites:
--   Requires Phase 1 & Phase 2 migrations:
--     - 202612030001_phase1_identity_rbac.sql
--     - 202612030002_phase1_rls_policies.sql
--     - 202612110001_phase2_account_loan_schema.sql
--     - 202612110002_phase2_rls_policies.sql
--     - 202612110003_service_role_grants.sql
--
-- Assignment Precedence Design:
--   1. Collection-Case Assignment (`collection_cases.assigned_agent_id`)
--      governs case-level execution for a specific delinquency episode.
--   2. Loan-Level Assignment (`public.account_assignments` where
--      `loan_account_id IS NOT NULL`, `account_reference = 'LOAN:' || loan_account_number`)
--      is synchronized safely on case assignment without overwriting borrower defaults.
--   3. Borrower-Level Assignment (`public.account_assignments` where
--      `borrower_account_id IS NOT NULL AND loan_account_id IS NULL`) remains
--      preserved as the borrower default across other loans.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Phase 3 Domain Enums & State History Enum Extension
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'collection_case_status') then
    create type public.collection_case_status as enum (
      'open',
      'in_progress',
      'ptp_active',
      'escalated',
      'resolved',
      'closed'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'collection_priority_category') then
    create type public.collection_priority_category as enum (
      'low',
      'medium',
      'high',
      'critical'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'collection_activity_type') then
    create type public.collection_activity_type as enum (
      'call',
      'sms',
      'whatsapp',
      'email',
      'field_visit',
      'payment_discussion',
      'escalation_review',
      'note'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'collection_activity_outcome') then
    create type public.collection_activity_outcome as enum (
      'contacted',
      'no_answer',
      'callback_requested',
      'promise_made',
      'payment_discussed',
      'dispute_raised',
      'hardship_indicated',
      'broken_promise',
      'refused',
      'other'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'collection_promise_status') then
    create type public.collection_promise_status as enum (
      'pending',
      'kept',
      'partially_kept',
      'broken',
      'cancelled'
    );
  end if;
end
$$;

alter type public.state_history_entity_type add value if not exists 'collection_case';
alter type public.state_history_entity_type add value if not exists 'collection_promise';

-- ----------------------------------------------------------------------------
-- 2. Non-destructive Composite Unique Constraints on Phase 2 Tables
--    Required so Phase 3 tenant-safe FKs enforce (institution, loan, borrower, episode).
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'uq_delinquency_inst_loan_borrower_id'
  ) then
    alter table public.delinquency_episodes
      add constraint uq_delinquency_inst_loan_borrower_id
      unique (institution_id, loan_id, borrower_id, id);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'uq_payment_inst_loan_borrower_id'
  ) then
    alter table public.loan_payments
      add constraint uq_payment_inst_loan_borrower_id
      unique (institution_id, loan_id, borrower_id, id);
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Collection Cases
-- ----------------------------------------------------------------------------
create table if not exists public.collection_cases (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  case_number text not null check (char_length(trim(case_number)) between 3 and 64),
  loan_id uuid not null,
  borrower_id uuid not null,
  delinquency_episode_id uuid not null,
  assigned_agent_id uuid,
  status public.collection_case_status not null default 'open',
  priority_score integer not null default 0 check (priority_score between 0 and 100),
  priority_category public.collection_priority_category not null default 'low',
  priority_factors jsonb not null default '[]'::jsonb,
  scoring_version text not null default 'v1.0',
  recommended_action text not null default 'review_case',
  dpd_snapshot integer not null default 0 check (dpd_snapshot >= 0),
  overdue_paise_snapshot bigint not null default 0 check (overdue_paise_snapshot >= 0),
  next_follow_up_at timestamptz,
  escalated_at timestamptz,
  escalated_by uuid references public.user_profiles(id) on delete set null,
  resolution_notes text,
  closed_at timestamptz,
  created_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_collection_cases_inst_id unique (institution_id, id),
  constraint uq_collection_cases_inst_case_number unique (institution_id, case_number),
  constraint uq_collection_cases_inst_loan_borrower_id unique (institution_id, loan_id, borrower_id, id),
  constraint fk_case_loan_borrower_same_inst
    foreign key (institution_id, loan_id, borrower_id)
    references public.loan_accounts(institution_id, id, borrower_id)
    on delete restrict,
  constraint fk_case_episode_same_inst_loan_borrower
    foreign key (institution_id, loan_id, borrower_id, delinquency_episode_id)
    references public.delinquency_episodes(institution_id, loan_id, borrower_id, id)
    on delete restrict,
  constraint fk_case_assigned_agent_same_inst
    foreign key (institution_id, assigned_agent_id)
    references public.institution_memberships(institution_id, user_id)
    on delete restrict
);

-- Prevent duplicate active cases for the same delinquency episode or loan
create unique index if not exists uq_collection_cases_one_open_per_episode
  on public.collection_cases(institution_id, delinquency_episode_id)
  where status not in ('resolved', 'closed');

create unique index if not exists uq_collection_cases_one_open_per_loan
  on public.collection_cases(institution_id, loan_id)
  where status not in ('resolved', 'closed');

create index if not exists idx_collection_cases_inst_status
  on public.collection_cases(institution_id, status);

create index if not exists idx_collection_cases_inst_priority
  on public.collection_cases(institution_id, priority_category, priority_score desc);

create index if not exists idx_collection_cases_inst_agent_open
  on public.collection_cases(institution_id, assigned_agent_id, priority_score desc)
  where status not in ('resolved', 'closed');

create index if not exists idx_collection_cases_inst_followup_open
  on public.collection_cases(institution_id, next_follow_up_at)
  where status not in ('resolved', 'closed') and next_follow_up_at is not null;

create index if not exists idx_collection_cases_inst_loan
  on public.collection_cases(institution_id, loan_id);

create index if not exists idx_collection_cases_inst_borrower
  on public.collection_cases(institution_id, borrower_id);

create trigger trg_collection_cases_updated_at
  before update on public.collection_cases
  for each row execute function public.set_updated_at();

create or replace function public.enforce_collection_case_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ep_status public.delinquency_status;
  v_has_open_delinquency boolean;
begin
  if tg_op = 'DELETE' then
    raise exception 'collection_cases historical records cannot be deleted';
  end if;

  -- Validate assigned_agent_id holds active agent membership in same institution
  if new.assigned_agent_id is not null then
    if not exists (
      select 1
      from public.institution_memberships am
      join public.user_profiles aup on aup.id = am.user_id
      where am.institution_id = new.institution_id
        and am.user_id = new.assigned_agent_id
        and am.role = 'agent'::public.app_role
        and am.status = 'active'::public.membership_status
        and aup.is_active = true
    ) then
      raise exception 'assigned_agent_id must be an active agent in institution %', new.institution_id;
    end if;
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('open'::public.collection_case_status, 'in_progress'::public.collection_case_status) then
      raise exception 'New collection cases must start in open or in_progress status';
    end if;
    return new;
  end if;

  -- Prevent tampering with core relational anchors
  if new.institution_id is distinct from old.institution_id
     or new.loan_id is distinct from old.loan_id
     or new.borrower_id is distinct from old.borrower_id
     or new.delinquency_episode_id is distinct from old.delinquency_episode_id then
    raise exception 'Collection case tenant, loan, borrower, and episode links are immutable';
  end if;

  if new.assigned_agent_id is distinct from old.assigned_agent_id
     and pg_catalog.current_setting('recoveriq.assignment_tx', true) <> 'on' then
    raise exception 'Case assignment changes must execute via assign_collection_case transaction';
  end if;

  -- Lifecycle state machine enforcement
  if new.status is distinct from old.status then
    if old.status = 'closed'::public.collection_case_status then
      raise exception 'Closed collection cases are terminal and cannot transition to %', new.status;
    end if;

    if old.status = 'resolved'::public.collection_case_status then
      if new.status = 'closed'::public.collection_case_status then
        null;
      elsif new.status in ('open'::public.collection_case_status, 'in_progress'::public.collection_case_status)
            and pg_catalog.current_setting('recoveriq.case_reopen_tx', true) = 'on' then
        new.closed_at := null;
      else
        raise exception 'Invalid transition from resolved to %; use controlled reopen workflow', new.status;
      end if;
    elsif old.status = 'open'::public.collection_case_status
          and new.status not in ('in_progress'::public.collection_case_status, 'escalated'::public.collection_case_status) then
      raise exception 'Invalid collection case transition from open to %', new.status;
    elsif old.status = 'in_progress'::public.collection_case_status
          and new.status not in (
            'ptp_active'::public.collection_case_status,
            'escalated'::public.collection_case_status,
            'resolved'::public.collection_case_status
          ) then
      raise exception 'Invalid collection case transition from in_progress to %', new.status;
    elsif old.status = 'ptp_active'::public.collection_case_status
          and new.status not in (
            'in_progress'::public.collection_case_status,
            'escalated'::public.collection_case_status,
            'resolved'::public.collection_case_status
          ) then
      raise exception 'Invalid collection case transition from ptp_active to %', new.status;
    elsif old.status = 'escalated'::public.collection_case_status
          and new.status not in (
            'in_progress'::public.collection_case_status,
            'resolved'::public.collection_case_status
          ) then
      raise exception 'Invalid collection case transition from escalated to %', new.status;
    end if;

    -- Case resolution guard: never resolve while active/escalated delinquency remains
    if new.status = 'resolved'::public.collection_case_status then
      select de.status into v_ep_status
      from public.delinquency_episodes de
      where de.institution_id = new.institution_id
        and de.id = new.delinquency_episode_id;

      select exists (
        select 1
        from public.delinquency_episodes de2
        where de2.institution_id = new.institution_id
          and de2.loan_id = new.loan_id
          and de2.status in ('active'::public.delinquency_status, 'escalated'::public.delinquency_status)
      ) into v_has_open_delinquency;

      if v_ep_status in ('active'::public.delinquency_status, 'escalated'::public.delinquency_status)
         or v_has_open_delinquency then
        raise exception 'Cannot resolve collection case while active or escalated delinquency remains on the loan';
      end if;
    end if;

    if new.status = 'escalated'::public.collection_case_status then
      new.escalated_at := pg_catalog.coalesce(new.escalated_at, pg_catalog.timezone('utc', pg_catalog.now()));
      new.escalated_by := pg_catalog.coalesce(new.escalated_by, auth.uid());
    end if;

    if new.status = 'closed'::public.collection_case_status then
      new.closed_at := pg_catalog.coalesce(new.closed_at, pg_catalog.timezone('utc', pg_catalog.now()));
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_enforce_collection_case_integrity
  before update or insert or delete on public.collection_cases
  for each row execute function public.enforce_collection_case_integrity();

-- ----------------------------------------------------------------------------
-- 4. Collection Activities (Append-Only Outreach Ledger)
-- ----------------------------------------------------------------------------
create table if not exists public.collection_activities (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  case_id uuid not null,
  loan_id uuid not null,
  borrower_id uuid not null,
  actor_user_id uuid not null references public.user_profiles(id) on delete restrict,
  activity_type public.collection_activity_type not null,
  outcome public.collection_activity_outcome not null,
  borrower_response text,
  notes text,
  contacted_at timestamptz not null default timezone('utc', now()),
  next_follow_up_at timestamptz,
  corrects_activity_id uuid,
  created_at timestamptz not null default timezone('utc', now()),
  constraint uq_collection_activities_inst_case_id unique (institution_id, case_id, id),
  constraint fk_activity_case_same_inst_loan_borrower
    foreign key (institution_id, loan_id, borrower_id, case_id)
    references public.collection_cases(institution_id, loan_id, borrower_id, id)
    on delete restrict,
  constraint fk_activity_correction_same_inst_case
    foreign key (institution_id, case_id, corrects_activity_id)
    references public.collection_activities(institution_id, case_id, id)
    on delete restrict,
  constraint chk_activity_not_self_correction
    check (corrects_activity_id is null or corrects_activity_id <> id)
);

create index if not exists idx_collection_activities_case_contacted
  on public.collection_activities(institution_id, case_id, contacted_at desc);

create index if not exists idx_collection_activities_inst_contacted
  on public.collection_activities(institution_id, contacted_at desc);

create index if not exists idx_collection_activities_actor
  on public.collection_activities(institution_id, actor_user_id, contacted_at desc);

create or replace function public.validate_and_lock_collection_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assigned_agent uuid;
  v_actor_role public.app_role;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception 'collection_activities is append-only; insert a correction activity referencing corrects_activity_id instead';
  end if;

  select im.role
  into v_actor_role
  from public.institution_memberships im
  join public.user_profiles up on up.id = im.user_id
  where im.institution_id = new.institution_id
    and im.user_id = new.actor_user_id
    and im.status = 'active'::public.membership_status
    and im.role in ('institution_admin'::public.app_role, 'manager'::public.app_role, 'agent'::public.app_role)
    and up.is_active = true
  limit 1;

  if v_actor_role is null then
    raise exception 'Activity actor must hold an active admin, manager, or agent membership in institution %', new.institution_id;
  end if;

  if v_actor_role = 'agent'::public.app_role then
    select c.assigned_agent_id
    into v_assigned_agent
    from public.collection_cases c
    where c.institution_id = new.institution_id
      and c.id = new.case_id;

    if v_assigned_agent is distinct from new.actor_user_id then
      raise exception 'Agent actor % is not assigned to collection case %', new.actor_user_id, new.case_id;
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_collection_activities_append_only
  before insert or update or delete on public.collection_activities
  for each row execute function public.validate_and_lock_collection_activity();

-- ----------------------------------------------------------------------------
-- 5. Collection Promises (Promise-to-Pay Tracking — Never Alters Balances Directly)
-- ----------------------------------------------------------------------------
create table if not exists public.collection_promises (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  case_id uuid not null,
  loan_id uuid not null,
  borrower_id uuid not null,
  promised_amount_paise bigint not null check (promised_amount_paise > 0),
  fulfilled_amount_paise bigint not null default 0 check (fulfilled_amount_paise >= 0),
  promised_date date not null,
  status public.collection_promise_status not null default 'pending',
  follow_up_action text,
  recorded_by uuid references public.user_profiles(id) on delete set null,
  reviewed_by uuid references public.user_profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_collection_promises_inst_id unique (institution_id, id),
  constraint uq_collection_promises_inst_loan_borrower_id unique (institution_id, loan_id, borrower_id, id),
  constraint fk_promise_case_same_inst_loan_borrower
    foreign key (institution_id, loan_id, borrower_id, case_id)
    references public.collection_cases(institution_id, loan_id, borrower_id, id)
    on delete restrict,
  constraint chk_promise_fulfilled_le_promised
    check (fulfilled_amount_paise <= promised_amount_paise),
  constraint chk_promise_kept_requires_full_allocation
    check (
      (status = 'kept'::public.collection_promise_status and fulfilled_amount_paise = promised_amount_paise)
      or status <> 'kept'::public.collection_promise_status
    ),
  constraint chk_promise_partial_requires_positive_allocation
    check (
      (status = 'partially_kept'::public.collection_promise_status and fulfilled_amount_paise > 0 and fulfilled_amount_paise < promised_amount_paise)
      or status <> 'partially_kept'::public.collection_promise_status
    )
);

create index if not exists idx_collection_promises_inst_status_date
  on public.collection_promises(institution_id, status, promised_date);

create index if not exists idx_collection_promises_case_created
  on public.collection_promises(institution_id, case_id, created_at desc);

create index if not exists idx_collection_promises_active_date
  on public.collection_promises(institution_id, promised_date)
  where status in ('pending', 'partially_kept');

create trigger trg_collection_promises_updated_at
  before update on public.collection_promises
  for each row execute function public.set_updated_at();

create or replace function public.protect_collection_promise_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'collection_promises history is preserved and cannot be deleted';
  end if;

  if pg_catalog.current_setting('recoveriq.promise_tx', true) = 'on' then
    return new;
  end if;

  if new.fulfilled_amount_paise is distinct from old.fulfilled_amount_paise then
    raise exception 'fulfilled_amount_paise can only be changed via confirmed promise_payment_allocations RPC or payment reversal';
  end if;

  if new.status in ('kept'::public.collection_promise_status, 'partially_kept'::public.collection_promise_status)
     and new.status is distinct from old.status then
    raise exception 'Promise fulfilment statuses (kept / partially_kept) require verified confirmed payment allocation';
  end if;

  if new.promised_amount_paise is distinct from old.promised_amount_paise
     or new.institution_id is distinct from old.institution_id
     or new.case_id is distinct from old.case_id
     or new.loan_id is distinct from old.loan_id
     or new.borrower_id is distinct from old.borrower_id then
    raise exception 'Core promise amount and tenant/case links cannot be modified directly';
  end if;

  return new;
end;
$$;

create trigger trg_protect_collection_promise_integrity
  before update or delete on public.collection_promises
  for each row execute function public.protect_collection_promise_integrity();

-- ----------------------------------------------------------------------------
-- 6. Promise-to-Payment Allocations (Multi-Payment Reconciliation & Reversals)
-- ----------------------------------------------------------------------------
create table if not exists public.promise_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  promise_id uuid not null,
  payment_id uuid not null,
  loan_id uuid not null,
  borrower_id uuid not null,
  entry_type text not null default 'allocation' check (entry_type in ('allocation', 'reversal')),
  allocated_amount_paise bigint not null check (allocated_amount_paise > 0),
  idempotency_key text not null check (char_length(trim(idempotency_key)) between 4 and 128),
  created_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint uq_promise_alloc_idempotency unique (institution_id, idempotency_key),
  constraint uq_promise_payment_entry unique (promise_id, payment_id, entry_type),
  constraint fk_promise_alloc_promise_same_inst
    foreign key (institution_id, loan_id, borrower_id, promise_id)
    references public.collection_promises(institution_id, loan_id, borrower_id, id)
    on delete restrict,
  constraint fk_promise_alloc_payment_same_inst
    foreign key (institution_id, loan_id, borrower_id, payment_id)
    references public.loan_payments(institution_id, loan_id, borrower_id, id)
    on delete restrict
);

create index if not exists idx_promise_payment_allocations_promise
  on public.promise_payment_allocations(institution_id, promise_id, created_at desc);

create index if not exists idx_promise_payment_allocations_payment
  on public.promise_payment_allocations(institution_id, payment_id);

create or replace function public.prevent_promise_allocation_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'promise_payment_allocations is append-only and cannot be updated or deleted';
end;
$$;

create trigger trg_promise_payment_allocations_immutable
  before update or delete on public.promise_payment_allocations
  for each row execute function public.prevent_promise_allocation_mutation();

-- ----------------------------------------------------------------------------
-- 7. Collection Case Assignment History (Append-Only)
-- ----------------------------------------------------------------------------
create table if not exists public.collection_case_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  case_id uuid not null,
  from_agent_id uuid,
  to_agent_id uuid,
  assigned_by uuid references public.user_profiles(id) on delete set null,
  reason text not null check (char_length(trim(reason)) >= 3),
  assigned_at timestamptz not null default timezone('utc', now()),
  constraint fk_case_assignment_case_same_inst
    foreign key (institution_id, case_id)
    references public.collection_cases(institution_id, id)
    on delete restrict,
  constraint fk_case_assignment_from_agent_same_inst
    foreign key (institution_id, from_agent_id)
    references public.institution_memberships(institution_id, user_id)
    on delete restrict,
  constraint fk_case_assignment_to_agent_same_inst
    foreign key (institution_id, to_agent_id)
    references public.institution_memberships(institution_id, user_id)
    on delete restrict
);

create index if not exists idx_collection_case_assignments_case_time
  on public.collection_case_assignments(institution_id, case_id, assigned_at desc);

create index if not exists idx_collection_case_assignments_to_agent
  on public.collection_case_assignments(institution_id, to_agent_id, assigned_at desc);

create or replace function public.validate_and_lock_case_assignment_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception 'collection_case_assignments is append-only and cannot be updated or deleted';
  end if;

  if new.to_agent_id is not null then
    if not exists (
      select 1
      from public.institution_memberships am
      join public.user_profiles aup on aup.id = am.user_id
      where am.institution_id = new.institution_id
        and am.user_id = new.to_agent_id
        and am.role = 'agent'::public.app_role
        and am.status = 'active'::public.membership_status
        and aup.is_active = true
    ) then
      raise exception 'to_agent_id must hold an active agent membership in institution %', new.institution_id;
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_collection_case_assignments_append_only
  before insert or update or delete on public.collection_case_assignments
  for each row execute function public.validate_and_lock_case_assignment_history();

-- ----------------------------------------------------------------------------
-- 8. Extend account_state_history Validator for Phase 3 Entities
-- ----------------------------------------------------------------------------
create or replace function public.validate_account_state_history_entity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exists boolean := false;
begin
  case new.entity_type::text
    when 'borrower_account' then
      select exists (
        select 1 from public.borrower_accounts
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'loan_account' then
      select exists (
        select 1 from public.loan_accounts
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'loan_repayment_schedule' then
      select exists (
        select 1 from public.loan_repayment_schedule
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'loan_payment' then
      select exists (
        select 1 from public.loan_payments
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'delinquency_episode' then
      select exists (
        select 1 from public.delinquency_episodes
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'collection_case' then
      select exists (
        select 1 from public.collection_cases
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'collection_promise' then
      select exists (
        select 1 from public.collection_promises
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    else
      v_exists := false;
  end case;

  if not v_exists then
    raise exception 'Invalid account_state_history target: (% , %) not found in institution %',
      new.entity_type, new.entity_id, new.institution_id;
  end if;

  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 9. Transactional RPCs: Promise Allocation, Payment Reversal Sync & Assignment
-- ----------------------------------------------------------------------------
create or replace function public.allocate_payment_to_promise(
  p_institution_id uuid,
  p_promise_id uuid,
  p_payment_id uuid,
  p_amount_paise bigint,
  p_actor_user_id uuid,
  p_idempotency_key text
)
returns table (
  allocation_id uuid,
  promise_id uuid,
  promise_status public.collection_promise_status,
  fulfilled_amount_paise bigint,
  remaining_promise_paise bigint,
  idempotent_replay boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_promise public.collection_promises%rowtype;
  v_payment public.loan_payments%rowtype;
  v_existing_alloc public.promise_payment_allocations%rowtype;
  v_net_payment_allocated bigint;
  v_payment_available bigint;
  v_promise_remaining bigint;
  v_new_fulfilled bigint;
  v_new_status public.collection_promise_status;
  v_new_alloc_id uuid;
  v_now timestamptz := pg_catalog.timezone('utc', pg_catalog.now());
  v_effective_actor uuid;
begin
  if p_institution_id is null or p_promise_id is null or p_payment_id is null then
    raise exception 'institution_id, promise_id, and payment_id are required';
  end if;

  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'Allocated amount must be greater than zero';
  end if;

  if p_idempotency_key is null or pg_catalog.char_length(pg_catalog.btrim(p_idempotency_key)) < 4 then
    raise exception 'Valid idempotency key is required';
  end if;

  if auth.role() <> 'service_role' then
    if not public.has_institution_role(
      p_institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    ) then
      raise exception 'Access denied: insufficient privileges to allocate payment to promise';
    end if;
    v_effective_actor := auth.uid();
  else
    v_effective_actor := pg_catalog.coalesce(p_actor_user_id, auth.uid());
  end if;

  select *
  into v_existing_alloc
  from public.promise_payment_allocations a
  where a.institution_id = p_institution_id
    and a.idempotency_key = p_idempotency_key;

  if found then
    if v_existing_alloc.promise_id <> p_promise_id or v_existing_alloc.payment_id <> p_payment_id then
      raise exception 'Idempotency key already used for a different promise allocation';
    end if;

    select * into v_promise
    from public.collection_promises cp
    where cp.id = p_promise_id and cp.institution_id = p_institution_id;

    return query select
      v_existing_alloc.id,
      v_promise.id,
      v_promise.status,
      v_promise.fulfilled_amount_paise,
      (v_promise.promised_amount_paise - v_promise.fulfilled_amount_paise)::bigint,
      true;
    return;
  end if;

  select *
  into v_promise
  from public.collection_promises cp
  where cp.id = p_promise_id
    and cp.institution_id = p_institution_id
  for update;

  if not found then
    raise exception 'Promise % not found in institution %', p_promise_id, p_institution_id;
  end if;

  if v_promise.status in ('kept'::public.collection_promise_status, 'cancelled'::public.collection_promise_status) then
    raise exception 'Promise % in status % cannot receive further allocations', v_promise.id, v_promise.status;
  end if;

  select *
  into v_payment
  from public.loan_payments lp
  where lp.id = p_payment_id
    and lp.institution_id = p_institution_id
  for update;

  if not found then
    raise exception 'Payment % not found in institution %', p_payment_id, p_institution_id;
  end if;

  if v_payment.status <> 'confirmed'::public.payment_status then
    raise exception 'Only confirmed payments may be allocated to promises (current status: %)', v_payment.status;
  end if;

  if v_payment.loan_id <> v_promise.loan_id or v_payment.borrower_id <> v_promise.borrower_id then
    raise exception 'Payment % does not belong to the same loan and borrower as promise %', v_payment.id, v_promise.id;
  end if;

  v_promise_remaining := v_promise.promised_amount_paise - v_promise.fulfilled_amount_paise;
  if p_amount_paise > v_promise_remaining then
    raise exception 'Allocation (%) exceeds promise remaining amount (%)', p_amount_paise, v_promise_remaining;
  end if;

  select pg_catalog.coalesce(
    pg_catalog.sum(
      case
        when a.entry_type = 'allocation' then a.allocated_amount_paise
        else -a.allocated_amount_paise
      end
    ),
    0
  )::bigint
  into v_net_payment_allocated
  from public.promise_payment_allocations a
  where a.institution_id = p_institution_id
    and a.payment_id = v_payment.id;

  v_payment_available := v_payment.amount_paise - v_net_payment_allocated;
  if p_amount_paise > v_payment_available then
    raise exception 'Allocation (%) exceeds available confirmed payment amount (%)', p_amount_paise, v_payment_available;
  end if;

  perform pg_catalog.set_config('recoveriq.promise_tx', 'on', true);

  insert into public.promise_payment_allocations (
    institution_id,
    promise_id,
    payment_id,
    loan_id,
    borrower_id,
    entry_type,
    allocated_amount_paise,
    idempotency_key,
    created_by
  )
  values (
    p_institution_id,
    v_promise.id,
    v_payment.id,
    v_promise.loan_id,
    v_promise.borrower_id,
    'allocation',
    p_amount_paise,
    p_idempotency_key,
    v_effective_actor
  )
  returning id into v_new_alloc_id;

  v_new_fulfilled := v_promise.fulfilled_amount_paise + p_amount_paise;
  if v_new_fulfilled = v_promise.promised_amount_paise then
    v_new_status := 'kept'::public.collection_promise_status;
  else
    v_new_status := 'partially_kept'::public.collection_promise_status;
  end if;

  update public.collection_promises
  set
    fulfilled_amount_paise = v_new_fulfilled,
    status = v_new_status,
    reviewed_by = v_effective_actor,
    reviewed_at = v_now
  where id = v_promise.id;

  insert into public.account_state_history (
    institution_id,
    entity_type,
    entity_id,
    previous_state,
    new_state,
    reason,
    metadata,
    changed_by
  )
  values (
    p_institution_id,
    'collection_promise'::public.state_history_entity_type,
    v_promise.id,
    v_promise.status::text,
    v_new_status::text,
    'Allocated confirmed payment to promise-to-pay',
    pg_catalog.jsonb_build_object(
      'payment_id', v_payment.id,
      'allocated_amount_paise', p_amount_paise,
      'fulfilled_amount_paise', v_new_fulfilled
    ),
    v_effective_actor
  );

  insert into public.audit_events (
    institution_id,
    actor_user_id,
    event_type,
    target_table,
    target_id,
    summary,
    metadata
  )
  values (
    p_institution_id,
    v_effective_actor,
    'promise.payment_allocated',
    'collection_promises',
    v_promise.id,
    'Allocated confirmed payment toward collection promise',
    pg_catalog.jsonb_build_object(
      'payment_id', v_payment.id,
      'allocated_amount_paise', p_amount_paise,
      'promise_status', v_new_status
    )
  );

  return query select
    v_new_alloc_id,
    v_promise.id,
    v_new_status,
    v_new_fulfilled,
    (v_promise.promised_amount_paise - v_new_fulfilled)::bigint,
    false;
end;
$$;

-- Automatically reverse promise allocations whenever a confirmed payment is reversed
create or replace function public.sync_promise_on_payment_reversal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alloc record;
  v_promise public.collection_promises%rowtype;
  v_new_fulfilled bigint;
  v_new_status public.collection_promise_status;
begin
  if old.status = 'confirmed'::public.payment_status
     and new.status = 'reversed'::public.payment_status then

    perform pg_catalog.set_config('recoveriq.promise_tx', 'on', true);

    for v_alloc in
      select a.*
      from public.promise_payment_allocations a
      where a.institution_id = new.institution_id
        and a.payment_id = new.id
        and a.entry_type = 'allocation'
        and not exists (
          select 1
          from public.promise_payment_allocations rev
          where rev.institution_id = a.institution_id
            and rev.promise_id = a.promise_id
            and rev.payment_id = a.payment_id
            and rev.entry_type = 'reversal'
        )
    loop
      select *
      into v_promise
      from public.collection_promises cp
      where cp.id = v_alloc.promise_id
        and cp.institution_id = new.institution_id
      for update;

      if found then
        v_new_fulfilled := pg_catalog.greatest(0, v_promise.fulfilled_amount_paise - v_alloc.allocated_amount_paise);

        if v_promise.status = 'cancelled'::public.collection_promise_status then
          v_new_status := 'cancelled'::public.collection_promise_status;
        elsif v_new_fulfilled > 0 then
          v_new_status := 'partially_kept'::public.collection_promise_status;
        elsif v_promise.promised_date < (pg_catalog.timezone('utc', pg_catalog.now()))::date then
          v_new_status := 'broken'::public.collection_promise_status;
        else
          v_new_status := 'pending'::public.collection_promise_status;
        end if;

        insert into public.promise_payment_allocations (
          institution_id,
          promise_id,
          payment_id,
          loan_id,
          borrower_id,
          entry_type,
          allocated_amount_paise,
          idempotency_key,
          created_by
        )
        values (
          new.institution_id,
          v_promise.id,
          new.id,
          v_promise.loan_id,
          v_promise.borrower_id,
          'reversal',
          v_alloc.allocated_amount_paise,
          'rev:' || new.id::text || ':' || v_promise.id::text,
          new.verified_by
        );

        update public.collection_promises
        set
          fulfilled_amount_paise = v_new_fulfilled,
          status = v_new_status
        where id = v_promise.id;

        insert into public.account_state_history (
          institution_id,
          entity_type,
          entity_id,
          previous_state,
          new_state,
          reason,
          metadata,
          changed_by
        )
        values (
          new.institution_id,
          'collection_promise'::public.state_history_entity_type,
          v_promise.id,
          v_promise.status::text,
          v_new_status::text,
          'Reversed promise allocation following payment reversal',
          pg_catalog.jsonb_build_object(
            'reversed_payment_id', new.id,
            'reversed_amount_paise', v_alloc.allocated_amount_paise,
            'new_fulfilled_amount_paise', v_new_fulfilled
          ),
          new.verified_by
        );
      end if;
    end loop;
  end if;

  return new;
end;
$$;

create trigger trg_sync_promise_on_payment_reversal
  after update of status on public.loan_payments
  for each row execute function public.sync_promise_on_payment_reversal();

-- Transactional case assignment/reassignment preserving borrower-level defaults
create or replace function public.assign_collection_case(
  p_institution_id uuid,
  p_case_id uuid,
  p_to_agent_id uuid,
  p_actor_user_id uuid,
  p_reason text
)
returns table (
  case_id uuid,
  from_agent_id uuid,
  to_agent_id uuid,
  assignment_history_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case public.collection_cases%rowtype;
  v_loan_ref text;
  v_borrower_portal_user uuid;
  v_from_agent uuid;
  v_history_id uuid;
  v_effective_actor uuid;
begin
  if p_institution_id is null or p_case_id is null then
    raise exception 'institution_id and case_id are required';
  end if;

  if p_reason is null or pg_catalog.char_length(pg_catalog.btrim(p_reason)) < 3 then
    raise exception 'Assignment reason must be at least 3 characters';
  end if;

  if auth.role() <> 'service_role' then
    if not public.has_institution_role(
      p_institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    ) then
      raise exception 'Access denied: insufficient privileges to assign collection cases';
    end if;
    v_effective_actor := auth.uid();
  else
    v_effective_actor := pg_catalog.coalesce(p_actor_user_id, auth.uid());
  end if;

  if p_to_agent_id is not null then
    if not exists (
      select 1
      from public.institution_memberships am
      join public.user_profiles aup on aup.id = am.user_id
      where am.institution_id = p_institution_id
        and am.user_id = p_to_agent_id
        and am.role = 'agent'::public.app_role
        and am.status = 'active'::public.membership_status
        and aup.is_active = true
    ) then
      raise exception 'Target agent % is not an active agent in institution %', p_to_agent_id, p_institution_id;
    end if;
  end if;

  select *
  into v_case
  from public.collection_cases cc
  where cc.id = p_case_id
    and cc.institution_id = p_institution_id
  for update;

  if not found then
    raise exception 'Collection case % not found in institution %', p_case_id, p_institution_id;
  end if;

  v_from_agent := v_case.assigned_agent_id;

  perform pg_catalog.set_config('recoveriq.assignment_tx', 'on', true);

  update public.collection_cases
  set assigned_agent_id = p_to_agent_id
  where id = v_case.id;

  insert into public.collection_case_assignments (
    institution_id,
    case_id,
    from_agent_id,
    to_agent_id,
    assigned_by,
    reason
  )
  values (
    p_institution_id,
    v_case.id,
    v_from_agent,
    p_to_agent_id,
    v_effective_actor,
    pg_catalog.btrim(p_reason)
  )
  returning id into v_history_id;

  -- Synchronize loan-level row in account_assignments safely without touching
  -- borrower-level default assignments (loan_account_id IS NULL).
  select 'LOAN:' || la.loan_account_number, ba.portal_user_id
  into v_loan_ref, v_borrower_portal_user
  from public.loan_accounts la
  join public.borrower_accounts ba
    on ba.institution_id = la.institution_id and ba.id = la.borrower_id
  where la.institution_id = p_institution_id
    and la.id = v_case.loan_id;

  if p_to_agent_id is null then
    update public.account_assignments
    set is_active = false
    where institution_id = p_institution_id
      and loan_account_id = v_case.loan_id
      and is_active = true;
  else
    insert into public.account_assignments (
      institution_id,
      account_reference,
      borrower_account_id,
      loan_account_id,
      borrower_user_id,
      agent_user_id,
      is_active,
      assigned_by
    )
    values (
      p_institution_id,
      v_loan_ref,
      v_case.borrower_id,
      v_case.loan_id,
      v_borrower_portal_user,
      p_to_agent_id,
      true,
      v_effective_actor
    )
    on conflict (institution_id, account_reference) do update
      set agent_user_id = excluded.agent_user_id,
          borrower_user_id = excluded.borrower_user_id,
          borrower_account_id = excluded.borrower_account_id,
          loan_account_id = excluded.loan_account_id,
          is_active = true,
          assigned_by = excluded.assigned_by;
  end if;

  insert into public.account_state_history (
    institution_id,
    entity_type,
    entity_id,
    previous_state,
    new_state,
    reason,
    metadata,
    changed_by
  )
  values (
    p_institution_id,
    'collection_case'::public.state_history_entity_type,
    v_case.id,
    pg_catalog.coalesce(v_from_agent::text, 'unassigned'),
    pg_catalog.coalesce(p_to_agent_id::text, 'unassigned'),
    pg_catalog.btrim(p_reason),
    pg_catalog.jsonb_build_object(
      'assignment_history_id', v_history_id,
      'from_agent_id', v_from_agent,
      'to_agent_id', p_to_agent_id
    ),
    v_effective_actor
  );

  insert into public.audit_events (
    institution_id,
    actor_user_id,
    event_type,
    target_table,
    target_id,
    summary,
    metadata
  )
  values (
    p_institution_id,
    v_effective_actor,
    'collection_case.assigned',
    'collection_cases',
    v_case.id,
    'Updated collection case agent assignment',
    pg_catalog.jsonb_build_object(
      'case_number', v_case.case_number,
      'from_agent_id', v_from_agent,
      'to_agent_id', p_to_agent_id,
      'reason', pg_catalog.btrim(p_reason)
    )
  );

  return query select
    v_case.id,
    v_from_agent,
    p_to_agent_id,
    v_history_id;
end;
$$;

-- Controlled reopening of a resolved collection case when delinquency persists/recurs
create or replace function public.reopen_collection_case(
  p_institution_id uuid,
  p_case_id uuid,
  p_actor_user_id uuid,
  p_reason text
)
returns table (
  case_id uuid,
  previous_status public.collection_case_status,
  new_status public.collection_case_status
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case public.collection_cases%rowtype;
  v_has_open_delinquency boolean;
  v_effective_actor uuid;
begin
  if p_institution_id is null or p_case_id is null then
    raise exception 'institution_id and case_id are required';
  end if;

  if p_reason is null or pg_catalog.char_length(pg_catalog.btrim(p_reason)) < 3 then
    raise exception 'Reopen reason must be at least 3 characters';
  end if;

  if auth.role() <> 'service_role' then
    if not public.has_institution_role(
      p_institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    ) then
      raise exception 'Access denied: insufficient privileges to reopen collection case';
    end if;
    v_effective_actor := auth.uid();
  else
    v_effective_actor := pg_catalog.coalesce(p_actor_user_id, auth.uid());
  end if;

  select *
  into v_case
  from public.collection_cases cc
  where cc.id = p_case_id
    and cc.institution_id = p_institution_id
  for update;

  if not found then
    raise exception 'Collection case % not found in institution %', p_case_id, p_institution_id;
  end if;

  if v_case.status <> 'resolved'::public.collection_case_status then
    raise exception 'Only resolved collection cases may be reopened (current status: %)', v_case.status;
  end if;

  select exists (
    select 1
    from public.delinquency_episodes de
    where de.institution_id = p_institution_id
      and de.loan_id = v_case.loan_id
      and de.status in ('active'::public.delinquency_status, 'escalated'::public.delinquency_status)
  ) into v_has_open_delinquency;

  if not v_has_open_delinquency then
    raise exception 'Cannot reopen collection case % without an active or escalated delinquency episode', v_case.id;
  end if;

  perform pg_catalog.set_config('recoveriq.case_reopen_tx', 'on', true);

  update public.collection_cases
  set status = 'in_progress'::public.collection_case_status
  where id = v_case.id;

  insert into public.account_state_history (
    institution_id,
    entity_type,
    entity_id,
    previous_state,
    new_state,
    reason,
    metadata,
    changed_by
  )
  values (
    p_institution_id,
    'collection_case'::public.state_history_entity_type,
    v_case.id,
    v_case.status::text,
    'in_progress',
    pg_catalog.btrim(p_reason),
    pg_catalog.jsonb_build_object('loan_id', v_case.loan_id),
    v_effective_actor
  );

  insert into public.audit_events (
    institution_id,
    actor_user_id,
    event_type,
    target_table,
    target_id,
    summary,
    metadata
  )
  values (
    p_institution_id,
    v_effective_actor,
    'collection_case.reopened',
    'collection_cases',
    v_case.id,
    'Reopened resolved collection case via controlled transaction',
    pg_catalog.jsonb_build_object('case_number', v_case.case_number, 'reason', pg_catalog.btrim(p_reason))
  );

  return query select
    v_case.id,
    v_case.status,
    'in_progress'::public.collection_case_status;
end;
$$;

revoke all on function public.enforce_collection_case_integrity() from public, anon;
revoke all on function public.validate_and_lock_collection_activity() from public, anon;
revoke all on function public.protect_collection_promise_integrity() from public, anon;
revoke all on function public.validate_and_lock_case_assignment_history() from public, anon;
revoke all on function public.sync_promise_on_payment_reversal() from public, anon;
revoke all on function public.allocate_payment_to_promise(uuid, uuid, uuid, bigint, uuid, text) from public, anon;
revoke all on function public.assign_collection_case(uuid, uuid, uuid, uuid, text) from public, anon;
revoke all on function public.reopen_collection_case(uuid, uuid, uuid, text) from public, anon;

grant execute on function public.allocate_payment_to_promise(uuid, uuid, uuid, bigint, uuid, text) to authenticated, service_role;
grant execute on function public.assign_collection_case(uuid, uuid, uuid, uuid, text) to authenticated, service_role;
grant execute on function public.reopen_collection_case(uuid, uuid, uuid, text) to authenticated, service_role;
