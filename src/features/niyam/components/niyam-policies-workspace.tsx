"use client";

import type { SupabaseStatusSummary } from "@/types";
import { ModuleShellView } from "@/components/dashboard/module-shell-view";
import type { DataTableColumn } from "@/components/ui/data-table";
import type { NiyamPolicyRule } from "../types";

const POLICY_COLUMNS: DataTableColumn<NiyamPolicyRule>[] = [
  { key: "ruleCode", header: "Rule ID", render: (r) => r.ruleCode },
  { key: "title", header: "Policy Guardrail", render: (r) => r.title },
  { key: "jurisdiction", header: "Framework", render: (r) => r.jurisdiction },
  {
    key: "enforcementMode",
    header: "Enforcement",
    render: (r) => r.enforcementMode,
  },
];

export function NiyamPoliciesWorkspace({
  supabaseStatus,
}: {
  supabaseStatus: SupabaseStatusSummary;
}) {
  return (
    <ModuleShellView<NiyamPolicyRule>
      eyebrow="Niyam Policy Engine"
      moduleCode="MOD-NYM"
      title="RBI Fair-Practice Policies & Guardrails"
      description="Central rulebook enforcing RBI Digital Lending and Fair Practices Code constraints before any borrower outreach."
      supabaseStatus={supabaseStatus}
      columns={POLICY_COLUMNS}
      rows={[]}
      getRowKey={(r) => r.id}
      emptyTitle="Policy rulebook table not yet connected"
      emptyDescription="Configure the Niyam policy tables in Supabase to manage active outreach hour windows, contact frequency caps, and statutory holds."
      capabilities={[
        {
          title: "IST Calling Window",
          detail:
            "Enforces 08:00–19:00 IST contact boundaries aligned with RBI guidelines.",
        },
        {
          title: "Contact Frequency Cap",
          detail:
            "Prevents harassment by bounding daily and weekly borrower touchpoints.",
        },
        {
          title: "Dispute Cooling-Off",
          detail:
            "Automatically halts automated reminders while a grievance is under review.",
        },
      ]}
    />
  );
}
