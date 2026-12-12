import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";
import { BorrowersDashboard } from "@/features/borrowers/components/borrowers-dashboard";

export default async function BorrowersPage() {
  const authContext = await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent", "borrower"],
  });
  const supabaseStatus = getSupabaseStatusSummary();

  return (
    <BorrowersDashboard
      authContext={authContext}
      supabaseStatus={supabaseStatus}
    />
  );
}
