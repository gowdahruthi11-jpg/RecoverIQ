import type { Metadata } from "next";
import { ResolvIqAssistanceWorkspace } from "@/features/resolviq";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hardship & Assistance",
};

export default async function AssistancePage() {
  await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "borrower"],
  });
  const supabaseStatus = getSupabaseStatusSummary();
  return <ResolvIqAssistanceWorkspace supabaseStatus={supabaseStatus} />;
}
