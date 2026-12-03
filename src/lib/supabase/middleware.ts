import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { sanitizeRedirectPath } from "@/lib/validation/auth";
import { getPublicSupabaseConfig } from "./env";
import { getServerRealtimeOptions } from "./realtime-transport";

const PUBLIC_PAGE_PATHS = [
  "/login",
  "/forgot-password",
  "/reset-password",
  "/auth/callback",
];

const PUBLIC_API_PATHS = [
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
];

export function isPublicRoute(pathname: string): boolean {
  return (
    PUBLIC_PAGE_PATHS.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    ) ||
    PUBLIC_API_PATHS.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    )
  );
}

/**
 * Refreshes Supabase auth cookies on incoming requests and enforces fail-closed
 * protection on all non-public routes.
 */
export async function updateSupabaseSession(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const publicRoute = isPublicRoute(pathname);
  const isApiRoute = pathname.startsWith("/api/");

  let response = NextResponse.next({
    request,
  });

  const { url, anonKey, configured } = getPublicSupabaseConfig();

  if (!configured) {
    if (publicRoute) {
      return response;
    }

    if (isApiRoute) {
      return NextResponse.json(
        { error: "Authentication service is not configured" },
        { status: 401 }
      );
    }

    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("reason", "auth_required");
    if (pathname !== "/") {
      loginUrl.searchParams.set(
        "redirectTo",
        sanitizeRedirectPath(`${pathname}${search}`)
      );
    }
    return NextResponse.redirect(loginUrl);
  }

  const isEphemeralSession =
    request.cookies.get("riq_session_mode")?.value === "ephemeral";
  const realtime = getServerRealtimeOptions();

  const supabase = createServerClient(url, anonKey, {
    ...(realtime ? { realtime } : {}),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          const cookieOptions =
            isEphemeralSession && name.startsWith("sb-")
              ? { ...options, maxAge: undefined, expires: undefined }
              : options;
          response.cookies.set(name, value, cookieOptions);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !publicRoute) {
    if (isApiRoute) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/" && pathname !== "/dashboard") {
      loginUrl.searchParams.set(
        "redirectTo",
        sanitizeRedirectPath(`${pathname}${search}`)
      );
    }
    return NextResponse.redirect(loginUrl);
  }

  if (user && pathname === "/login") {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return response;
}
