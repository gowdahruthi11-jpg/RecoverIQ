import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import type { AppRole, AuthUserContext, Permission } from "@/types/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasPermission } from "./rbac";

interface RawMembershipRow {
  id: string;
  institution_id: string;
  role: AppRole;
  status: AuthUserContext["membershipStatus"];
  institutions:
    | {
        id: string;
        name: string;
        code: string;
      }
    | Array<{
        id: string;
        name: string;
        code: string;
      }>
    | null;
}

/**
 * Resolves the authenticated user and their server-verified institution membership.
 * Never trusts client-supplied roles, tenant IDs, or editable user metadata.
 */
export async function getAuthContext(): Promise<AuthUserContext | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return null;
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("user_profiles")
    .select("id, email, full_name, default_institution_id, is_active")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Failed to read user_profiles in getAuthContext:", profileError.message);
  }

  if (profile && profile.is_active === false) {
    return null;
  }

  const { data: memberships, error: membershipError } = await supabase
    .from("institution_memberships")
    .select(
      "id, institution_id, role, status, institutions ( id, name, code )"
    )
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true });

  if (membershipError) {
    console.error(
      "Failed to read institution_memberships in getAuthContext:",
      membershipError.message
    );
  }

  const rows = (memberships ?? []) as unknown as RawMembershipRow[];
  const preferredMembership =
    rows.find((row) => row.institution_id === profile?.default_institution_id) ??
    rows[0] ??
    null;

  const institution = preferredMembership
    ? Array.isArray(preferredMembership.institutions)
      ? preferredMembership.institutions[0] ?? null
      : preferredMembership.institutions
    : null;

  return {
    userId: user.id,
    email: profile?.email ?? user.email ?? "",
    fullName:
      profile?.full_name ||
      (typeof user.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : "") ||
      user.email ||
      "Operator",
    membershipId: preferredMembership?.id ?? null,
    institutionId: preferredMembership?.institution_id ?? null,
    institutionName: institution?.name ?? null,
    institutionCode: institution?.code ?? null,
    role: preferredMembership?.role ?? null,
    membershipStatus: preferredMembership?.status ?? null,
  };
}

export interface AuthGuardOptions {
  allowedRoles?: ReadonlyArray<AppRole>;
  requiredPermission?: Permission;
  requireActiveMembership?: boolean;
}

/**
 * Server Component / page route authorization guard.
 * Redirects unauthenticated visitors to /login and unauthorized members to /unauthorized.
 */
export async function requireAuthContext(
  options: AuthGuardOptions = {}
): Promise<AuthUserContext> {
  const {
    allowedRoles,
    requiredPermission,
    requireActiveMembership = true,
  } = options;

  const context = await getAuthContext();
  if (!context) {
    redirect("/login");
  }

  if (
    requireActiveMembership &&
    (!context.institutionId ||
      !context.role ||
      context.membershipStatus !== "active")
  ) {
    redirect("/unauthorized?reason=no_active_membership");
  }

  if (
    allowedRoles &&
    (!context.role || !allowedRoles.includes(context.role))
  ) {
    redirect("/unauthorized?reason=insufficient_role");
  }

  if (
    requiredPermission &&
    !hasPermission(context.role, requiredPermission)
  ) {
    redirect("/unauthorized?reason=missing_permission");
  }

  return context;
}

/**
 * API Route authorization guard returning structured 401/403 JSON responses.
 */
export async function requireApiAuthContext(
  options: AuthGuardOptions = {}
): Promise<
  | { ok: true; context: AuthUserContext }
  | { ok: false; response: NextResponse }
> {
  const {
    allowedRoles,
    requiredPermission,
    requireActiveMembership = true,
  } = options;

  const context = await getAuthContext();
  if (!context) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }

  if (
    requireActiveMembership &&
    (!context.institutionId ||
      !context.role ||
      context.membershipStatus !== "active")
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Active institution membership required" },
        { status: 403 }
      ),
    };
  }

  if (
    allowedRoles &&
    (!context.role || !allowedRoles.includes(context.role))
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden: insufficient role privileges" },
        { status: 403 }
      ),
    };
  }

  if (
    requiredPermission &&
    !hasPermission(context.role, requiredPermission)
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden: missing required permission" },
        { status: 403 }
      ),
    };
  }

  return { ok: true, context };
}
