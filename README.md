# RecoverIQ 3.1

India-ready debt resolution and collections control platform built with a modular monolith architecture.

## Tech Stack

- **Framework**: Next.js (App Router), React, TypeScript
- **Styling**: Tailwind CSS, Lucide Icons
- **Backend & Auth**: Supabase PostgreSQL & Supabase Authentication (`@supabase/ssr`, `@supabase/supabase-js`)
- **Charts & Validation**: Recharts, Zod
- **Testing**: Vitest (unit), Playwright (browser)

## Architecture

```text
src/
  app/                 # App Router routes (/login, /dashboard, /accounts, ...)
  components/
    layout/            # AppShell, Sidebar, Topbar, MobileDrawer
    dashboard/         # DashboardShell, MetricCard, ModuleShellView, RecoveryOverviewChart
    ui/                # Button, Badge, Card, DataTable, EmptyState, ErrorState, Skeleton
  features/
    accounts/          # Delinquent accounts domain
    explainiq/         # Explainable recovery analytics domain
    niyam/             # RBI Fair Practices & compliance policy domain
    resolviq/          # Disputes & hardship assistance domain
    satyapay/          # Verified UPI settlement intents domain
    agents/            # AI & DRA-certified field agent orchestration
    audit/             # Immutable compliance audit ledger
  lib/
    supabase/          # Browser, server, middleware, and server-only admin clients
    validation/        # Zod schemas for env, auth, and shared inputs
    utils/             # Class merging, INR/IST formatting, navigation metadata
  types/               # Shared TypeScript definitions
```

## Getting Started

1. Install dependencies:

```bash
npm install
```

2. Configure environment variables:

```bash
cp .env.example .env.local
```

Update `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`. Never expose `SUPABASE_SERVICE_ROLE_KEY` with a `NEXT_PUBLIC_` prefix.

3. Run the development server:

```bash
npm run dev
```

4. Verification commands:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```
