-- ============================================================================
-- RecoverIQ 3.1 - Phase 2: Explicit service_role Table & Sequence Grants
-- Migration: 202612110003_service_role_grants.sql
--
-- Why:
--   Supabase API keys (`sb_secret_*` / `service_role`) enforce Postgres GRANTs
--   even though `service_role` carries BYPASSRLS. This additive migration
--   grants least-privilege server-side table access to `service_role` across
--   Phase 1 and Phase 2 tables while preserving append-only trigger guards.
-- ============================================================================

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete
  on public.institutions,
     public.user_profiles,
     public.institution_memberships,
     public.account_assignments,
     public.borrower_accounts,
     public.loan_accounts,
     public.loan_repayment_schedule,
     public.loan_payments,
     public.delinquency_episodes
  to service_role;

-- Append-only history and ledger tables: SELECT + INSERT only (updates/deletes blocked by triggers)
grant select, insert
  on public.audit_events,
     public.account_state_history,
     public.loan_payment_allocations
  to service_role;

grant usage, select on all sequences in schema public to service_role;
