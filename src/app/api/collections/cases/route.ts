import { NextResponse, type NextRequest } from "next/server";
import { extractRequestAuditMetadata } from "@/lib/auth/audit";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  createCollectionCase,
  createCollectionCaseSchema,
  listCollectionCases,
  listCollectionCasesQuerySchema,
} from "@/features/collections";

export async function GET(request: NextRequest) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent"],
  });
  if (!auth.ok) {
    return auth.response;
  }

  const rawQuery = {
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    priorityCategory:
      request.nextUrl.searchParams.get("priorityCategory") ?? undefined,
    assignedAgentId:
      request.nextUrl.searchParams.get("assignedAgentId") ?? undefined,
    loanId: request.nextUrl.searchParams.get("loanId") ?? undefined,
    borrowerId: request.nextUrl.searchParams.get("borrowerId") ?? undefined,
    search: request.nextUrl.searchParams.get("search") ?? undefined,
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    pageSize: request.nextUrl.searchParams.get("pageSize") ?? undefined,
  };

  const parsed = listCollectionCasesQuerySchema.safeParse(rawQuery);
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

  const result = await listCollectionCases(supabase, auth.context, parsed.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data);
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager"],
    requiredPermission: "collections:manage",
  });
  if (!auth.ok) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload" },
      { status: 400 }
    );
  }

  const parsed = createCollectionCaseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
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

  const result = await createCollectionCase(
    supabase,
    auth.context,
    parsed.data,
    extractRequestAuditMetadata(request)
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data, { status: 201 });
}
