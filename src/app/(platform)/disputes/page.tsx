import type { Metadata } from "next";
import { ResolvIqDisputesWorkspace } from "@/features/resolviq";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Disputes & Grievances",
};

export default async function DisputesPage() {
  await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "borrower"],
  });
  const supabaseStatus = getSupabaseStatusSummary();
  return <ResolvIqDisputesWorkspace supabaseStatus={supabaseStatus} />;
}
