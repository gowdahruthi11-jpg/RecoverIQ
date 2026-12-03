"use client";

import type { SupabaseStatusSummary } from "@/types";
import { ModuleShellView } from "@/components/dashboard/module-shell-view";
import type { DataTableColumn } from "@/components/ui/data-table";
import { formatINR } from "@/lib/utils/format";
import type { DelinquentAccountRecord } from "../types";

const ACCOUNT_COLUMNS: DataTableColumn<DelinquentAccountRecord>[] = [
  { key: "loanReference", header: "Loan Ref", render: (r) => r.loanReference },
  { key: "borrowerName", header: "Borrower", render: (r) => r.borrowerName },
  { key: "dpdBucket", header: "DPD Bucket", render: (r) => r.dpdBucket },
  {
    key: "overdueAmountInr",
    header: "Overdue (INR)",
    align: "right",
    render: (r) => formatINR(r.overdueAmountInr),
  },
  { key: "status", header: "Resolution Stage", render: (r) => r.status },
];

export function AccountsWorkspace({
  supabaseStatus,
}: {
  supabaseStatus: SupabaseStatusSummary;
}) {
  return (
    <ModuleShellView<DelinquentAccountRecord>
      eyebrow="Accounts Domain"
      moduleCode="MOD-ACC"
      title="Delinquent Accounts Registry"
      description="Modular case queue for DPD segmentation, borrower contact eligibility, and resolution stage tracking."
      supabaseStatus={supabaseStatus}
      columns={ACCOUNT_COLUMNS}
      rows={[]}
      getRowKey={(r) => r.id}
      emptyTitle="No delinquent accounts loaded"
      emptyDescription="Connect the accounts PostgreSQL table in Supabase to manage live DPD buckets and case assignments without mock balances."
      capabilities={[
        {
          title: "DPD Segmentation",
          detail:
            "Organizes SMA-0, SMA-1, SMA-2, and NPA cohorts for calibrated outreach.",
        },
        {
          title: "Consent & DND Gate",
          detail:
            "Validates borrower communication preferences before queuing outreach.",
        },
        {
          title: "Case Assignment",
          detail:
            "Routes accounts across AI voice, WhatsApp, or licensed field agents.",
        },
      ]}
    />
  );
}
