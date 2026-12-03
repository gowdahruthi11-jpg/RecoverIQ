import { NextResponse, type NextRequest } from "next/server";
import { recordAuditEvent } from "@/lib/auth/audit";
import { canAssignRole } from "@/lib/auth/rbac";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  updateMembershipSchema,
  uuidParamSchema,
} from "@/lib/validation/auth";

export async function PATCH(
  request: NextRequest,
  contextRoute: { params: Promise<{ membershipId: string }> }
) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin"],
    requiredPermission: "roles:assign",
  });
  if (!auth.ok) {
    return auth.response;
  }

  const { membershipId } = await contextRoute.params;
  const idParsed = uuidParamSchema.safeParse(membershipId);
  if (!idParsed.success) {
    return NextResponse.json(
      { error: "Invalid membership identifier" },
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

  const parsed = updateMembershipSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  if (parsed.data.role && !canAssignRole(auth.context.role, parsed.data.role)) {
    return NextResponse.json(
      { error: "Forbidden: cannot assign requested role" },
      { status: 403 }
    );
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient || !auth.context.institutionId) {
    return NextResponse.json(
      { error: "Server admin client unavailable" },
      { status: 503 }
    );
  }

  // Strictly verify target membership belongs to the caller's own institution
  const { data: targetMembership, error: lookupError } = await adminClient
    .from("institution_memberships")
    .select("id, institution_id, user_id, role, status, invitation_status")
    .eq("id", idParsed.data)
    .maybeSingle();

  if (lookupError || !targetMembership) {
    return NextResponse.json(
      { error: "Membership record not found" },
      { status: 404 }
    );
  }

  if (targetMembership.institution_id !== auth.context.institutionId) {
    await recordAuditEvent({
      institutionId: auth.context.institutionId,
      actorUserId: auth.context.userId,
      actorRole: auth.context.role,
      eventType: "security.cross_institution_access_denied",
      targetTable: "institution_memberships",
      targetId: targetMembership.id,
      summary: `Blocked cross-institution membership modification attempt`,
      metadata: {
        actorInstitutionId: auth.context.institutionId,
        targetInstitutionId: targetMembership.institution_id,
      },
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json(
      { error: "Membership record not found in your institution" },
      { status: 404 }
    );
  }

  const isDemotingOrDeactivatingAdmin =
    targetMembership.role === "institution_admin" &&
    targetMembership.status === "active" &&
    ((parsed.data.role && parsed.data.role !== "institution_admin") ||
      (parsed.data.status && parsed.data.status !== "active"));

  if (isDemotingOrDeactivatingAdmin) {
    const { count } = await adminClient
      .from("institution_memberships")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", auth.context.institutionId)
      .eq("role", "institution_admin")
      .eq("status", "active");

    if ((count ?? 0) <= 1) {
      return NextResponse.json(
        {
          error:
            "Cannot demote or deactivate the last active Institution Admin.",
        },
        { status: 409 }
      );
    }
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.role !== undefined) {
    updates.role = parsed.data.role;
  }
  if (parsed.data.status !== undefined) {
    updates.status = parsed.data.status;
    if (
      parsed.data.status === "active" &&
      targetMembership.invitation_status === "pending"
    ) {
      updates.invitation_status = "accepted";
      updates.accepted_at = new Date().toISOString();
    }
  }

  const { data: updated, error: updateError } = await adminClient
    .from("institution_memberships")
    .update(updates)
    .eq("id", targetMembership.id)
    .eq("institution_id", auth.context.institutionId)
    .select("id, user_id, role, status, invitation_status")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: updateError?.message ?? "Failed to update membership" },
      { status: 400 }
    );
  }

  await recordAuditEvent({
    institutionId: auth.context.institutionId,
    actorUserId: auth.context.userId,
    actorRole: auth.context.role,
    eventType:
      parsed.data.role !== undefined
        ? "rbac.role_assigned"
        : "rbac.membership_status_changed",
    targetTable: "institution_memberships",
    targetId: updated.id,
    summary: `Updated membership ${updated.id} (role: ${targetMembership.role} -> ${updated.role}, status: ${targetMembership.status} -> ${updated.status})`,
    metadata: {
      previousRole: targetMembership.role,
      newRole: updated.role,
      previousStatus: targetMembership.status,
      newStatus: updated.status,
      targetUserId: updated.user_id,
    },
    ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({ membership: updated });
}
