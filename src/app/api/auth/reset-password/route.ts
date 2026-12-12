import { NextResponse, type NextRequest } from "next/server";
import {
  extractRequestAuditMetadata,
  recordAuditEvent,
} from "@/lib/auth/audit";
import { getAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resetPasswordSchema } from "@/lib/validation/auth";

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload" },
      { status: 400 }
    );
  }

  const parsed = resetPasswordSchema.safeParse(body);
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
      { error: "Supabase Auth is not configured." },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      {
        error:
          "Password reset session has expired or is missing. Request a new recovery link.",
      },
      { status: 401 }
    );
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const authContext = await getAuthContext();

  await recordAuditEvent({
    institutionId: authContext?.institutionId ?? null,
    actorUserId: user.id,
    actorRole: authContext?.role ?? null,
    eventType: "auth.password_updated",
    targetTable: "user_profiles",
    targetId: user.id,
    summary: `Password updated via recovery flow (${user.email ?? user.id})`,
    ...extractRequestAuditMetadata(request),
  });

  return NextResponse.json({ ok: true });
}
