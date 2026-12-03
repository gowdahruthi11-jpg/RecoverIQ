import { AppShell } from "@/components/layout/app-shell";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export default function PlatformLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const supabaseStatus = getSupabaseStatusSummary();

  return <AppShell supabaseStatus={supabaseStatus}>{children}</AppShell>;
}
