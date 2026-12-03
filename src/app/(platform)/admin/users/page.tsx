import type { Metadata } from "next";
import { requireAuthContext } from "@/lib/auth/session";
import { UserManagementWorkspace } from "@/features/users";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "User & Role Admin",
};

export default async function AdminUsersPage() {
  const authContext = await requireAuthContext({
    allowedRoles: ["institution_admin"],
    requiredPermission: "users:manage",
  });

  return <UserManagementWorkspace authContext={authContext} />;
}
