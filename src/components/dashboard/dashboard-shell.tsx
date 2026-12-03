import Link from "next/link";
import {
  Activity,
  BadgeIndianRupee,
  Database,
  Layers,
  Scale,
  ShieldCheck,
} from "lucide-react";
import type { SupabaseStatusSummary } from "@/types";
import {
  PLATFORM_MODULES,
  PLATFORM_NAV_ITEMS,
} from "@/lib/utils/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { MetricCard } from "./metric-card";
import { ModuleStatusGrid } from "./module-status-grid";
import { RecoveryOverviewChart } from "./recovery-overview-chart";

export function DashboardShell({
  supabaseStatus,
}: {
  supabaseStatus: SupabaseStatusSummary;
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Phase 0 Foundation"
        badgeLabel={
          supabaseStatus.configured ? "Supabase Configured" : "Setup Pending"
        }
        badgeVariant={supabaseStatus.configured ? "live" : "warning"}
        title="RecoverIQ 3.1 Command Center"
        description="India-ready debt resolution and collections control plane. Phase 0 establishes the modular monolith shell, Supabase client boundary, and reusable UI primitives."
        actions={
          <>
            <Link href="/accounts">
              <Button variant="outline" size="sm">
                Explore Accounts Shell
              </Button>
            </Link>
            <Link href="/login">
              <Button variant="primary" size="sm">
                Operator Sign In
              </Button>
            </Link>
          </>
        }
      />

      {/* Explicit Demo vs Real Data Distinction Notice */}
      <Card className="border-blue-500/25 bg-blue-950/20">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-400" />
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-white">
                Data Integrity Guardrail Active
              </p>
              <p className="text-xs text-slate-300">
                {supabaseStatus.configured
                  ? `Supabase URL detected. Current runtime data mode: ${supabaseStatus.dataMode.toUpperCase()}. Financial KPIs remain unassigned until database schemas are populated.`
                  : "Supabase credentials are not configured in .env.local yet. Financial KPIs display empty placeholders instead of fabricated numbers."}
              </p>
            </div>
          </div>
          <Badge variant={supabaseStatus.configured ? "info" : "warning"}>
            Mode: {supabaseStatus.dataMode}
          </Badge>
        </CardContent>
      </Card>

      {/* Real architectural metrics + honest awaiting-DB financial slots */}
      <section
        aria-label="Platform readiness and portfolio metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <MetricCard
          title="Modular Domain Slices"
          value={String(PLATFORM_MODULES.length)}
          subtitle={`${PLATFORM_NAV_ITEMS.length + 1} initial routes active`}
          icon={Layers}
          badgeLabel="Phase 0 Ready"
          badgeVariant="info"
        />
        <MetricCard
          title="Supabase Connection"
          value={supabaseStatus.configured ? "Ready" : "Unconfigured"}
          subtitle={
            supabaseStatus.configured
              ? "Anon key & URL validated"
              : "Set NEXT_PUBLIC_SUPABASE_*"
          }
          icon={Database}
          badgeLabel={supabaseStatus.configured ? "Connected" : "Pending"}
          badgeVariant={supabaseStatus.configured ? "success" : "warning"}
        />
        <MetricCard
          title="Portfolio Under Resolution"
          value="—"
          subtitle="Awaiting Phase 1 PostgreSQL ledger"
          icon={BadgeIndianRupee}
          badgeLabel="No Mock Math"
          badgeVariant="default"
        />
        <MetricCard
          title="Niyam RBI Guardrails"
          value="08:00–19:00"
          subtitle="IST statutory outreach window"
          icon={Scale}
          badgeLabel="Policy Target"
          badgeVariant="demo"
        />
      </section>

      {/* Chart + System Telemetry */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <RecoveryOverviewChart isDemoData={supabaseStatus.dataMode === "demo"} />
        </div>

        <Card>
          <CardContent className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-blue-400" />
                <h3 className="text-sm font-semibold text-white">
                  Phase 0 Verification
                </h3>
              </div>
              <Badge variant="success">Active</Badge>
            </div>

            <ul className="space-y-2.5 text-xs">
              <li className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#080E1A] px-3 py-2.5">
                <span className="text-slate-300">App Router + TypeScript</span>
                <span className="font-medium text-emerald-400">Configured</span>
              </li>
              <li className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#080E1A] px-3 py-2.5">
                <span className="text-slate-300">Tailwind CSS Theme</span>
                <span className="font-medium text-emerald-400">Navy / Blue</span>
              </li>
              <li className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#080E1A] px-3 py-2.5">
                <span className="text-slate-300">Supabase SSR & Browser</span>
                <span className="font-medium text-blue-300">
                  {supabaseStatus.configured ? "Configured" : "Client Ready"}
                </span>
              </li>
              <li className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#080E1A] px-3 py-2.5">
                <span className="text-slate-300">Service Role Isolation</span>
                <span className="font-medium text-emerald-400">Server-only</span>
              </li>
              <li className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#080E1A] px-3 py-2.5">
                <span className="text-slate-300">Vitest + Playwright</span>
                <span className="font-medium text-blue-300">Configured</span>
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Modular Monolith Grid */}
      <ModuleStatusGrid modules={PLATFORM_MODULES} />
    </div>
  );
}
