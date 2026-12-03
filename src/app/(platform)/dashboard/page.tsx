import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Command Center",
};

export default function DashboardPage() {
  const supabaseStatus = getSupabaseStatusSummary();
  return <DashboardShell supabaseStatus={supabaseStatus} />;
}
