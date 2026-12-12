import { NextResponse, type NextRequest } from "next/server";
import { extractRequestAuditMetadata } from "@/lib/auth/audit";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { uuidParamSchema } from "@/lib/validation/auth";
import {
  getCollectionCaseDetails,
  updateCollectionCase,
  updateCollectionCaseSchema,
} from "@/features/collections";

export async function GET(
  _request: NextRequest,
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

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase service unavailable" },
      { status: 503 }
    );
  }

  const result = await getCollectionCaseDetails(
    supabase,
    auth.context,
    idParsed.data
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data);
}

export async function PATCH(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin", "manager"],
    requiredPermission: "collections:manage",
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

  const parsed = updateCollectionCaseSchema.safeParse(body);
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

  const result = await updateCollectionCase(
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

  return NextResponse.json(result.data);
}
