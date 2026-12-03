"use client";

import type { SupabaseStatusSummary } from "@/types";
import { ModuleShellView } from "@/components/dashboard/module-shell-view";
import type { DataTableColumn } from "@/components/ui/data-table";
import type { RecoveryAgentProfile } from "../types";

const AGENT_COLUMNS: DataTableColumn<RecoveryAgentProfile>[] = [
  { key: "agentCode", header: "Agent ID", render: (r) => r.agentCode },
  { key: "name", header: "Operator / Agent", render: (r) => r.name },
  { key: "channel", header: "Channel", render: (r) => r.channel },
  {
    key: "complianceState",
    header: "Compliance Status",
    render: (r) => r.complianceState,
  },
];

export function AgentsWorkspace({
  supabaseStatus,
}: {
  supabaseStatus: SupabaseStatusSummary;
}) {
  return (
    <ModuleShellView<RecoveryAgentProfile>
      eyebrow="Agent Orchestration"
      moduleCode="MOD-AGT"
      title="AI & Licensed Field Agents"
      description="Unified command roster for multilingual AI outreach agents and DRA-certified field recovery officers."
      supabaseStatus={supabaseStatus}
      columns={AGENT_COLUMNS}
      rows={[]}
      getRowKey={(r) => r.id}
      emptyTitle="No agents registered yet"
      emptyDescription="Register AI outreach workers and licensed field recovery agents in Supabase to orchestrate compliant borrower engagement."
      capabilities={[
        {
          title: "DRA Certification Check",
          detail:
            "Verifies field officer training credentials before assigning visits.",
        },
        {
          title: "Multilingual AI Scripts",
          detail:
            "Coordinates Hindi, English, and regional language voice/chat outreach.",
        },
        {
          title: "Real-Time Guardrails",
          detail:
            "Halts agent dispatch automatically outside 08:00–19:00 IST windows.",
        },
      ]}
    />
  );
}
