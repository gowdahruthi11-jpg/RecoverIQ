import type { NextRequest } from "next/server";
import type { AppRole } from "@/types/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { auditEventSchema } from "@/lib/validation/auth";

export interface AuditEventInput {
  institutionId?: string | null;
  actorUserId?: string | null;
  actorRole?: AppRole | null;
  eventType: string;
  targetTable?: string | null;
  targetId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuditWriteResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

/**
 * Extracts sanitized network metadata from an incoming NextRequest for audit records.
 */
export function extractRequestAuditMetadata(request: NextRequest): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  const forwarded = request.headers.get("x-forwarded-for");
  const rawIp = forwarded?.split(",")[0]?.trim() || null;
  const rawAgent = request.headers.get("user-agent")?.slice(0, 512) || null;
  return {
    ipAddress: rawIp,
    userAgent: rawAgent,
  };
}

/**
 * Persists security and RBAC audit events strictly through the trusted server-side
 * service_role client. Direct browser/authenticated inserts to public.audit_events
 * are blocked by PostgreSQL privileges and RLS.
 */
export async function recordAuditEvent(
  input: AuditEventInput
): Promise<AuditWriteResult> {
  if (typeof window !== "undefined") {
    throw new Error(
      "Security violation: recordAuditEvent must never execute in browser code."
    );
  }

  const parsed = auditEventSchema.safeParse(input);
  if (!parsed.success) {
    console.error(
      "Rejected invalid audit event payload:",
      parsed.error.flatten().fieldErrors
    );
    return { ok: false, error: "Invalid audit event payload" };
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return { ok: false, skipped: true, error: "Admin client not configured" };
  }

  try {
    const { error } = await adminClient.from("audit_events").insert({
      institution_id: parsed.data.institutionId ?? null,
      actor_user_id: parsed.data.actorUserId ?? null,
      actor_role: parsed.data.actorRole ?? null,
      event_type: parsed.data.eventType,
      target_table: parsed.data.targetTable ?? null,
      target_id: parsed.data.targetId ?? null,
      summary: parsed.data.summary,
      metadata: parsed.data.metadata ?? {},
      ip_address: parsed.data.ipAddress ?? null,
      user_agent: parsed.data.userAgent ?? null,
    });

    if (error) {
      console.error("Failed to persist audit event:", error.message);
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown audit persistence error";
    console.error("Failed to persist audit event:", message);
    return { ok: false, error: message };
  }
}
