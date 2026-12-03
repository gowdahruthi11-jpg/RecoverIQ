import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { recordAuditEvent } from "@/lib/auth/audit";
import { getAuthContext } from "@/lib/auth/session";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";
import { getServerRealtimeOptions } from "@/lib/supabase/realtime-transport";

export async function POST(request: NextRequest) {
  const { url, anonKey, configured } = getPublicSupabaseConfig();

  if (!configured) {
    const response = NextResponse.json({ ok: true });
    response.cookies.delete("riq_session_mode");
    return response;
  }

  const context = await getAuthContext();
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

  await supabase.auth.signOut();

  if (context) {
    await recordAuditEvent({
      institutionId: context.institutionId,
      actorUserId: context.userId,
      actorRole: context.role,
      eventType: "auth.logout",
      targetTable: "user_profiles",
      targetId: context.userId,
      summary: `Operator signed out (${context.email})`,
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
      userAgent: request.headers.get("user-agent"),
    });
  }

  const response = NextResponse.json({ ok: true });
  for (const cookie of pendingCookies) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }
  response.cookies.delete("riq_session_mode");

  return response;
}
