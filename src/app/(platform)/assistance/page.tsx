import type { Metadata } from "next";
import { ResolvIqAssistanceWorkspace } from "@/features/resolviq";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hardship & Assistance",
};

export default function AssistancePage() {
  const supabaseStatus = getSupabaseStatusSummary();
  return <ResolvIqAssistanceWorkspace supabaseStatus={supabaseStatus} />;
}
