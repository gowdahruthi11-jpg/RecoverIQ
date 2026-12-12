-- ============================================================================
-- RecoverIQ 3.1 - Phase 2: Database Constraints & RLS Verification Script
-- Run in Supabase SQL Editor or psql AFTER applying:
--   1. 202612030001_phase1_identity_rbac.sql
--   2. 202612030002_phase1_rls_policies.sql
--   3. 202612110001_phase2_account_loan_schema.sql
--   4. 202612110002_phase2_rls_policies.sql
--
-- Wrapped in BEGIN ... ROLLBACK so synthetic test data never persists.
--
-- Scope Note:
--   - Sections 1-7 below execute standalone using synthetic institutions and
--     borrower/loan records (no auth.users FK required for non-portal records).
--   - Section 8 documents authenticated multi-user RLS checks that require real
--     synthetic `auth.users` UUIDs created via Supabase Auth Admin API.
-- ============================================================================

begin;

-- Synthetic isolated institutions
insert into public.institutions (id, name, code, status)
values
  ('11111111-1111-1111-1111-111111111111', 'SynthFin NBFC A', 'SYNTH-P2-A', 'active'),
  ('22222222-2222-2222-2222-222222222222', 'SynthFin NBFC B', 'SYNTH-P2-B', 'active')
on conflict (id) do nothing;

-- Synthetic non-portal borrowers in Inst A and Inst B
insert into public.borrower_accounts (
  id, institution_id, customer_ref_no, full_name, phone, email, status
)
values
  (
    'aaaa1111-1111-4111-8111-111111111111',
    '11111111-1111-1111-1111-111111111111',
    'CUST-A-001',
    'Synthetic Borrower A',
    '+919000000001',
    'borrower-a@synthetic.test',
    'active'
  ),
  (
    'bbbb2222-2222-4222-8222-222222222222',
    '22222222-2222-2222-2222-222222222222',
    'CUST-B-001',
    'Synthetic Borrower B',
    '+919000000002',
    'borrower-b@synthetic.test',
    'active'
  );

-- Synthetic loan in Inst A (Rs 10,000 = 1,000,000 paise)
insert into public.loan_accounts (
  id, institution_id, borrower_id, loan_account_number, product_type,
  principal_paise, outstanding_principal_paise, interest_rate_bps,
  tenure_months, emi_amount_paise, start_date, maturity_date, status
)
values (
  'aaaa9999-1111-4111-8111-111111111111',
  '11111111-1111-1111-1111-111111111111',
  'aaaa1111-1111-4111-8111-111111111111',
  'LN-A-0001',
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
values
  (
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
  ),
  (
    'aaaa5555-1111-4111-8111-000000000002',
    '11111111-1111-1111-1111-111111111111',
    'aaaa9999-1111-4111-8111-111111111111',
    2,
    current_date + 15,
    507500,
    502500,
    5000,
    0,
    507500,
    'upcoming'
  );

-- ----------------------------------------------------------------------------
-- 1. Anonymous access denial across all 7 Phase 2 tables + executive RPC
-- ----------------------------------------------------------------------------
do $$
declare
  v_count bigint;
begin
  set local role anon;

  begin
    select count(*) into v_count from public.borrower_accounts;
    raise exception 'SECURITY FAILURE: anon queried borrower_accounts';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.loan_accounts;
    raise exception 'SECURITY FAILURE: anon queried loan_accounts';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.loan_repayment_schedule;
    raise exception 'SECURITY FAILURE: anon queried loan_repayment_schedule';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.loan_payments;
    raise exception 'SECURITY FAILURE: anon queried loan_payments';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.loan_payment_allocations;
    raise exception 'SECURITY FAILURE: anon queried loan_payment_allocations';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.delinquency_episodes;
    raise exception 'SECURITY FAILURE: anon queried delinquency_episodes';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.account_state_history;
    raise exception 'SECURITY FAILURE: anon queried account_state_history';
  exception when insufficient_privilege then null;
  end;

  begin
    perform * from public.get_phase2_executive_portfolio_summary('11111111-1111-1111-1111-111111111111');
    raise exception 'SECURITY FAILURE: anon executed executive summary RPC';
  exception when insufficient_privilege then null;
  end;

  reset role;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Composite foreign-key cross-tenant isolation
-- ----------------------------------------------------------------------------
do $$
begin
  -- Loan in Inst A pointing to Borrower in Inst B MUST fail FK
  begin
    insert into public.loan_accounts (
      institution_id, borrower_id, loan_account_number, product_type,
      principal_paise, outstanding_principal_paise, interest_rate_bps,
      tenure_months, emi_amount_paise, start_date, maturity_date, status
    )
    values (
      '11111111-1111-1111-1111-111111111111',
      'bbbb2222-2222-4222-8222-222222222222',
      'LN-CROSS-TENANT',
      'Term Loan',
      500000,
      500000,
      1000,
      6,
      85000,
      current_date,
      current_date + 180,
      'draft'
    );
    raise exception 'SECURITY FAILURE: cross-institution loan->borrower FK succeeded';
  exception when foreign_key_violation then null;
  end;

  -- Payment in Inst B referencing Loan in Inst A MUST fail FK
  begin
    insert into public.loan_payments (
      institution_id, loan_id, borrower_id, amount_paise, payment_date, payment_method
    )
    values (
      '22222222-2222-2222-2222-222222222222',
      'aaaa9999-1111-4111-8111-111111111111',
      'bbbb2222-2222-4222-8222-222222222222',
      10000,
      current_date,
      'upi'
    );
    raise exception 'SECURITY FAILURE: cross-institution payment->loan FK succeeded';
  exception when foreign_key_violation then null;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Direct balance mutation denial & payment deletion/confirmation denial
-- ----------------------------------------------------------------------------
do $$
declare
  v_payment_id uuid := 'cccc1111-1111-4111-8111-111111111111';
begin
  -- Direct balance tampering on active loan MUST fail trigger
  begin
    update public.loan_accounts
    set outstanding_principal_paise = 0
    where id = 'aaaa9999-1111-4111-8111-111111111111';
    raise exception 'SECURITY FAILURE: direct loan balance update succeeded';
  exception when raise_exception then null;
  end;

  -- Direct schedule balance tampering MUST fail trigger
  begin
    update public.loan_repayment_schedule
    set paid_amount_paise = 507500, outstanding_amount_paise = 0, status = 'paid'
    where id = 'aaaa5555-1111-4111-8111-000000000001';
    raise exception 'SECURITY FAILURE: direct schedule balance update succeeded';
  exception when raise_exception then null;
  end;

  insert into public.loan_payments (
    id, institution_id, loan_id, borrower_id, amount_paise, payment_date, payment_method, status
  )
  values (
    v_payment_id,
    '11111111-1111-1111-1111-111111111111',
    'aaaa9999-1111-4111-8111-111111111111',
    'aaaa1111-1111-4111-8111-111111111111',
    507500,
    current_date,
    'upi',
    'pending'
  );

  -- Direct status jump to 'confirmed' outside transactional RPC MUST fail
  begin
    update public.loan_payments set status = 'confirmed' where id = v_payment_id;
    raise exception 'SECURITY FAILURE: direct payment confirmation outside RPC succeeded';
  exception when raise_exception then null;
  end;

  -- Payment deletion MUST fail
  begin
    delete from public.loan_payments where id = v_payment_id;
    raise exception 'SECURITY FAILURE: payment deletion succeeded';
  exception when raise_exception then null;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. Transactional payment confirmation, idempotency, & compensating reversal
-- ----------------------------------------------------------------------------
do $$
declare
  v_payment_id uuid := 'cccc2222-1111-4111-8111-111111111111';
  v_replay boolean;
  v_outstanding bigint;
begin
  insert into public.loan_payments (
    id, institution_id, loan_id, borrower_id, amount_paise, payment_date, payment_method, status
  )
  values (
    v_payment_id,
    '11111111-1111-1111-1111-111111111111',
    'aaaa9999-1111-4111-8111-111111111111',
    'aaaa1111-1111-4111-8111-111111111111',
    507500,
    current_date,
    'upi',
    'pending'
  );

  -- Confirm payment (installment 1: 10,000 interest + 497,500 principal)
  select new_outstanding_principal_paise, idempotent_replay
  into v_outstanding, v_replay
  from public.confirm_loan_payment(
    '11111111-1111-1111-1111-111111111111',
    v_payment_id,
    null,
    'idem-confirm-1'
  );

  if v_replay <> false or v_outstanding <> 502500 then
    raise exception 'Unexpected confirmation result: replay=%, outstanding=%', v_replay, v_outstanding;
  end if;

  -- Idempotent replay must NOT apply payment twice
  select new_outstanding_principal_paise, idempotent_replay
  into v_outstanding, v_replay
  from public.confirm_loan_payment(
    '11111111-1111-4111-8111-111111111111',
    v_payment_id,
    null,
    'idem-confirm-1'
  );

  if v_replay <> true or v_outstanding <> 502500 then
    raise exception 'Idempotent replay failed: replay=%, outstanding=%', v_replay, v_outstanding;
  end if;

  -- Compensating reversal must restore principal to 1,000,000
  select new_outstanding_principal_paise, idempotent_replay
  into v_outstanding, v_replay
  from public.reverse_loan_payment(
    '11111111-1111-1111-1111-111111111111',
    v_payment_id,
    null,
    'Synthetic bounce verification',
    'idem-reverse-1'
  );

  if v_replay <> false or v_outstanding <> 1000000 then
    raise exception 'Reversal failed: replay=%, outstanding=%', v_replay, v_outstanding;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 5. Append-only account_state_history protection & polymorphic target validation
-- ----------------------------------------------------------------------------
do $$
declare
  v_history_id uuid;
begin
  -- Invalid entity_id MUST fail polymorphic validator trigger
  begin
    insert into public.account_state_history (
      institution_id, entity_type, entity_id, previous_state, new_state, reason
    )
    values (
      '11111111-1111-1111-1111-111111111111',
      'loan_account',
      '99999999-9999-4999-8999-999999999999',
      'draft',
      'active',
      'Should fail'
    );
    raise exception 'SECURITY FAILURE: invalid state history entity inserted';
  exception when raise_exception then null;
  end;

  select id into v_history_id
  from public.account_state_history
  where institution_id = '11111111-1111-1111-1111-111111111111'
  limit 1;

  if v_history_id is not null then
    begin
      update public.account_state_history set new_state = 'tampered' where id = v_history_id;
      raise exception 'SECURITY FAILURE: account_state_history update succeeded';
    exception when raise_exception then null;
    end;

    begin
      delete from public.account_state_history where id = v_history_id;
      raise exception 'SECURITY FAILURE: account_state_history delete succeeded';
    exception when raise_exception then null;
    end;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. Authenticated Role Isolation Tests (Requires synthetic `auth.users` rows)
--    In a staging DB with synthetic auth.users + institution_memberships:
--      - Set `set local role authenticated` and `request.jwt.claim.sub`:
--        a) Executive A: SELECT on borrower_accounts/loan_accounts/loan_payments
--           returns 0 rows; get_phase2_executive_portfolio_summary(Inst A) succeeds;
--           get_phase2_executive_portfolio_summary(Inst B) raises Access denied.
--        b) Agent A (assigned to Borrower A only): sees Borrower A + Loan A,
--           sees 0 rows for unassigned Borrower A2 or Inst B; cannot execute
--           confirm_loan_payment / reverse_loan_payment (Access denied).
--        c) Borrower A (portal_user_id = Borrower A): sees ONLY own borrower_account,
--           loan, schedule, payment, and delinquency rows; sees 0 rows of others.
-- ----------------------------------------------------------------------------

rollback;
