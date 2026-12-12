import { NextResponse, type NextRequest } from "next/server";
import {
  extractRequestAuditMetadata,
  recordAuditEvent,
} from "@/lib/auth/audit";
import { requireApiAuthContext } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { inviteUserSchema } from "@/lib/validation/auth";
import type { InstitutionMemberRecord } from "@/features/users/types";

interface RawMemberQueryRow {
  id: string;
  user_id: string;
  role: InstitutionMemberRecord["role"];
  status: InstitutionMemberRecord["status"];
  invitation_status: InstitutionMemberRecord["invitationStatus"];
  invited_at: string | null;
  accepted_at: string | null;
  created_at: string;
  user_profiles:
    | {
        email: string;
        full_name: string;
      }
    | Array<{
        email: string;
        full_name: string;
      }>
    | null;
}

export async function GET() {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin"],
    requiredPermission: "users:read",
  });
  if (!auth.ok) {
    return auth.response;
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase || !auth.context.institutionId) {
    return NextResponse.json(
      { error: "Supabase service unavailable" },
      { status: 503 }
    );
  }

  const { data, error } = await supabase
    .from("institution_memberships")
    .select(
      "id, user_id, role, status, invitation_status, invited_at, accepted_at, created_at, user_profiles!institution_memberships_user_id_fkey ( email, full_name )"
    )
    .eq("institution_id", auth.context.institutionId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: "Failed to load institution members" },
      { status: 500 }
    );
  }

  const rows = ((data ?? []) as unknown as RawMemberQueryRow[]).map((row) => {
    const profile = Array.isArray(row.user_profiles)
      ? row.user_profiles[0] ?? null
      : row.user_profiles;

    return {
      membershipId: row.id,
      userId: row.user_id,
      email: profile?.email ?? "",
      fullName: profile?.full_name ?? "",
      role: row.role,
      status: row.status,
      invitationStatus: row.invitation_status,
      invitedAt: row.invited_at,
      acceptedAt: row.accepted_at,
      createdAt: row.created_at,
    } satisfies InstitutionMemberRecord;
  });

  return NextResponse.json({
    institutionId: auth.context.institutionId,
    institutionName: auth.context.institutionName,
    members: rows,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuthContext({
    allowedRoles: ["institution_admin"],
    requiredPermission: "users:manage",
  });
  if (!auth.ok) {
    return auth.response;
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

  const parsed = inviteUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient || !auth.context.institutionId) {
    return NextResponse.json(
      {
        error:
          "Server-only Supabase admin client is not configured (SUPABASE_SERVICE_ROLE_KEY required).",
      },
      { status: 503 }
    );
  }

  const { email, fullName, role } = parsed.data;

  // Check if user profile already exists
  const { data: existingProfile } = await adminClient
    .from("user_profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  let targetUserId = existingProfile?.id ?? null;

  if (!targetUserId) {
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
    const { data: invited, error: inviteError } =
      await adminClient.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName },
        redirectTo: `${appUrl.replace(/\/$/, "")}/auth/callback?next=/reset-password`,
      });

    if (inviteError || !invited.user) {
      return NextResponse.json(
        { error: inviteError?.message ?? "Failed to invite user" },
        { status: 400 }
      );
    }

    targetUserId = invited.user.id;
  }

  const { error: upsertError } = await adminClient.from("user_profiles").upsert(
    {
      id: targetUserId,
      email,
      full_name: fullName,
      default_institution_id: auth.context.institutionId,
      is_active: true,
    },
    { onConflict: "id" }
  );

  if (upsertError) {
    return NextResponse.json(
      { error: "Failed to persist user profile for institution membership" },
      { status: 500 }
    );
  }

  const { data: membership, error: membershipError } = await adminClient
    .from("institution_memberships")
    .insert({
      institution_id: auth.context.institutionId,
      user_id: targetUserId,
      role,
      status: "invited",
      invitation_status: "pending",
      invited_by: auth.context.userId,
      invited_at: new Date().toISOString(),
    })
    .select("id, user_id, role, status, invitation_status, invited_at, accepted_at, created_at")
    .single();

  if (membershipError || !membership) {
    return NextResponse.json(
      {
        error:
          membershipError?.code === "23505"
            ? "User is already a member of this institution."
            : membershipError?.message ?? "Failed to create institution membership",
      },
      { status: membershipError?.code === "23505" ? 409 : 400 }
    );
  }

  await recordAuditEvent({
    institutionId: auth.context.institutionId,
    actorUserId: auth.context.userId,
    actorRole: auth.context.role,
    eventType: "rbac.user_invited",
    targetTable: "institution_memberships",
    targetId: membership.id,
    summary: `Invited ${email} with role ${role}`,
    metadata: { email, role },
    ...extractRequestAuditMetadata(request),
  });

  return NextResponse.json(
    {
      member: {
        membershipId: membership.id,
        userId: membership.user_id,
        email,
        fullName,
        role: membership.role,
        status: membership.status,
        invitationStatus: membership.invitation_status,
        invitedAt: membership.invited_at,
        acceptedAt: membership.accepted_at,
        createdAt: membership.created_at,
      } satisfies InstitutionMemberRecord,
    },
    { status: 201 }
  );
}
