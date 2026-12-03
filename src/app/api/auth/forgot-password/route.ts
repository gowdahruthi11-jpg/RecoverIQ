import { NextResponse, type NextRequest } from "next/server";
import { recordAuditEvent } from "@/lib/auth/audit";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { forgotPasswordSchema } from "@/lib/validation/auth";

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

  const parsed = forgotPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { configured } = getPublicSupabaseConfig();
  const supabase = await createSupabaseServerClient();
  if (!configured || !supabase) {
    return NextResponse.json(
      {
        error:
          "Supabase Auth is not configured. Populate .env.local to send password recovery emails.",
      },
      { status: 503 }
    );
  }

  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
  const redirectTo = `${appUrl.replace(/\/$/, "")}/auth/callback?next=/reset-password`;

  const { error } = await supabase.auth.resetPasswordForEmail(
    parsed.data.email,
    { redirectTo }
  );

  await recordAuditEvent({
    eventType: "auth.password_reset_requested",
    summary: `Password recovery requested for ${parsed.data.email}`,
    metadata: { email: parsed.data.email, dispatched: !error },
    ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
    userAgent: request.headers.get("user-agent"),
  });

  if (error) {
    return NextResponse.json(
      { error: error.message },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    message:
      "If an account exists for that email address, a password reset link has been sent.",
  });
}
