# RecoverIQ 3.1 — Project Status

## Current Phase: Phase 3 Complete — Stage 8 Verified (Intelligent Collections & Delinquency Management)

### Completed in Phase 0 & Phase 1
- Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Vitest, and Playwright foundation deployed to `https://recover-iq-seven.vercel.app`.
- Supabase authentication, fail-closed proxy/route guards, 5-role RBAC, `/admin/users` management UI, and server-only `audit_events` workflow.
- Phase 1 Migration 1 (`202612030001_phase1_identity_rbac.sql`) applied previously; hardened Phase 1 Migration 2 (`202612030002_phase1_rls_policies.sql`) prepared locally (live application status unverified from this offline environment).

### Completed in Phase 2 — Stage 2 (Local Migration & Type Artifacts)
- **Phase 2 Schema & Transactional Payment RPCs** (`supabase/migrations/202612110001_phase2_account_loan_schema.sql`):
  - Created domain enums (`borrower_status`, `loan_status`, `repayment_status`, `payment_status`, `payment_method_type`, `delinquency_status`, `state_history_entity_type`).
  - Created tables using integer `BIGINT` paise and integer basis points (`bps`): `borrower_accounts`, `loan_accounts`, `loan_repayment_schedule`, `loan_payments`, `loan_payment_allocations`, `delinquency_episodes`, and `account_state_history`.
  - Reused Phase 1 `account_assignments` as the single source of truth for agent assignments (extended with nullable `borrower_account_id` and `loan_account_id` composite tenant FKs).
  - Implemented `confirm_loan_payment` and `reverse_loan_payment` PostgreSQL functions (`SET search_path = ''`, row-level `FOR UPDATE` locking, idempotency keys, interest-first chronological installment allocation, explicit `unapplied_excess_paise` holding, and compensating reversal entries).
- **Phase 2 RLS & Executive Summary** (`supabase/migrations/202612110002_phase2_rls_policies.sql`):
  - Enabled RLS with least-privilege table/column grants on all 7 Phase 2 tables.
  - Added `SET search_path = ''` helpers (`is_agent_assigned_to_borrower_account`, `is_portal_borrower_owner`) and aggregate-only `get_phase2_executive_portfolio_summary`.
  - Extended `account_assignments` admin/manager write policies safely for non-portal `borrower_account_id` records.
- **Verification & TypeScript Integration**:
  - Created `supabase/tests/phase2_rls_verification.sql` (rollback-wrapped constraint, immutability, and RPC checks).
  - Added `src/types/phase2.ts`, `src/types/database.ts`, `formatPaiseINR`, and `formatBpsPercent` in `src/lib/utils/format.ts`.
  - Added Phase 2 schema/RLS/paise Vitest tests (`src/lib/supabase/phase2-schema-rls.test.ts`, `src/lib/utils/format.test.ts`).

### Completed in Phase 2 — Stage 3 (Borrower Management Backend)
- Added granular borrower RBAC permissions (`borrowers:read_all`, `borrowers:read_assigned`, `borrowers:read_own`, `borrowers:manage`) and `/borrowers` route policy (explicitly blocking `executive` from borrower PII).
- Created `src/features/borrowers/` (`types.ts`, `validation.ts`, `service.ts`, `index.ts`) supporting registration, search/status/agent filtering, pagination, BigInt financial summary rollups, `account_assignments` agent sync, `account_state_history`, and `audit_events` logging.
- Implemented `/api/borrowers` (`GET`, `POST`) and `/api/borrowers/[id]` (`GET`, `PATCH`) with fail-closed auth, RBAC, Zod validation, and tenant isolation.

### Completed in Phase 2 — Stage 4 (Loan Account Management Backend)
- Added granular loan RBAC permissions (`loans:read_all`, `loans:read_assigned`, `loans:read_own`, `loans:manage`) and `/loans` route policy (`executive` explicitly excluded from loan/borrower PII).
- Created `src/features/loans/` (`types.ts`, `emi-math.ts`, `validation.ts`, `service.ts`, `index.ts`) with fixed-point `BigInt` (`10^18` scale) integer-paise EMI calculation, calendar month `addMonthsISO` clamping, strict Zod schemas preventing direct balance tampering, loan status transition validation (`closed` requires zero `outstanding_principal_paise`), `account_state_history`, and `audit_events` logging.
- Implemented `/api/loans` (`GET`, `POST`) and `/api/loans/[id]` (`GET`, `PATCH`) with fail-closed auth, RBAC, tenant isolation, borrower-active origination checks, and role-filtered loan detail responses.
- Added unit, RBAC, and mocked API route tests in `src/features/loans/loans.test.ts` and `src/lib/auth/rbac.test.ts`.

### Completed in Phase 2 — Stage 5 (EMI Schedules & Payment Records)
- Extended payment RBAC permissions (`payments:read_assigned`, `payments:record`, `payments:verify`) and updated `/payments` route policy (`executive` blocked from payment PII).
- Implemented pure integer-paise `BigInt` reducing-balance amortization generator (`generateAmortizationSchedule()`, `computeMonthlyInterestPaise()`) in `src/features/loans/emi-math.ts`, plus schedule persistence and rollup summaries in `src/features/loans/schedule.ts` and `/api/loans/[id]/schedule` (`GET`, `POST`) preventing duplicate schedule creation (`409`).
- Created `src/features/payments/` (`types.ts`, `validation.ts`, `service.ts`, `index.ts`) and API endpoints `/api/payments` (`GET`, `POST`), `/api/payments/[id]` (`GET`, `PATCH`), `/api/payments/[id]/confirm` (`POST` invoking `confirm_loan_payment` RPC with idempotency), and `/api/payments/[id]/reverse` (`POST` invoking `reverse_loan_payment` compensating reversal RPC).
- Enforced pending/under_review-only initial payment creation, borrower-to-loan consistency, duplicate `externalTxRef` conflict checks, immutable history/audit logging, and role-filtered allocation breakdowns.
- Added Stage 5 tests in `src/features/loans/schedule.test.ts` and `src/features/payments/payments.test.ts`.

### Completed in Phase 2 — Stage 6 (Delinquency Engine)
- Added delinquency RBAC permissions (`delinquency:read_all`, `delinquency:read_assigned`, `delinquency:read_own`, `delinquency:manage`) and `/delinquency` route policy (`executive` blocked from direct episode PII).
- Implemented pure deterministic delinquency & DPD calculator (`diffDaysISO`, `evaluateLoanDelinquency`, `decideEpisodeAction`) in `src/features/delinquency/engine.ts` supporting integer-paise overdue calculations, partial-payment outstanding balances, schedule status sync (`upcoming` -> `due` -> `overdue`), escalated status preservation, episode resolution, and relapse/payment-reversal reopening rules without simplistic regulatory NPA rules.
- Created `src/features/delinquency/` (`types.ts`, `validation.ts`, `engine.ts`, `service.ts`, `index.ts`) and API routes `/api/delinquency` (`GET` with DPD buckets and overdue rollups), `/api/delinquency/[id]` (`GET`, `PATCH`), and `/api/delinquency/recalculate` (`POST`) with `account_state_history` and `audit_events` logging.
- Added unit and mocked API tests in `src/features/delinquency/delinquency.test.ts` and updated `src/lib/auth/rbac.test.ts`.

### Completed in Phase 2 — Stage 7 (Frontend Dashboards & Details Pages)
- Added shared Phase 2 status badges (`BorrowerStatusBadge`, `LoanStatusBadge`, `RepaymentStatusBadge`, `PaymentStatusBadge`, `DelinquencyStatusBadge`), `PaginationControls`, and pure string `rupeesInputToPaiseString()` helper in `src/components/ui/` and `src/lib/utils/format.ts`.
- Added role-filtered navigation items for `/borrowers`, `/loans`, and `/delinquency` in `src/lib/utils/navigation.ts` and `src/components/layout/nav-icon.tsx`.
- Built **Borrower Dashboard** (`/borrowers`) and **Borrower Details Page** (`/borrowers/[id]`) with borrower registration, search/status filtering, pagination, financial rollups, assigned collection agents, loan accounts, selectable loan repayment schedule viewer, payment history, and delinquency history.
- Built **Loan Management Dashboard** (`/loans`) and **Loan Details Page** (`/loans/[id]`) with portfolio metrics, Recharts loan status distribution bar chart, loan origination form, EMI schedule generation (`POST /api/loans/[id]/schedule`), pending payment recording, transactional payment confirmation/reversal controls, and loan DPD recalculation.
- Built **Delinquency Dashboard** (`/delinquency`) with open case metrics, Recharts DPD bucket distribution (`1-30`, `31-60`, `61-90`, `90+`), search/status/min-DPD filters, portfolio DPD recalculation, and escalation/de-escalation controls.

### Completed in Phase 2 — Stage 8 (Automated Tests & Integration Verification)
- Added end-to-end integer-paise financial lifecycle integration test (`src/features/loans/phase2-lifecycle.test.ts`) verifying origination -> EMI schedule -> partial payment delinquency -> cure -> payment reversal episode reopening.
- Added React Testing Library UI component tests (`src/features/borrowers/components/phase2-dashboards.test.tsx`) verifying `BorrowersDashboard`, `LoansDashboard`, and `DelinquencyDashboard` rendering, error/empty states, INR formatting, and RBAC mutation gating.
- Added Playwright route/API security spec (`e2e/phase2-routes.spec.ts`) checking unauthenticated redirects and `401` API responses across all Phase 2 routes.

### Completed in Phase 3 — Stage 1 & Stage 2 (Collections Database Foundation & Types)
- Audited existing Phase 1–2 migrations, `account_assignments`, `delinquency_episodes`, payment/reversal RPCs, and `account_state_history` validation.
- Created `supabase/migrations/202612120001_phase3_collections_schema.sql`:
  - Added `collection_cases`, `collection_activities`, `collection_promises`, `promise_payment_allocations`, and `collection_case_assignments` with tenant-safe composite FKs, integer `BIGINT` paise, single open case per episode/loan enforcement, append-only activity/assignment/allocation triggers, controlled case lifecycle transitions + `reopen_collection_case`, transactional `allocate_payment_to_promise` & `assign_collection_case` RPCs, and automatic payment-reversal promise propagation (`trg_sync_promise_on_payment_reversal`).
  - Extended `state_history_entity_type` (`collection_case`, `collection_promise`) and updated `validate_account_state_history_entity()`.
- Created `supabase/migrations/202612120002_phase3_collections_rls.sql` & `supabase/tests/phase3_rls_verification.sql`:
  - Enabled RLS + least-privilege grants (`authenticated` + `service_role`) excluding `borrower` and `executive` from internal case/activity/promise data, added `is_agent_assigned_to_collection_case()` and zero-PII `get_phase3_executive_collections_summary()` RPC (`SET search_path = ''`).
- Updated TypeScript types (`src/types/phase3.ts`, `src/types/phase2.ts`, `src/types/database.ts`, `src/types/index.ts`) and added structural SQL/RLS tests (`src/lib/supabase/phase3-schema-rls.test.ts`).

### Completed in Phase 3 — Stage 3 (Collection Case APIs & Services)
- Added granular collection permissions (`collections:read_all`, `collections:read_assigned`, `collections:manage`, `collections:log_activity`, `collections:ptp_manage`, `collections:ptp_reconcile`, `collections:assign`) and `/collections` route policy (`borrower` and `executive` explicitly excluded).
- Created `src/features/collections/` (`types.ts`, `validation.ts`, `service.ts`, `index.ts`) supporting case listing, search/status/priority/agent filtering, duplicate open-case prevention (`409`), baseline DPD/overdue priority snapshots, initial agent assignment via `assign_collection_case` RPC, strict `PATCH` lifecycle validation (blocking case resolution while delinquency remains open), controlled reopening via `reopen_collection_case` RPC, `account_state_history`, and `audit_events` logging.
- Implemented `/api/collections/cases` (`GET`, `POST`), `/api/collections/cases/[id]` (`GET`, `PATCH`), and `/api/collections/cases/[id]/reopen` (`POST`).
- Added unit, RBAC, lifecycle, and mocked API tests in `src/features/collections/cases.test.ts` and `src/lib/auth/rbac.test.ts`.

### Completed in Phase 3 — Stage 4 (Collection Activity & Promise-to-Pay APIs)
- Extended `src/features/collections/` (`types.ts`, `validation.ts`, `activities.ts`, `promises.ts`, `index.ts`) for append-only outreach activities (including `correctsActivityId` same-case corrections, assigned-agent validation, and safe `open -> in_progress` + `nextFollowUpAt` sync) and integer-paise promise-to-pay management.
- Implemented `/api/collections/cases/[id]/activities` (`GET`, `POST`), `/api/collections/promises` (`GET`, `POST`), `/api/collections/promises/[id]` (`PATCH`), and `/api/collections/promises/[id]/allocate` (`POST` invoking `allocate_payment_to_promise` RPC with idempotency).
- Enforced strict separation between promises and payments: creating a promise only initializes `pending` status (`fulfilledAmountPaise = "0"`) and transitions `open`/`in_progress` cases to `ptp_active`; `PATCH` blocks direct `kept`/`partially_kept` overrides, requiring confirmed payment allocation via RPC.
- Added unit and mocked API tests in `src/features/collections/activities-promises.test.ts`.

### Completed in Phase 3 — Stage 5 (Prioritisation & Next-Action Recommendation Engine)
- Implemented deterministic, explainable `computeCollectionPriority()` (`v1.0-deterministic-rubric`) in `src/features/collections/prioritization.ts` evaluating DPD severity, integer-paise overdue exposure/ratio, missed installments, broken/pending promises, payment recency & failures, case escalation/reopening state, and dispute/hardship compliance holds (explicitly labeled `operational_collection_priority`, never a PD model).
- Unified case creation (`src/features/collections/service.ts`) and batch/single reprioritisation (`src/features/collections/prioritize-service.ts`) behind `computeCollectionPriority()` and exposed `POST /api/collections/cases/prioritize` with `audit_events` logging.
- Added explainability and mocked API tests in `src/features/collections/prioritization.test.ts`.

### Completed in Phase 3 — Stage 6 (Agent Workload & Assignment Workflows)
- Implemented pure deterministic workload & recommendation engine (`computeAgentWorkloadSummaries`, `recommendAgentsForAssignment`) in `src/features/collections/workload.ts` computing BigInt paise exposure, due follow-ups, overdue pending PTPs, capacity statuses (`available`, `balanced`, `near_capacity`, `overloaded`), and explainable assignment recommendations.
- Created `src/features/collections/assignments.ts` implementing `assignOrReassignCollectionCase` (via `assign_collection_case` RPC preserving borrower-level `account_assignments` defaults, verifying active same-institution agent membership, blocking resolved/closed reassignment, and logging `audit_events`), `getAgentWorkloadOverview`, and `listCollectionAssignmentHistory`.
- Exposed `POST /api/collections/cases/[id]/assign`, `GET /api/collections/agents/workload`, and `GET /api/collections/assignments` with strict RBAC and server-derived tenant isolation.
- Added unit and mocked API tests in `src/features/collections/workload-assignments.test.ts`.

### Completed in Phase 3 — Stage 7 (Frontend Collections Dashboards & Case Management UI)
- Added Phase 3 badges and labels (`CollectionCaseStatusBadge`, `CollectionPriorityBadge`, `PromiseStatusBadge`, `AgentCapacityBadge`, `ActivityOutcomeBadge`) in `src/components/ui/phase3-badges.tsx` and added `Collections Workbench` (`/collections`) to `src/lib/utils/navigation.ts`.
- Added zero-PII `getExecutiveCollectionsSummary` (`src/features/collections/executive.ts`) and `GET /api/collections/executive-summary` backed by `get_phase3_executive_collections_summary` RPC, integrated into `/analytics` (`ExecutiveCollectionsPanel`) for `institution_admin`, `manager`, and `executive`.
- Built **Collections Workbench** (`/collections` and `src/features/collections/components/collections-dashboard.tsx`) with live KPIs, Recharts lifecycle distribution bar chart, manager agent workload & capacity monitor, batch prioritisation trigger, open-case-from-episode drawer, searchable/filterable paginated Cases Queue, Promise-to-Pay tracker, and Assignment Audit tab.
- Built **Collection Case Detail Workspace** (`/collections/[id]` and `src/features/collections/components/collection-case-detail-workspace.tsx`) with explainable priority factor breakdowns, recommended next actions, lifecycle & controlled reopen workflows, workload-recommended case assignment, append-only outreach activity logging (including activity corrections), pending PTP recording, and confirmed payment reconciliation.
- Added React Testing Library tests in `src/features/collections/components/phase3-dashboards.test.tsx`.

### Completed in Phase 3 — Stage 8 (Automated Testing, Security Review & Final Verification)
- Added end-to-end Phase 3 domain integration & zero-PII executive summary tests (`src/features/collections/phase3-lifecycle.test.ts`).
- Added Playwright route and API security spec (`e2e/phase3-routes.spec.ts`) verifying unauthenticated `/collections` and `/collections/[id]` redirects to `/login` and `401` rejections across all 10 tested Phase 3 API endpoints.
- Audited all 11 `/api/collections/**` route files for `requireApiAuthContext` enforcement and verified zero `SERVICE_ROLE` / admin-client usage in client components.
- Verified `npm run typecheck`, `npm run lint`, `npm test` (`24` test files / `137` tests passed), `npm run build` (`20/20` static pages), and `npx playwright test` (`25/25` passed).

### Remaining Manual Supabase Steps & Recommended Next Phase
- Apply `202612120001_phase3_collections_schema.sql` and `202612120002_phase3_collections_rls.sql` in Supabase SQL Editor after Phase 1 & Phase 2 migrations (`202612030001`, `202612030002`, `202612110001`, `202612110002`, `202612110003`).
- Run `supabase/tests/phase3_rls_verification.sql` in Supabase SQL Editor and complete authenticated multi-user RLS checks.
- Recommended Next Phase: **Phase 4 — Niyam Compliance Policy Engine, ResolvIQ (Disputes & Hardship Holds), & Immutable Audit Explorer** (integrating RBI fair-practice calling windows, frequency caps, cooling-off compliance holds, and full institution audit logs).
