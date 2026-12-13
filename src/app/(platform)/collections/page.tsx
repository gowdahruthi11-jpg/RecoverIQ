import type { Metadata } from "next";
import { requireAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";
import { CollectionsDashboard } from "@/features/collections/components/collections-dashboard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Collections Workbench",
};

export default async function CollectionsPage() {
  const authContext = await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent"],
  });
  const supabaseStatus = getSupabaseStatusSummary();

  return (
    <CollectionsDashboard
      authContext={authContext}
      supabaseStatus={supabaseStatus}
    />
  );
}
