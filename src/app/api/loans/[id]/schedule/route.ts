import { NextResponse, type NextRequest } from "next/server";
import { extractRequestAuditMetadata } from "@/lib/auth/audit";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { uuidParamSchema } from "@/lib/validation/auth";
import {
  generateLoanRepaymentSchedule,
  generateScheduleSchema,
  getLoanRepaymentSchedule,
  listScheduleQuerySchema,
} from "@/features/loans";

export async function GET(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent", "borrower"],
  });
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await routeContext.params;
  const idParsed = uuidParamSchema.safeParse(id);
  if (!idParsed.success) {
    return NextResponse.json(
      { error: "Invalid loan identifier" },
      { status: 400 }
    );
  }

  const rawQuery = {
    status: request.nextUrl.searchParams.get("status") ?? undefined,
  };
  const queryParsed = listScheduleQuerySchema.safeParse(rawQuery);
  if (!queryParsed.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        fieldErrors: queryParsed.error.flatten().fieldErrors,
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

  const result = await getLoanRepaymentSchedule(
    supabase,
    auth.context,
    idParsed.data,
    queryParsed.data
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data);
}

export async function POST(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager"],
    requiredPermission: "loans:manage",
  });
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await routeContext.params;
  const idParsed = uuidParamSchema.safeParse(id);
  if (!idParsed.success) {
    return NextResponse.json(
      { error: "Invalid loan identifier" },
      { status: 400 }
    );
  }

  let body: unknown = {};
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: "Invalid request payload" },
        { status: 400 }
      );
    }
  }

  const parsed = generateScheduleSchema.safeParse(body);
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

  const result = await generateLoanRepaymentSchedule(
    supabase,
    auth.context,
    idParsed.data,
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
