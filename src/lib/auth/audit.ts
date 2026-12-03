import type { AppRole } from "@/types/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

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

/**
 * Persists security and RBAC audit events from server-only execution paths.
 * Silently degrades if Supabase service role credentials are not yet configured.
 */
export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  if (typeof window !== "undefined") {
    throw new Error(
      "Security violation: recordAuditEvent must never execute in browser code."
    );
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return;
  }

  try {
    await adminClient.from("audit_events").insert({
      institution_id: input.institutionId ?? null,
      actor_user_id: input.actorUserId ?? null,
      actor_role: input.actorRole ?? null,
      event_type: input.eventType,
      target_table: input.targetTable ?? null,
      target_id: input.targetId ?? null,
      summary: input.summary,
      metadata: input.metadata ?? {},
      ip_address: input.ipAddress ?? null,
      user_agent: input.userAgent ?? null,
    });
  } catch (error) {
    console.error("Failed to persist audit event:", error);
  }
}
