import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUserContext } from "@/types/auth";
import type { Database } from "@/types/database";
import { toBigIntPaise } from "@/types/phase2";
import { recordAuditEvent } from "@/lib/auth/audit";
import { hasPermission } from "@/lib/auth/rbac";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  escapePostgrestSearchTerm,
  type RequestAuditMeta,
  type ServiceResult,
} from "@/features/borrowers";
import { decideEpisodeAction, evaluateLoanDelinquency } from "./engine";
import type {
  DelinquencyBorrowerSummaryDto,
  DelinquencyDetailDto,
  DelinquencyEpisodeDto,
  DelinquencyListItemDto,
  DelinquencyListResponseDto,
  DelinquencyLoanSummaryDto,
  DelinquencyOverdueInstallmentDto,
  DelinquencyStateHistoryDto,
  DpdBucketSummaryDto,
  RecalculateDelinquencyResultDto,
} from "./types";
import {
  validateManualDelinquencyTransition,
  type ListDelinquencyQuery,
  type RecalculateDelinquencyInput,
  type UpdateDelinquencyStatusInput,
} from "./validation";

type DelinquencyRow =
  Database["public"]["Tables"]["delinquency_episodes"]["Row"];
type LoanRow = Database["public"]["Tables"]["loan_accounts"]["Row"];
type BorrowerRow = Database["public"]["Tables"]["borrower_accounts"]["Row"];
type ScheduleRow =
  Database["public"]["Tables"]["loan_repayment_schedule"]["Row"];
type PaymentRow = Database["public"]["Tables"]["loan_payments"]["Row"];
type StateHistoryRow =
  Database["public"]["Tables"]["account_state_history"]["Row"];

function canReadDelinquency(context: AuthUserContext): boolean {
  return (
    hasPermission(context.role, "delinquency:read_all") ||
    hasPermission(context.role, "delinquency:read_assigned") ||
    hasPermission(context.role, "delinquency:read_own")
  );
}

function mapEpisodeRow(row: DelinquencyRow): DelinquencyEpisodeDto {
  return {
    id: row.id,
    institutionId: row.institution_id,
    loanId: row.loan_id,
    borrowerId: row.borrower_id,
    startDate: row.start_date,
    dpd: row.dpd,
    totalOverduePaise: String(row.total_overdue_paise),
    missedInstallments: row.missed_installments,
    lastPaymentDate: row.last_payment_date,
    status: row.status,
    resolutionDate: row.resolution_date,
    reopenedCount: row.reopened_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLoanSummary(row: LoanRow): DelinquencyLoanSummaryDto {
  return {
    id: row.id,
    loanAccountNumber: row.loan_account_number,
    productType: row.product_type,
    status: row.status,
    outstandingPrincipalPaise: String(row.outstanding_principal_paise),
  };
}

function mapBorrowerSummary(row: BorrowerRow): DelinquencyBorrowerSummaryDto {
  return {
    id: row.id,
    customerRefNo: row.customer_ref_no,
    fullName: row.full_name,
    phone: row.phone,
    status: row.status,
  };
}

async function recordStateHistory(
  adminClient: SupabaseClient,
  params: {
    institutionId: string;
    entityType: "delinquency_episode" | "loan_repayment_schedule";
    entityId: string;
    previousState: string | null;
    newState: string;
    reason: string;
    changedBy: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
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
    console.error("Failed to record delinquency state history:", error.message);
  }
}

function summarizeEpisodes(rows: DelinquencyRow[]): {
  activeCount: number;
  escalatedCount: number;
  resolvedCount: number;
  closedCount: number;
  totalOverduePaise: string;
  buckets: DpdBucketSummaryDto;
} {
  let activeCount = 0;
  let escalatedCount = 0;
  let resolvedCount = 0;
  let closedCount = 0;
  let totalOverdue = BigInt(0);

  const buckets: DpdBucketSummaryDto = {
    dpd1To30Count: 0,
    dpd31To60Count: 0,
    dpd61To90Count: 0,
    dpd90PlusCount: 0,
  };

  for (const row of rows) {
    switch (row.status) {
      case "active":
        activeCount++;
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

    if (row.status === "active" || row.status === "escalated") {
      totalOverdue += toBigIntPaise(row.total_overdue_paise);
      if (row.dpd >= 1 && row.dpd <= 30) {
        buckets.dpd1To30Count++;
      } else if (row.dpd >= 31 && row.dpd <= 60) {
        buckets.dpd31To60Count++;
      } else if (row.dpd >= 61 && row.dpd <= 90) {
        buckets.dpd61To90Count++;
      } else if (row.dpd > 90) {
        buckets.dpd90PlusCount++;
      }
    }
  }

  return {
    activeCount,
    escalatedCount,
    resolvedCount,
    closedCount,
    totalOverduePaise: totalOverdue.toString(),
    buckets,
  };
}

export async function listDelinquencyEpisodes(
  supabase: SupabaseClient,
  context: AuthUserContext,
  query: ListDelinquencyQuery
): Promise<ServiceResult<DelinquencyListResponseDto>> {
  if (!context.institutionId || !canReadDelinquency(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access delinquency episodes",
    };
  }

  let matchedLoanIds: string[] | null = null;
  let matchedBorrowerIds: string[] | null = null;

  if (query.search) {
    const escaped = escapePostgrestSearchTerm(query.search);
    const pattern = `%${escaped}%`;

    const [loanMatches, borrowerMatches] = await Promise.all([
      supabase
        .from("loan_accounts")
        .select("id")
        .eq("institution_id", context.institutionId)
        .ilike("loan_account_number", pattern)
        .limit(100),
      supabase
        .from("borrower_accounts")
        .select("id")
        .eq("institution_id", context.institutionId)
        .or(`full_name.ilike.${pattern},customer_ref_no.ilike.${pattern}`)
        .limit(100),
    ]);

    matchedLoanIds = ((loanMatches.data ?? []) as Array<{ id: string }>).map(
      (r) => r.id
    );
    matchedBorrowerIds = (
      (borrowerMatches.data ?? []) as Array<{ id: string }>
    ).map((r) => r.id);

    if (matchedLoanIds.length === 0 && matchedBorrowerIds.length === 0) {
      return {
        ok: true,
        data: {
          episodes: [],
          summary: summarizeEpisodes([]),
          pagination: {
            page: query.page,
            pageSize: query.pageSize,
            total: 0,
            totalPages: 0,
          },
        },
      };
    }
  }

  const offset = (query.page - 1) * query.pageSize;
  let dbQuery = supabase
    .from("delinquency_episodes")
    .select("*", { count: "exact" })
    .eq("institution_id", context.institutionId)
    .order("dpd", { ascending: false })
    .order("updated_at", { ascending: false })
    .range(offset, offset + query.pageSize - 1);

  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  }
  if (query.loanId) {
    dbQuery = dbQuery.eq("loan_id", query.loanId);
  }
  if (query.borrowerId) {
    dbQuery = dbQuery.eq("borrower_id", query.borrowerId);
  }
  if (query.minDpd !== undefined) {
    dbQuery = dbQuery.gte("dpd", query.minDpd);
  }

  if (matchedLoanIds && matchedBorrowerIds) {
    const orFilters: string[] = [];
    if (matchedLoanIds.length > 0) {
      orFilters.push(`loan_id.in.(${matchedLoanIds.join(",")})`);
    }
    if (matchedBorrowerIds.length > 0) {
      orFilters.push(`borrower_id.in.(${matchedBorrowerIds.join(",")})`);
    }
    dbQuery = dbQuery.or(orFilters.join(","));
  }

  const [listRes, summaryRes] = await Promise.all([
    dbQuery,
    supabase
      .from("delinquency_episodes")
      .select("status, dpd, total_overdue_paise")
      .eq("institution_id", context.institutionId),
  ]);

  if (listRes.error) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load delinquency episodes",
    };
  }

  const rows = (listRes.data ?? []) as DelinquencyRow[];
  const total = listRes.count ?? rows.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);
  const summaryRows = ((summaryRes.data ?? rows) as DelinquencyRow[]) ?? rows;

  if (rows.length === 0) {
    return {
      ok: true,
      data: {
        episodes: [],
        summary: summarizeEpisodes(summaryRows),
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

  const [loansRes, borrowersRes] = await Promise.all([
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
  ]);

  const loanMap = new Map<string, DelinquencyLoanSummaryDto>();
  for (const l of (loansRes.data ?? []) as LoanRow[]) {
    loanMap.set(l.id, mapLoanSummary(l));
  }

  const borrowerMap = new Map<string, DelinquencyBorrowerSummaryDto>();
  for (const b of (borrowersRes.data ?? []) as BorrowerRow[]) {
    borrowerMap.set(b.id, mapBorrowerSummary(b));
  }

  const items: DelinquencyListItemDto[] = rows.map((row) => ({
    episode: mapEpisodeRow(row),
    loan: loanMap.get(row.loan_id) ?? null,
    borrower: borrowerMap.get(row.borrower_id) ?? null,
  }));

  return {
    ok: true,
    data: {
      episodes: items,
      summary: summarizeEpisodes(summaryRows),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages,
      },
    },
  };
}

export async function getDelinquencyEpisodeDetails(
  supabase: SupabaseClient,
  context: AuthUserContext,
  episodeId: string
): Promise<ServiceResult<DelinquencyDetailDto>> {
  if (!context.institutionId || !canReadDelinquency(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access delinquency details",
    };
  }

  const { data: epData, error: epError } = await supabase
    .from("delinquency_episodes")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", episodeId)
    .maybeSingle();

  if (epError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load delinquency episode",
    };
  }

  if (!epData) {
    return {
      ok: false,
      status: 404,
      error: "Delinquency episode not found",
    };
  }

  const epRow = epData as DelinquencyRow;

  const [loanRes, borrowerRes, scheduleRes, historyRes] = await Promise.all([
    supabase
      .from("loan_accounts")
      .select(
        "id, loan_account_number, product_type, status, outstanding_principal_paise"
      )
      .eq("institution_id", context.institutionId)
      .eq("id", epRow.loan_id)
      .maybeSingle(),
    supabase
      .from("borrower_accounts")
      .select("id, customer_ref_no, full_name, phone, status")
      .eq("institution_id", context.institutionId)
      .eq("id", epRow.borrower_id)
      .maybeSingle(),
    supabase
      .from("loan_repayment_schedule")
      .select(
        "id, installment_number, due_date, emi_amount_paise, paid_amount_paise, outstanding_amount_paise, status"
      )
      .eq("institution_id", context.institutionId)
      .eq("loan_id", epRow.loan_id)
      .in("status", ["overdue", "partially_paid", "due"])
      .order("installment_number", { ascending: true }),
    context.role === "borrower"
      ? Promise.resolve({ data: [] as StateHistoryRow[] })
      : supabase
          .from("account_state_history")
          .select("*")
          .eq("institution_id", context.institutionId)
          .eq("entity_type", "delinquency_episode")
          .eq("entity_id", epRow.id)
          .order("created_at", { ascending: false })
          .limit(50),
  ]);

  const loanRow = loanRes.data as LoanRow | null;
  const borrowerRow = borrowerRes.data as BorrowerRow | null;
  const schedRows = (scheduleRes.data ?? []) as ScheduleRow[];
  const historyRows = (historyRes.data ?? []) as StateHistoryRow[];

  return {
    ok: true,
    data: {
      episode: mapEpisodeRow(epRow),
      loan: loanRow ? mapLoanSummary(loanRow) : null,
      borrower: borrowerRow ? mapBorrowerSummary(borrowerRow) : null,
      overdueInstallments: schedRows.map(
        (s): DelinquencyOverdueInstallmentDto => ({
          id: s.id,
          installmentNumber: s.installment_number,
          dueDate: s.due_date,
          emiAmountPaise: String(s.emi_amount_paise),
          paidAmountPaise: String(s.paid_amount_paise),
          outstandingAmountPaise: String(s.outstanding_amount_paise),
          status: s.status,
        })
      ),
      stateHistory: historyRows.map(
        (h): DelinquencyStateHistoryDto => ({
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

export async function updateDelinquencyEpisodeStatus(
  supabase: SupabaseClient,
  context: AuthUserContext,
  episodeId: string,
  input: UpdateDelinquencyStatusInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ episode: DelinquencyEpisodeDto }>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "delinquency:manage")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to update delinquency episodes",
    };
  }

  const { data: existingData, error: lookupError } = await supabase
    .from("delinquency_episodes")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", episodeId)
    .maybeSingle();

  if (lookupError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify delinquency episode",
    };
  }

  if (!existingData) {
    return {
      ok: false,
      status: 404,
      error: "Delinquency episode not found",
    };
  }

  const existing = existingData as DelinquencyRow;
  const check = validateManualDelinquencyTransition({
    currentStatus: existing.status,
    nextStatus: input.status,
    totalOverduePaise: toBigIntPaise(existing.total_overdue_paise),
  });
  if (!check.ok) {
    return {
      ok: false,
      status: 400,
      error: check.error,
    };
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return {
      ok: false,
      status: 503,
      error: "Administrative service unavailable for delinquency update",
    };
  }

  const updatePayload: Record<string, unknown> = {
    status: input.status,
  };
  if (input.status === "closed") {
    updatePayload.resolution_date =
      input.resolutionDate ??
      existing.resolution_date ??
      new Date().toISOString().slice(0, 10);
  }

  const { data: updated, error: updateError } = await adminClient
    .from("delinquency_episodes")
    .update(updatePayload)
    .eq("institution_id", context.institutionId)
    .eq("id", existing.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return {
      ok: false,
      status: 400,
      error: updateError?.message ?? "Failed to update delinquency episode",
    };
  }

  const updatedRow = updated as DelinquencyRow;

  if (updatedRow.status !== existing.status) {
    await recordStateHistory(adminClient, {
      institutionId: context.institutionId,
      entityType: "delinquency_episode",
      entityId: updatedRow.id,
      previousState: existing.status,
      newState: updatedRow.status,
      reason: input.reason,
      changedBy: context.userId,
    });
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "delinquency.status_updated",
    targetTable: "delinquency_episodes",
    targetId: updatedRow.id,
    summary: `Updated delinquency episode from ${existing.status} to ${updatedRow.status}`,
    metadata: {
      loanId: updatedRow.loan_id,
      previousStatus: existing.status,
      newStatus: updatedRow.status,
      reason: input.reason,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: { episode: mapEpisodeRow(updatedRow) },
  };
}

export async function recalculateDelinquency(
  supabase: SupabaseClient,
  context: AuthUserContext,
  input: RecalculateDelinquencyInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<RecalculateDelinquencyResultDto>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "delinquency:manage")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to recalculate delinquency",
    };
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return {
      ok: false,
      status: 503,
      error: "Administrative service unavailable for delinquency recalculation",
    };
  }

  const asOfDate = input.asOfDate ?? new Date().toISOString().slice(0, 10);

  let loansQuery = supabase
    .from("loan_accounts")
    .select("id, institution_id, borrower_id, status")
    .eq("institution_id", context.institutionId);

  if (input.loanId) {
    loansQuery = loansQuery.eq("id", input.loanId);
  }

  const { data: loanData, error: loanError } = await loansQuery;
  if (loanError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load loan accounts for delinquency recalculation",
    };
  }

  const loans = (loanData ?? []) as Array<
    Pick<LoanRow, "id" | "institution_id" | "borrower_id" | "status">
  >;

  if (input.loanId && loans.length === 0) {
    return {
      ok: false,
      status: 404,
      error: "Loan account not found in this institution",
    };
  }

  if (loans.length === 0) {
    return {
      ok: true,
      data: {
        asOfDate,
        loansEvaluated: 0,
        scheduleRowsUpdated: 0,
        episodesCreated: 0,
        episodesUpdated: 0,
        episodesReopened: 0,
        episodesResolved: 0,
        episodesClosed: 0,
        episodes: [],
      },
    };
  }

  const loanIds = loans.map((l) => l.id);

  const [schedulesRes, paymentsRes, episodesRes] = await Promise.all([
    supabase
      .from("loan_repayment_schedule")
      .select("id, loan_id, due_date, outstanding_amount_paise, status")
      .eq("institution_id", context.institutionId)
      .in("loan_id", loanIds)
      .order("installment_number", { ascending: true }),
    supabase
      .from("loan_payments")
      .select("loan_id, payment_date")
      .eq("institution_id", context.institutionId)
      .in("loan_id", loanIds)
      .eq("status", "confirmed")
      .order("payment_date", { ascending: false }),
    supabase
      .from("delinquency_episodes")
      .select("*")
      .eq("institution_id", context.institutionId)
      .in("loan_id", loanIds)
      .order("created_at", { ascending: false }),
  ]);

  const schedulesByLoan = new Map<string, ScheduleRow[]>();
  for (const s of (schedulesRes.data ?? []) as ScheduleRow[]) {
    const arr = schedulesByLoan.get(s.loan_id) ?? [];
    arr.push(s);
    schedulesByLoan.set(s.loan_id, arr);
  }

  const lastPaymentByLoan = new Map<string, string>();
  for (const p of (paymentsRes.data ?? []) as Pick<
    PaymentRow,
    "loan_id" | "payment_date"
  >[]) {
    const existing = lastPaymentByLoan.get(p.loan_id);
    if (!existing || p.payment_date > existing) {
      lastPaymentByLoan.set(p.loan_id, p.payment_date);
    }
  }

  const episodesByLoan = new Map<string, DelinquencyRow[]>();
  for (const ep of (episodesRes.data ?? []) as DelinquencyRow[]) {
    const arr = episodesByLoan.get(ep.loan_id) ?? [];
    arr.push(ep);
    episodesByLoan.set(ep.loan_id, arr);
  }

  let scheduleRowsUpdated = 0;
  let episodesCreated = 0;
  let episodesUpdated = 0;
  let episodesReopened = 0;
  let episodesResolved = 0;
  let episodesClosed = 0;
  const touchedEpisodes: DelinquencyEpisodeDto[] = [];

  for (const loan of loans) {
    const loanSchedules = schedulesByLoan.get(loan.id) ?? [];
    const loanEpisodes = episodesByLoan.get(loan.id) ?? [];

    const evaluation = evaluateLoanDelinquency({
      loanStatus: loan.status,
      scheduleRows: loanSchedules.map((s) => ({
        id: s.id,
        dueDate: s.due_date,
        outstandingAmountPaise: toBigIntPaise(s.outstanding_amount_paise),
        status: s.status,
      })),
      lastConfirmedPaymentDate: lastPaymentByLoan.get(loan.id) ?? null,
      asOfDate,
    });

    for (const change of evaluation.scheduleStatusChanges) {
      const { error: schedUpdateErr } = await adminClient
        .from("loan_repayment_schedule")
        .update({ status: change.nextStatus })
        .eq("institution_id", context.institutionId)
        .eq("id", change.scheduleId);

      if (!schedUpdateErr) {
        scheduleRowsUpdated++;
        await recordStateHistory(adminClient, {
          institutionId: context.institutionId,
          entityType: "loan_repayment_schedule",
          entityId: change.scheduleId,
          previousState: change.previousStatus,
          newState: change.nextStatus,
          reason: `Schedule installment status synchronized as of ${asOfDate}`,
          changedBy: context.userId,
          metadata: { asOfDate, loanId: loan.id },
        });
      }
    }

    const openEp =
      loanEpisodes.find(
        (ep) => ep.status === "active" || ep.status === "escalated"
      ) ?? null;
    const latestResolvedEp =
      loanEpisodes.find((ep) => ep.status === "resolved") ?? null;

    const action = decideEpisodeAction({
      evaluation,
      openEpisode: openEp
        ? {
            id: openEp.id,
            status: openEp.status as "active" | "escalated",
            startDate: openEp.start_date,
            dpd: openEp.dpd,
            totalOverduePaise: toBigIntPaise(openEp.total_overdue_paise),
            missedInstallments: openEp.missed_installments,
            lastPaymentDate: openEp.last_payment_date,
          }
        : null,
      latestResolvedEpisode: latestResolvedEp
        ? {
            id: latestResolvedEp.id,
            startDate: latestResolvedEp.start_date,
            resolutionDate: latestResolvedEp.resolution_date,
            reopenedCount: latestResolvedEp.reopened_count,
          }
        : null,
      loanStatus: loan.status,
      asOfDate,
    });

    if (action.type === "create_new") {
      const { data: created, error: createErr } = await adminClient
        .from("delinquency_episodes")
        .insert({
          institution_id: context.institutionId,
          loan_id: loan.id,
          borrower_id: loan.borrower_id,
          start_date: action.startDate,
          dpd: action.dpd,
          total_overdue_paise: action.totalOverduePaise.toString(),
          missed_installments: action.missedInstallments,
          last_payment_date: action.lastPaymentDate,
          status: "active",
          resolution_date: null,
          reopened_count: 0,
        })
        .select("*")
        .single();

      if (!createErr && created) {
        const createdRow = created as DelinquencyRow;
        episodesCreated++;
        touchedEpisodes.push(mapEpisodeRow(createdRow));
        await recordStateHistory(adminClient, {
          institutionId: context.institutionId,
          entityType: "delinquency_episode",
          entityId: createdRow.id,
          previousState: null,
          newState: "active",
          reason: `Detected overdue installments as of ${asOfDate}`,
          changedBy: context.userId,
          metadata: {
            dpd: action.dpd,
            totalOverduePaise: action.totalOverduePaise.toString(),
            missedInstallments: action.missedInstallments,
          },
        });
      }
    } else if (action.type === "update_open" && action.changed) {
      const { data: updated, error: updateErr } = await adminClient
        .from("delinquency_episodes")
        .update({
          start_date: action.startDate,
          dpd: action.dpd,
          total_overdue_paise: action.totalOverduePaise.toString(),
          missed_installments: action.missedInstallments,
          last_payment_date: action.lastPaymentDate,
          resolution_date: null,
        })
        .eq("institution_id", context.institutionId)
        .eq("id", action.episodeId)
        .select("*")
        .single();

      if (!updateErr && updated) {
        episodesUpdated++;
        touchedEpisodes.push(mapEpisodeRow(updated as DelinquencyRow));
      }
    } else if (action.type === "reopen_resolved") {
      const { data: reopened, error: reopenErr } = await adminClient
        .from("delinquency_episodes")
        .update({
          status: "active",
          resolution_date: null,
          start_date: action.startDate,
          dpd: action.dpd,
          total_overdue_paise: action.totalOverduePaise.toString(),
          missed_installments: action.missedInstallments,
          last_payment_date: action.lastPaymentDate,
          reopened_count: action.reopenedCount,
        })
        .eq("institution_id", context.institutionId)
        .eq("id", action.episodeId)
        .select("*")
        .single();

      if (!reopenErr && reopened) {
        const reopenedRow = reopened as DelinquencyRow;
        episodesReopened++;
        touchedEpisodes.push(mapEpisodeRow(reopenedRow));
        await recordStateHistory(adminClient, {
          institutionId: context.institutionId,
          entityType: "delinquency_episode",
          entityId: reopenedRow.id,
          previousState: "resolved",
          newState: "active",
          reason: `Reopened delinquency episode due to overdue balance as of ${asOfDate}`,
          changedBy: context.userId,
          metadata: {
            previousResolutionDate: action.previousResolutionDate,
            reopenedCount: action.reopenedCount,
            dpd: action.dpd,
            totalOverduePaise: action.totalOverduePaise.toString(),
          },
        });
      }
    } else if (action.type === "resolve_open" || action.type === "close_open") {
      const nextStatus = action.type === "close_open" ? "closed" : "resolved";
      const { data: closedOrResolved, error: resErr } = await adminClient
        .from("delinquency_episodes")
        .update({
          status: nextStatus,
          resolution_date: action.resolutionDate,
          dpd: 0,
          total_overdue_paise: "0",
          missed_installments: 0,
          last_payment_date: evaluation.lastPaymentDate,
        })
        .eq("institution_id", context.institutionId)
        .eq("id", action.episodeId)
        .select("*")
        .single();

      if (!resErr && closedOrResolved) {
        const row = closedOrResolved as DelinquencyRow;
        if (nextStatus === "closed") {
          episodesClosed++;
        } else {
          episodesResolved++;
        }
        touchedEpisodes.push(mapEpisodeRow(row));
        await recordStateHistory(adminClient, {
          institutionId: context.institutionId,
          entityType: "delinquency_episode",
          entityId: row.id,
          previousState: action.previousStatus,
          newState: nextStatus,
          reason:
            nextStatus === "closed"
              ? `Closed delinquency episode following loan terminal status (${loan.status})`
              : `All overdue installments cleared as of ${asOfDate}`,
          changedBy: context.userId,
          metadata: { resolutionDate: action.resolutionDate },
        });
      }
    }
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "delinquency.recalculated",
    targetTable: "delinquency_episodes",
    targetId: input.loanId ?? context.institutionId,
    summary: `Recalculated delinquency across ${loans.length} loan(s) as of ${asOfDate}`,
    metadata: {
      asOfDate,
      loanId: input.loanId ?? null,
      loansEvaluated: loans.length,
      scheduleRowsUpdated,
      episodesCreated,
      episodesUpdated,
      episodesReopened,
      episodesResolved,
      episodesClosed,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: {
      asOfDate,
      loansEvaluated: loans.length,
      scheduleRowsUpdated,
      episodesCreated,
      episodesUpdated,
      episodesReopened,
      episodesResolved,
      episodesClosed,
      episodes: touchedEpisodes,
    },
  };
}
