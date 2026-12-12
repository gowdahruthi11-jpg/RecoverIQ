import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  agentWorkloadQuerySchema,
  getAgentWorkloadOverview,
} from "@/features/collections";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager"],
    requiredPermission: "agents:read",
  });
  if (!auth.ok) {
    return auth.response;
  }

  const rawQuery = {
    caseId: request.nextUrl.searchParams.get("caseId") ?? undefined,
    excludeCurrentAgent:
      request.nextUrl.searchParams.get("excludeCurrentAgent") ?? undefined,
  };

  const parsed = agentWorkloadQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase service unavailable" },
      { status: 503 }
    );
  }

  const result = await getAgentWorkloadOverview(
    supabase,
    auth.context,
    parsed.data
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data);
}
