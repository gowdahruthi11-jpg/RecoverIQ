import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUserContext } from "@/types/auth";
import type { Database } from "@/types/database";
import { toBigIntPaise } from "@/types/phase2";
import { recordAuditEvent } from "@/lib/auth/audit";
import { hasPermission } from "@/lib/auth/rbac";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  BorrowerAccountDto,
  BorrowerAssignedAgentDto,
  BorrowerDelinquencySummaryDto,
  BorrowerDetailDto,
  BorrowerFinancialSummaryDto,
  BorrowerListItemDto,
  BorrowerListResponseDto,
  BorrowerLoanSummaryDto,
  BorrowerPaymentHistoryDto,
  BorrowerStateHistoryDto,
} from "./types";
import {
  escapePostgrestSearchTerm,
  type CreateBorrowerInput,
  type ListBorrowersQuery,
  type UpdateBorrowerInput,
} from "./validation";

type BorrowerRow = Database["public"]["Tables"]["borrower_accounts"]["Row"];
type LoanRow = Database["public"]["Tables"]["loan_accounts"]["Row"];
type PaymentRow = Database["public"]["Tables"]["loan_payments"]["Row"];
type DelinquencyRow = Database["public"]["Tables"]["delinquency_episodes"]["Row"];
type StateHistoryRow =
  Database["public"]["Tables"]["account_state_history"]["Row"];

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };

export interface RequestAuditMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

interface RawAssignmentWithAgent {
  id: string;
  borrower_account_id: string | null;
  borrower_user_id: string | null;
  agent_user_id: string | null;
  account_reference: string;
  created_at: string;
  agent_profile:
    | {
        full_name: string;
        email: string;
      }
    | Array<{
        full_name: string;
        email: string;
      }>
    | null;
}

function mapBorrowerRow(row: BorrowerRow): BorrowerAccountDto {
  return {
    id: row.id,
    institutionId: row.institution_id,
    portalUserId: row.portal_user_id,
    customerRefNo: row.customer_ref_no,
    fullName: row.full_name,
    phone: row.phone,
    email: row.email,
    address: row.address,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function canReadBorrowers(context: AuthUserContext): boolean {
  return (
    hasPermission(context.role, "borrowers:read_all") ||
    hasPermission(context.role, "borrowers:read_assigned") ||
    hasPermission(context.role, "borrowers:read_own")
  );
}

/**
 * Aggregates integer-paise borrower financial totals strictly with BigInt arithmetic.
 */
export function buildBorrowerFinancialSummary(params: {
  loans: Array<
    Pick<
      LoanRow,
      "id" | "status" | "principal_paise" | "outstanding_principal_paise"
    >
  >;
  delinquencies: Array<
    Pick<DelinquencyRow, "loan_id" | "status" | "dpd" | "total_overdue_paise">
  >;
  confirmedPayments: Array<Pick<PaymentRow, "amount_paise" | "status">>;
}): BorrowerFinancialSummaryDto {
  let totalPrincipal = BigInt(0);
  let totalOutstanding = BigInt(0);
  let activeLoans = 0;

  for (const loan of params.loans) {
    totalPrincipal += toBigIntPaise(loan.principal_paise);
    if (loan.status === "active" || loan.status === "defaulted") {
      activeLoans += 1;
      totalOutstanding += toBigIntPaise(loan.outstanding_principal_paise);
    }
  }

  let totalOverdue = BigInt(0);
  let maxDpd = 0;
  const overdueLoanIds = new Set<string>();

  for (const ep of params.delinquencies) {
    if (ep.status === "active" || ep.status === "escalated") {
      overdueLoanIds.add(ep.loan_id);
      totalOverdue += toBigIntPaise(ep.total_overdue_paise);
      if (ep.dpd > maxDpd) {
        maxDpd = ep.dpd;
      }
    }
  }

  let confirmedPayments = BigInt(0);
  for (const payment of params.confirmedPayments) {
    if (payment.status === "confirmed") {
      confirmedPayments += toBigIntPaise(payment.amount_paise);
    }
  }

  return {
    totalLoans: params.loans.length,
    activeLoans,
    overdueLoans: overdueLoanIds.size,
    totalPrincipalPaise: totalPrincipal.toString(),
    totalOutstandingPrincipalPaise: totalOutstanding.toString(),
    totalOverduePaise: totalOverdue.toString(),
    confirmedPaymentsPaise: confirmedPayments.toString(),
    maxDpd,
  };
}

async function verifyMemberRoleInInstitution(
  supabase: SupabaseClient,
  institutionId: string,
  userId: string,
  expectedRole: "borrower" | "agent"
): Promise<boolean> {
  const { data } = await supabase
    .from("institution_memberships")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("user_id", userId)
    .eq("role", expectedRole)
    .eq("status", "active")
    .maybeSingle();

  return Boolean(data);
}

async function recordBorrowerStateHistory(params: {
  institutionId: string;
  borrowerId: string;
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
    entity_type: "borrower_account",
    entity_id: params.borrowerId,
    previous_state: params.previousState,
    new_state: params.newState,
    reason: params.reason,
    changed_by: params.changedBy,
    metadata: params.metadata ?? {},
  });

  if (error) {
    console.error("Failed to record borrower state history:", error.message);
  }
}

async function syncBorrowerAgentAssignment(params: {
  supabase: SupabaseClient;
  institutionId: string;
  borrower: BorrowerRow;
  assignedAgentId: string | null;
  actorUserId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { supabase, institutionId, borrower, assignedAgentId, actorUserId } =
    params;

  const { data: existingRows, error: lookupError } = await supabase
    .from("account_assignments")
    .select("id, is_active")
    .eq("institution_id", institutionId)
    .eq("borrower_account_id", borrower.id)
    .is("loan_account_id", null)
    .order("created_at", { ascending: true });

  if (lookupError) {
    return { ok: false, error: lookupError.message };
  }

  const primaryExisting = existingRows?.[0] ?? null;

  if (assignedAgentId === null) {
    if (existingRows && existingRows.length > 0) {
      const { error: deactivateError } = await supabase
        .from("account_assignments")
        .update({ is_active: false })
        .eq("institution_id", institutionId)
        .eq("borrower_account_id", borrower.id)
        .is("loan_account_id", null)
        .eq("is_active", true);

      if (deactivateError) {
        return { ok: false, error: deactivateError.message };
      }
    }
    return { ok: true };
  }

  if (primaryExisting) {
    const { error: updateError } = await supabase
      .from("account_assignments")
      .update({
        agent_user_id: assignedAgentId,
        borrower_user_id: borrower.portal_user_id,
        is_active: true,
      })
      .eq("institution_id", institutionId)
      .eq("id", primaryExisting.id);

    if (updateError) {
      return { ok: false, error: updateError.message };
    }
    return { ok: true };
  }

  const { error: insertError } = await supabase
    .from("account_assignments")
    .insert({
      institution_id: institutionId,
      account_reference: borrower.customer_ref_no,
      borrower_account_id: borrower.id,
      borrower_user_id: borrower.portal_user_id,
      agent_user_id: assignedAgentId,
      is_active: true,
      assigned_by: actorUserId,
    });

  if (insertError) {
    return { ok: false, error: insertError.message };
  }

  return { ok: true };
}

async function fetchAssignmentsForBorrowers(
  supabase: SupabaseClient,
  institutionId: string,
  borrowers: BorrowerRow[]
): Promise<Map<string, BorrowerAssignedAgentDto[]>> {
  const result = new Map<string, BorrowerAssignedAgentDto[]>();
  if (borrowers.length === 0) return result;

  const borrowerIds = borrowers.map((b) => b.id);
  const portalUserToBorrowerId = new Map<string, string>();
  for (const b of borrowers) {
    if (b.portal_user_id) {
      portalUserToBorrowerId.set(b.portal_user_id, b.id);
    }
  }

  const { data } = await supabase
    .from("account_assignments")
    .select(
      "id, borrower_account_id, borrower_user_id, agent_user_id, account_reference, created_at, agent_profile:user_profiles!account_assignments_agent_user_id_fkey ( full_name, email )"
    )
    .eq("institution_id", institutionId)
    .eq("is_active", true)
    .in("borrower_account_id", borrowerIds);

  const rows = (data ?? []) as unknown as RawAssignmentWithAgent[];
  for (const row of rows) {
    if (!row.agent_user_id) continue;
    const targetBorrowerId =
      row.borrower_account_id ??
      (row.borrower_user_id
        ? portalUserToBorrowerId.get(row.borrower_user_id)
        : undefined);
    if (!targetBorrowerId) continue;

    const profile = Array.isArray(row.agent_profile)
      ? row.agent_profile[0] ?? null
      : row.agent_profile;

    const list = result.get(targetBorrowerId) ?? [];
    list.push({
      assignmentId: row.id,
      agentUserId: row.agent_user_id,
      fullName: profile?.full_name || "Assigned Agent",
      email: profile?.email || "",
      accountReference: row.account_reference,
      assignedAt: row.created_at,
    });
    result.set(targetBorrowerId, list);
  }

  return result;
}

export async function listBorrowers(
  supabase: SupabaseClient,
  context: AuthUserContext,
  query: ListBorrowersQuery
): Promise<ServiceResult<BorrowerListResponseDto>> {
  if (!context.institutionId || !canReadBorrowers(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access borrower records",
    };
  }

  let agentFilteredBorrowerIds: string[] | null = null;
  if (query.assignedAgentId) {
    const { data: agentAssignments, error: assignErr } = await supabase
      .from("account_assignments")
      .select("borrower_account_id")
      .eq("institution_id", context.institutionId)
      .eq("agent_user_id", query.assignedAgentId)
      .eq("is_active", true)
      .not("borrower_account_id", "is", null);

    if (assignErr) {
      return {
        ok: false,
        status: 500,
        error: "Failed to filter borrowers by assigned agent",
      };
    }

    agentFilteredBorrowerIds = (agentAssignments ?? [])
      .map((a) => a.borrower_account_id as string | null)
      .filter((id): id is string => Boolean(id));

    if (agentFilteredBorrowerIds.length === 0) {
      return {
        ok: true,
        data: {
          borrowers: [],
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
    .from("borrower_accounts")
    .select("*", { count: "exact" })
    .eq("institution_id", context.institutionId)
    .order("created_at", { ascending: false })
    .range(offset, offset + query.pageSize - 1);

  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  }

  if (agentFilteredBorrowerIds) {
    dbQuery = dbQuery.in("id", agentFilteredBorrowerIds);
  }

  if (query.search) {
    const escaped = escapePostgrestSearchTerm(query.search);
    const pattern = `%${escaped}%`;
    dbQuery = dbQuery.or(
      `full_name.ilike.${pattern},customer_ref_no.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern}`
    );
  }

  const { data: borrowerRows, error, count } = await dbQuery;
  if (error) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load borrower accounts",
    };
  }

  const borrowers = (borrowerRows ?? []) as BorrowerRow[];
  const total = count ?? borrowers.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  if (borrowers.length === 0) {
    return {
      ok: true,
      data: {
        borrowers: [],
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages,
        },
      },
    };
  }

  const borrowerIds = borrowers.map((b) => b.id);
  const [assignmentsMap, loansRes, delinquencyRes, paymentsRes] =
    await Promise.all([
      fetchAssignmentsForBorrowers(supabase, context.institutionId, borrowers),
      supabase
        .from("loan_accounts")
        .select("id, borrower_id, status, principal_paise, outstanding_principal_paise")
        .eq("institution_id", context.institutionId)
        .in("borrower_id", borrowerIds),
      supabase
        .from("delinquency_episodes")
        .select("borrower_id, loan_id, status, dpd, total_overdue_paise")
        .eq("institution_id", context.institutionId)
        .in("borrower_id", borrowerIds)
        .in("status", ["active", "escalated"]),
      supabase
        .from("loan_payments")
        .select("borrower_id, amount_paise, status")
        .eq("institution_id", context.institutionId)
        .in("borrower_id", borrowerIds)
        .eq("status", "confirmed"),
    ]);

  const loansByBorrower = new Map<string, LoanRow[]>();
  for (const loan of (loansRes.data ?? []) as LoanRow[]) {
    const arr = loansByBorrower.get(loan.borrower_id) ?? [];
    arr.push(loan);
    loansByBorrower.set(loan.borrower_id, arr);
  }

  const delinqByBorrower = new Map<string, DelinquencyRow[]>();
  for (const ep of (delinquencyRes.data ?? []) as DelinquencyRow[]) {
    const arr = delinqByBorrower.get(ep.borrower_id) ?? [];
    arr.push(ep);
    delinqByBorrower.set(ep.borrower_id, arr);
  }

  const paymentsByBorrower = new Map<string, PaymentRow[]>();
  for (const pay of (paymentsRes.data ?? []) as PaymentRow[]) {
    const arr = paymentsByBorrower.get(pay.borrower_id) ?? [];
    arr.push(pay);
    paymentsByBorrower.set(pay.borrower_id, arr);
  }

  const items: BorrowerListItemDto[] = borrowers.map((row) => ({
    borrower: mapBorrowerRow(row),
    assignedAgents: assignmentsMap.get(row.id) ?? [],
    financialSummary: buildBorrowerFinancialSummary({
      loans: loansByBorrower.get(row.id) ?? [],
      delinquencies: delinqByBorrower.get(row.id) ?? [],
      confirmedPayments: paymentsByBorrower.get(row.id) ?? [],
    }),
  }));

  return {
    ok: true,
    data: {
      borrowers: items,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages,
      },
    },
  };
}

export async function createBorrower(
  supabase: SupabaseClient,
  context: AuthUserContext,
  input: CreateBorrowerInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ borrower: BorrowerAccountDto; assignedAgents: BorrowerAssignedAgentDto[] }>> {
  if (!context.institutionId || !hasPermission(context.role, "borrowers:manage")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to register borrowers",
    };
  }

  if (input.portalUserId) {
    const validPortalMember = await verifyMemberRoleInInstitution(
      supabase,
      context.institutionId,
      input.portalUserId,
      "borrower"
    );
    if (!validPortalMember) {
      return {
        ok: false,
        status: 400,
        error:
          "Portal user must hold an active borrower membership in this institution",
      };
    }
  }

  if (input.assignedAgentId) {
    const validAgent = await verifyMemberRoleInInstitution(
      supabase,
      context.institutionId,
      input.assignedAgentId,
      "agent"
    );
    if (!validAgent) {
      return {
        ok: false,
        status: 400,
        error:
          "Assigned agent must hold an active agent membership in this institution",
      };
    }
  }

  const { data: existingRef } = await supabase
    .from("borrower_accounts")
    .select("id")
    .eq("institution_id", context.institutionId)
    .eq("customer_ref_no", input.customerRefNo)
    .maybeSingle();

  if (existingRef) {
    return {
      ok: false,
      status: 409,
      error: `Customer reference "${input.customerRefNo}" already exists in this institution`,
    };
  }

  const { data: inserted, error: insertError } = await supabase
    .from("borrower_accounts")
    .insert({
      institution_id: context.institutionId,
      portal_user_id: input.portalUserId ?? null,
      customer_ref_no: input.customerRefNo,
      full_name: input.fullName,
      phone: input.phone,
      email: input.email ?? null,
      address: input.address ?? null,
      status: input.status,
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    const isConflict = insertError?.code === "23505";
    return {
      ok: false,
      status: isConflict ? 409 : 400,
      error: isConflict
        ? "Borrower customer reference or portal account is already linked in this institution"
        : insertError?.message ?? "Failed to register borrower account",
    };
  }

  const borrowerRow = inserted as BorrowerRow;

  if (input.assignedAgentId) {
    const assignRes = await syncBorrowerAgentAssignment({
      supabase,
      institutionId: context.institutionId,
      borrower: borrowerRow,
      assignedAgentId: input.assignedAgentId,
      actorUserId: context.userId,
    });

    if (!assignRes.ok) {
      return {
        ok: false,
        status: 400,
        error: `Borrower created, but agent assignment failed: ${assignRes.error}`,
      };
    }
  }

  await recordBorrowerStateHistory({
    institutionId: context.institutionId,
    borrowerId: borrowerRow.id,
    previousState: null,
    newState: borrowerRow.status,
    reason: "Borrower account registered",
    changedBy: context.userId,
    metadata: {
      customerRefNo: borrowerRow.customer_ref_no,
      assignedAgentId: input.assignedAgentId ?? null,
    },
  });

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "borrower.created",
    targetTable: "borrower_accounts",
    targetId: borrowerRow.id,
    summary: `Registered borrower ${borrowerRow.customer_ref_no}`,
    metadata: {
      customerRefNo: borrowerRow.customer_ref_no,
      hasPortalAccount: Boolean(borrowerRow.portal_user_id),
      assignedAgentId: input.assignedAgentId ?? null,
    },
    ...auditMeta,
  });

  const assignmentsMap = await fetchAssignmentsForBorrowers(
    supabase,
    context.institutionId,
    [borrowerRow]
  );

  return {
    ok: true,
    data: {
      borrower: mapBorrowerRow(borrowerRow),
      assignedAgents: assignmentsMap.get(borrowerRow.id) ?? [],
    },
  };
}

export async function getBorrowerDetails(
  supabase: SupabaseClient,
  context: AuthUserContext,
  borrowerId: string
): Promise<ServiceResult<BorrowerDetailDto>> {
  if (!context.institutionId || !canReadBorrowers(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access borrower details",
    };
  }

  const { data: borrowerData, error: borrowerError } = await supabase
    .from("borrower_accounts")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", borrowerId)
    .maybeSingle();

  if (borrowerError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load borrower details",
    };
  }

  if (!borrowerData) {
    return {
      ok: false,
      status: 404,
      error: "Borrower account not found",
    };
  }

  const borrowerRow = borrowerData as BorrowerRow;

  const [assignmentsMap, loansRes, paymentsRes, delinquencyRes, historyRes] =
    await Promise.all([
      fetchAssignmentsForBorrowers(supabase, context.institutionId, [
        borrowerRow,
      ]),
      supabase
        .from("loan_accounts")
        .select("*")
        .eq("institution_id", context.institutionId)
        .eq("borrower_id", borrowerRow.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("loan_payments")
        .select("*")
        .eq("institution_id", context.institutionId)
        .eq("borrower_id", borrowerRow.id)
        .order("payment_date", { ascending: false })
        .limit(50),
      supabase
        .from("delinquency_episodes")
        .select("*")
        .eq("institution_id", context.institutionId)
        .eq("borrower_id", borrowerRow.id)
        .order("start_date", { ascending: false }),
      context.role === "borrower"
        ? Promise.resolve({ data: [] as StateHistoryRow[] })
        : supabase
            .from("account_state_history")
            .select("*")
            .eq("institution_id", context.institutionId)
            .eq("entity_type", "borrower_account")
            .eq("entity_id", borrowerRow.id)
            .order("created_at", { ascending: false })
            .limit(50),
    ]);

  const loans = (loansRes.data ?? []) as LoanRow[];
  const payments = (paymentsRes.data ?? []) as PaymentRow[];
  const delinquencies = (delinquencyRes.data ?? []) as DelinquencyRow[];
  const history = (historyRes.data ?? []) as StateHistoryRow[];

  return {
    ok: true,
    data: {
      borrower: mapBorrowerRow(borrowerRow),
      assignedAgents: assignmentsMap.get(borrowerRow.id) ?? [],
      financialSummary: buildBorrowerFinancialSummary({
        loans,
        delinquencies,
        confirmedPayments: payments,
      }),
      loans: loans.map(
        (l): BorrowerLoanSummaryDto => ({
          id: l.id,
          loanAccountNumber: l.loan_account_number,
          productType: l.product_type,
          principalPaise: String(l.principal_paise),
          outstandingPrincipalPaise: String(l.outstanding_principal_paise),
          interestRateBps: l.interest_rate_bps,
          tenureMonths: l.tenure_months,
          emiAmountPaise: String(l.emi_amount_paise),
          startDate: l.start_date,
          maturityDate: l.maturity_date,
          status: l.status,
          createdAt: l.created_at,
        })
      ),
      recentPayments: payments.map(
        (p): BorrowerPaymentHistoryDto => ({
          id: p.id,
          loanId: p.loan_id,
          amountPaise: String(p.amount_paise),
          paymentDate: p.payment_date,
          paymentMethod: p.payment_method,
          externalTxRef: p.external_tx_ref,
          status: p.status,
          verifiedAt: p.verified_at,
        })
      ),
      delinquencyEpisodes: delinquencies.map(
        (d): BorrowerDelinquencySummaryDto => ({
          id: d.id,
          loanId: d.loan_id,
          startDate: d.start_date,
          dpd: d.dpd,
          totalOverduePaise: String(d.total_overdue_paise),
          missedInstallments: d.missed_installments,
          lastPaymentDate: d.last_payment_date,
          status: d.status,
          resolutionDate: d.resolution_date,
        })
      ),
      stateHistory: history.map(
        (h): BorrowerStateHistoryDto => ({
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

export async function updateBorrower(
  supabase: SupabaseClient,
  context: AuthUserContext,
  borrowerId: string,
  input: UpdateBorrowerInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ borrower: BorrowerAccountDto; assignedAgents: BorrowerAssignedAgentDto[] }>> {
  if (!context.institutionId || !hasPermission(context.role, "borrowers:manage")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to update borrowers",
    };
  }

  const { data: existingData, error: lookupError } = await supabase
    .from("borrower_accounts")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", borrowerId)
    .maybeSingle();

  if (lookupError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify borrower account",
    };
  }

  if (!existingData) {
    return {
      ok: false,
      status: 404,
      error: "Borrower account not found",
    };
  }

  const existing = existingData as BorrowerRow;

  if (input.portalUserId) {
    const validPortalMember = await verifyMemberRoleInInstitution(
      supabase,
      context.institutionId,
      input.portalUserId,
      "borrower"
    );
    if (!validPortalMember) {
      return {
        ok: false,
        status: 400,
        error:
          "Portal user must hold an active borrower membership in this institution",
      };
    }
  }

  if (input.assignedAgentId) {
    const validAgent = await verifyMemberRoleInInstitution(
      supabase,
      context.institutionId,
      input.assignedAgentId,
      "agent"
    );
    if (!validAgent) {
      return {
        ok: false,
        status: 400,
        error:
          "Assigned agent must hold an active agent membership in this institution",
      };
    }
  }

  const updatePayload: Record<string, unknown> = {};
  if (input.fullName !== undefined) updatePayload.full_name = input.fullName;
  if (input.phone !== undefined) updatePayload.phone = input.phone;
  if (input.email !== undefined) updatePayload.email = input.email;
  if (input.address !== undefined) updatePayload.address = input.address;
  if (input.portalUserId !== undefined)
    updatePayload.portal_user_id = input.portalUserId;
  if (input.status !== undefined) updatePayload.status = input.status;

  let updatedRow = existing;
  if (Object.keys(updatePayload).length > 0) {
    const { data: updated, error: updateError } = await supabase
      .from("borrower_accounts")
      .update(updatePayload)
      .eq("institution_id", context.institutionId)
      .eq("id", existing.id)
      .select("*")
      .single();

    if (updateError || !updated) {
      const isConflict = updateError?.code === "23505";
      return {
        ok: false,
        status: isConflict ? 409 : 400,
        error: isConflict
          ? "Portal user is already linked to another borrower in this institution"
          : updateError?.message ?? "Failed to update borrower account",
      };
    }

    updatedRow = updated as BorrowerRow;
  }

  if (input.assignedAgentId !== undefined) {
    const assignRes = await syncBorrowerAgentAssignment({
      supabase,
      institutionId: context.institutionId,
      borrower: updatedRow,
      assignedAgentId: input.assignedAgentId,
      actorUserId: context.userId,
    });

    if (!assignRes.ok) {
      return {
        ok: false,
        status: 400,
        error: assignRes.error,
      };
    }
  }

  if (input.status !== undefined && input.status !== existing.status) {
    await recordBorrowerStateHistory({
      institutionId: context.institutionId,
      borrowerId: updatedRow.id,
      previousState: existing.status,
      newState: updatedRow.status,
      reason: "Borrower status updated",
      changedBy: context.userId,
    });
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType:
      input.assignedAgentId !== undefined
        ? "borrower.updated_and_assigned"
        : "borrower.updated",
    targetTable: "borrower_accounts",
    targetId: updatedRow.id,
    summary: `Updated borrower ${updatedRow.customer_ref_no}`,
    metadata: {
      updatedFields: Object.keys(updatePayload),
      assignedAgentUpdated: input.assignedAgentId !== undefined,
      assignedAgentId: input.assignedAgentId ?? null,
    },
    ...auditMeta,
  });

  const assignmentsMap = await fetchAssignmentsForBorrowers(
    supabase,
    context.institutionId,
    [updatedRow]
  );

  return {
    ok: true,
    data: {
      borrower: mapBorrowerRow(updatedRow),
      assignedAgents: assignmentsMap.get(updatedRow.id) ?? [],
    },
  };
}
