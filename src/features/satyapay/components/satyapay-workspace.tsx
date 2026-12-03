"use client";

import type { SupabaseStatusSummary } from "@/types";
import { ModuleShellView } from "@/components/dashboard/module-shell-view";
import type { DataTableColumn } from "@/components/ui/data-table";
import { formatINR } from "@/lib/utils/format";
import type { SatyaPayIntentRecord } from "../types";

const SATYAPAY_COLUMNS: DataTableColumn<SatyaPayIntentRecord>[] = [
  { key: "utrOrRef", header: "Intent / UTR", render: (r) => r.utrOrRef },
  { key: "accountRef", header: "Loan Ref", render: (r) => r.accountRef },
  {
    key: "amountInr",
    header: "Amount (INR)",
    align: "right",
    render: (r) => formatINR(r.amountInr),
  },
  {
    key: "verificationStatus",
    header: "Verification",
    render: (r) => r.verificationStatus,
  },
];

export function SatyaPayWorkspace({
  supabaseStatus,
}: {
  supabaseStatus: SupabaseStatusSummary;
}) {
  return (
    <ModuleShellView<SatyaPayIntentRecord>
      eyebrow="SatyaPay Gateway"
      moduleCode="MOD-STP"
      title="SatyaPay & Verified UPI Settlements"
      description="Anti-fraud payment link verification, signed UPI intent issuance, and reconciliation ledger for Indian collections."
      supabaseStatus={supabaseStatus}
      columns={SATYAPAY_COLUMNS}
      rows={[]}
      getRowKey={(r) => r.id}
      emptyTitle="No verified UPI payment intents"
      emptyDescription="Signed payment links and UTR settlement reconciliations will display here once integrated with Supabase in subsequent phases."
      capabilities={[
        {
          title: "Signed Payment Links",
          detail:
            "Cryptographically verifiable settlement URLs to protect borrowers from phishing.",
        },
        {
          title: "UPI Intent Tracking",
          detail:
            "Tracks exact principal/settlement amounts without unverified manual edits.",
        },
        {
          title: "Receipt Reconciliation",
          detail:
            "Matches bank UTR callbacks directly to delinquent loan ledgers.",
        },
      ]}
    />
  );
}
