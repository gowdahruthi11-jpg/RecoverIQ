import type { Metadata } from "next";
import { AgentsWorkspace } from "@/features/agents";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI & Field Agents",
};

export default function AgentsPage() {
  const supabaseStatus = getSupabaseStatusSummary();
  return <AgentsWorkspace supabaseStatus={supabaseStatus} />;
}
