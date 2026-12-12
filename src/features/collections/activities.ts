import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUserContext } from "@/types/auth";
import type { Database } from "@/types/database";
import { recordAuditEvent } from "@/lib/auth/audit";
import { hasPermission } from "@/lib/auth/rbac";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { RequestAuditMeta, ServiceResult } from "@/features/borrowers";
import { recordCollectionStateHistory } from "./service";
import type {
  CollectionActivityDto,
  CollectionActivityListResponseDto,
} from "./types";
import type {
  CreateCollectionActivityInput,
  ListActivitiesQuery,
} from "./validation";

type CaseRow = Database["public"]["Tables"]["collection_cases"]["Row"];
type ActivityRow =
  Database["public"]["Tables"]["collection_activities"]["Row"];

function canReadCases(context: AuthUserContext): boolean {
  return (
    hasPermission(context.role, "collections:read_all") ||
    hasPermission(context.role, "collections:read_assigned")
  );
}

function mapActivityRow(row: ActivityRow): CollectionActivityDto {
  return {
    id: row.id,
    institutionId: row.institution_id,
    caseId: row.case_id,
    loanId: row.loan_id,
    borrowerId: row.borrower_id,
    actorUserId: row.actor_user_id,
    activityType: row.activity_type,
    outcome: row.outcome,
    borrowerResponse: row.borrower_response,
    notes: row.notes,
    contactedAt: row.contacted_at,
    nextFollowUpAt: row.next_follow_up_at,
    correctsActivityId: row.corrects_activity_id,
    createdAt: row.created_at,
  };
}

export async function listCaseActivities(
  supabase: SupabaseClient,
  context: AuthUserContext,
  caseId: string,
  query: ListActivitiesQuery
): Promise<ServiceResult<CollectionActivityListResponseDto>> {
  if (!context.institutionId || !canReadCases(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access collection activities",
    };
  }

  const { data: caseData, error: caseError } = await supabase
    .from("collection_cases")
    .select("id")
    .eq("institution_id", context.institutionId)
    .eq("id", caseId)
    .maybeSingle();

  if (caseError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify collection case",
    };
  }

  if (!caseData) {
    return {
      ok: false,
      status: 404,
      error: "Collection case not found",
    };
  }

  const offset = (query.page - 1) * query.pageSize;
  let dbQuery = supabase
    .from("collection_activities")
    .select("*", { count: "exact" })
    .eq("institution_id", context.institutionId)
    .eq("case_id", caseId)
    .order("contacted_at", { ascending: false })
    .order("created_at", { ascending: false })
    .range(offset, offset + query.pageSize - 1);

  if (query.activityType) {
    dbQuery = dbQuery.eq("activity_type", query.activityType);
  }
  if (query.outcome) {
    dbQuery = dbQuery.eq("outcome", query.outcome);
  }

  const { data, error, count } = await dbQuery;
  if (error) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load collection activities",
    };
  }

  const rows = (data ?? []) as ActivityRow[];
  const total = count ?? rows.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  return {
    ok: true,
    data: {
      activities: rows.map(mapActivityRow),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages,
      },
    },
  };
}

export async function recordCollectionActivity(
  supabase: SupabaseClient,
  context: AuthUserContext,
  caseId: string,
  input: CreateCollectionActivityInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ activity: CollectionActivityDto }>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "collections:log_activity")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to log collection activities",
    };
  }

  const { data: caseData, error: caseError } = await supabase
    .from("collection_cases")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", caseId)
    .maybeSingle();

  if (caseError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify collection case",
    };
  }

  if (!caseData) {
    return {
      ok: false,
      status: 404,
      error: "Collection case not found",
    };
  }

  const caseRow = caseData as CaseRow;

  if (
    context.role === "agent" &&
    caseRow.assigned_agent_id !== context.userId
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: agent is not assigned to this collection case",
    };
  }

  if (caseRow.status === "closed") {
    return {
      ok: false,
      status: 400,
      error: "Cannot record outreach activities on a closed collection case",
    };
  }

  if (input.correctsActivityId) {
    const { data: origActivity } = await supabase
      .from("collection_activities")
      .select("id")
      .eq("institution_id", context.institutionId)
      .eq("case_id", caseRow.id)
      .eq("id", input.correctsActivityId)
      .maybeSingle();

    if (!origActivity) {
      return {
        ok: false,
        status: 404,
        error:
          "Referenced original activity not found in this collection case",
      };
    }
  }

  const { data: inserted, error: insertError } = await supabase
    .from("collection_activities")
    .insert({
      institution_id: context.institutionId,
      case_id: caseRow.id,
      loan_id: caseRow.loan_id,
      borrower_id: caseRow.borrower_id,
      actor_user_id: context.userId,
      activity_type: input.activityType,
      outcome: input.outcome,
      borrower_response: input.borrowerResponse ?? null,
      notes: input.notes ?? null,
      contacted_at: input.contactedAt ?? new Date().toISOString(),
      next_follow_up_at: input.nextFollowUpAt ?? null,
      corrects_activity_id: input.correctsActivityId ?? null,
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    return {
      ok: false,
      status: 400,
      error: insertError?.message ?? "Failed to record collection activity",
    };
  }

  const activityRow = inserted as ActivityRow;

  // Synchronize open -> in_progress transition or follow-up schedule when applicable
  const caseUpdates: Record<string, unknown> = {};
  if (caseRow.status === "open") {
    caseUpdates.status = "in_progress";
  }
  if (input.nextFollowUpAt !== undefined) {
    caseUpdates.next_follow_up_at = input.nextFollowUpAt;
  }

  if (Object.keys(caseUpdates).length > 0) {
    const adminClient = createSupabaseAdminClient();
    if (adminClient) {
      await adminClient
        .from("collection_cases")
        .update(caseUpdates)
        .eq("institution_id", context.institutionId)
        .eq("id", caseRow.id);

      if (caseUpdates.status === "in_progress") {
        await recordCollectionStateHistory({
          institutionId: context.institutionId,
          entityType: "collection_case",
          entityId: caseRow.id,
          previousState: caseRow.status,
          newState: "in_progress",
          reason: `Moved to in_progress on ${input.activityType} activity`,
          changedBy: context.userId,
        });
      }
    }
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "collection_activity.recorded",
    targetTable: "collection_activities",
    targetId: activityRow.id,
    summary: `Recorded ${activityRow.activity_type} (${activityRow.outcome}) on case ${caseRow.case_number}`,
    metadata: {
      caseId: caseRow.id,
      activityType: activityRow.activity_type,
      outcome: activityRow.outcome,
      correctsActivityId: activityRow.corrects_activity_id,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: { activity: mapActivityRow(activityRow) },
  };
}
