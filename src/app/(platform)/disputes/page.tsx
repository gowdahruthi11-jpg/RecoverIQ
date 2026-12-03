import type { Metadata } from "next";
import { ResolvIqDisputesWorkspace } from "@/features/resolviq";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Disputes & Grievances",
};

export default function DisputesPage() {
  const supabaseStatus = getSupabaseStatusSummary();
  return <ResolvIqDisputesWorkspace supabaseStatus={supabaseStatus} />;
}
