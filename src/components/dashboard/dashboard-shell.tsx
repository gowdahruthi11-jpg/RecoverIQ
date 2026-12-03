import Link from "next/link";
import {
  Activity,
  BadgeIndianRupee,
  Database,
  Layers,
  Scale,
  ShieldCheck,
} from "lucide-react";
import type { AuthUserContext, SupabaseStatusSummary } from "@/types";
import {
  canAccessRoute,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
} from "@/lib/auth/rbac";
import { PLATFORM_MODULES } from "@/lib/utils/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { MetricCard } from "./metric-card";
import { ModuleStatusGrid } from "./module-status-grid";
import { RecoveryOverviewChart } from "./recovery-overview-chart";

export function DashboardShell({
  supabaseStatus,
  authContext,
}: {
  supabaseStatus: SupabaseStatusSummary;
  authContext: AuthUserContext;
}) {
  const authorizedModules = PLATFORM_MODULES.filter((mod) =>
    canAccessRoute(authContext.role, mod.route)
  );
  const roleLabel = authContext.role
    ? ROLE_LABELS[authContext.role]
    : "Unassigned";
  const roleDescription = authContext.role
    ? ROLE_DESCRIPTIONS[authContext.role]
    : "Pending role assignment.";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Phase 1 • ${authContext.institutionName ?? "RecoverIQ"}`}
        badgeLabel={`Role: ${roleLabel}`}
        badgeVariant="info"
        title="RecoverIQ 3.1 Command Center"
        description={roleDescription}
        actions={
          <>
            {canAccessRoute(authContext.role, "/accounts") && (
              <Link href="/accounts">
                <Button variant="outline" size="sm">
                  Open Accounts
                </Button>
              </Link>
            )}
            {canAccessRoute(authContext.role, "/admin/users") && (
              <Link href="/admin/users">
                <Button variant="primary" size="sm">
                  Manage Users &amp; Roles
                </Button>
              </Link>
            )}
          </>
        }
      />

      {/* Explicit Demo vs Real Data & RBAC Scope Notice */}
      <Card className="border-blue-500/25 bg-blue-950/20">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-400" />
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-white">
                Server-Verified Session &amp; Tenant Isolation Active
              </p>
              <p className="text-xs text-slate-300">
                Signed in as <strong className="text-white">{authContext.email}</strong>{" "}
                ({roleLabel}) in{" "}
                <strong className="text-white">
                  {authContext.institutionName ?? "Unscoped"}
                </strong>
                . Financial KPIs remain unassigned until Phase 2 loan ledger
                tables are connected.
              </p>
            </div>
          </div>
          <Badge variant={supabaseStatus.configured ? "live" : "warning"}>
            Mode: {supabaseStatus.dataMode}
          </Badge>
        </CardContent>
      </Card>

      {/* Architectural + honest awaiting-DB KPI cards */}
      <section
        aria-label="Platform readiness and portfolio metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <MetricCard
          title="Authorised Modules"
          value={String(authorizedModules.length)}
          subtitle={`Scoped for ${roleLabel}`}
          icon={Layers}
          badgeLabel="RBAC Enforced"
          badgeVariant="info"
        />
        <MetricCard
          title="Supabase Connection"
          value={supabaseStatus.configured ? "Connected" : "Unconfigured"}
          subtitle={
            supabaseStatus.configured
              ? "Server session verified"
              : "Set NEXT_PUBLIC_SUPABASE_*"
          }
          icon={Database}
          badgeLabel={supabaseStatus.configured ? "Active" : "Pending"}
          badgeVariant={supabaseStatus.configured ? "success" : "warning"}
        />
        <MetricCard
          title="Portfolio Under Resolution"
          value="—"
          subtitle="Awaiting Phase 2 PostgreSQL ledger"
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
                  Phase 1 Security Controls
                </h3>
              </div>
              <Badge variant="success">Enforced</Badge>
            </div>

            <ul className="space-y-2.5 text-xs">
              <li className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#080E1A] px-3 py-2.5">
                <span className="text-slate-300">Proxy Session Gate</span>
                <span className="font-medium text-emerald-400">Fail-Closed</span>
              </li>
              <li className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#080E1A] px-3 py-2.5">
                <span className="text-slate-300">Role Verification</span>
                <span className="font-medium text-emerald-400">
                  DB Membership
                </span>
              </li>
              <li className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#080E1A] px-3 py-2.5">
                <span className="text-slate-300">Borrower PII Access</span>
                <span className="font-medium text-blue-300">
                  {authContext.role === "executive"
                    ? "Restricted (Aggregated)"
                    : authContext.role === "agent"
                      ? "Assigned Only"
                      : authContext.role === "borrower"
                        ? "Self Only"
                        : "Institution Scope"}
                </span>
              </li>
              <li className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#080E1A] px-3 py-2.5">
                <span className="text-slate-300">Service Role Key</span>
                <span className="font-medium text-emerald-400">Server-only</span>
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Authorized Modular Monolith Grid */}
      <ModuleStatusGrid modules={authorizedModules} />
    </div>
  );
}
