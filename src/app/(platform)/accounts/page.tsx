import type { Metadata } from "next";
import { AccountsWorkspace } from "@/features/accounts";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Delinquent Accounts",
};

export default async function AccountsPage() {
  await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent", "borrower"],
  });
  const supabaseStatus = getSupabaseStatusSummary();
  return <AccountsWorkspace supabaseStatus={supabaseStatus} />;
}
