import type { Metadata } from "next";
import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { getAuthContext } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Access Restricted",
};

export default async function UnauthorizedPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const params = await searchParams;
  const authContext = await getAuthContext();

  const roleText = authContext?.role
    ? ROLE_LABELS[authContext.role]
    : "Unassigned";

  const description =
    params.reason === "no_active_membership"
      ? "Your account does not currently have an active institution membership. Contact your Institution Admin to activate your access."
      : `Your current role (${roleText}) does not have server-side permission to view this workspace.`;

  return (
    <div className="mx-auto max-w-lg py-10">
      <EmptyState
        icon={ShieldOff}
        badgeLabel="403 • RBAC Policy Enforced"
        title="Access Restricted by Role Policy"
        description={description}
        action={
          <Link href="/dashboard">
            <Button variant="primary" size="sm">
              Return to Command Center
            </Button>
          </Link>
        }
      />
    </div>
  );
}
