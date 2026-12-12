import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  listDelinquencyEpisodes,
  listDelinquencyQuerySchema,
} from "@/features/delinquency";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent", "borrower"],
  });
  if (!auth.ok) {
    return auth.response;
  }

  const rawQuery = {
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    loanId: request.nextUrl.searchParams.get("loanId") ?? undefined,
    borrowerId: request.nextUrl.searchParams.get("borrowerId") ?? undefined,
    minDpd: request.nextUrl.searchParams.get("minDpd") ?? undefined,
    search: request.nextUrl.searchParams.get("search") ?? undefined,
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    pageSize: request.nextUrl.searchParams.get("pageSize") ?? undefined,
  };

  const parsed = listDelinquencyQuerySchema.safeParse(rawQuery);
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

  const result = await listDelinquencyEpisodes(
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
