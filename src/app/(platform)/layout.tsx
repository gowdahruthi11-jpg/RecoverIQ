import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { getAuthContext } from "@/lib/auth/session";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";
import { AppShell } from "@/components/layout/app-shell";
import { LogoutButton } from "@/components/layout/logout-button";
import { EmptyState } from "@/components/ui/empty-state";

export const dynamic = "force-dynamic";

export default async function PlatformLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const authContext = await getAuthContext();
  if (!authContext) {
    redirect("/login");
  }

  if (
    !authContext.institutionId ||
    !authContext.role ||
    authContext.membershipStatus !== "active"
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070B14] px-4 py-10">
        <div className="w-full max-w-lg">
          <EmptyState
            icon={ShieldAlert}
            badgeLabel="Membership Required"
            title="Institution Access Pending"
            description={`Signed in as ${authContext.email}, but no active institution membership was found. Ask your Institution Admin to activate your membership and assign a role.`}
            action={<LogoutButton variant="primary" size="sm" label="Sign Out" />}
          />
        </div>
      </div>
    );
  }

  const supabaseStatus = getSupabaseStatusSummary();

  return (
    <AppShell supabaseStatus={supabaseStatus} authContext={authContext}>
      {children}
    </AppShell>
  );
}
