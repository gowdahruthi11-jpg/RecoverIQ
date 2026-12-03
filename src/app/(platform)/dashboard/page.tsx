import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Command Center",
};

export default async function DashboardPage() {
  const authContext = await requireAuthContext({
    allowedRoles: [
      "institution_admin",
      "manager",
      "agent",
      "borrower",
      "executive",
    ],
  });
  const supabaseStatus = getSupabaseStatusSummary();

  return (
    <DashboardShell supabaseStatus={supabaseStatus} authContext={authContext} />
  );
}
