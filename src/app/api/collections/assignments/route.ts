import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  listAssignmentHistoryQuerySchema,
  listCollectionAssignmentHistory,
} from "@/features/collections";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent"],
  });
  if (!auth.ok) {
    return auth.response;
  }

  const rawQuery = {
    caseId: request.nextUrl.searchParams.get("caseId") ?? undefined,
    agentId: request.nextUrl.searchParams.get("agentId") ?? undefined,
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    pageSize: request.nextUrl.searchParams.get("pageSize") ?? undefined,
  };

  const parsed = listAssignmentHistoryQuerySchema.safeParse(rawQuery);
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

  const result = await listCollectionAssignmentHistory(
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
