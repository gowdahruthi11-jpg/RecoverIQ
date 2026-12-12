import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";
import { DelinquencyDashboard } from "@/features/delinquency/components/delinquency-dashboard";

export default async function DelinquencyPage() {
  const authContext = await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent", "borrower"],
  });
  const supabaseStatus = getSupabaseStatusSummary();

  return (
    <DelinquencyDashboard
      authContext={authContext}
      supabaseStatus={supabaseStatus}
    />
  );
}
