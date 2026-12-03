import type { Metadata } from "next";
import { SatyaPayWorkspace } from "@/features/satyapay";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "SatyaPay & UPI",
};

export default function PaymentsPage() {
  const supabaseStatus = getSupabaseStatusSummary();
  return <SatyaPayWorkspace supabaseStatus={supabaseStatus} />;
}
