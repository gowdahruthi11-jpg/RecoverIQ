-- ============================================================================
-- RecoverIQ 3.1 - Phase 3: Collections Row Level Security & Executive Aggregate RPC
-- Migration: 202612120002_phase3_collections_rls.sql
--
-- Prerequisites:
--   - 202612030001_phase1_identity_rbac.sql
--   - 202612030002_phase1_rls_policies.sql
--   - 202612110001_phase2_account_loan_schema.sql
--   - 202612110002_phase2_rls_policies.sql
--   - 202612110003_service_role_grants.sql
--   - 202612120001_phase3_collections_schema.sql
--
-- Security Model:
--   - institution_admin / manager: full tenant-scoped case, activity, promise,
--     and assignment management through validated constraints and RPCs.
--   - agent: read/activity/promise access strictly on assigned collection cases;
--     cannot reassign cases or alter loan balances.
--   - borrower: ZERO access to collection cases, internal activities, promises,
--     prioritisation scores, or agent assignment history.
--   - executive: ZERO direct access to collection tables or borrower PII;
--     aggregate-only reporting via `get_phase3_executive_collections_summary`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Security-Definer Assignment Check Helper (SET search_path = '')
-- ----------------------------------------------------------------------------
create or replace function public.is_agent_assigned_to_collection_case(
  p_institution_id uuid,
  p_case_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_institution_id is not null
    and p_case_id is not null
    and auth.uid() is not null
    and public.has_institution_role(
      p_institution_id,
      array['agent']::public.app_role[]
    )
    and exists (
      select 1
      from public.collection_cases cc
      where cc.institution_id = p_institution_id
        and cc.id = p_case_id
        and cc.assigned_agent_id = auth.uid()
    );
$$;

revoke all on function public.is_agent_assigned_to_collection_case(uuid, uuid) from public, anon;
grant execute on function public.is_agent_assigned_to_collection_case(uuid, uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS & Apply Least-Privilege Grants on Phase 3 Tables
-- ----------------------------------------------------------------------------
alter table public.collection_cases enable row level security;
alter table public.collection_activities enable row level security;
alter table public.collection_promises enable row level security;
alter table public.promise_payment_allocations enable row level security;
alter table public.collection_case_assignments enable row level security;

revoke all on public.collection_cases from public, anon, authenticated;
revoke all on public.collection_activities from public, anon, authenticated;
revoke all on public.collection_promises from public, anon, authenticated;
revoke all on public.promise_payment_allocations from public, anon, authenticated;
revoke all on public.collection_case_assignments from public, anon, authenticated;

-- Authenticated client grants (strictly gated by RLS and triggers)
grant select, insert,
  update (
    status,
    priority_score,
    priority_category,
    priority_factors,
    scoring_version,
    recommended_action,
    dpd_snapshot,
    overdue_paise_snapshot,
    next_follow_up_at,
    resolution_notes
  )
  on public.collection_cases to authenticated;

grant select, insert on public.collection_activities to authenticated;

grant select, insert,
  update (status, follow_up_action, promised_date)
  on public.collection_promises to authenticated;

grant select on public.promise_payment_allocations to authenticated;
grant select on public.collection_case_assignments to authenticated;

-- Explicit server-side service_role grants
grant select, insert, update, delete
  on public.collection_cases,
     public.collection_promises
  to service_role;

grant select, insert
  on public.collection_activities,
     public.promise_payment_allocations,
     public.collection_case_assignments
  to service_role;

-- ----------------------------------------------------------------------------
-- 3. RLS Policies: collection_cases
-- ----------------------------------------------------------------------------
drop policy if exists "collection_cases_select_scoped" on public.collection_cases;
create policy "collection_cases_select_scoped"
  on public.collection_cases
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or public.is_agent_assigned_to_collection_case(institution_id, id)
  );

drop policy if exists "collection_cases_insert_admin_manager" on public.collection_cases;
create policy "collection_cases_insert_admin_manager"
  on public.collection_cases
  for insert
  to authenticated
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    and status in ('open'::public.collection_case_status, 'in_progress'::public.collection_case_status)
  );

drop policy if exists "collection_cases_update_admin_manager" on public.collection_cases;
create policy "collection_cases_update_admin_manager"
  on public.collection_cases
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
-- 4. RLS Policies: collection_activities (Append-Only; Staff Only)
-- ----------------------------------------------------------------------------
drop policy if exists "collection_activities_select_scoped" on public.collection_activities;
create policy "collection_activities_select_scoped"
  on public.collection_activities
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or public.is_agent_assigned_to_collection_case(institution_id, case_id)
  );

drop policy if exists "collection_activities_insert_scoped" on public.collection_activities;
create policy "collection_activities_insert_scoped"
  on public.collection_activities
  for insert
  to authenticated
  with check (
    actor_user_id = auth.uid()
    and (
      public.has_institution_role(
        institution_id,
        array['institution_admin', 'manager']::public.app_role[]
      )
      or public.is_agent_assigned_to_collection_case(institution_id, case_id)
    )
  );

-- ----------------------------------------------------------------------------
-- 5. RLS Policies: collection_promises
-- ----------------------------------------------------------------------------
drop policy if exists "collection_promises_select_scoped" on public.collection_promises;
create policy "collection_promises_select_scoped"
  on public.collection_promises
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or public.is_agent_assigned_to_collection_case(institution_id, case_id)
  );

drop policy if exists "collection_promises_insert_scoped" on public.collection_promises;
create policy "collection_promises_insert_scoped"
  on public.collection_promises
  for insert
  to authenticated
  with check (
    recorded_by = auth.uid()
    and status = 'pending'::public.collection_promise_status
    and fulfilled_amount_paise = 0
    and (
      public.has_institution_role(
        institution_id,
        array['institution_admin', 'manager']::public.app_role[]
      )
      or public.is_agent_assigned_to_collection_case(institution_id, case_id)
    )
  );

drop policy if exists "collection_promises_update_admin_manager" on public.collection_promises;
create policy "collection_promises_update_admin_manager"
  on public.collection_promises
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
-- 6. RLS Policies: promise_payment_allocations & collection_case_assignments
-- ----------------------------------------------------------------------------
drop policy if exists "promise_allocations_select_scoped" on public.promise_payment_allocations;
create policy "promise_allocations_select_scoped"
  on public.promise_payment_allocations
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or exists (
      select 1
      from public.collection_promises cp
      where cp.institution_id = promise_payment_allocations.institution_id
        and cp.id = promise_payment_allocations.promise_id
        and public.is_agent_assigned_to_collection_case(cp.institution_id, cp.case_id)
    )
  );

drop policy if exists "case_assignments_select_scoped" on public.collection_case_assignments;
create policy "case_assignments_select_scoped"
  on public.collection_case_assignments
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or (
      public.has_institution_role(
        institution_id,
        array['agent']::public.app_role[]
      )
      and (
        from_agent_id = auth.uid()
        or to_agent_id = auth.uid()
        or public.is_agent_assigned_to_collection_case(institution_id, case_id)
      )
    )
  );

-- Allow assigned agents to inspect state history for their assigned collection cases
drop policy if exists "state_history_select_assigned_case_agent" on public.account_state_history;
create policy "state_history_select_assigned_case_agent"
  on public.account_state_history
  for select
  to authenticated
  using (
    entity_type::text = 'collection_case'
    and public.is_agent_assigned_to_collection_case(institution_id, entity_id)
  );

-- ----------------------------------------------------------------------------
-- 7. Aggregate-Only Executive Collections Analytics RPC (Zero PII / Zero IDs)
-- ----------------------------------------------------------------------------
create or replace function public.get_phase3_executive_collections_summary(
  p_institution_id uuid
)
returns table (
  institution_id uuid,
  open_cases bigint,
  in_progress_cases bigint,
  ptp_active_cases bigint,
  escalated_cases bigint,
  resolved_cases bigint,
  closed_cases bigint,
  low_priority_open_cases bigint,
  medium_priority_open_cases bigint,
  high_priority_open_cases bigint,
  critical_priority_open_cases bigint,
  total_open_overdue_paise bigint,
  pending_ptp_count bigint,
  kept_ptp_count bigint,
  partially_kept_ptp_count bigint,
  broken_ptp_count bigint,
  total_promised_paise bigint,
  total_fulfilled_paise bigint,
  ptp_fulfilment_rate_bps integer,
  agents_with_open_cases bigint,
  followups_due_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.timezone('utc', pg_catalog.now());
  v_promised bigint;
  v_fulfilled bigint;
  v_rate_bps integer;
begin
  if p_institution_id is null then
    raise exception 'Institution identifier is required';
  end if;

  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.has_institution_role(
    p_institution_id,
    array[
      'institution_admin',
      'manager',
      'executive'
    ]::public.app_role[]
  ) then
    raise exception 'Access denied: insufficient role for executive collections summary';
  end if;

  select
    pg_catalog.coalesce(pg_catalog.sum(cp.promised_amount_paise), 0)::bigint,
    pg_catalog.coalesce(pg_catalog.sum(cp.fulfilled_amount_paise), 0)::bigint
  into v_promised, v_fulfilled
  from public.collection_promises cp
  where cp.institution_id = p_institution_id
    and cp.status <> 'cancelled'::public.collection_promise_status;

  if v_promised > 0 then
    v_rate_bps := ((v_fulfilled * 10000 + (v_promised / 2)) / v_promised)::integer;
  else
    v_rate_bps := 0;
  end if;

  return query
  select
    p_institution_id as institution_id,
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status = 'open'::public.collection_case_status),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status = 'in_progress'::public.collection_case_status),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status = 'ptp_active'::public.collection_case_status),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status = 'escalated'::public.collection_case_status),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status = 'resolved'::public.collection_case_status),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status = 'closed'::public.collection_case_status),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status not in ('resolved'::public.collection_case_status, 'closed'::public.collection_case_status) and cc.priority_category = 'low'::public.collection_priority_category),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status not in ('resolved'::public.collection_case_status, 'closed'::public.collection_case_status) and cc.priority_category = 'medium'::public.collection_priority_category),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status not in ('resolved'::public.collection_case_status, 'closed'::public.collection_case_status) and cc.priority_category = 'high'::public.collection_priority_category),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status not in ('resolved'::public.collection_case_status, 'closed'::public.collection_case_status) and cc.priority_category = 'critical'::public.collection_priority_category),
    (select pg_catalog.coalesce(pg_catalog.sum(cc.overdue_paise_snapshot), 0)::bigint from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status not in ('resolved'::public.collection_case_status, 'closed'::public.collection_case_status)),
    (select pg_catalog.count(*) from public.collection_promises cp where cp.institution_id = p_institution_id and cp.status = 'pending'::public.collection_promise_status),
    (select pg_catalog.count(*) from public.collection_promises cp where cp.institution_id = p_institution_id and cp.status = 'kept'::public.collection_promise_status),
    (select pg_catalog.count(*) from public.collection_promises cp where cp.institution_id = p_institution_id and cp.status = 'partially_kept'::public.collection_promise_status),
    (select pg_catalog.count(*) from public.collection_promises cp where cp.institution_id = p_institution_id and cp.status = 'broken'::public.collection_promise_status),
    v_promised,
    v_fulfilled,
    v_rate_bps,
    (select pg_catalog.count(distinct cc.assigned_agent_id) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.assigned_agent_id is not null and cc.status not in ('resolved'::public.collection_case_status, 'closed'::public.collection_case_status)),
    (select pg_catalog.count(*) from public.collection_cases cc where cc.institution_id = p_institution_id and cc.status not in ('resolved'::public.collection_case_status, 'closed'::public.collection_case_status) and cc.next_follow_up_at is not null and cc.next_follow_up_at <= v_now);
end;
$$;

revoke all on function public.get_phase3_executive_collections_summary(uuid) from public, anon;
grant execute on function public.get_phase3_executive_collections_summary(uuid) to authenticated, service_role;
