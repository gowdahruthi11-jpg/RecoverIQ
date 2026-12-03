import type { Metadata } from "next";
import { ExplainIqWorkspace } from "@/features/explainiq";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Analytics",
};

export default async function AnalyticsPage() {
  await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "executive"],
    requiredPermission: "analytics:read_aggregated",
  });
  const supabaseStatus = getSupabaseStatusSummary();
  return <ExplainIqWorkspace supabaseStatus={supabaseStatus} />;
}
