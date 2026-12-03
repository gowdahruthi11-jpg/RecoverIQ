import type { Metadata } from "next";
import { AccountsWorkspace } from "@/features/accounts";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Delinquent Accounts",
};

export default function AccountsPage() {
  const supabaseStatus = getSupabaseStatusSummary();
  return <AccountsWorkspace supabaseStatus={supabaseStatus} />;
}
