# RecoverIQ 3.1 — Project Status

## Current Phase: Phase 1 (Authentication, Database Foundation & RBAC)

### Completed in Phase 0
- Initialized Next.js 16 App Router application with TypeScript, Tailwind CSS, and ESLint.
- Established modular monolith directory layout (`src/app`, `src/components`, `src/features/*`, `src/lib/*`, `src/types`).
- Built enterprise dark-navy/charcoal & electric-blue UI kit and responsive `AppShell`.

### Implemented in Phase 1 (Application & Migration Artifacts)
- **Version-Controlled SQL Migrations** under `supabase/migrations/`:
  - `202612030001_phase1_identity_rbac.sql`: `institutions`, `user_profiles`, `institution_memberships`, `account_assignments`, `audit_events` (append-only triggers, UUID PKs, FKs, unique `(institution_id, user_id)` constraint, indexes, auth provisioning trigger, and `user_profiles.is_active` tamper protection).
  - `202612030002_phase1_rls_policies.sql`: RLS enabled on all sensitive tables, `anon` privileges revoked, DB-backed helper functions (`is_active_institution_member`, `has_institution_role`, `can_view_user_profile`), role-scoped policies for `institution_admin`, `manager`, `agent`, `borrower`, and `executive`, plus aggregated `get_institution_aggregated_summary()` RPC.
  - `supabase/tests/rls_verification.sql`: RLS verification transaction script.
- **Supabase Authentication & Proxy Session Enforcement**:
  - Fail-closed route protection in `src/lib/supabase/middleware.ts` (`src/proxy.ts`) + server-side `requireAuthContext()` / `requireApiAuthContext()`.
  - API routes for login (`rememberMe` persistent vs ephemeral session mode), logout, forgot password, password reset, and PKCE/OTP `/auth/callback`.
  - Upgraded `/login` UI (email, password, show/hide password, remember session, forgot password, validation & error states), `/forgot-password`, `/reset-password`, and `/unauthorized`.
- **RBAC & Admin User Management**:
  - 5-role permission matrix (`institution_admin`, `manager`, `agent`, `borrower`, `executive`) in `src/lib/auth/rbac.ts`.
  - Role-filtered `Sidebar`, operator `Topbar` with Sign Out, and server-enforced route guards across all pages.
  - Admin User & Role Management workspace at `/admin/users` + `/api/admin/users` and `/api/admin/users/[membershipId]` with cross-institution denial and `audit_events` logging.

### Pending Manual / Live Environment Steps
- Provision a Supabase project and populate `.env.local` from `.env.example` (including server-only `SUPABASE_SERVICE_ROLE_KEY`).
- Apply `supabase/migrations/202612030001_phase1_identity_rbac.sql` and `202612030002_phase1_rls_policies.sql` to live Supabase PostgreSQL and run `supabase/tests/rls_verification.sql` against real synthetic `auth.users`.
- Install Playwright browser binaries (`npx playwright install chromium`) to run live browser E2E tests.
- Phase 2+ features (delinquent loan ledger, SatyaPay live intents, Niyam runtime engine, ResolvIQ CRUD) remain intentionally deferred.
