import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";
import { LoansDashboard } from "@/features/loans/components/loans-dashboard";

export default async function LoansPage() {
  const authContext = await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent", "borrower"],
  });
  const supabaseStatus = getSupabaseStatusSummary();

  return (
    <LoansDashboard
      authContext={authContext}
      supabaseStatus={supabaseStatus}
    />
  );
}
