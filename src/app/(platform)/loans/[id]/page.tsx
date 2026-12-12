import { requireAuthContext } from "@/lib/auth/session";
import { LoanDetailWorkspace } from "@/features/loans/components/loan-detail-workspace";

export default async function LoanDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const authContext = await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent", "borrower"],
  });
  const { id } = await params;

  return <LoanDetailWorkspace loanId={id} authContext={authContext} />;
}
