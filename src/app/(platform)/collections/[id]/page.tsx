import type { Metadata } from "next";
import { requireAuthContext } from "@/lib/auth/session";
import { CollectionCaseDetailWorkspace } from "@/features/collections/components/collection-case-detail-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Collection Case Details",
};

export default async function CollectionCaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const authContext = await requireAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent"],
  });
  const { id } = await params;

  return (
    <CollectionCaseDetailWorkspace caseId={id} authContext={authContext} />
  );
}
