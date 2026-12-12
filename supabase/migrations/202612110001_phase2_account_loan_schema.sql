-- ============================================================================
-- RecoverIQ 3.1 - Phase 2: Account, Loan, Repayment, Payment & Delinquency Schema
-- Migration: 202612110001_phase2_account_loan_schema.sql
--
-- Prerequisites:
--   Requires Phase 1 migrations:
--     - 202612030001_phase1_identity_rbac.sql
--     - 202612030002_phase1_rls_policies.sql
--
-- Financial & Architectural Guarantees:
--   1. All monetary amounts stored as integer paise (BIGINT).
--   2. Interest rates stored in integer basis points (bps). Zero FLOAT/NUMERIC drift.
--   3. Composite tenant foreign keys (institution_id, <entity_id>) structurally
--      prevent cross-institution borrower, loan, schedule, and payment links.
--   4. Single source of truth for agent assignments: reuses Phase 1
--      `public.account_assignments` (extended cleanly for non-portal borrowers).
--   5. Transactional `confirm_loan_payment` and `reverse_loan_payment` RPCs
--      with idempotency keys and row-level locking (`FOR UPDATE`).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Phase 2 Domain Enums
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'borrower_status') then
    create type public.borrower_status as enum (
      'active',
      'inactive',
      'closed',
      'suspended'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'loan_status') then
    create type public.loan_status as enum (
      'draft',
      'active',
      'closed',
      'settled',
      'written_off',
      'defaulted'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'repayment_status') then
    create type public.repayment_status as enum (
      'upcoming',
      'due',
      'partially_paid',
      'paid',
      'overdue',
      'cancelled'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'payment_status') then
    create type public.payment_status as enum (
      'pending',
      'confirmed',
      'failed',
      'reversed',
      'under_review'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'payment_method_type') then
    create type public.payment_method_type as enum (
      'upi',
      'neft',
      'rtgs',
      'imps',
      'nach',
      'cheque',
      'cash',
      'bank_transfer',
      'other'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'delinquency_status') then
    create type public.delinquency_status as enum (
      'active',
      'resolved',
      'escalated',
      'closed'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'state_history_entity_type') then
    create type public.state_history_entity_type as enum (
      'borrower_account',
      'loan_account',
      'loan_repayment_schedule',
      'loan_payment',
      'delinquency_episode'
    );
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Borrower Accounts (Module A)
--    Supports both portal-linked borrowers and non-portal borrowers.
--    Agent assignment is stored exclusively in `public.account_assignments`.
-- ----------------------------------------------------------------------------
create table if not exists public.borrower_accounts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  portal_user_id uuid,
  customer_ref_no text not null check (char_length(trim(customer_ref_no)) between 2 and 64),
  full_name text not null check (char_length(trim(full_name)) >= 2),
  phone text not null check (char_length(trim(phone)) >= 7),
  email text,
  address text,
  status public.borrower_status not null default 'active',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_borrower_institution_customer_ref unique (institution_id, customer_ref_no),
  constraint uq_borrower_institution_id unique (institution_id, id),
  constraint fk_borrower_portal_membership
    foreign key (institution_id, portal_user_id)
    references public.institution_memberships(institution_id, user_id)
    on delete restrict
);

create unique index if not exists uq_borrower_institution_portal_user
  on public.borrower_accounts(institution_id, portal_user_id)
  where portal_user_id is not null;

create index if not exists idx_borrower_accounts_institution_status
  on public.borrower_accounts(institution_id, status);

create index if not exists idx_borrower_accounts_institution_created
  on public.borrower_accounts(institution_id, created_at desc);

create trigger trg_borrower_accounts_updated_at
  before update on public.borrower_accounts
  for each row execute function public.set_updated_at();

create or replace function public.validate_borrower_portal_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.portal_user_id is not null then
    if not exists (
      select 1
      from public.institution_memberships m
      join public.user_profiles up on up.id = m.user_id
      where m.institution_id = new.institution_id
        and m.user_id = new.portal_user_id
        and m.role = 'borrower'::public.app_role
        and m.status = 'active'::public.membership_status
        and up.is_active = true
    ) then
      raise exception 'portal_user_id must hold an active borrower membership in the same institution';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_validate_borrower_portal_membership
  before insert or update of institution_id, portal_user_id on public.borrower_accounts
  for each row execute function public.validate_borrower_portal_membership();

-- ----------------------------------------------------------------------------
-- 3. Loan Accounts (Module B)
-- ----------------------------------------------------------------------------
create table if not exists public.loan_accounts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  borrower_id uuid not null,
  loan_account_number text not null check (char_length(trim(loan_account_number)) between 3 and 64),
  product_type text not null check (char_length(trim(product_type)) >= 2),
  principal_paise bigint not null check (principal_paise > 0),
  outstanding_principal_paise bigint not null
    check (outstanding_principal_paise >= 0 and outstanding_principal_paise <= principal_paise),
  interest_rate_bps integer not null check (interest_rate_bps >= 0 and interest_rate_bps <= 100000),
  tenure_months integer not null check (tenure_months > 0 and tenure_months <= 600),
  emi_amount_paise bigint not null check (emi_amount_paise >= 0),
  start_date date not null,
  maturity_date date not null check (maturity_date >= start_date),
  status public.loan_status not null default 'draft',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint fk_loan_borrower_same_institution
    foreign key (institution_id, borrower_id)
    references public.borrower_accounts(institution_id, id)
    on delete restrict,
  constraint uq_loan_institution_account_number unique (institution_id, loan_account_number),
  constraint uq_loan_institution_id unique (institution_id, id),
  constraint uq_loan_institution_id_borrower unique (institution_id, id, borrower_id)
);

create index if not exists idx_loan_accounts_institution_borrower
  on public.loan_accounts(institution_id, borrower_id);

create index if not exists idx_loan_accounts_institution_status
  on public.loan_accounts(institution_id, status);

create index if not exists idx_loan_accounts_institution_created
  on public.loan_accounts(institution_id, created_at desc);

create trigger trg_loan_accounts_updated_at
  before update on public.loan_accounts
  for each row execute function public.set_updated_at();

-- Prevent direct/arbitrary balance or terms mutation outside controlled DB transactions
create or replace function public.protect_loan_financial_balances()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_catalog.current_setting('recoveriq.financial_tx', true) = 'on' then
    return new;
  end if;

  if auth.role() = 'service_role' and old.status = 'draft'::public.loan_status then
    return new;
  end if;

  if new.outstanding_principal_paise is distinct from old.outstanding_principal_paise
     or new.principal_paise is distinct from old.principal_paise
     or new.interest_rate_bps is distinct from old.interest_rate_bps
     or new.tenure_months is distinct from old.tenure_months
     or new.emi_amount_paise is distinct from old.emi_amount_paise
     or new.borrower_id is distinct from old.borrower_id
     or new.institution_id is distinct from old.institution_id then
    raise exception 'Loan financial balances and core terms cannot be modified directly';
  end if;

  return new;
end;
$$;

create trigger trg_protect_loan_financial_balances
  before update on public.loan_accounts
  for each row execute function public.protect_loan_financial_balances();

-- ----------------------------------------------------------------------------
-- 4. Reuse Phase 1 `account_assignments` as Single Assignment Source of Truth
--    Extends Phase 1 table non-destructively to reference `borrower_accounts`
--    (and optional `loan_accounts`) while keeping Phase 1 rows valid.
-- ----------------------------------------------------------------------------
alter table public.account_assignments
  alter column borrower_user_id drop not null;

alter table public.account_assignments
  add column if not exists borrower_account_id uuid,
  add column if not exists loan_account_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_assignments_borrower_account_same_inst'
  ) then
    alter table public.account_assignments
      add constraint fk_assignments_borrower_account_same_inst
      foreign key (institution_id, borrower_account_id)
      references public.borrower_accounts(institution_id, id)
      on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'fk_assignments_loan_account_same_inst'
  ) then
    alter table public.account_assignments
      add constraint fk_assignments_loan_account_same_inst
      foreign key (institution_id, loan_account_id)
      references public.loan_accounts(institution_id, id)
      on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_account_assignments_target'
  ) then
    alter table public.account_assignments
      add constraint chk_account_assignments_target
      check (borrower_user_id is not null or borrower_account_id is not null);
  end if;
end
$$;

create index if not exists idx_account_assignments_borrower_account
  on public.account_assignments(institution_id, agent_user_id, borrower_account_id, is_active);

-- ----------------------------------------------------------------------------
-- 5. EMI Repayment Schedule (Module C)
-- ----------------------------------------------------------------------------
create table if not exists public.loan_repayment_schedule (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  loan_id uuid not null,
  installment_number integer not null check (installment_number >= 1),
  due_date date not null,
  emi_amount_paise bigint not null check (emi_amount_paise >= 0),
  principal_component_paise bigint not null check (principal_component_paise >= 0),
  interest_component_paise bigint not null check (interest_component_paise >= 0),
  paid_amount_paise bigint not null default 0 check (paid_amount_paise >= 0),
  outstanding_amount_paise bigint not null check (outstanding_amount_paise >= 0),
  status public.repayment_status not null default 'upcoming',
  paid_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint fk_schedule_loan_same_institution
    foreign key (institution_id, loan_id)
    references public.loan_accounts(institution_id, id)
    on delete restrict,
  constraint uq_schedule_loan_installment unique (institution_id, loan_id, installment_number),
  constraint uq_schedule_institution_id unique (institution_id, id),
  constraint chk_schedule_components_sum
    check (principal_component_paise + interest_component_paise = emi_amount_paise),
  constraint chk_schedule_paid_not_exceed_emi
    check (paid_amount_paise <= emi_amount_paise),
  constraint chk_schedule_balance_invariant
    check (paid_amount_paise + outstanding_amount_paise = emi_amount_paise),
  constraint chk_schedule_paid_status_invariant
    check (
      (status = 'paid'::public.repayment_status and outstanding_amount_paise = 0)
      or status <> 'paid'::public.repayment_status
    )
);

create index if not exists idx_schedule_institution_loan_due
  on public.loan_repayment_schedule(institution_id, loan_id, due_date, installment_number);

create index if not exists idx_schedule_institution_status_due
  on public.loan_repayment_schedule(institution_id, status, due_date);

create trigger trg_schedule_updated_at
  before update on public.loan_repayment_schedule
  for each row execute function public.set_updated_at();

create or replace function public.protect_schedule_balances()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_catalog.current_setting('recoveriq.financial_tx', true) = 'on' then
    return new;
  end if;

  if new.paid_amount_paise is distinct from old.paid_amount_paise
     or new.outstanding_amount_paise is distinct from old.outstanding_amount_paise
     or new.emi_amount_paise is distinct from old.emi_amount_paise
     or new.principal_component_paise is distinct from old.principal_component_paise
     or new.interest_component_paise is distinct from old.interest_component_paise
     or new.paid_at is distinct from old.paid_at then
    raise exception 'Schedule payment balances can only be updated through verified payment transactions';
  end if;

  return new;
end;
$$;

create trigger trg_protect_schedule_balances
  before update on public.loan_repayment_schedule
  for each row execute function public.protect_schedule_balances();

create or replace function public.prevent_schedule_deletion()
returns trigger
language plpgsql
as $$
begin
  raise exception 'loan_repayment_schedule records are preserved and cannot be deleted';
end;
$$;

create trigger trg_prevent_schedule_deletion
  before delete on public.loan_repayment_schedule
  for each row execute function public.prevent_schedule_deletion();

-- ----------------------------------------------------------------------------
-- 6. Loan Payments & Allocation Ledger (Module D)
-- ----------------------------------------------------------------------------
create table if not exists public.loan_payments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  loan_id uuid not null,
  borrower_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  payment_date date not null,
  payment_method public.payment_method_type not null,
  external_tx_ref text,
  status public.payment_status not null default 'pending',
  allocated_principal_paise bigint not null default 0 check (allocated_principal_paise >= 0),
  allocated_interest_paise bigint not null default 0 check (allocated_interest_paise >= 0),
  unapplied_excess_paise bigint not null default 0 check (unapplied_excess_paise >= 0),
  confirmation_idempotency_key text,
  reversal_idempotency_key text,
  reversal_reason text,
  verified_at timestamptz,
  verified_by uuid references public.user_profiles(id) on delete set null,
  recorded_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint fk_payment_loan_borrower_same_institution
    foreign key (institution_id, loan_id, borrower_id)
    references public.loan_accounts(institution_id, id, borrower_id)
    on delete restrict,
  constraint uq_payment_institution_id unique (institution_id, id),
  constraint chk_payment_allocation_sum
    check (
      (
        status = 'confirmed'::public.payment_status
        and allocated_principal_paise + allocated_interest_paise + unapplied_excess_paise = amount_paise
      )
      or status <> 'confirmed'::public.payment_status
    )
);

create unique index if not exists uq_loan_payments_external_tx_ref
  on public.loan_payments(institution_id, external_tx_ref)
  where external_tx_ref is not null and char_length(trim(external_tx_ref)) > 0;

create unique index if not exists uq_loan_payments_confirm_idempotency
  on public.loan_payments(institution_id, confirmation_idempotency_key)
  where confirmation_idempotency_key is not null and char_length(trim(confirmation_idempotency_key)) > 0;

create unique index if not exists uq_loan_payments_reverse_idempotency
  on public.loan_payments(institution_id, reversal_idempotency_key)
  where reversal_idempotency_key is not null and char_length(trim(reversal_idempotency_key)) > 0;

create index if not exists idx_loan_payments_institution_loan
  on public.loan_payments(institution_id, loan_id);

create index if not exists idx_loan_payments_institution_borrower
  on public.loan_payments(institution_id, borrower_id);

create index if not exists idx_loan_payments_institution_status_date
  on public.loan_payments(institution_id, status, payment_date desc);

create trigger trg_loan_payments_updated_at
  before update on public.loan_payments
  for each row execute function public.set_updated_at();

-- Immutable payment history & terminal state protection
create or replace function public.protect_loan_payment_immutability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'loan_payments history is immutable and cannot be deleted';
  end if;

  if pg_catalog.current_setting('recoveriq.financial_tx', true) = 'on' then
    return new;
  end if;

  if old.status in (
    'confirmed'::public.payment_status,
    'failed'::public.payment_status,
    'reversed'::public.payment_status
  ) then
    raise exception 'Confirmed, failed, or reversed payment records cannot be mutated directly';
  end if;

  if new.status in (
    'confirmed'::public.payment_status,
    'reversed'::public.payment_status
  ) then
    raise exception 'Payment confirmation and reversal must execute via transactional server RPC';
  end if;

  if new.amount_paise is distinct from old.amount_paise
     or new.loan_id is distinct from old.loan_id
     or new.borrower_id is distinct from old.borrower_id
     or new.institution_id is distinct from old.institution_id
     or new.allocated_principal_paise is distinct from old.allocated_principal_paise
     or new.allocated_interest_paise is distinct from old.allocated_interest_paise
     or new.unapplied_excess_paise is distinct from old.unapplied_excess_paise then
    raise exception 'Payment amounts and allocations cannot be modified directly';
  end if;

  return new;
end;
$$;

create trigger trg_protect_loan_payment_delete
  before delete on public.loan_payments
  for each row execute function public.protect_loan_payment_immutability();

create trigger trg_protect_loan_payment_update
  before update on public.loan_payments
  for each row execute function public.protect_loan_payment_immutability();

-- Per-installment allocation & compensating reversal ledger
create table if not exists public.loan_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  payment_id uuid not null,
  schedule_id uuid not null,
  entry_type text not null check (entry_type in ('allocation', 'reversal')),
  total_paise bigint not null check (total_paise > 0),
  principal_paise bigint not null check (principal_paise >= 0),
  interest_paise bigint not null check (interest_paise >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  constraint fk_alloc_payment_same_institution
    foreign key (institution_id, payment_id)
    references public.loan_payments(institution_id, id)
    on delete restrict,
  constraint fk_alloc_schedule_same_institution
    foreign key (institution_id, schedule_id)
    references public.loan_repayment_schedule(institution_id, id)
    on delete restrict,
  constraint uq_alloc_payment_schedule_entry unique (payment_id, schedule_id, entry_type),
  constraint chk_alloc_components_sum check (principal_paise + interest_paise = total_paise)
);

create index if not exists idx_payment_allocations_payment
  on public.loan_payment_allocations(institution_id, payment_id);

create index if not exists idx_payment_allocations_schedule
  on public.loan_payment_allocations(institution_id, schedule_id);

create or replace function public.prevent_payment_allocation_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'loan_payment_allocations is append-only and cannot be updated or deleted';
end;
$$;

create trigger trg_payment_allocations_immutable
  before update or delete on public.loan_payment_allocations
  for each row execute function public.prevent_payment_allocation_mutation();

-- ----------------------------------------------------------------------------
-- 7. Delinquency Episodes (Module E)
-- ----------------------------------------------------------------------------
create table if not exists public.delinquency_episodes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  loan_id uuid not null,
  borrower_id uuid not null,
  start_date date not null,
  dpd integer not null default 0 check (dpd >= 0),
  total_overdue_paise bigint not null default 0 check (total_overdue_paise >= 0),
  missed_installments integer not null default 0 check (missed_installments >= 0),
  last_payment_date date,
  status public.delinquency_status not null default 'active',
  resolution_date date,
  reopened_count integer not null default 0 check (reopened_count >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint fk_delinquency_loan_borrower_same_institution
    foreign key (institution_id, loan_id, borrower_id)
    references public.loan_accounts(institution_id, id, borrower_id)
    on delete restrict,
  constraint chk_delinquency_resolution_date
    check (
      (status in ('resolved'::public.delinquency_status, 'closed'::public.delinquency_status) and resolution_date is not null)
      or status in ('active'::public.delinquency_status, 'escalated'::public.delinquency_status)
    )
);

create unique index if not exists uq_delinquency_one_open_episode_per_loan
  on public.delinquency_episodes(institution_id, loan_id)
  where status in ('active', 'escalated');

create index if not exists idx_delinquency_institution_status_dpd
  on public.delinquency_episodes(institution_id, status, dpd desc);

create index if not exists idx_delinquency_institution_borrower
  on public.delinquency_episodes(institution_id, borrower_id);

create trigger trg_delinquency_updated_at
  before update on public.delinquency_episodes
  for each row execute function public.set_updated_at();

create or replace function public.prevent_delinquency_deletion()
returns trigger
language plpgsql
as $$
begin
  raise exception 'delinquency_episodes historical records cannot be deleted';
end;
$$;

create trigger trg_prevent_delinquency_deletion
  before delete on public.delinquency_episodes
  for each row execute function public.prevent_delinquency_deletion();

-- ----------------------------------------------------------------------------
-- 8. Account State History (Append-Only Audit Trail)
--    Integrity Strategy for polymorphic entity_id:
--      1. `entity_type` is constrained by `public.state_history_entity_type`.
--      2. `BEFORE INSERT` trigger validates `(institution_id, entity_id)`
--         exists in the exact target table for `entity_type`.
--      3. `BEFORE UPDATE OR DELETE` trigger enforces append-only immutability.
-- ----------------------------------------------------------------------------
create table if not exists public.account_state_history (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  entity_type public.state_history_entity_type not null,
  entity_id uuid not null,
  previous_state text,
  new_state text not null,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  changed_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_state_history_institution_entity
  on public.account_state_history(institution_id, entity_type, entity_id, created_at desc);

create index if not exists idx_state_history_institution_created
  on public.account_state_history(institution_id, created_at desc);

create or replace function public.validate_account_state_history_entity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exists boolean := false;
begin
  case new.entity_type
    when 'borrower_account'::public.state_history_entity_type then
      select exists (
        select 1 from public.borrower_accounts
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'loan_account'::public.state_history_entity_type then
      select exists (
        select 1 from public.loan_accounts
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'loan_repayment_schedule'::public.state_history_entity_type then
      select exists (
        select 1 from public.loan_repayment_schedule
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'loan_payment'::public.state_history_entity_type then
      select exists (
        select 1 from public.loan_payments
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
    when 'delinquency_episode'::public.state_history_entity_type then
      select exists (
        select 1 from public.delinquency_episodes
        where institution_id = new.institution_id and id = new.entity_id
      ) into v_exists;
  end case;

  if not v_exists then
    raise exception 'Invalid account_state_history target: (% , %) not found in institution %',
      new.entity_type, new.entity_id, new.institution_id;
  end if;

  return new;
end;
$$;

create trigger trg_validate_account_state_history_entity
  before insert on public.account_state_history
  for each row execute function public.validate_account_state_history_entity();

create or replace function public.prevent_account_state_history_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'account_state_history is append-only and cannot be updated or deleted';
end;
$$;

create trigger trg_account_state_history_immutable
  before update or delete on public.account_state_history
  for each row execute function public.prevent_account_state_history_mutation();

-- ----------------------------------------------------------------------------
-- 9. Transactional Payment Confirmation & Compensating Reversal RPCs
--    - SET search_path = '' with fully qualified references.
--    - Row-level locking (`FOR UPDATE`) prevents race conditions.
--    - Allocation rule: chronological by (due_date ASC, installment_number ASC),
--      interest-first within each installment; unscheduled remainder is held
--      explicitly in `unapplied_excess_paise` (never silently discarded).
-- ----------------------------------------------------------------------------
create or replace function public.confirm_loan_payment(
  p_institution_id uuid,
  p_payment_id uuid,
  p_actor_user_id uuid,
  p_idempotency_key text
)
returns table (
  payment_id uuid,
  payment_status public.payment_status,
  allocated_principal_paise bigint,
  allocated_interest_paise bigint,
  unapplied_excess_paise bigint,
  new_outstanding_principal_paise bigint,
  idempotent_replay boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.loan_payments%rowtype;
  v_loan public.loan_accounts%rowtype;
  v_sched public.loan_repayment_schedule%rowtype;
  v_remaining bigint;
  v_apply bigint;
  v_interest_paid_so_far bigint;
  v_remaining_interest bigint;
  v_alloc_interest bigint;
  v_alloc_principal bigint;
  v_total_principal bigint := 0;
  v_total_interest bigint := 0;
  v_new_paid bigint;
  v_new_outstanding bigint;
  v_new_sched_status public.repayment_status;
  v_new_loan_outstanding bigint;
  v_new_loan_status public.loan_status;
  v_open_installments integer;
  v_now timestamptz := pg_catalog.timezone('utc', pg_catalog.now());
  v_effective_actor uuid;
begin
  if p_institution_id is null or p_payment_id is null then
    raise exception 'institution_id and payment_id are required';
  end if;

  if p_idempotency_key is null or pg_catalog.char_length(pg_catalog.btrim(p_idempotency_key)) = 0 then
    raise exception 'confirmation idempotency key is required';
  end if;

  if auth.role() <> 'service_role' then
    if not public.has_institution_role(
      p_institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    ) then
      raise exception 'Access denied: insufficient privileges to confirm payment';
    end if;
    v_effective_actor := auth.uid();
  else
    v_effective_actor := pg_catalog.coalesce(p_actor_user_id, auth.uid());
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

  -- Idempotent replay check
  if v_payment.status = 'confirmed'::public.payment_status
     and v_payment.confirmation_idempotency_key = p_idempotency_key then
    select * into v_loan
    from public.loan_accounts la
    where la.id = v_payment.loan_id and la.institution_id = p_institution_id;

    return query select
      v_payment.id,
      v_payment.status,
      v_payment.allocated_principal_paise,
      v_payment.allocated_interest_paise,
      v_payment.unapplied_excess_paise,
      v_loan.outstanding_principal_paise,
      true;
    return;
  end if;

  if v_payment.status not in ('pending'::public.payment_status, 'under_review'::public.payment_status) then
    raise exception 'Payment % with status % cannot be confirmed', v_payment.id, v_payment.status;
  end if;

  -- Prevent duplicate idempotency key across distinct payments
  if exists (
    select 1
    from public.loan_payments other
    where other.institution_id = p_institution_id
      and other.confirmation_idempotency_key = p_idempotency_key
      and other.id <> v_payment.id
  ) then
    raise exception 'Idempotency key already used for another payment';
  end if;

  select *
  into v_loan
  from public.loan_accounts la
  where la.id = v_payment.loan_id
    and la.institution_id = p_institution_id
  for update;

  if not found then
    raise exception 'Linked loan % not found', v_payment.loan_id;
  end if;

  if v_loan.status in ('draft'::public.loan_status, 'closed'::public.loan_status) then
    raise exception 'Cannot confirm payment for loan in status %', v_loan.status;
  end if;

  perform pg_catalog.set_config('recoveriq.financial_tx', 'on', true);

  v_remaining := v_payment.amount_paise;

  for v_sched in
    select *
    from public.loan_repayment_schedule s
    where s.institution_id = p_institution_id
      and s.loan_id = v_loan.id
      and s.status in (
        'overdue'::public.repayment_status,
        'due'::public.repayment_status,
        'partially_paid'::public.repayment_status,
        'upcoming'::public.repayment_status
      )
      and s.outstanding_amount_paise > 0
    order by s.due_date asc, s.installment_number asc
    for update
  loop
    exit when v_remaining <= 0;

    v_apply := pg_catalog.least(v_remaining, v_sched.outstanding_amount_paise);

    -- Interest-first appropriation within the installment
    v_interest_paid_so_far := pg_catalog.least(v_sched.paid_amount_paise, v_sched.interest_component_paise);
    v_remaining_interest := v_sched.interest_component_paise - v_interest_paid_so_far;
    v_alloc_interest := pg_catalog.least(v_apply, v_remaining_interest);
    v_alloc_principal := v_apply - v_alloc_interest;

    v_new_paid := v_sched.paid_amount_paise + v_apply;
    v_new_outstanding := v_sched.emi_amount_paise - v_new_paid;
    if v_new_outstanding = 0 then
      v_new_sched_status := 'paid'::public.repayment_status;
    else
      v_new_sched_status := 'partially_paid'::public.repayment_status;
    end if;

    update public.loan_repayment_schedule
    set
      paid_amount_paise = v_new_paid,
      outstanding_amount_paise = v_new_outstanding,
      status = v_new_sched_status,
      paid_at = case
        when v_new_sched_status = 'paid'::public.repayment_status then v_now
        else paid_at
      end
    where id = v_sched.id;

    insert into public.loan_payment_allocations (
      institution_id,
      payment_id,
      schedule_id,
      entry_type,
      total_paise,
      principal_paise,
      interest_paise
    )
    values (
      p_institution_id,
      v_payment.id,
      v_sched.id,
      'allocation',
      v_apply,
      v_alloc_principal,
      v_alloc_interest
    );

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
      'loan_repayment_schedule'::public.state_history_entity_type,
      v_sched.id,
      v_sched.status::text,
      v_new_sched_status::text,
      'Payment confirmed and allocated',
      pg_catalog.jsonb_build_object(
        'payment_id', v_payment.id,
        'applied_paise', v_apply,
        'principal_paise', v_alloc_principal,
        'interest_paise', v_alloc_interest
      ),
      v_effective_actor
    );

    v_total_principal := v_total_principal + v_alloc_principal;
    v_total_interest := v_total_interest + v_alloc_interest;
    v_remaining := v_remaining - v_apply;
  end loop;

  if v_total_principal > v_loan.outstanding_principal_paise then
    raise exception 'Allocated principal (%) exceeds loan outstanding principal (%)',
      v_total_principal, v_loan.outstanding_principal_paise;
  end if;

  v_new_loan_outstanding := v_loan.outstanding_principal_paise - v_total_principal;

  select pg_catalog.count(*)
  into v_open_installments
  from public.loan_repayment_schedule s
  where s.institution_id = p_institution_id
    and s.loan_id = v_loan.id
    and s.status not in ('paid'::public.repayment_status, 'cancelled'::public.repayment_status);

  v_new_loan_status := case
    when v_new_loan_outstanding = 0 and v_open_installments = 0 and exists (
      select 1 from public.loan_repayment_schedule s2
      where s2.institution_id = p_institution_id and s2.loan_id = v_loan.id
    ) then 'closed'::public.loan_status
    else v_loan.status
  end;

  update public.loan_accounts
  set
    outstanding_principal_paise = v_new_loan_outstanding,
    status = v_new_loan_status
  where id = v_loan.id;

  if v_new_loan_status is distinct from v_loan.status then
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
      'loan_account'::public.state_history_entity_type,
      v_loan.id,
      v_loan.status::text,
      v_new_loan_status::text,
      'All scheduled principal satisfied via confirmed payment',
      pg_catalog.jsonb_build_object('payment_id', v_payment.id),
      v_effective_actor
    );
  end if;

  update public.loan_payments
  set
    status = 'confirmed'::public.payment_status,
    allocated_principal_paise = v_total_principal,
    allocated_interest_paise = v_total_interest,
    unapplied_excess_paise = v_remaining,
    confirmation_idempotency_key = p_idempotency_key,
    verified_at = v_now,
    verified_by = v_effective_actor
  where id = v_payment.id;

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
    'loan_payment'::public.state_history_entity_type,
    v_payment.id,
    v_payment.status::text,
    'confirmed',
    case
      when v_remaining > 0 then 'Payment confirmed with unapplied excess held'
      else 'Payment confirmed and allocated'
    end,
    pg_catalog.jsonb_build_object(
      'allocated_principal_paise', v_total_principal,
      'allocated_interest_paise', v_total_interest,
      'unapplied_excess_paise', v_remaining,
      'idempotency_key', p_idempotency_key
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
    'payment.confirmed',
    'loan_payments',
    v_payment.id,
    'Confirmed payment and updated repayment schedule & loan principal',
    pg_catalog.jsonb_build_object(
      'loan_id', v_loan.id,
      'amount_paise', v_payment.amount_paise,
      'allocated_principal_paise', v_total_principal,
      'allocated_interest_paise', v_total_interest,
      'unapplied_excess_paise', v_remaining
    )
  );

  return query select
    v_payment.id,
    'confirmed'::public.payment_status,
    v_total_principal,
    v_total_interest,
    v_remaining,
    v_new_loan_outstanding,
    false;
end;
$$;

create or replace function public.reverse_loan_payment(
  p_institution_id uuid,
  p_payment_id uuid,
  p_actor_user_id uuid,
  p_reason text,
  p_idempotency_key text
)
returns table (
  payment_id uuid,
  payment_status public.payment_status,
  reversed_principal_paise bigint,
  reversed_interest_paise bigint,
  new_outstanding_principal_paise bigint,
  idempotent_replay boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.loan_payments%rowtype;
  v_loan public.loan_accounts%rowtype;
  v_alloc public.loan_payment_allocations%rowtype;
  v_sched public.loan_repayment_schedule%rowtype;
  v_new_paid bigint;
  v_new_outstanding bigint;
  v_new_sched_status public.repayment_status;
  v_total_rev_principal bigint := 0;
  v_total_rev_interest bigint := 0;
  v_new_loan_outstanding bigint;
  v_new_loan_status public.loan_status;
  v_effective_actor uuid;
begin
  if p_institution_id is null or p_payment_id is null then
    raise exception 'institution_id and payment_id are required';
  end if;

  if p_reason is null or pg_catalog.char_length(pg_catalog.btrim(p_reason)) < 3 then
    raise exception 'Reversal reason is required';
  end if;

  if p_idempotency_key is null or pg_catalog.char_length(pg_catalog.btrim(p_idempotency_key)) = 0 then
    raise exception 'reversal idempotency key is required';
  end if;

  if auth.role() <> 'service_role' then
    if not public.has_institution_role(
      p_institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    ) then
      raise exception 'Access denied: insufficient privileges to reverse payment';
    end if;
    v_effective_actor := auth.uid();
  else
    v_effective_actor := pg_catalog.coalesce(p_actor_user_id, auth.uid());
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

  if v_payment.status = 'reversed'::public.payment_status
     and v_payment.reversal_idempotency_key = p_idempotency_key then
    select * into v_loan
    from public.loan_accounts la
    where la.id = v_payment.loan_id and la.institution_id = p_institution_id;

    return query select
      v_payment.id,
      v_payment.status,
      v_payment.allocated_principal_paise,
      v_payment.allocated_interest_paise,
      v_loan.outstanding_principal_paise,
      true;
    return;
  end if;

  if v_payment.status <> 'confirmed'::public.payment_status then
    raise exception 'Only confirmed payments may be reversed (current status: %)', v_payment.status;
  end if;

  if exists (
    select 1
    from public.loan_payments other
    where other.institution_id = p_institution_id
      and other.reversal_idempotency_key = p_idempotency_key
      and other.id <> v_payment.id
  ) then
    raise exception 'Reversal idempotency key already used for another payment';
  end if;

  select *
  into v_loan
  from public.loan_accounts la
  where la.id = v_payment.loan_id
    and la.institution_id = p_institution_id
  for update;

  perform pg_catalog.set_config('recoveriq.financial_tx', 'on', true);

  for v_alloc in
    select *
    from public.loan_payment_allocations a
    where a.institution_id = p_institution_id
      and a.payment_id = v_payment.id
      and a.entry_type = 'allocation'
    order by a.created_at desc
  loop
    select *
    into v_sched
    from public.loan_repayment_schedule s
    where s.id = v_alloc.schedule_id
      and s.institution_id = p_institution_id
    for update;

    v_new_paid := v_sched.paid_amount_paise - v_alloc.total_paise;
    if v_new_paid < 0 then
      raise exception 'Schedule % paid_amount_paise underflow during reversal', v_sched.id;
    end if;

    v_new_outstanding := v_sched.emi_amount_paise - v_new_paid;
    if v_new_paid > 0 then
      v_new_sched_status := 'partially_paid'::public.repayment_status;
    elsif v_sched.due_date < current_date then
      v_new_sched_status := 'overdue'::public.repayment_status;
    elsif v_sched.due_date = current_date then
      v_new_sched_status := 'due'::public.repayment_status;
    else
      v_new_sched_status := 'upcoming'::public.repayment_status;
    end if;

    update public.loan_repayment_schedule
    set
      paid_amount_paise = v_new_paid,
      outstanding_amount_paise = v_new_outstanding,
      status = v_new_sched_status,
      paid_at = null
    where id = v_sched.id;

    insert into public.loan_payment_allocations (
      institution_id,
      payment_id,
      schedule_id,
      entry_type,
      total_paise,
      principal_paise,
      interest_paise
    )
    values (
      p_institution_id,
      v_payment.id,
      v_sched.id,
      'reversal',
      v_alloc.total_paise,
      v_alloc.principal_paise,
      v_alloc.interest_paise
    );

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
      'loan_repayment_schedule'::public.state_history_entity_type,
      v_sched.id,
      v_sched.status::text,
      v_new_sched_status::text,
      pg_catalog.btrim(p_reason),
      pg_catalog.jsonb_build_object(
        'reversed_payment_id', v_payment.id,
        'reversed_paise', v_alloc.total_paise
      ),
      v_effective_actor
    );

    v_total_rev_principal := v_total_rev_principal + v_alloc.principal_paise;
    v_total_rev_interest := v_total_rev_interest + v_alloc.interest_paise;
  end loop;

  v_new_loan_outstanding := v_loan.outstanding_principal_paise + v_total_rev_principal;
  if v_new_loan_outstanding > v_loan.principal_paise then
    raise exception 'Reversal would exceed original loan principal';
  end if;

  v_new_loan_status := case
    when v_loan.status = 'closed'::public.loan_status and v_new_loan_outstanding > 0
      then 'active'::public.loan_status
    else v_loan.status
  end;

  update public.loan_accounts
  set
    outstanding_principal_paise = v_new_loan_outstanding,
    status = v_new_loan_status
  where id = v_loan.id;

  if v_new_loan_status is distinct from v_loan.status then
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
      'loan_account'::public.state_history_entity_type,
      v_loan.id,
      v_loan.status::text,
      v_new_loan_status::text,
      'Loan reopened following payment reversal',
      pg_catalog.jsonb_build_object('payment_id', v_payment.id),
      v_effective_actor
    );
  end if;

  update public.loan_payments
  set
    status = 'reversed'::public.payment_status,
    reversal_idempotency_key = p_idempotency_key,
    reversal_reason = pg_catalog.btrim(p_reason)
  where id = v_payment.id;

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
    'loan_payment'::public.state_history_entity_type,
    v_payment.id,
    'confirmed',
    'reversed',
    pg_catalog.btrim(p_reason),
    pg_catalog.jsonb_build_object(
      'reversed_principal_paise', v_total_rev_principal,
      'reversed_interest_paise', v_total_rev_interest,
      'idempotency_key', p_idempotency_key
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
    'payment.reversed',
    'loan_payments',
    v_payment.id,
    'Reversed confirmed payment via compensating ledger transaction',
    pg_catalog.jsonb_build_object(
      'loan_id', v_loan.id,
      'reason', pg_catalog.btrim(p_reason),
      'reversed_principal_paise', v_total_rev_principal,
      'reversed_interest_paise', v_total_rev_interest
    )
  );

  return query select
    v_payment.id,
    'reversed'::public.payment_status,
    v_total_rev_principal,
    v_total_rev_interest,
    v_new_loan_outstanding,
    false;
end;
$$;

revoke all on function public.validate_borrower_portal_membership() from public, anon;
revoke all on function public.protect_loan_financial_balances() from public, anon;
revoke all on function public.protect_schedule_balances() from public, anon;
revoke all on function public.protect_loan_payment_immutability() from public, anon;
revoke all on function public.validate_account_state_history_entity() from public, anon;
revoke all on function public.confirm_loan_payment(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.reverse_loan_payment(uuid, uuid, uuid, text, text) from public, anon;

grant execute on function public.confirm_loan_payment(uuid, uuid, uuid, text) to authenticated, service_role;
grant execute on function public.reverse_loan_payment(uuid, uuid, uuid, text, text) to authenticated, service_role;
