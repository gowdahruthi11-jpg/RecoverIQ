"use client";

import type { SupabaseStatusSummary } from "@/types";
import { ModuleShellView } from "@/components/dashboard/module-shell-view";
import type { DataTableColumn } from "@/components/ui/data-table";
import { formatTimestampIST } from "@/lib/utils/format";
import type { AuditEventEntry } from "../types";

const AUDIT_COLUMNS: DataTableColumn<AuditEventEntry>[] = [
  {
    key: "occurredAt",
    header: "Timestamp (IST)",
    render: (r) => formatTimestampIST(r.occurredAt),
  },
  { key: "actor", header: "Actor", render: (r) => r.actor },
  { key: "action", header: "Event", render: (r) => r.action },
  {
    key: "policyVerdict",
    header: "Niyam Verdict",
    render: (r) => r.policyVerdict,
  },
];

export function AuditWorkspace({
  supabaseStatus,
}: {
  supabaseStatus: SupabaseStatusSummary;
}) {
  return (
    <ModuleShellView<AuditEventEntry>
      eyebrow="Compliance Ledger"
      moduleCode="MOD-AUD"
      title="Immutable Audit Trail"
      description="Append-only operational ledger recording every policy evaluation, outreach attempt, payment link verification, and operator decision."
      supabaseStatus={supabaseStatus}
      columns={AUDIT_COLUMNS}
      rows={[]}
      getRowKey={(r) => r.id}
      emptyTitle="No audit events recorded yet"
      emptyDescription="Audit events will stream here once the append-only PostgreSQL audit_logs table and RLS policies are deployed."
      capabilities={[
        {
          title: "Append-Only Integrity",
          detail:
            "Designed for tamper-evident logging of every automated and human action.",
        },
        {
          title: "Policy Verdict Trace",
          detail:
            "Links every outreach event to the exact Niyam rule evaluation snapshot.",
        },
        {
          title: "Regulator Export",
          detail:
            "Structured audit evidence ready for RBI supervisory inspections.",
        },
      ]}
    />
  );
}
