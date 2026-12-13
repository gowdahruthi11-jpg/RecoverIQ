"use client";

import type { SupabaseStatusSummary } from "@/types";
import { ModuleShellView } from "@/components/dashboard/module-shell-view";
import { RecoveryOverviewChart } from "@/components/dashboard/recovery-overview-chart";
import type { DataTableColumn } from "@/components/ui/data-table";
import { formatCount } from "@/lib/utils/format";
import { ExecutiveCollectionsPanel } from "@/features/collections/components/executive-collections-panel";
import type { ExplainIqMetricRow } from "../types";

const EXPLAINIQ_COLUMNS: DataTableColumn<ExplainIqMetricRow>[] = [
  { key: "cohort", header: "Portfolio Cohort", render: (r) => r.cohort },
  { key: "channel", header: "Channel", render: (r) => r.channel },
  {
    key: "attributedCount",
    header: "Events",
    align: "right",
    render: (r) => formatCount(r.attributedCount),
  },
  {
    key: "reasonSummary",
    header: "Explainable Attribution",
    render: (r) => r.reasonSummary,
  },
];

export function ExplainIqWorkspace({
  supabaseStatus,
}: {
  supabaseStatus: SupabaseStatusSummary;
}) {
  return (
    <div className="space-y-6">
      <ModuleShellView<ExplainIqMetricRow>
        eyebrow="ExplainIQ Analytics"
        moduleCode="MOD-EXP"
        title="Explainable Recovery Analytics"
        description="Transparent cohort performance, outreach attribution, and policy impact telemetry powered by PostgreSQL aggregates."
        supabaseStatus={supabaseStatus}
        columns={EXPLAINIQ_COLUMNS}
        rows={[]}
        getRowKey={(r) => r.id}
        emptyTitle="No analytics cohorts computed yet"
        emptyDescription="Cohort conversion and recovery curves will populate once real or explicitly seeded demo datasets are queried from Supabase."
        capabilities={[
          {
            title: "Cohort Telemetry",
            detail:
              "Tracks resolution outcomes across DPD buckets without black-box scoring.",
          },
          {
            title: "Channel Attribution",
            detail:
              "Compares WhatsApp, voice, and self-serve SatyaPay settlement conversions.",
          },
          {
            title: "Reason Code Clarity",
            detail:
              "Surfaces deterministic factors behind every recommended resolution action.",
          },
        ]}
      />

      <ExecutiveCollectionsPanel />

      <RecoveryOverviewChart
        title="ExplainIQ Recovery Curve Shell"
        description="Awaiting time-series aggregates from Supabase PostgreSQL."
        isDemoData={supabaseStatus.dataMode === "demo"}
      />
    </div>
  );
}
