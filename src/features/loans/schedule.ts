import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUserContext } from "@/types/auth";
import type { Database } from "@/types/database";
import { toBigIntPaise } from "@/types/phase2";
import { recordAuditEvent } from "@/lib/auth/audit";
import { hasPermission } from "@/lib/auth/rbac";
import type { RequestAuditMeta, ServiceResult } from "@/features/borrowers";
import { addMonthsISO, generateAmortizationSchedule } from "./emi-math";
import { mapLoanRow, recordLoanStateHistory } from "./service";
import type {
  LoanScheduleInstallmentDto,
  LoanScheduleResponseDto,
  LoanScheduleSummaryDto,
} from "./types";
import type { GenerateScheduleInput, ListScheduleQuery } from "./validation";

type LoanRow = Database["public"]["Tables"]["loan_accounts"]["Row"];
type ScheduleRow =
  Database["public"]["Tables"]["loan_repayment_schedule"]["Row"];

function canReadLoans(context: AuthUserContext): boolean {
  return (
    hasPermission(context.role, "loans:read_all") ||
    hasPermission(context.role, "loans:read_assigned") ||
    hasPermission(context.role, "loans:read_own")
  );
}

export function mapScheduleRow(row: ScheduleRow): LoanScheduleInstallmentDto {
  return {
    id: row.id,
    installmentNumber: row.installment_number,
    dueDate: row.due_date,
    emiAmountPaise: String(row.emi_amount_paise),
    principalComponentPaise: String(row.principal_component_paise),
    interestComponentPaise: String(row.interest_component_paise),
    paidAmountPaise: String(row.paid_amount_paise),
    outstandingAmountPaise: String(row.outstanding_amount_paise),
    status: row.status,
    paidAt: row.paid_at,
  };
}

function summarizeSchedule(rows: ScheduleRow[]): LoanScheduleSummaryDto {
  let totalScheduled = BigInt(0);
  let totalPrincipal = BigInt(0);
  let totalInterest = BigInt(0);
  let totalPaid = BigInt(0);
  let totalOutstanding = BigInt(0);

  let upcomingCount = 0;
  let dueCount = 0;
  let partiallyPaidCount = 0;
  let paidCount = 0;
  let overdueCount = 0;
  let cancelledCount = 0;

  for (const row of rows) {
    totalScheduled += toBigIntPaise(row.emi_amount_paise);
    totalPrincipal += toBigIntPaise(row.principal_component_paise);
    totalInterest += toBigIntPaise(row.interest_component_paise);
    totalPaid += toBigIntPaise(row.paid_amount_paise);
    totalOutstanding += toBigIntPaise(row.outstanding_amount_paise);

    switch (row.status) {
      case "upcoming":
        upcomingCount++;
        break;
      case "due":
        dueCount++;
        break;
      case "partially_paid":
        partiallyPaidCount++;
        break;
      case "paid":
        paidCount++;
        break;
      case "overdue":
        overdueCount++;
        break;
      case "cancelled":
        cancelledCount++;
        break;
    }
  }

  return {
    totalInstallments: rows.length,
    totalScheduledPaise: totalScheduled.toString(),
    totalPrincipalPaise: totalPrincipal.toString(),
    totalInterestPaise: totalInterest.toString(),
    totalPaidPaise: totalPaid.toString(),
    totalOutstandingPaise: totalOutstanding.toString(),
    upcomingCount,
    dueCount,
    partiallyPaidCount,
    paidCount,
    overdueCount,
    cancelledCount,
  };
}

export async function getLoanRepaymentSchedule(
  supabase: SupabaseClient,
  context: AuthUserContext,
  loanId: string,
  query: ListScheduleQuery
): Promise<ServiceResult<LoanScheduleResponseDto>> {
  if (!context.institutionId || !canReadLoans(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access repayment schedules",
    };
  }

  const { data: loanData, error: loanError } = await supabase
    .from("loan_accounts")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", loanId)
    .maybeSingle();

  if (loanError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load loan account",
    };
  }

  if (!loanData) {
    return {
      ok: false,
      status: 404,
      error: "Loan account not found",
    };
  }

  let schedQuery = supabase
    .from("loan_repayment_schedule")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("loan_id", loanId)
    .order("installment_number", { ascending: true });

  if (query.status) {
    schedQuery = schedQuery.eq("status", query.status);
  }

  const { data: schedData, error: schedError } = await schedQuery;
  if (schedError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load repayment schedule",
    };
  }

  const rows = (schedData ?? []) as ScheduleRow[];
  return {
    ok: true,
    data: {
      loan: mapLoanRow(loanData as LoanRow),
      installments: rows.map(mapScheduleRow),
      summary: summarizeSchedule(rows),
    },
  };
}

export async function generateLoanRepaymentSchedule(
  supabase: SupabaseClient,
  context: AuthUserContext,
  loanId: string,
  input: GenerateScheduleInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<LoanScheduleResponseDto>> {
  if (!context.institutionId || !hasPermission(context.role, "loans:manage")) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to generate repayment schedules",
    };
  }

  const { data: loanData, error: loanError } = await supabase
    .from("loan_accounts")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", loanId)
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
      error: "Loan account not found",
    };
  }

  const loan = loanData as LoanRow;

  if (loan.status !== "draft" && loan.status !== "active") {
    return {
      ok: false,
      status: 400,
      error: `Cannot generate repayment schedule for loan with status "${loan.status}"`,
    };
  }

  const firstDueDate = input.firstDueDate ?? addMonthsISO(loan.start_date, 1);
  if (firstDueDate < loan.start_date) {
    return {
      ok: false,
      status: 400,
      error: "First due date must be on or after the loan start date",
    };
  }

  const { data: existingRows, error: existingErr } = await supabase
    .from("loan_repayment_schedule")
    .select("id")
    .eq("institution_id", context.institutionId)
    .eq("loan_id", loan.id)
    .limit(1);

  if (existingErr) {
    return {
      ok: false,
      status: 500,
      error: "Failed to check existing repayment schedule",
    };
  }

  if (existingRows && existingRows.length > 0) {
    return {
      ok: false,
      status: 409,
      error: "Repayment schedule has already been generated for this loan",
    };
  }

  const asOfDate = input.asOfDate ?? new Date().toISOString().slice(0, 10);

  let generated;
  try {
    generated = generateAmortizationSchedule({
      principalPaise: toBigIntPaise(loan.principal_paise),
      interestRateBps: loan.interest_rate_bps,
      tenureMonths: loan.tenure_months,
      emiAmountPaise: toBigIntPaise(loan.emi_amount_paise),
      firstDueDate,
      asOfDate,
    });
  } catch (err) {
    return {
      ok: false,
      status: 400,
      error:
        err instanceof Error
          ? err.message
          : "Unable to generate repayment schedule",
    };
  }

  const insertRows = generated.map((item) => ({
    institution_id: context.institutionId!,
    loan_id: loan.id,
    installment_number: item.installmentNumber,
    due_date: item.dueDate,
    emi_amount_paise: item.emiAmountPaise.toString(),
    principal_component_paise: item.principalComponentPaise.toString(),
    interest_component_paise: item.interestComponentPaise.toString(),
    paid_amount_paise: "0",
    outstanding_amount_paise: item.emiAmountPaise.toString(),
    status: item.status,
  }));

  const { data: insertedData, error: insertError } = await supabase
    .from("loan_repayment_schedule")
    .insert(insertRows)
    .select("*");

  if (insertError || !insertedData) {
    const isConflict = insertError?.code === "23505";
    return {
      ok: false,
      status: isConflict ? 409 : 400,
      error: isConflict
        ? "Repayment schedule already exists for this loan"
        : insertError?.message ?? "Failed to persist repayment schedule",
    };
  }

  const scheduleRows = (insertedData as ScheduleRow[]).sort(
    (a, b) => a.installment_number - b.installment_number
  );

  await recordLoanStateHistory({
    institutionId: context.institutionId,
    loanId: loan.id,
    previousState: loan.status,
    newState: loan.status,
    reason: `Generated ${scheduleRows.length}-installment EMI repayment schedule`,
    changedBy: context.userId,
    metadata: {
      installmentCount: scheduleRows.length,
      firstDueDate: scheduleRows[0]?.due_date ?? firstDueDate,
      finalDueDate:
        scheduleRows[scheduleRows.length - 1]?.due_date ?? firstDueDate,
    },
  });

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "loan.schedule_generated",
    targetTable: "loan_repayment_schedule",
    targetId: loan.id,
    summary: `Generated ${scheduleRows.length} EMI installments for loan ${loan.loan_account_number}`,
    metadata: {
      loanId: loan.id,
      installmentCount: scheduleRows.length,
      firstDueDate,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: {
      loan: mapLoanRow(loan),
      installments: scheduleRows.map(mapScheduleRow),
      summary: summarizeSchedule(scheduleRows),
    },
  };
}
