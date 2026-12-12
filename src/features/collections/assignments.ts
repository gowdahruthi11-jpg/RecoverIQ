import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUserContext } from "@/types/auth";
import type { Database } from "@/types/database";
import { recordAuditEvent } from "@/lib/auth/audit";
import { hasPermission } from "@/lib/auth/rbac";
import type { RequestAuditMeta, ServiceResult } from "@/features/borrowers";
import { mapCollectionCaseRow } from "./service";
import type {
  AgentWorkloadOverviewDto,
  AssignCollectionCaseResultDto,
  CollectionAssignmentHistoryItemDto,
  CollectionAssignmentListResponseDto,
  CollectionCaseAgentSummaryDto,
} from "./types";
import type {
  AgentWorkloadQuery,
  AssignCollectionCaseInput,
  ListAssignmentHistoryQuery,
} from "./validation";
import {
  computeAgentWorkloadSummaries,
  recommendAgentsForAssignment,
  type AgentProfileInput,
} from "./workload";

type CaseRow = Database["public"]["Tables"]["collection_cases"]["Row"];
type AssignmentRow =
  Database["public"]["Tables"]["collection_case_assignments"]["Row"];
type PromiseRow = Database["public"]["Tables"]["collection_promises"]["Row"];
type ProfileRow = Database["public"]["Tables"]["user_profiles"]["Row"];

interface RawAgentMembershipRow {
  user_id: string;
  status: string;
  user_profiles:
    | {
        id: string;
        full_name: string;
        email: string;
        is_active: boolean;
      }
    | Array<{
        id: string;
        full_name: string;
        email: string;
        is_active: boolean;
      }>
    | null;
}

function canReadCollections(context: AuthUserContext): boolean {
  return (
    hasPermission(context.role, "collections:read_all") ||
    hasPermission(context.role, "collections:read_assigned")
  );
}

export async function assignOrReassignCollectionCase(
  supabase: SupabaseClient,
  context: AuthUserContext,
  caseId: string,
  input: AssignCollectionCaseInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<AssignCollectionCaseResultDto>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "collections:assign")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to assign or reassign collection cases",
    };
  }

  const { data: existingData, error: existingError } = await supabase
    .from("collection_cases")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", caseId)
    .maybeSingle();

  if (existingError || !existingData) {
    return {
      ok: false,
      status: existingError ? 500 : 404,
      error: existingError
        ? "Failed to load collection case"
        : "Collection case not found in this institution",
    };
  }

  const existingCase = existingData as CaseRow;

  if (existingCase.status === "resolved" || existingCase.status === "closed") {
    return {
      ok: false,
      status: 409,
      error:
        "Resolved or closed collection cases cannot be reassigned; reopen the case first",
    };
  }

  if (existingCase.assigned_agent_id === input.toAgentId) {
    return {
      ok: false,
      status: 400,
      error: input.toAgentId
        ? "Collection case is already assigned to this agent"
        : "Collection case is already unassigned",
    };
  }

  let targetAgentSummary: CollectionCaseAgentSummaryDto | null = null;

  if (input.toAgentId !== null) {
    const { data: membershipData, error: membershipError } = await supabase
      .from("institution_memberships")
      .select(
        "user_id, status, user_profiles!institution_memberships_user_id_fkey ( id, full_name, email, is_active )"
      )
      .eq("institution_id", context.institutionId)
      .eq("user_id", input.toAgentId)
      .eq("role", "agent")
      .eq("status", "active")
      .maybeSingle();

    if (membershipError) {
      return {
        ok: false,
        status: 500,
        error: "Failed to verify target collection agent membership",
      };
    }

    const memberRow = membershipData as RawAgentMembershipRow | null;
    const profile = memberRow
      ? Array.isArray(memberRow.user_profiles)
        ? memberRow.user_profiles[0] ?? null
        : memberRow.user_profiles
      : null;

    if (!memberRow || !profile || !profile.is_active) {
      return {
        ok: false,
        status: 400,
        error:
          "Target agent is not an active collection agent in this institution",
      };
    }

    targetAgentSummary = {
      userId: profile.id,
      fullName: profile.full_name,
      email: profile.email,
    };
  }

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "assign_collection_case",
    {
      p_institution_id: context.institutionId,
      p_case_id: caseId,
      p_to_agent_id: input.toAgentId,
      p_actor_user_id: context.userId,
      p_reason: input.reason,
    }
  );

  if (rpcError) {
    return {
      ok: false,
      status: 400,
      error: rpcError.message,
    };
  }

  const rpcRow = (
    Array.isArray(rpcData) ? rpcData[0] : rpcData
  ) as
    | {
        case_id: string;
        from_agent_id: string | null;
        to_agent_id: string | null;
        assignment_history_id: string;
      }
    | undefined;

  const { data: refreshedData } = await supabase
    .from("collection_cases")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", caseId)
    .maybeSingle();

  const finalCaseRow: CaseRow = (refreshedData as CaseRow | null) ?? {
    ...existingCase,
    assigned_agent_id: input.toAgentId,
  };

  const assignmentHistoryId = rpcRow?.assignment_history_id ?? "";

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: input.toAgentId
      ? "collection_case.assigned"
      : "collection_case.unassigned",
    targetTable: "collection_cases",
    targetId: caseId,
    summary: input.toAgentId
      ? `Assigned collection case ${existingCase.case_number} to agent ${targetAgentSummary?.email ?? input.toAgentId}`
      : `Unassigned collection case ${existingCase.case_number}`,
    metadata: {
      caseNumber: existingCase.case_number,
      fromAgentId: existingCase.assigned_agent_id,
      toAgentId: input.toAgentId,
      assignmentHistoryId,
      reason: input.reason,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: {
      caseId,
      caseNumber: finalCaseRow.case_number,
      fromAgentId: rpcRow?.from_agent_id ?? existingCase.assigned_agent_id,
      toAgentId: rpcRow?.to_agent_id ?? input.toAgentId,
      assignmentHistoryId,
      assignedAgent: targetAgentSummary,
      collectionCase: mapCollectionCaseRow(finalCaseRow),
    },
  };
}

export async function getAgentWorkloadOverview(
  supabase: SupabaseClient,
  context: AuthUserContext,
  query: AgentWorkloadQuery
): Promise<ServiceResult<AgentWorkloadOverviewDto>> {
  if (!context.institutionId || !hasPermission(context.role, "agents:read")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot view institution agent workload",
    };
  }

  let targetCase: Pick<
    CaseRow,
    "id" | "status" | "priority_category" | "assigned_agent_id"
  > | null = null;

  if (query.caseId) {
    const { data: caseData, error: caseError } = await supabase
      .from("collection_cases")
      .select("id, status, priority_category, assigned_agent_id")
      .eq("institution_id", context.institutionId)
      .eq("id", query.caseId)
      .maybeSingle();

    if (caseError) {
      return {
        ok: false,
        status: 500,
        error: "Failed to load target collection case",
      };
    }

    if (!caseData) {
      return {
        ok: false,
        status: 404,
        error: "Collection case not found in this institution",
      };
    }

    targetCase = caseData as Pick<
      CaseRow,
      "id" | "status" | "priority_category" | "assigned_agent_id"
    >;
  }

  const [membersRes, activeCasesRes, pendingPromisesRes] = await Promise.all([
    supabase
      .from("institution_memberships")
      .select(
        "user_id, status, user_profiles!institution_memberships_user_id_fkey ( id, full_name, email, is_active )"
      )
      .eq("institution_id", context.institutionId)
      .eq("role", "agent")
      .eq("status", "active"),
    supabase
      .from("collection_cases")
      .select(
        "id, assigned_agent_id, status, priority_score, priority_category, dpd_snapshot, overdue_paise_snapshot, next_follow_up_at"
      )
      .eq("institution_id", context.institutionId)
      .not("status", "in", "(resolved,closed)"),
    supabase
      .from("collection_promises")
      .select("case_id, status, promised_date")
      .eq("institution_id", context.institutionId)
      .eq("status", "pending"),
  ]);

  if (membersRes.error || activeCasesRes.error || pendingPromisesRes.error) {
    return {
      ok: false,
      status: 500,
      error: "Failed to compute institution agent workload",
    };
  }

  const agents: AgentProfileInput[] = [];
  for (const row of (membersRes.data ?? []) as unknown as RawAgentMembershipRow[]) {
    const profile = Array.isArray(row.user_profiles)
      ? row.user_profiles[0] ?? null
      : row.user_profiles;
    if (profile && profile.is_active) {
      agents.push({
        userId: profile.id,
        fullName: profile.full_name,
        email: profile.email,
      });
    }
  }

  const activeCaseRows = (activeCasesRes.data ?? []) as Array<
    Pick<
      CaseRow,
      | "id"
      | "assigned_agent_id"
      | "status"
      | "priority_score"
      | "priority_category"
      | "dpd_snapshot"
      | "overdue_paise_snapshot"
      | "next_follow_up_at"
    >
  >;

  const pendingPromiseRows = (pendingPromisesRes.data ?? []) as Array<
    Pick<PromiseRow, "case_id" | "status" | "promised_date">
  >;

  const workload = computeAgentWorkloadSummaries({
    agents,
    cases: activeCaseRows.map((c) => ({
      id: c.id,
      assignedAgentId: c.assigned_agent_id,
      status: c.status,
      priorityScore: c.priority_score,
      priorityCategory: c.priority_category,
      dpdSnapshot: c.dpd_snapshot,
      overduePaiseSnapshot: c.overdue_paise_snapshot,
      nextFollowUpAt: c.next_follow_up_at,
    })),
    pendingPromises: pendingPromiseRows.map((p) => ({
      caseId: p.case_id,
      status: p.status,
      promisedDate: p.promised_date,
    })),
  });

  const recommendations = recommendAgentsForAssignment({
    agents: workload.agents,
    targetCase: targetCase
      ? {
          id: targetCase.id,
          priorityCategory: targetCase.priority_category,
          status: targetCase.status,
          assignedAgentId: targetCase.assigned_agent_id,
        }
      : null,
    excludeCurrentAgent: query.excludeCurrentAgent,
  });

  return {
    ok: true,
    data: {
      asOfIso: workload.asOfIso,
      totalActiveAgents: workload.agents.length,
      totalAssignedActiveCases: workload.totalAssignedActiveCases,
      unassignedActiveCasesCount: workload.unassignedActiveCasesCount,
      unassignedOverduePaise: workload.unassignedOverduePaise,
      targetCaseId: targetCase?.id ?? null,
      agents: workload.agents,
      recommendations,
    },
  };
}

export async function listCollectionAssignmentHistory(
  supabase: SupabaseClient,
  context: AuthUserContext,
  query: ListAssignmentHistoryQuery
): Promise<ServiceResult<CollectionAssignmentListResponseDto>> {
  if (!context.institutionId || !canReadCollections(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access collection assignment history",
    };
  }

  let dbQuery = supabase
    .from("collection_case_assignments")
    .select("*", { count: "exact" })
    .eq("institution_id", context.institutionId);

  if (query.caseId) {
    dbQuery = dbQuery.eq("case_id", query.caseId);
  }

  if (query.agentId) {
    dbQuery = dbQuery.or(
      `from_agent_id.eq.${query.agentId},to_agent_id.eq.${query.agentId}`
    );
  }

  const from = (query.page - 1) * query.pageSize;
  const to = from + query.pageSize - 1;

  const { data, error, count } = await dbQuery
    .order("assigned_at", { ascending: false })
    .range(from, to);

  if (error) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load collection assignment history",
    };
  }

  const rows = (data ?? []) as AssignmentRow[];
  const caseIds = Array.from(new Set(rows.map((r) => r.case_id)));
  const profileIds = Array.from(
    new Set(
      rows
        .flatMap((r) => [r.from_agent_id, r.to_agent_id, r.assigned_by])
        .filter((id): id is string => Boolean(id))
    )
  );

  const [casesRes, profilesRes] = await Promise.all([
    caseIds.length > 0
      ? supabase
          .from("collection_cases")
          .select("id, case_number")
          .eq("institution_id", context.institutionId)
          .in("id", caseIds)
      : Promise.resolve({ data: [], error: null }),
    profileIds.length > 0
      ? supabase
          .from("user_profiles")
          .select("id, full_name, email")
          .in("id", profileIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const caseNumberMap = new Map<string, string>();
  for (const c of (casesRes.data ?? []) as Pick<CaseRow, "id" | "case_number">[]) {
    caseNumberMap.set(c.id, c.case_number);
  }

  const profileMap = new Map<string, CollectionCaseAgentSummaryDto>();
  for (const p of (profilesRes.data ?? []) as Pick<
    ProfileRow,
    "id" | "full_name" | "email"
  >[]) {
    profileMap.set(p.id, {
      userId: p.id,
      fullName: p.full_name,
      email: p.email,
    });
  }

  const assignments: CollectionAssignmentHistoryItemDto[] = rows.map((row) => ({
    assignment: {
      id: row.id,
      caseId: row.case_id,
      fromAgentId: row.from_agent_id,
      toAgentId: row.to_agent_id,
      assignedBy: row.assigned_by,
      reason: row.reason,
      assignedAt: row.assigned_at,
    },
    caseNumber: caseNumberMap.get(row.case_id) ?? null,
    fromAgent: row.from_agent_id
      ? profileMap.get(row.from_agent_id) ?? null
      : null,
    toAgent: row.to_agent_id ? profileMap.get(row.to_agent_id) ?? null : null,
    assignedByProfile: row.assigned_by
      ? profileMap.get(row.assigned_by) ?? null
      : null,
  }));

  const total = count ?? assignments.length;

  return {
    ok: true,
    data: {
      assignments,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: total === 0 ? 1 : Math.ceil(total / query.pageSize),
      },
    },
  };
}
