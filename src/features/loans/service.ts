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
import { addMonthsISO, computeIntegerEmiPaise } from "./emi-math";
import type {
  LoanAccountDto,
  LoanActiveDelinquencyDto,
  LoanBorrowerSummaryDto,
  LoanDelinquencyDto,
  LoanDetailDto,
  LoanListItemDto,
  LoanListResponseDto,
  LoanPaymentSummaryDto,
  LoanScheduleInstallmentDto,
  LoanStateHistoryDto,
} from "./types";
import {
  validateLoanStatusTransition,
  type CreateLoanInput,
  type ListLoansQuery,
  type UpdateLoanInput,
} from "./validation";

type LoanRow = Database["public"]["Tables"]["loan_accounts"]["Row"];
type BorrowerRow = Database["public"]["Tables"]["borrower_accounts"]["Row"];
type ScheduleRow =
  Database["public"]["Tables"]["loan_repayment_schedule"]["Row"];
type PaymentRow = Database["public"]["Tables"]["loan_payments"]["Row"];
type DelinquencyRow = Database["public"]["Tables"]["delinquency_episodes"]["Row"];
type StateHistoryRow =
  Database["public"]["Tables"]["account_state_history"]["Row"];

function canReadLoans(context: AuthUserContext): boolean {
  return (
    hasPermission(context.role, "loans:read_all") ||
    hasPermission(context.role, "loans:read_assigned") ||
    hasPermission(context.role, "loans:read_own")
  );
}

export function mapLoanRow(row: LoanRow): LoanAccountDto {
  return {
    id: row.id,
    institutionId: row.institution_id,
    borrowerId: row.borrower_id,
    loanAccountNumber: row.loan_account_number,
    productType: row.product_type,
    principalPaise: String(row.principal_paise),
    outstandingPrincipalPaise: String(row.outstanding_principal_paise),
    interestRateBps: row.interest_rate_bps,
    tenureMonths: row.tenure_months,
    emiAmountPaise: String(row.emi_amount_paise),
    startDate: row.start_date,
    maturityDate: row.maturity_date,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapBorrowerSummary(row: BorrowerRow): LoanBorrowerSummaryDto {
  return {
    id: row.id,
    customerRefNo: row.customer_ref_no,
    fullName: row.full_name,
    phone: row.phone,
    email: row.email,
    status: row.status,
  };
}

export async function recordLoanStateHistory(params: {
  institutionId: string;
  loanId: string;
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
    entity_type: "loan_account",
    entity_id: params.loanId,
    previous_state: params.previousState,
    new_state: params.newState,
    reason: params.reason,
    changed_by: params.changedBy,
    metadata: params.metadata ?? {},
  });

  if (error) {
    console.error("Failed to record loan state history:", error.message);
  }
}

export async function listLoans(
  supabase: SupabaseClient,
  context: AuthUserContext,
  query: ListLoansQuery
): Promise<ServiceResult<LoanListResponseDto>> {
  if (!context.institutionId || !canReadLoans(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access loan accounts",
    };
  }

  const offset = (query.page - 1) * query.pageSize;
  let dbQuery = supabase
    .from("loan_accounts")
    .select("*", { count: "exact" })
    .eq("institution_id", context.institutionId)
    .order("created_at", { ascending: false })
    .range(offset, offset + query.pageSize - 1);

  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  }

  if (query.borrowerId) {
    dbQuery = dbQuery.eq("borrower_id", query.borrowerId);
  }

  if (query.search) {
    const escaped = escapePostgrestSearchTerm(query.search);
    const pattern = `%${escaped}%`;
    dbQuery = dbQuery.or(
      `loan_account_number.ilike.${pattern},product_type.ilike.${pattern}`
    );
  }

  const { data: loanData, error, count } = await dbQuery;
  if (error) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load loan accounts",
    };
  }

  const loans = (loanData ?? []) as LoanRow[];
  const total = count ?? loans.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  if (loans.length === 0) {
    return {
      ok: true,
      data: {
        loans: [],
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages,
        },
      },
    };
  }

  const borrowerIds = Array.from(new Set(loans.map((l) => l.borrower_id)));
  const loanIds = loans.map((l) => l.id);

  const [borrowersRes, delinquencyRes] = await Promise.all([
    supabase
      .from("borrower_accounts")
      .select("id, customer_ref_no, full_name, phone, email, status")
      .eq("institution_id", context.institutionId)
      .in("id", borrowerIds),
    supabase
      .from("delinquency_episodes")
      .select("id, loan_id, dpd, total_overdue_paise, missed_installments, status")
      .eq("institution_id", context.institutionId)
      .in("loan_id", loanIds)
      .in("status", ["active", "escalated"]),
  ]);

  const borrowerMap = new Map<string, LoanBorrowerSummaryDto>();
  for (const b of (borrowersRes.data ?? []) as BorrowerRow[]) {
    borrowerMap.set(b.id, mapBorrowerSummary(b));
  }

  const delinqMap = new Map<string, LoanActiveDelinquencyDto>();
  for (const ep of (delinquencyRes.data ?? []) as DelinquencyRow[]) {
    delinqMap.set(ep.loan_id, {
      id: ep.id,
      dpd: ep.dpd,
      totalOverduePaise: String(ep.total_overdue_paise),
      missedInstallments: ep.missed_installments,
      status: ep.status,
    });
  }

  const items: LoanListItemDto[] = loans.map((row) => ({
    loan: mapLoanRow(row),
    borrower: borrowerMap.get(row.borrower_id) ?? null,
    activeDelinquency: delinqMap.get(row.id) ?? null,
  }));

  return {
    ok: true,
    data: {
      loans: items,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages,
      },
    },
  };
}

export async function createLoan(
  supabase: SupabaseClient,
  context: AuthUserContext,
  input: CreateLoanInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ loan: LoanAccountDto }>> {
  if (!context.institutionId || !hasPermission(context.role, "loans:manage")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to create loan accounts",
    };
  }

  // Verify borrower belongs to the same institution and is active
  const { data: borrowerData, error: borrowerErr } = await supabase
    .from("borrower_accounts")
    .select("id, status")
    .eq("institution_id", context.institutionId)
    .eq("id", input.borrowerId)
    .maybeSingle();

  if (borrowerErr) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify borrower account",
    };
  }

  if (!borrowerData) {
    return {
      ok: false,
      status: 404,
      error: "Borrower account not found in this institution",
    };
  }

  if ((borrowerData as { status: string }).status !== "active") {
    return {
      ok: false,
      status: 400,
      error: "Loans can only be originated for active borrower accounts",
    };
  }

  const { data: existingLoan } = await supabase
    .from("loan_accounts")
    .select("id")
    .eq("institution_id", context.institutionId)
    .eq("loan_account_number", input.loanAccountNumber)
    .maybeSingle();

  if (existingLoan) {
    return {
      ok: false,
      status: 409,
      error: `Loan account number "${input.loanAccountNumber}" already exists in this institution`,
    };
  }

  const computedEmi =
    input.emiAmountPaise !== undefined
      ? input.emiAmountPaise
      : computeIntegerEmiPaise({
          principalPaise: input.principalPaise,
          interestRateBps: input.interestRateBps,
          tenureMonths: input.tenureMonths,
        });

  const maturityDate =
    input.maturityDate ?? addMonthsISO(input.startDate, input.tenureMonths);

  if (maturityDate < input.startDate) {
    return {
      ok: false,
      status: 400,
      error: "Maturity date must be on or after start date",
    };
  }

  const principalStr = input.principalPaise.toString();
  const emiStr = computedEmi.toString();

  const { data: inserted, error: insertError } = await supabase
    .from("loan_accounts")
    .insert({
      institution_id: context.institutionId,
      borrower_id: input.borrowerId,
      loan_account_number: input.loanAccountNumber,
      product_type: input.productType,
      principal_paise: principalStr,
      outstanding_principal_paise: principalStr,
      interest_rate_bps: input.interestRateBps,
      tenure_months: input.tenureMonths,
      emi_amount_paise: emiStr,
      start_date: input.startDate,
      maturity_date: maturityDate,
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
        ? "Loan account number already exists in this institution"
        : insertError?.message ?? "Failed to create loan account",
    };
  }

  const loanRow = inserted as LoanRow;

  await recordLoanStateHistory({
    institutionId: context.institutionId,
    loanId: loanRow.id,
    previousState: null,
    newState: loanRow.status,
    reason: "Loan account originated",
    changedBy: context.userId,
    metadata: {
      loanAccountNumber: loanRow.loan_account_number,
      principalPaise: principalStr,
      interestRateBps: loanRow.interest_rate_bps,
      tenureMonths: loanRow.tenure_months,
      emiAmountPaise: emiStr,
    },
  });

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "loan.created",
    targetTable: "loan_accounts",
    targetId: loanRow.id,
    summary: `Created loan ${loanRow.loan_account_number}`,
    metadata: {
      borrowerId: loanRow.borrower_id,
      loanAccountNumber: loanRow.loan_account_number,
      principalPaise: principalStr,
      status: loanRow.status,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: { loan: mapLoanRow(loanRow) },
  };
}

export async function getLoanDetails(
  supabase: SupabaseClient,
  context: AuthUserContext,
  loanId: string
): Promise<ServiceResult<LoanDetailDto>> {
  if (!context.institutionId || !canReadLoans(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access loan details",
    };
  }

  const { data: loanData, error: loanErr } = await supabase
    .from("loan_accounts")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", loanId)
    .maybeSingle();

  if (loanErr) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load loan details",
    };
  }

  if (!loanData) {
    return {
      ok: false,
      status: 404,
      error: "Loan account not found",
    };
  }

  const loanRow = loanData as LoanRow;

  const [borrowerRes, scheduleRes, paymentsRes, delinquencyRes, historyRes] =
    await Promise.all([
      supabase
        .from("borrower_accounts")
        .select("id, customer_ref_no, full_name, phone, email, status")
        .eq("institution_id", context.institutionId)
        .eq("id", loanRow.borrower_id)
        .maybeSingle(),
      supabase
        .from("loan_repayment_schedule")
        .select("*")
        .eq("institution_id", context.institutionId)
        .eq("loan_id", loanRow.id)
        .order("installment_number", { ascending: true }),
      supabase
        .from("loan_payments")
        .select("*")
        .eq("institution_id", context.institutionId)
        .eq("loan_id", loanRow.id)
        .order("payment_date", { ascending: false })
        .limit(100),
      supabase
        .from("delinquency_episodes")
        .select("*")
        .eq("institution_id", context.institutionId)
        .eq("loan_id", loanRow.id)
        .order("start_date", { ascending: false }),
      context.role === "borrower"
        ? Promise.resolve({ data: [] as StateHistoryRow[] })
        : supabase
            .from("account_state_history")
            .select("*")
            .eq("institution_id", context.institutionId)
            .eq("entity_type", "loan_account")
            .eq("entity_id", loanRow.id)
            .order("created_at", { ascending: false })
            .limit(50),
    ]);

  const borrowerRow = borrowerRes.data as BorrowerRow | null;
  const scheduleRows = (scheduleRes.data ?? []) as ScheduleRow[];
  const paymentRows = (paymentsRes.data ?? []) as PaymentRow[];
  const delinquencyRows = (delinquencyRes.data ?? []) as DelinquencyRow[];
  const historyRows = (historyRes.data ?? []) as StateHistoryRow[];

  return {
    ok: true,
    data: {
      loan: mapLoanRow(loanRow),
      borrower: borrowerRow ? mapBorrowerSummary(borrowerRow) : null,
      schedule: scheduleRows.map(
        (s): LoanScheduleInstallmentDto => ({
          id: s.id,
          installmentNumber: s.installment_number,
          dueDate: s.due_date,
          emiAmountPaise: String(s.emi_amount_paise),
          principalComponentPaise: String(s.principal_component_paise),
          interestComponentPaise: String(s.interest_component_paise),
          paidAmountPaise: String(s.paid_amount_paise),
          outstandingAmountPaise: String(s.outstanding_amount_paise),
          status: s.status,
          paidAt: s.paid_at,
        })
      ),
      payments: paymentRows.map(
        (p): LoanPaymentSummaryDto => ({
          id: p.id,
          amountPaise: String(p.amount_paise),
          paymentDate: p.payment_date,
          paymentMethod: p.payment_method,
          externalTxRef: p.external_tx_ref,
          status: p.status,
          allocatedPrincipalPaise: String(p.allocated_principal_paise),
          allocatedInterestPaise: String(p.allocated_interest_paise),
          unappliedExcessPaise: String(p.unapplied_excess_paise),
          verifiedAt: p.verified_at,
        })
      ),
      delinquencyEpisodes: delinquencyRows.map(
        (d): LoanDelinquencyDto => ({
          id: d.id,
          startDate: d.start_date,
          dpd: d.dpd,
          totalOverduePaise: String(d.total_overdue_paise),
          missedInstallments: d.missed_installments,
          lastPaymentDate: d.last_payment_date,
          status: d.status,
          resolutionDate: d.resolution_date,
          reopenedCount: d.reopened_count,
        })
      ),
      stateHistory: historyRows.map(
        (h): LoanStateHistoryDto => ({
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

export async function updateLoan(
  supabase: SupabaseClient,
  context: AuthUserContext,
  loanId: string,
  input: UpdateLoanInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ loan: LoanAccountDto }>> {
  if (!context.institutionId || !hasPermission(context.role, "loans:manage")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to update loan accounts",
    };
  }

  const { data: existingData, error: lookupError } = await supabase
    .from("loan_accounts")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", loanId)
    .maybeSingle();

  if (lookupError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify loan account",
    };
  }

  if (!existingData) {
    return {
      ok: false,
      status: 404,
      error: "Loan account not found",
    };
  }

  const existing = existingData as LoanRow;

  if (input.status !== undefined) {
    const transitionCheck = validateLoanStatusTransition({
      currentStatus: existing.status,
      nextStatus: input.status,
      outstandingPrincipalPaise: toBigIntPaise(
        existing.outstanding_principal_paise
      ),
    });
    if (!transitionCheck.ok) {
      return {
        ok: false,
        status: 400,
        error: transitionCheck.error,
      };
    }
  }

  const updatePayload: Record<string, unknown> = {};
  if (input.productType !== undefined) {
    updatePayload.product_type = input.productType;
  }
  if (input.status !== undefined) {
    updatePayload.status = input.status;
  }

  const { data: updated, error: updateError } = await supabase
    .from("loan_accounts")
    .update(updatePayload)
    .eq("institution_id", context.institutionId)
    .eq("id", existing.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return {
      ok: false,
      status: 400,
      error: updateError?.message ?? "Failed to update loan account",
    };
  }

  const updatedRow = updated as LoanRow;

  if (input.status !== undefined && input.status !== existing.status) {
    await recordLoanStateHistory({
      institutionId: context.institutionId,
      loanId: updatedRow.id,
      previousState: existing.status,
      newState: updatedRow.status,
      reason: input.reason ?? "Loan status updated",
      changedBy: context.userId,
    });
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "loan.updated",
    targetTable: "loan_accounts",
    targetId: updatedRow.id,
    summary: `Updated loan ${updatedRow.loan_account_number}`,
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
    data: { loan: mapLoanRow(updatedRow) },
  };
}
