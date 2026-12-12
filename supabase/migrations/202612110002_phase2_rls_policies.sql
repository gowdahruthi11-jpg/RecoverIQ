-- ============================================================================
-- RecoverIQ 3.1 - Phase 2: Row Level Security (RLS), Grants & Executive Summary
-- Migration: 202612110002_phase2_rls_policies.sql
--
-- Prerequisites:
--   - 202612030001_phase1_identity_rbac.sql
--   - 202612030002_phase1_rls_policies.sql
--   - 202612110001_phase2_account_loan_schema.sql
--
-- Security Architecture:
--   - Reuses Phase 1 `public.has_institution_role` and `public.is_active_institution_member`.
--   - All new SECURITY DEFINER functions lock `SET search_path = ''` with fully
--     qualified schema references.
--   - `agent`: read-only access to assigned borrower accounts, loans, schedules,
--     payments, and delinquency episodes; zero direct balance modification.
--   - `borrower`: read-only access strictly to own portal-linked records.
--   - `executive`: zero direct row access to borrower PII or raw financial records;
--     aggregate-only access via `get_phase2_executive_portfolio_summary`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Phase 2 Security-Definer Helpers (SET search_path = '')
-- ----------------------------------------------------------------------------
create or replace function public.is_agent_assigned_to_borrower_account(
  p_institution_id uuid,
  p_borrower_account_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_institution_id is not null
    and p_borrower_account_id is not null
    and auth.uid() is not null
    and public.has_institution_role(
      p_institution_id,
      array['agent']::public.app_role[]
    )
    and exists (
      select 1
      from public.account_assignments aa
      join public.borrower_accounts ba
        on ba.institution_id = aa.institution_id
        and ba.id = p_borrower_account_id
      where aa.institution_id = p_institution_id
        and aa.agent_user_id = auth.uid()
        and aa.is_active = true
        and (
          aa.borrower_account_id = ba.id
          or (
            ba.portal_user_id is not null
            and aa.borrower_user_id = ba.portal_user_id
          )
        )
    );
$$;

create or replace function public.is_portal_borrower_owner(
  p_institution_id uuid,
  p_borrower_account_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_institution_id is not null
    and p_borrower_account_id is not null
    and auth.uid() is not null
    and public.has_institution_role(
      p_institution_id,
      array['borrower']::public.app_role[]
    )
    and exists (
      select 1
      from public.borrower_accounts ba
      where ba.institution_id = p_institution_id
        and ba.id = p_borrower_account_id
        and ba.portal_user_id = auth.uid()
    );
$$;

revoke all on function public.is_agent_assigned_to_borrower_account(uuid, uuid) from public, anon;
revoke all on function public.is_portal_borrower_owner(uuid, uuid) from public, anon;

grant execute on function public.is_agent_assigned_to_borrower_account(uuid, uuid) to authenticated;
grant execute on function public.is_portal_borrower_owner(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Extend Phase 1 `account_assignments` Policies Safely for Non-Portal Borrowers
--    Preserves every Phase 1 borrower_user_id & agent_user_id safeguard while
--    allowing assignments anchored to `borrower_account_id` in the same tenant.
-- ----------------------------------------------------------------------------
drop policy if exists "assignments_insert_admin_manager" on public.account_assignments;
create policy "assignments_insert_admin_manager"
  on public.account_assignments
  for insert
  to authenticated
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    and (
      borrower_user_id is not null
      or borrower_account_id is not null
    )
    and (
      borrower_user_id is null
      or exists (
        select 1
        from public.institution_memberships bm
        join public.user_profiles bup on bup.id = bm.user_id
        where bm.institution_id = account_assignments.institution_id
          and bm.user_id = account_assignments.borrower_user_id
          and bm.role = 'borrower'::public.app_role
          and bm.status = 'active'::public.membership_status
          and bup.is_active = true
      )
    )
    and (
      borrower_account_id is null
      or exists (
        select 1
        from public.borrower_accounts ba
        where ba.institution_id = account_assignments.institution_id
          and ba.id = account_assignments.borrower_account_id
      )
    )
    and (
      account_assignments.agent_user_id is null
      or exists (
        select 1
        from public.institution_memberships am
        join public.user_profiles aup on aup.id = am.user_id
        where am.institution_id = account_assignments.institution_id
          and am.user_id = account_assignments.agent_user_id
          and am.role = 'agent'::public.app_role
          and am.status = 'active'::public.membership_status
          and aup.is_active = true
      )
    )
  );

drop policy if exists "assignments_update_admin_manager" on public.account_assignments;
create policy "assignments_update_admin_manager"
  on public.account_assignments
  for update
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
  )
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    and (
      borrower_user_id is not null
      or borrower_account_id is not null
    )
    and (
      borrower_user_id is null
      or exists (
        select 1
        from public.institution_memberships bm
        join public.user_profiles bup on bup.id = bm.user_id
        where bm.institution_id = account_assignments.institution_id
          and bm.user_id = account_assignments.borrower_user_id
          and bm.role = 'borrower'::public.app_role
          and bm.status = 'active'::public.membership_status
          and bup.is_active = true
      )
    )
    and (
      borrower_account_id is null
      or exists (
        select 1
        from public.borrower_accounts ba
        where ba.institution_id = account_assignments.institution_id
          and ba.id = account_assignments.borrower_account_id
      )
    )
    and (
      account_assignments.agent_user_id is null
      or exists (
        select 1
        from public.institution_memberships am
        join public.user_profiles aup on aup.id = am.user_id
        where am.institution_id = account_assignments.institution_id
          and am.user_id = account_assignments.agent_user_id
          and am.role = 'agent'::public.app_role
          and am.status = 'active'::public.membership_status
          and aup.is_active = true
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Enable RLS & Apply Least-Privilege Grants on All Phase 2 Tables
-- ----------------------------------------------------------------------------
alter table public.borrower_accounts enable row level security;
alter table public.loan_accounts enable row level security;
alter table public.loan_repayment_schedule enable row level security;
alter table public.loan_payments enable row level security;
alter table public.loan_payment_allocations enable row level security;
alter table public.delinquency_episodes enable row level security;
alter table public.account_state_history enable row level security;

revoke all on public.borrower_accounts from public, anon, authenticated;
revoke all on public.loan_accounts from public, anon, authenticated;
revoke all on public.loan_repayment_schedule from public, anon, authenticated;
revoke all on public.loan_payments from public, anon, authenticated;
revoke all on public.loan_payment_allocations from public, anon, authenticated;
revoke all on public.delinquency_episodes from public, anon, authenticated;
revoke all on public.account_state_history from public, anon, authenticated;

grant select, insert, update (portal_user_id, full_name, phone, email, address, status)
  on public.borrower_accounts to authenticated;

-- Financial balance/rate columns are excluded from client UPDATE grants
grant select, insert, update (product_type, status)
  on public.loan_accounts to authenticated;

-- Schedule balances & statuses are mutated only via transactional payment RPCs / service_role
grant select, insert
  on public.loan_repayment_schedule to authenticated;

-- Payments can be recorded as pending/under_review; confirmation/reversal requires transactional RPC
grant select, insert
  on public.loan_payments to authenticated;

grant select on public.loan_payment_allocations to authenticated;
grant select on public.delinquency_episodes to authenticated;
grant select on public.account_state_history to authenticated;

-- ----------------------------------------------------------------------------
-- 4. RLS Policies: borrower_accounts
--    - Admin & Manager: full scoped access in active institution
--    - Agent: read ONLY assigned borrower accounts
--    - Borrower: read ONLY own portal-linked borrower account
--    - Executive: NO direct access (zero PII)
-- ----------------------------------------------------------------------------
drop policy if exists "borrower_accounts_select_scoped" on public.borrower_accounts;
create policy "borrower_accounts_select_scoped"
  on public.borrower_accounts
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or public.is_agent_assigned_to_borrower_account(institution_id, id)
    or public.is_portal_borrower_owner(institution_id, id)
  );

drop policy if exists "borrower_accounts_insert_admin_manager" on public.borrower_accounts;
create policy "borrower_accounts_insert_admin_manager"
  on public.borrower_accounts
  for insert
  to authenticated
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
  );

drop policy if exists "borrower_accounts_update_admin_manager" on public.borrower_accounts;
create policy "borrower_accounts_update_admin_manager"
  on public.borrower_accounts
  for update
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
  )
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
  );

-- ----------------------------------------------------------------------------
-- 5. RLS Policies: loan_accounts
-- ----------------------------------------------------------------------------
drop policy if exists "loan_accounts_select_scoped" on public.loan_accounts;
create policy "loan_accounts_select_scoped"
  on public.loan_accounts
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or public.is_agent_assigned_to_borrower_account(institution_id, borrower_id)
    or public.is_portal_borrower_owner(institution_id, borrower_id)
  );

drop policy if exists "loan_accounts_insert_admin_manager" on public.loan_accounts;
create policy "loan_accounts_insert_admin_manager"
  on public.loan_accounts
  for insert
  to authenticated
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    and outstanding_principal_paise = principal_paise
    and status in ('draft'::public.loan_status, 'active'::public.loan_status)
  );

drop policy if exists "loan_accounts_update_admin_manager" on public.loan_accounts;
create policy "loan_accounts_update_admin_manager"
  on public.loan_accounts
  for update
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
  )
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
  );

-- ----------------------------------------------------------------------------
-- 6. RLS Policies: loan_repayment_schedule
-- ----------------------------------------------------------------------------
drop policy if exists "schedule_select_scoped" on public.loan_repayment_schedule;
create policy "schedule_select_scoped"
  on public.loan_repayment_schedule
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or exists (
      select 1
      from public.loan_accounts la
      where la.institution_id = loan_repayment_schedule.institution_id
        and la.id = loan_repayment_schedule.loan_id
        and (
          public.is_agent_assigned_to_borrower_account(la.institution_id, la.borrower_id)
          or public.is_portal_borrower_owner(la.institution_id, la.borrower_id)
        )
    )
  );

drop policy if exists "schedule_insert_admin_manager" on public.loan_repayment_schedule;
create policy "schedule_insert_admin_manager"
  on public.loan_repayment_schedule
  for insert
  to authenticated
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    and paid_amount_paise = 0
    and outstanding_amount_paise = emi_amount_paise
    and status in ('upcoming'::public.repayment_status, 'due'::public.repayment_status)
  );

-- ----------------------------------------------------------------------------
-- 7. RLS Policies: loan_payments & loan_payment_allocations
-- ----------------------------------------------------------------------------
drop policy if exists "payments_select_scoped" on public.loan_payments;
create policy "payments_select_scoped"
  on public.loan_payments
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or public.is_agent_assigned_to_borrower_account(institution_id, borrower_id)
    or public.is_portal_borrower_owner(institution_id, borrower_id)
  );

drop policy if exists "payments_insert_admin_manager_pending" on public.loan_payments;
create policy "payments_insert_admin_manager_pending"
  on public.loan_payments
  for insert
  to authenticated
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    and status in ('pending'::public.payment_status, 'under_review'::public.payment_status)
    and allocated_principal_paise = 0
    and allocated_interest_paise = 0
    and unapplied_excess_paise = 0
    and verified_at is null
    and verified_by is null
  );

drop policy if exists "allocations_select_scoped" on public.loan_payment_allocations;
create policy "allocations_select_scoped"
  on public.loan_payment_allocations
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or exists (
      select 1
      from public.loan_payments lp
      where lp.institution_id = loan_payment_allocations.institution_id
        and lp.id = loan_payment_allocations.payment_id
        and (
          public.is_agent_assigned_to_borrower_account(lp.institution_id, lp.borrower_id)
          or public.is_portal_borrower_owner(lp.institution_id, lp.borrower_id)
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 8. RLS Policies: delinquency_episodes & account_state_history
-- ----------------------------------------------------------------------------
drop policy if exists "delinquency_select_scoped" on public.delinquency_episodes;
create policy "delinquency_select_scoped"
  on public.delinquency_episodes
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or public.is_agent_assigned_to_borrower_account(institution_id, borrower_id)
    or public.is_portal_borrower_owner(institution_id, borrower_id)
  );

drop policy if exists "state_history_select_admin_manager_agent" on public.account_state_history;
create policy "state_history_select_admin_manager_agent"
  on public.account_state_history
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or (
      entity_type = 'borrower_account'::public.state_history_entity_type
      and public.is_agent_assigned_to_borrower_account(institution_id, entity_id)
    )
    or (
      entity_type = 'loan_account'::public.state_history_entity_type
      and exists (
        select 1 from public.loan_accounts la
        where la.institution_id = account_state_history.institution_id
          and la.id = account_state_history.entity_id
          and public.is_agent_assigned_to_borrower_account(la.institution_id, la.borrower_id)
      )
    )
    or (
      entity_type = 'delinquency_episode'::public.state_history_entity_type
      and exists (
        select 1 from public.delinquency_episodes de
        where de.institution_id = account_state_history.institution_id
          and de.id = account_state_history.entity_id
          and public.is_agent_assigned_to_borrower_account(de.institution_id, de.borrower_id)
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 9. Aggregate-Only Executive Portfolio Analytics RPC (Zero PII)
-- ----------------------------------------------------------------------------
create or replace function public.get_phase2_executive_portfolio_summary(p_institution_id uuid)
returns table (
  institution_id uuid,
  total_borrowers bigint,
  active_borrowers bigint,
  total_loans bigint,
  active_loans bigint,
  closed_loans bigint,
  total_principal_paise bigint,
  total_outstanding_principal_paise bigint,
  confirmed_payments_count bigint,
  confirmed_payments_paise bigint,
  active_delinquency_episodes bigint,
  total_overdue_paise bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_institution_id is null then
    raise exception 'Institution identifier is required';
  end if;

  if not public.has_institution_role(
    p_institution_id,
    array[
      'institution_admin',
      'manager',
      'executive'
    ]::public.app_role[]
  ) then
    raise exception 'Access denied: insufficient role for portfolio summary';
  end if;

  return query
  select
    p_institution_id as institution_id,
    (
      select pg_catalog.count(*)
      from public.borrower_accounts ba
      where ba.institution_id = p_institution_id
    ) as total_borrowers,
    (
      select pg_catalog.count(*)
      from public.borrower_accounts ba
      where ba.institution_id = p_institution_id
        and ba.status = 'active'::public.borrower_status
    ) as active_borrowers,
    (
      select pg_catalog.count(*)
      from public.loan_accounts la
      where la.institution_id = p_institution_id
    ) as total_loans,
    (
      select pg_catalog.count(*)
      from public.loan_accounts la
      where la.institution_id = p_institution_id
        and la.status = 'active'::public.loan_status
    ) as active_loans,
    (
      select pg_catalog.count(*)
      from public.loan_accounts la
      where la.institution_id = p_institution_id
        and la.status in ('closed'::public.loan_status, 'settled'::public.loan_status)
    ) as closed_loans,
    (
      select pg_catalog.coalesce(pg_catalog.sum(la.principal_paise), 0)::bigint
      from public.loan_accounts la
      where la.institution_id = p_institution_id
    ) as total_principal_paise,
    (
      select pg_catalog.coalesce(pg_catalog.sum(la.outstanding_principal_paise), 0)::bigint
      from public.loan_accounts la
      where la.institution_id = p_institution_id
        and la.status in ('active'::public.loan_status, 'defaulted'::public.loan_status)
    ) as total_outstanding_principal_paise,
    (
      select pg_catalog.count(*)
      from public.loan_payments lp
      where lp.institution_id = p_institution_id
        and lp.status = 'confirmed'::public.payment_status
    ) as confirmed_payments_count,
    (
      select pg_catalog.coalesce(pg_catalog.sum(lp.amount_paise), 0)::bigint
      from public.loan_payments lp
      where lp.institution_id = p_institution_id
        and lp.status = 'confirmed'::public.payment_status
    ) as confirmed_payments_paise,
    (
      select pg_catalog.count(*)
      from public.delinquency_episodes de
      where de.institution_id = p_institution_id
        and de.status in ('active'::public.delinquency_status, 'escalated'::public.delinquency_status)
    ) as active_delinquency_episodes,
    (
      select pg_catalog.coalesce(pg_catalog.sum(de.total_overdue_paise), 0)::bigint
      from public.delinquency_episodes de
      where de.institution_id = p_institution_id
        and de.status in ('active'::public.delinquency_status, 'escalated'::public.delinquency_status)
    ) as total_overdue_paise;
end;
$$;

revoke all on function public.get_phase2_executive_portfolio_summary(uuid) from public, anon;
grant execute on function public.get_phase2_executive_portfolio_summary(uuid) to authenticated;
