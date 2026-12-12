import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  extractRequestAuditMetadata,
  recordAuditEvent,
} from "@/lib/auth/audit";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";
import { getServerRealtimeOptions } from "@/lib/supabase/realtime-transport";
import { loginSchema, sanitizeRedirectPath } from "@/lib/validation/auth";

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

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { url, anonKey, configured } = getPublicSupabaseConfig();
  if (!configured) {
    return NextResponse.json(
      {
        error:
          "Supabase Auth is not configured. Populate NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.",
      },
      { status: 503 }
    );
  }

  const pendingCookies: Array<{
    name: string;
    value: string;
    options?: Record<string, unknown>;
  }> = [];

  const realtime = getServerRealtimeOptions();
  const supabase = createServerClient(url, anonKey, {
    ...(realtime ? { realtime } : {}),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach((cookie) => pendingCookies.push(cookie));
      },
    },
  });

  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  const requestMeta = extractRequestAuditMetadata(request);

  if (error || !data.user) {
    await recordAuditEvent({
      eventType: "auth.login_failed",
      summary: `Failed sign-in attempt for ${parsed.data.email}`,
      metadata: { email: parsed.data.email },
      ...requestMeta,
    });

    return NextResponse.json(
      { error: error?.message ?? "Invalid email or password" },
      { status: 401 }
    );
  }

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("is_active")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profile && profile.is_active === false) {
    await supabase.auth.signOut();
    await recordAuditEvent({
      actorUserId: data.user.id,
      eventType: "auth.login_blocked_inactive",
      targetTable: "user_profiles",
      targetId: data.user.id,
      summary: `Blocked sign-in for deactivated profile (${parsed.data.email})`,
      ...requestMeta,
    });
    return NextResponse.json(
      { error: "Your account has been deactivated. Contact your institution administrator." },
      { status: 403 }
    );
  }

  const { data: membership } = await supabase
    .from("institution_memberships")
    .select("institution_id, role, status")
    .eq("user_id", data.user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  await recordAuditEvent({
    institutionId: membership?.institution_id ?? null,
    actorUserId: data.user.id,
    actorRole: membership?.role ?? null,
    eventType: "auth.login",
    targetTable: "user_profiles",
    targetId: data.user.id,
    summary: `Operator signed in (${parsed.data.email})`,
    metadata: { rememberMe: parsed.data.rememberMe },
    ...requestMeta,
  });

  const redirectParam =
    typeof (body as { redirectTo?: unknown })?.redirectTo === "string"
      ? (body as { redirectTo?: string }).redirectTo
      : null;

  const response = NextResponse.json({
    ok: true,
    redirectTo: sanitizeRedirectPath(redirectParam, "/dashboard"),
  });

  for (const cookie of pendingCookies) {
    const options = { ...(cookie.options ?? {}) };
    if (!parsed.data.rememberMe && cookie.name.startsWith("sb-")) {
      delete options.maxAge;
      delete options.expires;
    }
    response.cookies.set(cookie.name, cookie.value, options);
  }

  if (parsed.data.rememberMe) {
    response.cookies.delete("riq_session_mode");
  } else {
    response.cookies.set("riq_session_mode", "ephemeral", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
  }

  return response;
}
