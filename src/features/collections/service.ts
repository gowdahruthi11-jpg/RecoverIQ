import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUserContext } from "@/types/auth";
import type { Database } from "@/types/database";
import { toBigIntPaise } from "@/types/phase2";
import type {
  CollectionCaseStatus,
  PriorityFactor,
} from "@/types/phase3";
import { computeCollectionPriority } from "./prioritization";
import { recordAuditEvent } from "@/lib/auth/audit";
import { hasPermission } from "@/lib/auth/rbac";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  escapePostgrestSearchTerm,
  type RequestAuditMeta,
  type ServiceResult,
} from "@/features/borrowers";
import type {
  CollectionActivityDto,
  CollectionCaseAgentSummaryDto,
  CollectionCaseAssignmentDto,
  CollectionCaseBorrowerSummaryDto,
  CollectionCaseDetailDto,
  CollectionCaseDto,
  CollectionCaseEpisodeSummaryDto,
  CollectionCaseListItemDto,
  CollectionCaseListResponseDto,
  CollectionCaseLoanSummaryDto,
  CollectionPromiseDto,
  CollectionStateHistoryDto,
  ReopenCollectionCaseResultDto,
} from "./types";
import {
  validateCollectionCaseTransition,
  type CreateCollectionCaseInput,
  type ListCollectionCasesQuery,
  type ReopenCollectionCaseInput,
  type UpdateCollectionCaseInput,
} from "./validation";

type CaseRow = Database["public"]["Tables"]["collection_cases"]["Row"];
type LoanRow = Database["public"]["Tables"]["loan_accounts"]["Row"];
type BorrowerRow = Database["public"]["Tables"]["borrower_accounts"]["Row"];
type DelinquencyRow =
  Database["public"]["Tables"]["delinquency_episodes"]["Row"];
type ActivityRow =
  Database["public"]["Tables"]["collection_activities"]["Row"];
type PromiseRow = Database["public"]["Tables"]["collection_promises"]["Row"];
type AssignmentRow =
  Database["public"]["Tables"]["collection_case_assignments"]["Row"];
type StateHistoryRow =
  Database["public"]["Tables"]["account_state_history"]["Row"];
type ProfileRow = Database["public"]["Tables"]["user_profiles"]["Row"];

function canReadCases(context: AuthUserContext): boolean {
  return (
    hasPermission(context.role, "collections:read_all") ||
    hasPermission(context.role, "collections:read_assigned")
  );
}

export function mapCollectionCaseRow(row: CaseRow): CollectionCaseDto {
  const factors = Array.isArray(row.priority_factors)
    ? (row.priority_factors as unknown as PriorityFactor[])
    : [];

  return {
    id: row.id,
    institutionId: row.institution_id,
    caseNumber: row.case_number,
    loanId: row.loan_id,
    borrowerId: row.borrower_id,
    delinquencyEpisodeId: row.delinquency_episode_id,
    assignedAgentId: row.assigned_agent_id,
    status: row.status,
    priorityScore: row.priority_score,
    priorityCategory: row.priority_category,
    priorityFactors: factors,
    scoringVersion: row.scoring_version,
    recommendedAction: row.recommended_action,
    dpdSnapshot: row.dpd_snapshot,
    overduePaiseSnapshot: String(row.overdue_paise_snapshot),
    nextFollowUpAt: row.next_follow_up_at,
    escalatedAt: row.escalated_at,
    escalatedBy: row.escalated_by,
    resolutionNotes: row.resolution_notes,
    closedAt: row.closed_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLoanSummary(row: LoanRow): CollectionCaseLoanSummaryDto {
  return {
    id: row.id,
    loanAccountNumber: row.loan_account_number,
    productType: row.product_type,
    status: row.status,
    outstandingPrincipalPaise: String(row.outstanding_principal_paise),
  };
}

function mapBorrowerSummary(row: BorrowerRow): CollectionCaseBorrowerSummaryDto {
  return {
    id: row.id,
    customerRefNo: row.customer_ref_no,
    fullName: row.full_name,
    phone: row.phone,
    status: row.status,
  };
}

function mapEpisodeSummary(row: DelinquencyRow): CollectionCaseEpisodeSummaryDto {
  return {
    id: row.id,
    startDate: row.start_date,
    dpd: row.dpd,
    totalOverduePaise: String(row.total_overdue_paise),
    missedInstallments: row.missed_installments,
    lastPaymentDate: row.last_payment_date,
    status: row.status,
  };
}

export async function recordCollectionStateHistory(params: {
  institutionId: string;
  entityType: "collection_case" | "collection_promise";
  entityId: string;
  previousState: string | null;
  newState: string;
  reason: string;
  changedBy: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const adminClient = createSupabaseAdminClient();
  if (!adminClient) return;

  const { error } = await adminClient.from("account_state_history").insert({
    institution_id: params.institutionId,
    entity_type: params.entityType,
    entity_id: params.entityId,
    previous_state: params.previousState,
    new_state: params.newState,
    reason: params.reason,
    changed_by: params.changedBy,
    metadata: params.metadata ?? {},
  });

  if (error) {
    console.error("Failed to record collection state history:", error.message);
  }
}

function summarizeCases(rows: CaseRow[]): CollectionCaseListResponseDto["summary"] {
  let openCount = 0;
  let inProgressCount = 0;
  let ptpActiveCount = 0;
  let escalatedCount = 0;
  let resolvedCount = 0;
  let closedCount = 0;
  let totalOverdue = BigInt(0);

  for (const row of rows) {
    switch (row.status) {
      case "open":
        openCount++;
        break;
      case "in_progress":
        inProgressCount++;
        break;
      case "ptp_active":
        ptpActiveCount++;
        break;
      case "escalated":
        escalatedCount++;
        break;
      case "resolved":
        resolvedCount++;
        break;
      case "closed":
        closedCount++;
        break;
    }

    if (row.status !== "resolved" && row.status !== "closed") {
      totalOverdue += toBigIntPaise(row.overdue_paise_snapshot);
    }
  }

  return {
    openCount,
    inProgressCount,
    ptpActiveCount,
    escalatedCount,
    resolvedCount,
    closedCount,
    totalOverduePaise: totalOverdue.toString(),
  };
}

function generateCaseNumber(episodeId: string): string {
  const year = new Date().getUTCFullYear();
  const suffix = episodeId.replaceAll("-", "").slice(0, 8).toUpperCase();
  return `COL-${year}-${suffix}`;
}

export async function listCollectionCases(
  supabase: SupabaseClient,
  context: AuthUserContext,
  query: ListCollectionCasesQuery
): Promise<ServiceResult<CollectionCaseListResponseDto>> {
  if (!context.institutionId || !canReadCases(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access collection cases",
    };
  }

  let matchedLoanIds: string[] = [];
  let matchedBorrowerIds: string[] = [];
  let searchPattern: string | null = null;

  if (query.search) {
    const escaped = escapePostgrestSearchTerm(query.search);
    searchPattern = `%${escaped}%`;

    const [loanMatches, borrowerMatches] = await Promise.all([
      supabase
        .from("loan_accounts")
        .select("id")
        .eq("institution_id", context.institutionId)
        .ilike("loan_account_number", searchPattern)
        .limit(100),
      supabase
        .from("borrower_accounts")
        .select("id")
        .eq("institution_id", context.institutionId)
        .or(`full_name.ilike.${searchPattern},customer_ref_no.ilike.${searchPattern}`)
        .limit(100),
    ]);

    matchedLoanIds = ((loanMatches.data ?? []) as Array<{ id: string }>).map(
      (r) => r.id
    );
    matchedBorrowerIds = (
      (borrowerMatches.data ?? []) as Array<{ id: string }>
    ).map((r) => r.id);
  }

  const offset = (query.page - 1) * query.pageSize;
  let dbQuery = supabase
    .from("collection_cases")
    .select("*", { count: "exact" })
    .eq("institution_id", context.institutionId)
    .order("priority_score", { ascending: false })
    .order("updated_at", { ascending: false })
    .range(offset, offset + query.pageSize - 1);

  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  }
  if (query.priorityCategory) {
    dbQuery = dbQuery.eq("priority_category", query.priorityCategory);
  }
  if (query.assignedAgentId) {
    dbQuery = dbQuery.eq("assigned_agent_id", query.assignedAgentId);
  }
  if (query.loanId) {
    dbQuery = dbQuery.eq("loan_id", query.loanId);
  }
  if (query.borrowerId) {
    dbQuery = dbQuery.eq("borrower_id", query.borrowerId);
  }

  if (searchPattern) {
    const orParts = [`case_number.ilike.${searchPattern}`];
    if (matchedLoanIds.length > 0) {
      orParts.push(`loan_id.in.(${matchedLoanIds.join(",")})`);
    }
    if (matchedBorrowerIds.length > 0) {
      orParts.push(`borrower_id.in.(${matchedBorrowerIds.join(",")})`);
    }
    dbQuery = dbQuery.or(orParts.join(","));
  }

  const [listRes, summaryRes] = await Promise.all([
    dbQuery,
    supabase
      .from("collection_cases")
      .select("status, overdue_paise_snapshot")
      .eq("institution_id", context.institutionId),
  ]);

  if (listRes.error) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load collection cases",
    };
  }

  const rows = (listRes.data ?? []) as CaseRow[];
  const total = listRes.count ?? rows.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);
  const summaryRows = ((summaryRes.data ?? rows) as CaseRow[]) ?? rows;

  if (rows.length === 0) {
    return {
      ok: true,
      data: {
        cases: [],
        summary: summarizeCases(summaryRows),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages,
        },
      },
    };
  }

  const loanIds = Array.from(new Set(rows.map((r) => r.loan_id)));
  const borrowerIds = Array.from(new Set(rows.map((r) => r.borrower_id)));
  const episodeIds = Array.from(
    new Set(rows.map((r) => r.delinquency_episode_id))
  );
  const agentIds = Array.from(
    new Set(
      rows
        .map((r) => r.assigned_agent_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const [loansRes, borrowersRes, episodesRes, agentsRes] = await Promise.all([
    supabase
      .from("loan_accounts")
      .select(
        "id, loan_account_number, product_type, status, outstanding_principal_paise"
      )
      .eq("institution_id", context.institutionId)
      .in("id", loanIds),
    supabase
      .from("borrower_accounts")
      .select("id, customer_ref_no, full_name, phone, status")
      .eq("institution_id", context.institutionId)
      .in("id", borrowerIds),
    supabase
      .from("delinquency_episodes")
      .select(
        "id, start_date, dpd, total_overdue_paise, missed_installments, last_payment_date, status"
      )
      .eq("institution_id", context.institutionId)
      .in("id", episodeIds),
    agentIds.length > 0
      ? supabase
          .from("user_profiles")
          .select("id, full_name, email")
          .in("id", agentIds)
      : Promise.resolve({ data: [] as ProfileRow[] }),
  ]);

  const loanMap = new Map<string, CollectionCaseLoanSummaryDto>();
  for (const l of (loansRes.data ?? []) as LoanRow[]) {
    loanMap.set(l.id, mapLoanSummary(l));
  }

  const borrowerMap = new Map<string, CollectionCaseBorrowerSummaryDto>();
  for (const b of (borrowersRes.data ?? []) as BorrowerRow[]) {
    borrowerMap.set(b.id, mapBorrowerSummary(b));
  }

  const episodeMap = new Map<string, CollectionCaseEpisodeSummaryDto>();
  for (const ep of (episodesRes.data ?? []) as DelinquencyRow[]) {
    episodeMap.set(ep.id, mapEpisodeSummary(ep));
  }

  const agentMap = new Map<string, CollectionCaseAgentSummaryDto>();
  for (const a of (agentsRes.data ?? []) as Pick<
    ProfileRow,
    "id" | "full_name" | "email"
  >[]) {
    agentMap.set(a.id, {
      userId: a.id,
      fullName: a.full_name,
      email: a.email,
    });
  }

  const items: CollectionCaseListItemDto[] = rows.map((row) => ({
    collectionCase: mapCollectionCaseRow(row),
    loan: loanMap.get(row.loan_id) ?? null,
    borrower: borrowerMap.get(row.borrower_id) ?? null,
    delinquencyEpisode: episodeMap.get(row.delinquency_episode_id) ?? null,
    assignedAgent: row.assigned_agent_id
      ? agentMap.get(row.assigned_agent_id) ?? null
      : null,
  }));

  return {
    ok: true,
    data: {
      cases: items,
      summary: summarizeCases(summaryRows),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages,
      },
    },
  };
}

export async function createCollectionCase(
  supabase: SupabaseClient,
  context: AuthUserContext,
  input: CreateCollectionCaseInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ collectionCase: CollectionCaseDto }>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "collections:manage")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to create collection cases",
    };
  }

  const { data: epData, error: epError } = await supabase
    .from("delinquency_episodes")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", input.delinquencyEpisodeId)
    .maybeSingle();

  if (epError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify delinquency episode",
    };
  }

  if (!epData) {
    return {
      ok: false,
      status: 404,
      error: "Delinquency episode not found in this institution",
    };
  }

  const episode = epData as DelinquencyRow;
  if (episode.status !== "active" && episode.status !== "escalated") {
    return {
      ok: false,
      status: 400,
      error: `Collection cases can only be opened for active or escalated delinquency episodes (current: "${episode.status}")`,
    };
  }

  // Prevent duplicate active cases for the same episode or loan
  const { data: existingCases } = await supabase
    .from("collection_cases")
    .select("id, case_number, status")
    .eq("institution_id", context.institutionId)
    .or(
      `delinquency_episode_id.eq.${episode.id},loan_id.eq.${episode.loan_id}`
    )
    .not("status", "in", "(resolved,closed)")
    .limit(1);

  if (existingCases && existingCases.length > 0) {
    return {
      ok: false,
      status: 409,
      error: `An open collection case (${(existingCases[0] as { case_number: string }).case_number}) already exists for this loan or delinquency episode`,
    };
  }

  if (input.assignedAgentId) {
    const { data: agentMember } = await supabase
      .from("institution_memberships")
      .select("id")
      .eq("institution_id", context.institutionId)
      .eq("user_id", input.assignedAgentId)
      .eq("role", "agent")
      .eq("status", "active")
      .maybeSingle();

    if (!agentMember) {
      return {
        ok: false,
        status: 400,
        error:
          "Assigned agent must hold an active agent membership in this institution",
      };
    }
  }

  const caseNumber = input.caseNumber ?? generateCaseNumber(episode.id);
  const todayUtc = new Date().toISOString().slice(0, 10);
  const priorityEval = computeCollectionPriority({
    dpd: episode.dpd,
    totalOverduePaise: toBigIntPaise(episode.total_overdue_paise),
    principalPaise: BigInt(0),
    missedInstallments: episode.missed_installments,
    brokenPromisesCount: 0,
    pendingPromisesCount: 0,
    nearestPendingPromiseDate: null,
    confirmedPaymentsCount: 0,
    failedOrReversedPaymentsCount: 0,
    lastConfirmedPaymentDate: episode.last_payment_date,
    caseStatus: input.status,
    episodeStatus: episode.status,
    reopenedCount: episode.reopened_count,
    hasDisputeOrHardshipOutcome: false,
    asOfDate: todayUtc,
  });

  const { data: inserted, error: insertError } = await supabase
    .from("collection_cases")
    .insert({
      institution_id: context.institutionId,
      case_number: caseNumber,
      loan_id: episode.loan_id,
      borrower_id: episode.borrower_id,
      delinquency_episode_id: episode.id,
      assigned_agent_id: null,
      status: input.status,
      priority_score: priorityEval.priorityScore,
      priority_category: priorityEval.priorityCategory,
      priority_factors: priorityEval.factors,
      scoring_version: priorityEval.scoringVersion,
      recommended_action: priorityEval.recommendedAction,
      dpd_snapshot: episode.dpd,
      overdue_paise_snapshot: String(episode.total_overdue_paise),
      next_follow_up_at: input.nextFollowUpAt ?? null,
      resolution_notes: input.resolutionNotes ?? null,
      created_by: context.userId,
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    const isConflict = insertError?.code === "23505";
    return {
      ok: false,
      status: isConflict ? 409 : 400,
      error: isConflict
        ? "A conflicting open collection case or case number already exists"
        : insertError?.message ?? "Failed to create collection case",
    };
  }

  let caseRow = inserted as CaseRow;

  await recordCollectionStateHistory({
    institutionId: context.institutionId,
    entityType: "collection_case",
    entityId: caseRow.id,
    previousState: null,
    newState: caseRow.status,
    reason: "Collection case opened from active delinquency episode",
    changedBy: context.userId,
    metadata: {
      caseNumber: caseRow.case_number,
      delinquencyEpisodeId: caseRow.delinquency_episode_id,
      dpdSnapshot: caseRow.dpd_snapshot,
      overduePaiseSnapshot: String(caseRow.overdue_paise_snapshot),
    },
  });

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "collection_case.created",
    targetTable: "collection_cases",
    targetId: caseRow.id,
    summary: `Opened collection case ${caseRow.case_number}`,
    metadata: {
      loanId: caseRow.loan_id,
      borrowerId: caseRow.borrower_id,
      delinquencyEpisodeId: caseRow.delinquency_episode_id,
      priorityScore: caseRow.priority_score,
      priorityCategory: caseRow.priority_category,
    },
    ...auditMeta,
  });

  if (input.assignedAgentId) {
    const { error: assignErr } = await supabase.rpc("assign_collection_case", {
      p_institution_id: context.institutionId,
      p_case_id: caseRow.id,
      p_to_agent_id: input.assignedAgentId,
      p_actor_user_id: context.userId,
      p_reason: "Initial case assignment at creation",
    });

    if (assignErr) {
      return {
        ok: false,
        status: 400,
        error: `Case created (${caseRow.case_number}) but agent assignment failed: ${assignErr.message}`,
      };
    }

    caseRow = { ...caseRow, assigned_agent_id: input.assignedAgentId };
  }

  return {
    ok: true,
    data: { collectionCase: mapCollectionCaseRow(caseRow) },
  };
}

export async function getCollectionCaseDetails(
  supabase: SupabaseClient,
  context: AuthUserContext,
  caseId: string
): Promise<ServiceResult<CollectionCaseDetailDto>> {
  if (!context.institutionId || !canReadCases(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access collection case details",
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
      error: "Failed to load collection case details",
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

  const [
    loanRes,
    borrowerRes,
    episodeRes,
    agentRes,
    activitiesRes,
    promisesRes,
    assignmentsRes,
    historyRes,
  ] = await Promise.all([
    supabase
      .from("loan_accounts")
      .select(
        "id, loan_account_number, product_type, status, outstanding_principal_paise"
      )
      .eq("institution_id", context.institutionId)
      .eq("id", caseRow.loan_id)
      .maybeSingle(),
    supabase
      .from("borrower_accounts")
      .select("id, customer_ref_no, full_name, phone, status")
      .eq("institution_id", context.institutionId)
      .eq("id", caseRow.borrower_id)
      .maybeSingle(),
    supabase
      .from("delinquency_episodes")
      .select(
        "id, start_date, dpd, total_overdue_paise, missed_installments, last_payment_date, status"
      )
      .eq("institution_id", context.institutionId)
      .eq("id", caseRow.delinquency_episode_id)
      .maybeSingle(),
    caseRow.assigned_agent_id
      ? supabase
          .from("user_profiles")
          .select("id, full_name, email")
          .eq("id", caseRow.assigned_agent_id)
          .maybeSingle()
      : Promise.resolve({ data: null as ProfileRow | null }),
    supabase
      .from("collection_activities")
      .select("*")
      .eq("institution_id", context.institutionId)
      .eq("case_id", caseRow.id)
      .order("contacted_at", { ascending: false })
      .limit(50),
    supabase
      .from("collection_promises")
      .select("*")
      .eq("institution_id", context.institutionId)
      .eq("case_id", caseRow.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("collection_case_assignments")
      .select("*")
      .eq("institution_id", context.institutionId)
      .eq("case_id", caseRow.id)
      .order("assigned_at", { ascending: false })
      .limit(50),
    supabase
      .from("account_state_history")
      .select("*")
      .eq("institution_id", context.institutionId)
      .eq("entity_type", "collection_case")
      .eq("entity_id", caseRow.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const loanRow = loanRes.data as LoanRow | null;
  const borrowerRow = borrowerRes.data as BorrowerRow | null;
  const episodeRow = episodeRes.data as DelinquencyRow | null;
  const agentProfile = agentRes.data as Pick<
    ProfileRow,
    "id" | "full_name" | "email"
  > | null;
  const activityRows = (activitiesRes.data ?? []) as ActivityRow[];
  const promiseRows = (promisesRes.data ?? []) as PromiseRow[];
  const assignmentRows = (assignmentsRes.data ?? []) as AssignmentRow[];
  const historyRows = (historyRes.data ?? []) as StateHistoryRow[];

  return {
    ok: true,
    data: {
      collectionCase: mapCollectionCaseRow(caseRow),
      loan: loanRow ? mapLoanSummary(loanRow) : null,
      borrower: borrowerRow ? mapBorrowerSummary(borrowerRow) : null,
      delinquencyEpisode: episodeRow ? mapEpisodeSummary(episodeRow) : null,
      assignedAgent: agentProfile
        ? {
            userId: agentProfile.id,
            fullName: agentProfile.full_name,
            email: agentProfile.email,
          }
        : null,
      recentActivities: activityRows.map(
        (a): CollectionActivityDto => ({
          id: a.id,
          institutionId: a.institution_id,
          caseId: a.case_id,
          loanId: a.loan_id,
          borrowerId: a.borrower_id,
          actorUserId: a.actor_user_id,
          activityType: a.activity_type,
          outcome: a.outcome,
          borrowerResponse: a.borrower_response,
          notes: a.notes,
          contactedAt: a.contacted_at,
          nextFollowUpAt: a.next_follow_up_at,
          correctsActivityId: a.corrects_activity_id,
          createdAt: a.created_at,
        })
      ),
      promises: promiseRows.map(
        (p): CollectionPromiseDto => ({
          id: p.id,
          institutionId: p.institution_id,
          caseId: p.case_id,
          loanId: p.loan_id,
          borrowerId: p.borrower_id,
          promisedAmountPaise: String(p.promised_amount_paise),
          fulfilledAmountPaise: String(p.fulfilled_amount_paise),
          promisedDate: p.promised_date,
          status: p.status,
          followUpAction: p.follow_up_action,
          recordedBy: p.recorded_by,
          reviewedBy: p.reviewed_by,
          reviewedAt: p.reviewed_at,
          createdAt: p.created_at,
          updatedAt: p.updated_at,
        })
      ),
      assignmentHistory: assignmentRows.map(
        (asg): CollectionCaseAssignmentDto => ({
          id: asg.id,
          caseId: asg.case_id,
          fromAgentId: asg.from_agent_id,
          toAgentId: asg.to_agent_id,
          assignedBy: asg.assigned_by,
          reason: asg.reason,
          assignedAt: asg.assigned_at,
        })
      ),
      stateHistory: historyRows.map(
        (h): CollectionStateHistoryDto => ({
          id: h.id,
          previousState: h.previous_state,
          newState: h.new_state,
          reason: h.reason,
          changedBy: h.changed_by,
          createdAt: h.created_at,
        })
      ),
    },
  };
}

export async function updateCollectionCase(
  supabase: SupabaseClient,
  context: AuthUserContext,
  caseId: string,
  input: UpdateCollectionCaseInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ collectionCase: CollectionCaseDto }>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "collections:manage")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to update collection cases",
    };
  }

  const { data: existingData, error: lookupError } = await supabase
    .from("collection_cases")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", caseId)
    .maybeSingle();

  if (lookupError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify collection case",
    };
  }

  if (!existingData) {
    return {
      ok: false,
      status: 404,
      error: "Collection case not found",
    };
  }

  const existing = existingData as CaseRow;

  if (input.status !== undefined) {
    let hasOpenDelinquency = false;
    if (input.status === "resolved") {
      const { data: openDelinq } = await supabase
        .from("delinquency_episodes")
        .select("id")
        .eq("institution_id", context.institutionId)
        .eq("loan_id", existing.loan_id)
        .in("status", ["active", "escalated"])
        .limit(1);

      hasOpenDelinquency = Boolean(openDelinq && openDelinq.length > 0);
    }

    const transition = validateCollectionCaseTransition({
      currentStatus: existing.status,
      nextStatus: input.status,
      hasOpenDelinquency,
    });
    if (!transition.ok) {
      return {
        ok: false,
        status: 400,
        error: transition.error,
      };
    }
  }

  const updatePayload: Record<string, unknown> = {};
  if (input.status !== undefined) updatePayload.status = input.status;
  if (input.nextFollowUpAt !== undefined) {
    updatePayload.next_follow_up_at = input.nextFollowUpAt;
  }
  if (input.resolutionNotes !== undefined) {
    updatePayload.resolution_notes = input.resolutionNotes;
  }

  const { data: updated, error: updateError } = await supabase
    .from("collection_cases")
    .update(updatePayload)
    .eq("institution_id", context.institutionId)
    .eq("id", existing.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return {
      ok: false,
      status: 400,
      error: updateError?.message ?? "Failed to update collection case",
    };
  }

  const updatedRow = updated as CaseRow;

  if (input.status !== undefined && input.status !== existing.status) {
    await recordCollectionStateHistory({
      institutionId: context.institutionId,
      entityType: "collection_case",
      entityId: updatedRow.id,
      previousState: existing.status,
      newState: updatedRow.status,
      reason: input.reason ?? "Collection case status updated",
      changedBy: context.userId,
    });
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "collection_case.updated",
    targetTable: "collection_cases",
    targetId: updatedRow.id,
    summary: `Updated collection case ${updatedRow.case_number}`,
    metadata: {
      updatedFields: Object.keys(updatePayload),
      previousStatus: existing.status,
      newStatus: updatedRow.status,
      reason: input.reason ?? null,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: { collectionCase: mapCollectionCaseRow(updatedRow) },
  };
}

export async function reopenCollectionCase(
  supabase: SupabaseClient,
  context: AuthUserContext,
  caseId: string,
  input: ReopenCollectionCaseInput
): Promise<ServiceResult<ReopenCollectionCaseResultDto>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "collections:manage")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to reopen collection cases",
    };
  }

  const { data, error } = await supabase.rpc("reopen_collection_case", {
    p_institution_id: context.institutionId,
    p_case_id: caseId,
    p_actor_user_id: context.userId,
    p_reason: input.reason,
  });

  if (error) {
    const msg = error.message;
    const lower = msg.toLowerCase();
    const status = lower.includes("access denied")
      ? 403
      : lower.includes("not found")
        ? 404
        : 400;
    return { ok: false, status, error: msg };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return {
      ok: false,
      status: 500,
      error: "Collection case reopen returned no result",
    };
  }

  return {
    ok: true,
    data: {
      caseId: String(row.case_id),
      previousStatus: row.previous_status as CollectionCaseStatus,
      newStatus: row.new_status as CollectionCaseStatus,
    },
  };
}
