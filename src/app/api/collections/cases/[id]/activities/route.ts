import { NextResponse, type NextRequest } from "next/server";
import { extractRequestAuditMetadata } from "@/lib/auth/audit";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { uuidParamSchema } from "@/lib/validation/auth";
import {
  createCollectionActivitySchema,
  listActivitiesQuerySchema,
  listCaseActivities,
  recordCollectionActivity,
} from "@/features/collections";

export async function GET(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent"],
  });
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await routeContext.params;
  const idParsed = uuidParamSchema.safeParse(id);
  if (!idParsed.success) {
    return NextResponse.json(
      { error: "Invalid collection case identifier" },
      { status: 400 }
    );
  }

  const rawQuery = {
    activityType: request.nextUrl.searchParams.get("activityType") ?? undefined,
    outcome: request.nextUrl.searchParams.get("outcome") ?? undefined,
    page: request.nextUrl.searchParams.get("page") ?? undefined,
    pageSize: request.nextUrl.searchParams.get("pageSize") ?? undefined,
  };

  const parsed = listActivitiesQuerySchema.safeParse(rawQuery);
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

  const result = await listCaseActivities(
    supabase,
    auth.context,
    idParsed.data,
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

export async function POST(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager", "agent"],
    requiredPermission: "collections:log_activity",
  });
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await routeContext.params;
  const idParsed = uuidParamSchema.safeParse(id);
  if (!idParsed.success) {
    return NextResponse.json(
      { error: "Invalid collection case identifier" },
      { status: 400 }
    );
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

  const parsed = createCollectionActivitySchema.safeParse(body);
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

  const result = await recordCollectionActivity(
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
