import type { Metadata } from "next";
import { ExplainIqWorkspace } from "@/features/explainiq";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Analytics",
};

export default function AnalyticsPage() {
  const supabaseStatus = getSupabaseStatusSummary();
  return <ExplainIqWorkspace supabaseStatus={supabaseStatus} />;
}
