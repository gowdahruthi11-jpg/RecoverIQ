import type { Metadata } from "next";
import { AuditWorkspace } from "@/features/audit";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Immutable Audit",
};

export default async function AuditPage() {
  await requireAuthContext({
    allowedRoles: ["institution_admin", "manager"],
    requiredPermission: "audit:read",
  });
  const supabaseStatus = getSupabaseStatusSummary();
  return <AuditWorkspace supabaseStatus={supabaseStatus} />;
}
