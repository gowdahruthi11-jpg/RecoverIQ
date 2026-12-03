import type { Metadata } from "next";
import { NiyamPoliciesWorkspace } from "@/features/niyam";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Niyam Policies",
};

export default async function PoliciesPage() {
  await requireAuthContext({
    allowedRoles: ["institution_admin", "manager"],
    requiredPermission: "policies:read",
  });
  const supabaseStatus = getSupabaseStatusSummary();
  return <NiyamPoliciesWorkspace supabaseStatus={supabaseStatus} />;
}
