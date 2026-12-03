-- ============================================================================
-- RecoverIQ 3.1 - Phase 1: Synthetic Seed & RLS Security Verification Script
-- Run in a local/staging Supabase SQL Editor or psql test transaction.
-- Wrapped in BEGIN ... ROLLBACK so no test records persist in production.
-- ============================================================================

begin;

-- Synthetic Institutions (2 isolated tenants)
insert into public.institutions (id, name, code, status)
values
  ('11111111-1111-1111-1111-111111111111', 'SynthFin NBFC A', 'SYNTH-A', 'active'),
  ('22222222-2222-2222-2222-222222222222', 'SynthFin NBFC B', 'SYNTH-B', 'active')
on conflict (id) do nothing;

-- Note: auth.users rows are required by FK on user_profiles(id).
-- In a live Supabase test DB, create synthetic auth.users first, then verify:
--   1. Admin A cannot read or update Institution B memberships (returns 0 rows / RLS violation).
--   2. Borrower A querying user_profiles returns ONLY Borrower A's own row.
--   3. Agent A querying account_assignments returns ONLY rows where agent_user_id = Agent A.
--   4. Executive A querying account_assignments returns 0 rows and user_profiles returns ONLY self,
--      while public.get_institution_aggregated_summary(Inst A) succeeds and Inst B fails.
--   5. Borrower/Agent/Manager attempting INSERT/UPDATE on institution_memberships raises RLS error.
--   6. Unauthenticated (role anon) SELECT on all 5 tables fails with permission denied.

-- Example assertion block (requires synthetic auth.users UUIDs):
do $$
declare
  v_count bigint;
begin
  -- Verify anon cannot read sensitive tables
  set local role anon;
  begin
    select count(*) into v_count from public.institution_memberships;
    raise exception 'SECURITY FAILURE: anon was able to query institution_memberships';
  exception
    when insufficient_privilege then
      null; -- Expected
  end;
  reset role;
end
$$;

rollback;
