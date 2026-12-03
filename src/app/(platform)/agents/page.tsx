import type { Metadata } from "next";
import { AgentsWorkspace } from "@/features/agents";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI & Field Agents",
};

export default async function AgentsPage() {
  await requireAuthContext({
    allowedRoles: ["institution_admin", "manager"],
    requiredPermission: "agents:read",
  });
  const supabaseStatus = getSupabaseStatusSummary();
  return <AgentsWorkspace supabaseStatus={supabaseStatus} />;
}
