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
import type {
  PaymentAllocationEntryDto,
  PaymentBorrowerSummaryDto,
  PaymentConfirmationResultDto,
  PaymentDetailDto,
  PaymentListItemDto,
  PaymentListResponseDto,
  PaymentLoanSummaryDto,
  PaymentRecordDto,
  PaymentReversalResultDto,
  PaymentStateHistoryDto,
} from "./types";
import type {
  ConfirmPaymentInput,
  CreatePaymentInput,
  ListPaymentsQuery,
  ReversePaymentInput,
  UpdatePaymentStatusInput,
} from "./validation";

type PaymentRow = Database["public"]["Tables"]["loan_payments"]["Row"];
type LoanRow = Database["public"]["Tables"]["loan_accounts"]["Row"];
type BorrowerRow = Database["public"]["Tables"]["borrower_accounts"]["Row"];
type AllocationRow =
  Database["public"]["Tables"]["loan_payment_allocations"]["Row"];
type ScheduleRow =
  Database["public"]["Tables"]["loan_repayment_schedule"]["Row"];
type StateHistoryRow =
  Database["public"]["Tables"]["account_state_history"]["Row"];

function canReadPayments(context: AuthUserContext): boolean {
  return (
    hasPermission(context.role, "payments:read_all") ||
    hasPermission(context.role, "payments:read_assigned") ||
    hasPermission(context.role, "payments:read_own")
  );
}

function mapPaymentRow(row: PaymentRow): PaymentRecordDto {
  return {
    id: row.id,
    institutionId: row.institution_id,
    loanId: row.loan_id,
    borrowerId: row.borrower_id,
    amountPaise: String(row.amount_paise),
    paymentDate: row.payment_date,
    paymentMethod: row.payment_method,
    externalTxRef: row.external_tx_ref,
    status: row.status,
    allocatedPrincipalPaise: String(row.allocated_principal_paise),
    allocatedInterestPaise: String(row.allocated_interest_paise),
    unappliedExcessPaise: String(row.unapplied_excess_paise),
    confirmationIdempotencyKey: row.confirmation_idempotency_key,
    reversalIdempotencyKey: row.reversal_idempotency_key,
    reversalReason: row.reversal_reason,
    verifiedAt: row.verified_at,
    verifiedBy: row.verified_by,
    recordedBy: row.recorded_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLoanSummary(row: LoanRow): PaymentLoanSummaryDto {
  return {
    id: row.id,
    loanAccountNumber: row.loan_account_number,
    productType: row.product_type,
    status: row.status,
    outstandingPrincipalPaise: String(row.outstanding_principal_paise),
  };
}

function mapBorrowerSummary(row: BorrowerRow): PaymentBorrowerSummaryDto {
  return {
    id: row.id,
    customerRefNo: row.customer_ref_no,
    fullName: row.full_name,
  };
}

async function recordPaymentStateHistory(params: {
  institutionId: string;
  paymentId: string;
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
    entity_type: "loan_payment",
    entity_id: params.paymentId,
    previous_state: params.previousState,
    new_state: params.newState,
    reason: params.reason,
    changed_by: params.changedBy,
    metadata: params.metadata ?? {},
  });

  if (error) {
    console.error("Failed to record payment state history:", error.message);
  }
}

function mapRpcError(message: string): { status: number; error: string } {
  const lower = message.toLowerCase();
  if (lower.includes("access denied")) {
    return { status: 403, error: message };
  }
  if (lower.includes("not found")) {
    return { status: 404, error: message };
  }
  if (lower.includes("idempotency key already used")) {
    return { status: 409, error: message };
  }
  return { status: 400, error: message };
}

export async function listPayments(
  supabase: SupabaseClient,
  context: AuthUserContext,
  query: ListPaymentsQuery
): Promise<ServiceResult<PaymentListResponseDto>> {
  if (!context.institutionId || !canReadPayments(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access payment records",
    };
  }

  const offset = (query.page - 1) * query.pageSize;
  let dbQuery = supabase
    .from("loan_payments")
    .select("*", { count: "exact" })
    .eq("institution_id", context.institutionId)
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false })
    .range(offset, offset + query.pageSize - 1);

  if (query.loanId) {
    dbQuery = dbQuery.eq("loan_id", query.loanId);
  }
  if (query.borrowerId) {
    dbQuery = dbQuery.eq("borrower_id", query.borrowerId);
  }
  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  }
  if (query.paymentMethod) {
    dbQuery = dbQuery.eq("payment_method", query.paymentMethod);
  }
  if (query.search) {
    const escaped = escapePostgrestSearchTerm(query.search);
    dbQuery = dbQuery.ilike("external_tx_ref", `%${escaped}%`);
  }

  const { data: paymentData, error, count } = await dbQuery;
  if (error) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load payment records",
    };
  }

  const rows = (paymentData ?? []) as PaymentRow[];
  const total = count ?? rows.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  let totalAmount = BigInt(0);
  let confirmedAmount = BigInt(0);
  let pendingAmount = BigInt(0);

  for (const r of rows) {
    const amt = toBigIntPaise(r.amount_paise);
    totalAmount += amt;
    if (r.status === "confirmed") {
      confirmedAmount += amt;
    } else if (r.status === "pending" || r.status === "under_review") {
      pendingAmount += amt;
    }
  }

  if (rows.length === 0) {
    return {
      ok: true,
      data: {
        payments: [],
        summary: {
          totalAmountPaise: "0",
          confirmedAmountPaise: "0",
          pendingAmountPaise: "0",
        },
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
      .select("id, customer_ref_no, full_name")
      .eq("institution_id", context.institutionId)
      .in("id", borrowerIds),
  ]);

  const loanMap = new Map<string, PaymentLoanSummaryDto>();
  for (const l of (loansRes.data ?? []) as LoanRow[]) {
    loanMap.set(l.id, mapLoanSummary(l));
  }

  const borrowerMap = new Map<string, PaymentBorrowerSummaryDto>();
  for (const b of (borrowersRes.data ?? []) as BorrowerRow[]) {
    borrowerMap.set(b.id, mapBorrowerSummary(b));
  }

  const items: PaymentListItemDto[] = rows.map((row) => ({
    payment: mapPaymentRow(row),
    loan: loanMap.get(row.loan_id) ?? null,
    borrower: borrowerMap.get(row.borrower_id) ?? null,
  }));

  return {
    ok: true,
    data: {
      payments: items,
      summary: {
        totalAmountPaise: totalAmount.toString(),
        confirmedAmountPaise: confirmedAmount.toString(),
        pendingAmountPaise: pendingAmount.toString(),
      },
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages,
      },
    },
  };
}

export async function createPaymentRecord(
  supabase: SupabaseClient,
  context: AuthUserContext,
  input: CreatePaymentInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ payment: PaymentRecordDto }>> {
  if (!context.institutionId || !hasPermission(context.role, "payments:record")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to record payment entries",
    };
  }

  const { data: loanData, error: loanError } = await supabase
    .from("loan_accounts")
    .select("id, borrower_id, loan_account_number, status")
    .eq("institution_id", context.institutionId)
    .eq("id", input.loanId)
    .maybeSingle();

  if (loanError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify loan account",
    };
  }

  if (!loanData) {
    return {
      ok: false,
      status: 404,
      error: "Loan account not found in this institution",
    };
  }

  const loan = loanData as Pick<
    LoanRow,
    "id" | "borrower_id" | "loan_account_number" | "status"
  >;

  if (loan.status !== "active" && loan.status !== "defaulted") {
    return {
      ok: false,
      status: 400,
      error: `Cannot record payment against loan with status "${loan.status}"`,
    };
  }

  if (input.borrowerId && input.borrowerId !== loan.borrower_id) {
    return {
      ok: false,
      status: 400,
      error: "Provided borrowerId does not match the target loan account",
    };
  }

  if (input.externalTxRef) {
    const { data: dupPayment } = await supabase
      .from("loan_payments")
      .select("id")
      .eq("institution_id", context.institutionId)
      .eq("external_tx_ref", input.externalTxRef)
      .maybeSingle();

    if (dupPayment) {
      return {
        ok: false,
        status: 409,
        error: `External transaction reference "${input.externalTxRef}" already exists`,
      };
    }
  }

  const amountStr = input.amountPaise.toString();

  const { data: inserted, error: insertError } = await supabase
    .from("loan_payments")
    .insert({
      institution_id: context.institutionId,
      loan_id: loan.id,
      borrower_id: loan.borrower_id,
      amount_paise: amountStr,
      payment_date: input.paymentDate,
      payment_method: input.paymentMethod,
      external_tx_ref: input.externalTxRef ?? null,
      status: input.status,
      recorded_by: context.userId,
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    const isConflict = insertError?.code === "23505";
    return {
      ok: false,
      status: isConflict ? 409 : 400,
      error: isConflict
        ? "Duplicate external transaction reference"
        : insertError?.message ?? "Failed to record payment",
    };
  }

  const paymentRow = inserted as PaymentRow;

  await recordPaymentStateHistory({
    institutionId: context.institutionId,
    paymentId: paymentRow.id,
    previousState: null,
    newState: paymentRow.status,
    reason: "Payment record created awaiting verification",
    changedBy: context.userId,
    metadata: {
      loanId: paymentRow.loan_id,
      amountPaise: amountStr,
      paymentMethod: paymentRow.payment_method,
      externalTxRef: paymentRow.external_tx_ref,
    },
  });

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "payment.recorded",
    targetTable: "loan_payments",
    targetId: paymentRow.id,
    summary: `Recorded ${paymentRow.status} payment for loan ${loan.loan_account_number}`,
    metadata: {
      loanId: paymentRow.loan_id,
      borrowerId: paymentRow.borrower_id,
      amountPaise: amountStr,
      paymentMethod: paymentRow.payment_method,
      status: paymentRow.status,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: { payment: mapPaymentRow(paymentRow) },
  };
}

export async function getPaymentDetails(
  supabase: SupabaseClient,
  context: AuthUserContext,
  paymentId: string
): Promise<ServiceResult<PaymentDetailDto>> {
  if (!context.institutionId || !canReadPayments(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access payment details",
    };
  }

  const { data: paymentData, error: paymentErr } = await supabase
    .from("loan_payments")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", paymentId)
    .maybeSingle();

  if (paymentErr) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load payment details",
    };
  }

  if (!paymentData) {
    return {
      ok: false,
      status: 404,
      error: "Payment record not found",
    };
  }

  const paymentRow = paymentData as PaymentRow;

  const [loanRes, borrowerRes, allocRes, historyRes] = await Promise.all([
    supabase
      .from("loan_accounts")
      .select(
        "id, loan_account_number, product_type, status, outstanding_principal_paise"
      )
      .eq("institution_id", context.institutionId)
      .eq("id", paymentRow.loan_id)
      .maybeSingle(),
    supabase
      .from("borrower_accounts")
      .select("id, customer_ref_no, full_name")
      .eq("institution_id", context.institutionId)
      .eq("id", paymentRow.borrower_id)
      .maybeSingle(),
    supabase
      .from("loan_payment_allocations")
      .select("*")
      .eq("institution_id", context.institutionId)
      .eq("payment_id", paymentRow.id)
      .order("created_at", { ascending: true }),
    context.role === "borrower"
      ? Promise.resolve({ data: [] as StateHistoryRow[] })
      : supabase
          .from("account_state_history")
          .select("*")
          .eq("institution_id", context.institutionId)
          .eq("entity_type", "loan_payment")
          .eq("entity_id", paymentRow.id)
          .order("created_at", { ascending: false })
          .limit(50),
  ]);

  const allocRows = (allocRes.data ?? []) as AllocationRow[];
  const scheduleIds = Array.from(new Set(allocRows.map((a) => a.schedule_id)));

  const scheduleMap = new Map<
    string,
    { installmentNumber: number; dueDate: string }
  >();
  if (scheduleIds.length > 0) {
    const { data: schedData } = await supabase
      .from("loan_repayment_schedule")
      .select("id, installment_number, due_date")
      .eq("institution_id", context.institutionId)
      .in("id", scheduleIds);

    for (const s of (schedData ?? []) as Pick<
      ScheduleRow,
      "id" | "installment_number" | "due_date"
    >[]) {
      scheduleMap.set(s.id, {
        installmentNumber: s.installment_number,
        dueDate: s.due_date,
      });
    }
  }

  const loanRow = loanRes.data as LoanRow | null;
  const borrowerRow = borrowerRes.data as BorrowerRow | null;
  const historyRows = (historyRes.data ?? []) as StateHistoryRow[];

  return {
    ok: true,
    data: {
      payment: mapPaymentRow(paymentRow),
      loan: loanRow ? mapLoanSummary(loanRow) : null,
      borrower: borrowerRow ? mapBorrowerSummary(borrowerRow) : null,
      allocations: allocRows.map((a): PaymentAllocationEntryDto => {
        const sched = scheduleMap.get(a.schedule_id);
        return {
          id: a.id,
          scheduleId: a.schedule_id,
          installmentNumber: sched?.installmentNumber ?? null,
          dueDate: sched?.dueDate ?? null,
          entryType: a.entry_type,
          totalPaise: String(a.total_paise),
          principalPaise: String(a.principal_paise),
          interestPaise: String(a.interest_paise),
          createdAt: a.created_at,
        };
      }),
      stateHistory: historyRows.map(
        (h): PaymentStateHistoryDto => ({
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

export async function updatePaymentStatus(
  supabase: SupabaseClient,
  context: AuthUserContext,
  paymentId: string,
  input: UpdatePaymentStatusInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ payment: PaymentRecordDto }>> {
  if (!context.institutionId || !hasPermission(context.role, "payments:verify")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to update payment verification status",
    };
  }

  const { data: existingData, error: lookupError } = await supabase
    .from("loan_payments")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", paymentId)
    .maybeSingle();

  if (lookupError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify payment record",
    };
  }

  if (!existingData) {
    return {
      ok: false,
      status: 404,
      error: "Payment record not found",
    };
  }

  const existing = existingData as PaymentRow;
  if (existing.status !== "pending" && existing.status !== "under_review") {
    return {
      ok: false,
      status: 400,
      error: `Payment with status "${existing.status}" cannot be modified directly`,
    };
  }

  // `authenticated` role has no direct UPDATE grant on loan_payments; route writes
  // validated pre-confirmation transitions via admin client (protected by DB immutability trigger).
  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return {
      ok: false,
      status: 503,
      error: "Administrative service unavailable for payment update",
    };
  }

  const updatePayload: Record<string, unknown> = {};
  if (input.status !== undefined) {
    updatePayload.status = input.status;
  }
  if (input.externalTxRef !== undefined) {
    updatePayload.external_tx_ref = input.externalTxRef;
  }

  const { data: updated, error: updateError } = await adminClient
    .from("loan_payments")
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
        ? "External transaction reference already exists"
        : updateError?.message ?? "Failed to update payment status",
    };
  }

  const updatedRow = updated as PaymentRow;

  if (input.status !== undefined && input.status !== existing.status) {
    await recordPaymentStateHistory({
      institutionId: context.institutionId,
      paymentId: updatedRow.id,
      previousState: existing.status,
      newState: updatedRow.status,
      reason: input.reason ?? "Payment verification status updated",
      changedBy: context.userId,
    });
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "payment.status_updated",
    targetTable: "loan_payments",
    targetId: updatedRow.id,
    summary: `Updated payment status from ${existing.status} to ${updatedRow.status}`,
    metadata: {
      previousStatus: existing.status,
      newStatus: updatedRow.status,
      reason: input.reason ?? null,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: { payment: mapPaymentRow(updatedRow) },
  };
}

export async function confirmPayment(
  supabase: SupabaseClient,
  context: AuthUserContext,
  paymentId: string,
  input: ConfirmPaymentInput
): Promise<ServiceResult<PaymentConfirmationResultDto>> {
  if (!context.institutionId || !hasPermission(context.role, "payments:verify")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to confirm payments",
    };
  }

  const { data, error } = await supabase.rpc("confirm_loan_payment", {
    p_institution_id: context.institutionId,
    p_payment_id: paymentId,
    p_actor_user_id: context.userId,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error) {
    const mapped = mapRpcError(error.message);
    return {
      ok: false,
      status: mapped.status,
      error: mapped.error,
    };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return {
      ok: false,
      status: 500,
      error: "Payment confirmation returned no result",
    };
  }

  return {
    ok: true,
    data: {
      paymentId: String(row.payment_id),
      paymentStatus: row.payment_status,
      allocatedPrincipalPaise: String(row.allocated_principal_paise),
      allocatedInterestPaise: String(row.allocated_interest_paise),
      unappliedExcessPaise: String(row.unapplied_excess_paise),
      newOutstandingPrincipalPaise: String(row.new_outstanding_principal_paise),
      idempotentReplay: Boolean(row.idempotent_replay),
    },
  };
}

export async function reversePayment(
  supabase: SupabaseClient,
  context: AuthUserContext,
  paymentId: string,
  input: ReversePaymentInput
): Promise<ServiceResult<PaymentReversalResultDto>> {
  if (!context.institutionId || !hasPermission(context.role, "payments:verify")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to reverse payments",
    };
  }

  const { data, error } = await supabase.rpc("reverse_loan_payment", {
    p_institution_id: context.institutionId,
    p_payment_id: paymentId,
    p_actor_user_id: context.userId,
    p_reason: input.reason,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error) {
    const mapped = mapRpcError(error.message);
    return {
      ok: false,
      status: mapped.status,
      error: mapped.error,
    };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return {
      ok: false,
      status: 500,
      error: "Payment reversal returned no result",
    };
  }

  return {
    ok: true,
    data: {
      paymentId: String(row.payment_id),
      paymentStatus: row.payment_status,
      reversedPrincipalPaise: String(row.reversed_principal_paise),
      reversedInterestPaise: String(row.reversed_interest_paise),
      newOutstandingPrincipalPaise: String(row.new_outstanding_principal_paise),
      idempotentReplay: Boolean(row.idempotent_replay),
    },
  };
}
