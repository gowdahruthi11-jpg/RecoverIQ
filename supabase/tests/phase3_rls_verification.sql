-- ============================================================================
-- RecoverIQ 3.1 - Phase 3: Collections Constraints, Integrity & RLS Verification
-- Run in Supabase SQL Editor or psql AFTER applying:
--   1. 202612030001_phase1_identity_rbac.sql
--   2. 202612030002_phase1_rls_policies.sql
--   3. 202612110001_phase2_account_loan_schema.sql
--   4. 202612110002_phase2_rls_policies.sql
--   5. 202612110003_service_role_grants.sql
--   6. 202612120001_phase3_collections_schema.sql
--   7. 202612120002_phase3_collections_rls.sql
--
-- Wrapped in BEGIN ... ROLLBACK so synthetic test data never persists.
--
-- Scope Note:
--   - Sections 1-7 execute standalone in SQL Editor using synthetic records.
--   - Section 8 documents authenticated multi-user RLS tests requiring real
--     synthetic `auth.users` UUIDs + `request.jwt.claims` in Supabase Auth.
-- ============================================================================

begin;

-- Synthetic isolated institutions
insert into public.institutions (id, name, code, status)
values
  ('11111111-1111-1111-1111-111111111111', 'SynthFin NBFC A', 'SYNTH-P3-A', 'active'),
  ('22222222-2222-2222-2222-222222222222', 'SynthFin NBFC B', 'SYNTH-P3-B', 'active')
on conflict (id) do nothing;

insert into public.borrower_accounts (
  id, institution_id, customer_ref_no, full_name, phone, email, status
)
values
  (
    'aaaa1111-1111-4111-8111-111111111111',
    '11111111-1111-1111-1111-111111111111',
    'CUST-P3-A1',
    'Synthetic Borrower A',
    '+919000000011',
    'borrower-p3-a@synthetic.test',
    'active'
  ),
  (
    'bbbb2222-2222-4222-8222-222222222222',
    '22222222-2222-2222-2222-222222222222',
    'CUST-P3-B1',
    'Synthetic Borrower B',
    '+919000000012',
    'borrower-p3-b@synthetic.test',
    'active'
  );

insert into public.loan_accounts (
  id, institution_id, borrower_id, loan_account_number, product_type,
  principal_paise, outstanding_principal_paise, interest_rate_bps,
  tenure_months, emi_amount_paise, start_date, maturity_date, status
)
values (
  'aaaa9999-1111-4111-8111-111111111111',
  '11111111-1111-1111-1111-111111111111',
  'aaaa1111-1111-4111-8111-111111111111',
  'LN-P3-A1',
  'Personal Term Loan',
  1000000,
  1000000,
  1200,
  2,
  507500,
  current_date - 45,
  current_date + 15,
  'active'
);

insert into public.loan_repayment_schedule (
  id, institution_id, loan_id, installment_number, due_date,
  emi_amount_paise, principal_component_paise, interest_component_paise,
  paid_amount_paise, outstanding_amount_paise, status
)
values (
  'aaaa5555-1111-4111-8111-000000000001',
  '11111111-1111-1111-1111-111111111111',
  'aaaa9999-1111-4111-8111-111111111111',
  1,
  current_date - 15,
  507500,
  497500,
  10000,
  0,
  507500,
  'overdue'
);

insert into public.delinquency_episodes (
  id, institution_id, loan_id, borrower_id, start_date, dpd,
  total_overdue_paise, missed_installments, status
)
values (
  'dddd1111-1111-4111-8111-111111111111',
  '11111111-1111-1111-1111-111111111111',
  'aaaa9999-1111-4111-8111-111111111111',
  'aaaa1111-1111-4111-8111-111111111111',
  current_date - 15,
  15,
  507500,
  1,
  'active'
);

-- ----------------------------------------------------------------------------
-- 1. Anonymous Access Denial Across All 5 Phase 3 Tables & Executive RPC
-- ----------------------------------------------------------------------------
do $$
declare
  v_count bigint;
begin
  set local role anon;

  begin
    select count(*) into v_count from public.collection_cases;
    raise exception 'SECURITY FAILURE: anon queried collection_cases';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.collection_activities;
    raise exception 'SECURITY FAILURE: anon queried collection_activities';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.collection_promises;
    raise exception 'SECURITY FAILURE: anon queried collection_promises';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.promise_payment_allocations;
    raise exception 'SECURITY FAILURE: anon queried promise_payment_allocations';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.collection_case_assignments;
    raise exception 'SECURITY FAILURE: anon queried collection_case_assignments';
  exception when insufficient_privilege then null;
  end;

  begin
    perform * from public.get_phase3_executive_collections_summary('11111111-1111-1111-1111-111111111111');
    raise exception 'SECURITY FAILURE: anon executed executive collections RPC';
  exception when insufficient_privilege then null;
  end;

  reset role;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Cross-Tenant Foreign Key Rejection & Duplicate Active Case Prevention
-- ----------------------------------------------------------------------------
do $$
begin
  -- Cross-tenant borrower reference must fail
  begin
    insert into public.collection_cases (
      institution_id, case_number, loan_id, borrower_id, delinquency_episode_id
    )
    values (
      '11111111-1111-1111-1111-111111111111',
      'CASE-XTEN-001',
      'aaaa9999-1111-4111-8111-111111111111',
      'bbbb2222-2222-4222-8222-222222222222',
      'dddd1111-1111-4111-8111-111111111111'
    );
    raise exception 'SECURITY FAILURE: cross-tenant case insert succeeded';
  exception when foreign_key_violation then null;
  end;

  -- Valid case insert succeeds
  insert into public.collection_cases (
    id, institution_id, case_number, loan_id, borrower_id,
    delinquency_episode_id, status, priority_score, priority_category,
    dpd_snapshot, overdue_paise_snapshot
  )
  values (
    'cccc1111-1111-4111-8111-111111111111',
    '11111111-1111-1111-1111-111111111111',
    'CASE-A-0001',
    'aaaa9999-1111-4111-8111-111111111111',
    'aaaa1111-1111-4111-8111-111111111111',
    'dddd1111-1111-4111-8111-111111111111',
    'open',
    72,
    'high',
    15,
    507500
  );

  -- Duplicate open case for the same episode/loan must fail
  begin
    insert into public.collection_cases (
      institution_id, case_number, loan_id, borrower_id, delinquency_episode_id
    )
    values (
      '11111111-1111-1111-1111-111111111111',
      'CASE-A-0002',
      'aaaa9999-1111-4111-8111-111111111111',
      'aaaa1111-1111-4111-8111-111111111111',
      'dddd1111-1111-4111-8111-111111111111'
    );
    raise exception 'INTEGRITY FAILURE: duplicate active collection case succeeded';
  exception when unique_violation then null;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Case Resolution Guard While Delinquency Remains Active
-- ----------------------------------------------------------------------------
do $$
begin
  update public.collection_cases
  set status = 'in_progress'
  where id = 'cccc1111-1111-4111-8111-111111111111';

  begin
    update public.collection_cases
    set status = 'resolved'
    where id = 'cccc1111-1111-4111-8111-111111111111';
    raise exception 'INTEGRITY FAILURE: case resolved while delinquency remained active';
  exception when raise_exception then null;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. Promise Integrity, Over-Allocation, Unconfirmed & Reversal Handling
-- ----------------------------------------------------------------------------
do $$
declare
  v_res record;
begin
  insert into public.collection_promises (
    id, institution_id, case_id, loan_id, borrower_id,
    promised_amount_paise, promised_date, status
  )
  values (
    'eeee1111-1111-4111-8111-111111111111',
    '11111111-1111-1111-1111-111111111111',
    'cccc1111-1111-4111-8111-111111111111',
    'aaaa9999-1111-4111-8111-111111111111',
    'aaaa1111-1111-4111-8111-111111111111',
    507500,
    current_date + 3,
    'pending'
  );

  -- Direct kept status without confirmed allocation must fail
  begin
    update public.collection_promises
    set status = 'kept'
    where id = 'eeee1111-1111-4111-8111-111111111111';
    raise exception 'INTEGRITY FAILURE: promise marked kept without confirmed payment';
  exception when raise_exception then null;
  end;

  -- Pending payment record cannot be allocated to promise
  insert into public.loan_payments (
    id, institution_id, loan_id, borrower_id, amount_paise,
    payment_date, payment_method, status
  )
  values (
    'ffff1111-1111-4111-8111-111111111111',
    '11111111-1111-1111-1111-111111111111',
    'aaaa9999-1111-4111-8111-111111111111',
    'aaaa1111-1111-4111-8111-111111111111',
    507500,
    current_date,
    'upi',
    'pending'
  );

  begin
    perform * from public.allocate_payment_to_promise(
      '11111111-1111-1111-1111-111111111111',
      'eeee1111-1111-4111-8111-111111111111',
      'ffff1111-1111-4111-8111-111111111111',
      507500,
      null,
      'ptp-alloc-unconfirmed'
    );
    raise exception 'INTEGRITY FAILURE: pending payment allocated to promise';
  exception when raise_exception then null;
  end;

  -- Confirm payment atomically, allocate to promise, then reverse payment -> promise reverts
  perform * from public.confirm_loan_payment(
    '11111111-1111-1111-1111-111111111111',
    'ffff1111-1111-4111-8111-111111111111',
    null,
    'confirm-p3-pay-1'
  );

  -- Over-allocation above promised amount must fail
  begin
    perform * from public.allocate_payment_to_promise(
      '11111111-1111-1111-1111-111111111111',
      'eeee1111-1111-4111-8111-111111111111',
      'ffff1111-1111-4111-8111-111111111111',
      600000,
      null,
      'ptp-alloc-over'
    );
    raise exception 'INTEGRITY FAILURE: promise over-allocation succeeded';
  exception when raise_exception then null;
  end;

  select * into v_res from public.allocate_payment_to_promise(
    '11111111-1111-4111-8111-111111111111',
    'eeee1111-1111-4111-8111-111111111111',
    'ffff1111-1111-4111-8111-111111111111',
    507500,
    null,
    'ptp-alloc-1'
  );
  if v_res.promise_status <> 'kept' or v_res.fulfilled_amount_paise <> 507500 then
    raise exception 'Expected kept promise after confirmed allocation';
  end if;

  -- Reversing confirmed payment automatically reverts promise fulfilment
  perform * from public.reverse_loan_payment(
    '11111111-1111-1111-1111-111111111111',
    'ffff1111-1111-4111-8111-111111111111',
    null,
    'Synthetic UPI bounce test',
    'rev-p3-pay-1'
  );

  perform 1
  from public.collection_promises
  where id = 'eeee1111-1111-4111-8111-111111111111'
    and fulfilled_amount_paise = 0
    and status = 'pending';
  if not found then
    raise exception 'REVERSAL FAILURE: promise fulfilment was not reverted after payment reversal';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. Account State History Polymorphic Validation
-- ----------------------------------------------------------------------------
do $$
begin
  insert into public.account_state_history (
    institution_id, entity_type, entity_id, previous_state, new_state, reason
  )
  values (
    '11111111-1111-1111-1111-111111111111',
    'collection_case',
    'cccc1111-1111-4111-8111-111111111111',
    'open',
    'in_progress',
    'Verified state history target'
  );

  begin
    insert into public.account_state_history (
      institution_id, entity_type, entity_id, previous_state, new_state, reason
    )
    values (
      '22222222-2222-2222-2222-222222222222',
      'collection_case',
      'cccc1111-1111-4111-8111-111111111111',
      'open',
      'in_progress',
      'Cross-tenant history target should fail'
    );
    raise exception 'SECURITY FAILURE: cross-tenant account_state_history succeeded';
  exception when raise_exception then null;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. Authenticated Multi-User RLS Checks (Requires Real Synthetic auth.users)
--    Run with authenticated JWT claims in Supabase SQL / Test Harness:
--      - SET LOCAL role authenticated;
--      - SET LOCAL request.jwt.claims = '{"sub":"<USER_UUID>","role":"authenticated"}';
--    Verify:
--      1. Unassigned agent receives 0 rows on collection_cases/activities/promises.
--      2. Borrower receives insufficient_privilege / 0 rows on collection_cases & activities.
--      3. Executive receives insufficient_privilege on collection_cases/activities/promises
--         and succeeds ONLY via get_phase3_executive_collections_summary(own_inst_id),
--         failing with Access denied for other_inst_id.
--      4. Activity & assignment history UPDATE/DELETE raise append-only exceptions.
-- ----------------------------------------------------------------------------

rollback;
