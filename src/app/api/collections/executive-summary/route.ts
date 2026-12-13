import { NextResponse } from "next/server";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getExecutiveCollectionsSummary } from "@/features/collections";

export async function GET() {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager", "executive"],
    requiredPermission: "analytics:read_aggregated",
  });
  if (!auth.ok) {
    return auth.response;
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase service unavailable" },
      { status: 503 }
    );
  }

  const result = await getExecutiveCollectionsSummary(supabase, auth.context);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data);
}
