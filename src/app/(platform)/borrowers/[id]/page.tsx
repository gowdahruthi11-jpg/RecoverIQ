import { requireAuthContext } from "@/lib/auth/session";
import { BorrowerDetailWorkspace } from "@/features/borrowers/components/borrower-detail-workspace";

export default async function BorrowerDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const authContext = await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent", "borrower"],
  });
  const { id } = await params;

  return <BorrowerDetailWorkspace borrowerId={id} authContext={authContext} />;
}
