"use client";

import type { SupabaseStatusSummary } from "@/types";
import { ModuleShellView } from "@/components/dashboard/module-shell-view";
import type { DataTableColumn } from "@/components/ui/data-table";
import type { ResolvIqCase } from "../types";

const DISPUTE_COLUMNS: DataTableColumn<ResolvIqCase>[] = [
  { key: "caseNumber", header: "Ticket ID", render: (r) => r.caseNumber },
  { key: "accountRef", header: "Loan Ref", render: (r) => r.accountRef },
  { key: "category", header: "Type", render: (r) => r.category },
  { key: "slaStatus", header: "SLA Window", render: (r) => r.slaStatus },
];

export function ResolvIqDisputesWorkspace({
  supabaseStatus,
}: {
  supabaseStatus: SupabaseStatusSummary;
}) {
  return (
    <ModuleShellView<ResolvIqCase>
      eyebrow="ResolvIQ • Grievances"
      moduleCode="MOD-RSV"
      title="Disputes & Grievance Redressal"
      description="Tracks borrower disputes, automatically suspends outreach during investigation, and monitors RBI ombudsman SLA deadlines."
      supabaseStatus={supabaseStatus}
      columns={DISPUTE_COLUMNS}
      rows={[]}
      getRowKey={(r) => r.id}
      emptyTitle="No active dispute cases"
      emptyDescription="Dispute tickets and outreach suspension holds will sync here once the ResolvIQ tables are provisioned in Supabase."
      capabilities={[
        {
          title: "Auto Outreach Hold",
          detail:
            "Freezes automated reminders the moment a formal dispute is logged.",
        },
        {
          title: "Evidence Packet",
          detail:
            "Attaches repayment receipts, NOCs, and communication logs to each ticket.",
        },
        {
          title: "Ombudsman SLA",
          detail:
            "Tracks 30-day statutory turnaround clocks for regulated NBFC/bank teams.",
        },
      ]}
    />
  );
}

export function ResolvIqAssistanceWorkspace({
  supabaseStatus,
}: {
  supabaseStatus: SupabaseStatusSummary;
}) {
  return (
    <ModuleShellView<ResolvIqCase>
      eyebrow="ResolvIQ • Hardship"
      moduleCode="MOD-RSV"
      title="Borrower Hardship & Assistance"
      description="Empathetic restructuring intake for medical, job-loss, or seasonal income disruptions with policy-backed moratorium checks."
      supabaseStatus={supabaseStatus}
      columns={DISPUTE_COLUMNS}
      rows={[]}
      getRowKey={(r) => r.id}
      emptyTitle="No hardship assistance requests"
      emptyDescription="Restructuring proposals and EMI step-down plans will appear here once connected to PostgreSQL."
      capabilities={[
        {
          title: "Hardship Intake",
          detail:
            "Captures verified borrower hardship reasons with minimal friction.",
        },
        {
          title: "Policy Eligibility",
          detail:
            "Evaluates restructuring guardrails against lender-approved Niyam rules.",
        },
        {
          title: "Cooling-Off Support",
          detail:
            "Switches accounts to gentle check-in cadence during approved relief periods.",
        },
      ]}
    />
  );
}
