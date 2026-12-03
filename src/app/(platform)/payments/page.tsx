import type { Metadata } from "next";
import { SatyaPayWorkspace } from "@/features/satyapay";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "SatyaPay & UPI",
};

export default async function PaymentsPage() {
  await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "borrower"],
  });
  const supabaseStatus = getSupabaseStatusSummary();
  return <SatyaPayWorkspace supabaseStatus={supabaseStatus} />;
}
