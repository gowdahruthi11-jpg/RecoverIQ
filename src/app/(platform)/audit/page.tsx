import type { Metadata } from "next";
import { AuditWorkspace } from "@/features/audit";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Immutable Audit",
};

export default function AuditPage() {
  const supabaseStatus = getSupabaseStatusSummary();
  return <AuditWorkspace supabaseStatus={supabaseStatus} />;
}
