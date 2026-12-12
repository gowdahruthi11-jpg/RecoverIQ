-- ============================================================================
-- RecoverIQ 3.1 - Phase 1: Synthetic Seed & RLS Security Verification Script
-- Run in a local/staging Supabase SQL Editor or psql test transaction AFTER
-- applying 202612030001_phase1_identity_rbac.sql and 202612030002_phase1_rls_policies.sql.
-- Wrapped in BEGIN ... ROLLBACK so no test records persist.
-- ============================================================================

begin;

-- Synthetic Institutions (2 isolated tenants)
insert into public.institutions (id, name, code, status)
values
  ('11111111-1111-1111-1111-111111111111', 'SynthFin NBFC A', 'SYNTH-A', 'active'),
  ('22222222-2222-2222-2222-222222222222', 'SynthFin NBFC B', 'SYNTH-B', 'active')
on conflict (id) do nothing;

-- 1. Verify anon role cannot read ANY sensitive table or execute summary RPC
do $$
declare
  v_count bigint;
begin
  set local role anon;

  begin
    select count(*) into v_count from public.institutions;
    raise exception 'SECURITY FAILURE: anon queried institutions';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.user_profiles;
    raise exception 'SECURITY FAILURE: anon queried user_profiles';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.institution_memberships;
    raise exception 'SECURITY FAILURE: anon queried institution_memberships';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.account_assignments;
    raise exception 'SECURITY FAILURE: anon queried account_assignments';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.audit_events;
    raise exception 'SECURITY FAILURE: anon queried audit_events';
  exception when insufficient_privilege then null;
  end;

  begin
    perform * from public.get_institution_aggregated_summary('11111111-1111-1111-1111-111111111111');
    raise exception 'SECURITY FAILURE: anon executed get_institution_aggregated_summary';
  exception when insufficient_privilege then null;
  end;

  reset role;
end
$$;

-- 2. Verify authenticated role cannot directly INSERT into audit_events
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);

  begin
    insert into public.audit_events (actor_user_id, event_type, summary)
    values ('00000000-0000-0000-0000-000000000001', 'forged.event', 'Client attempted direct insert');
    raise exception 'SECURITY FAILURE: authenticated client inserted directly into audit_events';
  exception
    when insufficient_privilege then null;
  end;

  reset role;
end
$$;

-- Note: Full multi-user cross-tenant checks require synthetic auth.users rows:
--   1. Admin A cannot read/insert/update Institution B memberships or assignments.
--   2. Borrower A querying user_profiles returns ONLY Borrower A's own row.
--   3. Agent A querying account_assignments returns ONLY active assignments where agent_user_id = Agent A.
--   4. Executive A querying account_assignments returns 0 rows and user_profiles returns ONLY self,
--      while public.get_institution_aggregated_summary(Inst A) succeeds and Inst B raises Access denied.
--   5. Borrower/Agent/Manager attempting INSERT/UPDATE on institution_memberships raises RLS error.

rollback;
