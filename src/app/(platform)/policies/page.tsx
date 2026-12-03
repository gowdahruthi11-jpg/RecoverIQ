import type { Metadata } from "next";
import { NiyamPoliciesWorkspace } from "@/features/niyam";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Niyam Policies",
};

export default function PoliciesPage() {
  const supabaseStatus = getSupabaseStatusSummary();
  return <NiyamPoliciesWorkspace supabaseStatus={supabaseStatus} />;
}
