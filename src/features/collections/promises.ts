import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUserContext } from "@/types/auth";
import type { Database } from "@/types/database";
import { toBigIntPaise } from "@/types/phase2";
import { recordAuditEvent } from "@/lib/auth/audit";
import { hasPermission } from "@/lib/auth/rbac";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { RequestAuditMeta, ServiceResult } from "@/features/borrowers";
import { recordCollectionStateHistory } from "./service";
import type {
  CollectionPromiseDto,
  PromiseAllocationResultDto,
  PromiseListItemDto,
  PromiseListResponseDto,
} from "./types";
import type {
  AllocatePromisePaymentInput,
  CreatePromiseInput,
  ListPromisesQuery,
  UpdatePromiseInput,
} from "./validation";

type PromiseRow = Database["public"]["Tables"]["collection_promises"]["Row"];
type CaseRow = Database["public"]["Tables"]["collection_cases"]["Row"];
type LoanRow = Database["public"]["Tables"]["loan_accounts"]["Row"];
type BorrowerRow = Database["public"]["Tables"]["borrower_accounts"]["Row"];

function canReadCases(context: AuthUserContext): boolean {
  return (
    hasPermission(context.role, "collections:read_all") ||
    hasPermission(context.role, "collections:read_assigned")
  );
}

function mapPromiseRow(row: PromiseRow): CollectionPromiseDto {
  return {
    id: row.id,
    institutionId: row.institution_id,
    caseId: row.case_id,
    loanId: row.loan_id,
    borrowerId: row.borrower_id,
    promisedAmountPaise: String(row.promised_amount_paise),
    fulfilledAmountPaise: String(row.fulfilled_amount_paise),
    promisedDate: row.promised_date,
    status: row.status,
    followUpAction: row.follow_up_action,
    recordedBy: row.recorded_by,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function summarizePromises(rows: PromiseRow[]): PromiseListResponseDto["summary"] {
  let pendingCount = 0;
  let keptCount = 0;
  let partiallyKeptCount = 0;
  let brokenCount = 0;
  let cancelledCount = 0;
  let totalPromised = BigInt(0);
  let totalFulfilled = BigInt(0);

  for (const r of rows) {
    switch (r.status) {
      case "pending":
        pendingCount++;
        break;
      case "kept":
        keptCount++;
        break;
      case "partially_kept":
        partiallyKeptCount++;
        break;
      case "broken":
        brokenCount++;
        break;
      case "cancelled":
        cancelledCount++;
        break;
    }

    if (r.status !== "cancelled") {
      totalPromised += toBigIntPaise(r.promised_amount_paise);
      totalFulfilled += toBigIntPaise(r.fulfilled_amount_paise);
    }
  }

  return {
    pendingCount,
    keptCount,
    partiallyKeptCount,
    brokenCount,
    cancelledCount,
    totalPromisedPaise: totalPromised.toString(),
    totalFulfilledPaise: totalFulfilled.toString(),
  };
}

export async function listCollectionPromises(
  supabase: SupabaseClient,
  context: AuthUserContext,
  query: ListPromisesQuery
): Promise<ServiceResult<PromiseListResponseDto>> {
  if (!context.institutionId || !canReadCases(context)) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: role cannot access promises to pay",
    };
  }

  const offset = (query.page - 1) * query.pageSize;
  let dbQuery = supabase
    .from("collection_promises")
    .select("*", { count: "exact" })
    .eq("institution_id", context.institutionId)
    .order("promised_date", { ascending: true })
    .order("created_at", { ascending: false })
    .range(offset, offset + query.pageSize - 1);

  if (query.caseId) dbQuery = dbQuery.eq("case_id", query.caseId);
  if (query.loanId) dbQuery = dbQuery.eq("loan_id", query.loanId);
  if (query.borrowerId) dbQuery = dbQuery.eq("borrower_id", query.borrowerId);
  if (query.status) dbQuery = dbQuery.eq("status", query.status);

  if (query.overdueOnly) {
    const todayUtc = new Date().toISOString().slice(0, 10);
    dbQuery = dbQuery
      .in("status", ["pending", "partially_kept"])
      .lt("promised_date", todayUtc);
  }

  const [listRes, summaryRes] = await Promise.all([
    dbQuery,
    supabase
      .from("collection_promises")
      .select("status, promised_amount_paise, fulfilled_amount_paise")
      .eq("institution_id", context.institutionId),
  ]);

  if (listRes.error) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load collection promises",
    };
  }

  const rows = (listRes.data ?? []) as PromiseRow[];
  const total = listRes.count ?? rows.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);
  const summaryRows = ((summaryRes.data ?? rows) as PromiseRow[]) ?? rows;

  if (rows.length === 0) {
    return {
      ok: true,
      data: {
        promises: [],
        summary: summarizePromises(summaryRows),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages,
        },
      },
    };
  }

  const caseIds = Array.from(new Set(rows.map((r) => r.case_id)));
  const loanIds = Array.from(new Set(rows.map((r) => r.loan_id)));
  const borrowerIds = Array.from(new Set(rows.map((r) => r.borrower_id)));

  const [casesRes, loansRes, borrowersRes] = await Promise.all([
    supabase
      .from("collection_cases")
      .select("id, case_number")
      .eq("institution_id", context.institutionId)
      .in("id", caseIds),
    supabase
      .from("loan_accounts")
      .select("id, loan_account_number")
      .eq("institution_id", context.institutionId)
      .in("id", loanIds),
    supabase
      .from("borrower_accounts")
      .select("id, full_name")
      .eq("institution_id", context.institutionId)
      .in("id", borrowerIds),
  ]);

  const caseMap = new Map<string, string>();
  for (const c of (casesRes.data ?? []) as Pick<CaseRow, "id" | "case_number">[]) {
    caseMap.set(c.id, c.case_number);
  }
  const loanMap = new Map<string, string>();
  for (const l of (loansRes.data ?? []) as Pick<
    LoanRow,
    "id" | "loan_account_number"
  >[]) {
    loanMap.set(l.id, l.loan_account_number);
  }
  const borrowerMap = new Map<string, string>();
  for (const b of (borrowersRes.data ?? []) as Pick<
    BorrowerRow,
    "id" | "full_name"
  >[]) {
    borrowerMap.set(b.id, b.full_name);
  }

  const items: PromiseListItemDto[] = rows.map((row) => ({
    promise: mapPromiseRow(row),
    caseNumber: caseMap.get(row.case_id) ?? null,
    loanAccountNumber: loanMap.get(row.loan_id) ?? null,
    borrowerName: borrowerMap.get(row.borrower_id) ?? null,
  }));

  return {
    ok: true,
    data: {
      promises: items,
      summary: summarizePromises(summaryRows),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages,
      },
    },
  };
}

export async function createCollectionPromise(
  supabase: SupabaseClient,
  context: AuthUserContext,
  input: CreatePromiseInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ promise: CollectionPromiseDto }>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "collections:ptp_manage")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to record promise-to-pay",
    };
  }

  const { data: caseData, error: caseError } = await supabase
    .from("collection_cases")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", input.caseId)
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

  if (caseRow.status === "resolved" || caseRow.status === "closed") {
    return {
      ok: false,
      status: 400,
      error: `Cannot record a promise-to-pay on a ${caseRow.status} collection case`,
    };
  }

  const amountStr = input.promisedAmountPaise.toString();

  const { data: inserted, error: insertError } = await supabase
    .from("collection_promises")
    .insert({
      institution_id: context.institutionId,
      case_id: caseRow.id,
      loan_id: caseRow.loan_id,
      borrower_id: caseRow.borrower_id,
      promised_amount_paise: amountStr,
      fulfilled_amount_paise: "0",
      promised_date: input.promisedDate,
      status: "pending",
      follow_up_action: input.followUpAction ?? null,
      recorded_by: context.userId,
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    return {
      ok: false,
      status: 400,
      error: insertError?.message ?? "Failed to create promise-to-pay",
    };
  }

  const promiseRow = inserted as PromiseRow;

  await recordCollectionStateHistory({
    institutionId: context.institutionId,
    entityType: "collection_promise",
    entityId: promiseRow.id,
    previousState: null,
    newState: "pending",
    reason: `Promise-to-pay recorded for ${input.promisedDate}`,
    changedBy: context.userId,
    metadata: {
      caseId: caseRow.id,
      promisedAmountPaise: amountStr,
      promisedDate: input.promisedDate,
    },
  });

  // Transition open / in_progress case to ptp_active via admin client without resolving it
  if (caseRow.status === "open" || caseRow.status === "in_progress") {
    const adminClient = createSupabaseAdminClient();
    if (adminClient) {
      const followUpIso = `${input.promisedDate}T09:00:00Z`;
      await adminClient
        .from("collection_cases")
        .update({
          status: "ptp_active",
          next_follow_up_at: followUpIso,
        })
        .eq("institution_id", context.institutionId)
        .eq("id", caseRow.id);

      await recordCollectionStateHistory({
        institutionId: context.institutionId,
        entityType: "collection_case",
        entityId: caseRow.id,
        previousState: caseRow.status,
        newState: "ptp_active",
        reason: `Case moved to ptp_active following promise ${promiseRow.id}`,
        changedBy: context.userId,
      });
    }
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "collection_promise.created",
    targetTable: "collection_promises",
    targetId: promiseRow.id,
    summary: `Recorded pending promise-to-pay on case ${caseRow.case_number}`,
    metadata: {
      caseId: caseRow.id,
      loanId: caseRow.loan_id,
      promisedAmountPaise: amountStr,
      promisedDate: input.promisedDate,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: { promise: mapPromiseRow(promiseRow) },
  };
}

export async function updateCollectionPromise(
  supabase: SupabaseClient,
  context: AuthUserContext,
  promiseId: string,
  input: UpdatePromiseInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<{ promise: CollectionPromiseDto }>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "collections:ptp_reconcile")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to update promise-to-pay status",
    };
  }

  const { data: existingData, error: lookupError } = await supabase
    .from("collection_promises")
    .select("*")
    .eq("institution_id", context.institutionId)
    .eq("id", promiseId)
    .maybeSingle();

  if (lookupError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify promise-to-pay record",
    };
  }

  if (!existingData) {
    return {
      ok: false,
      status: 404,
      error: "Promise-to-pay record not found",
    };
  }

  const existing = existingData as PromiseRow;
  if (existing.status === "kept" || existing.status === "cancelled") {
    return {
      ok: false,
      status: 400,
      error: `Promise with status "${existing.status}" cannot be modified`,
    };
  }

  const updatePayload: Record<string, unknown> = {};
  if (input.status !== undefined) updatePayload.status = input.status;
  if (input.promisedDate !== undefined) {
    updatePayload.promised_date = input.promisedDate;
  }
  if (input.followUpAction !== undefined) {
    updatePayload.follow_up_action = input.followUpAction;
  }

  const { data: updated, error: updateError } = await supabase
    .from("collection_promises")
    .update(updatePayload)
    .eq("institution_id", context.institutionId)
    .eq("id", existing.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return {
      ok: false,
      status: 400,
      error: updateError?.message ?? "Failed to update promise-to-pay",
    };
  }

  const updatedRow = updated as PromiseRow;

  if (input.status !== undefined && input.status !== existing.status) {
    await recordCollectionStateHistory({
      institutionId: context.institutionId,
      entityType: "collection_promise",
      entityId: updatedRow.id,
      previousState: existing.status,
      newState: updatedRow.status,
      reason: input.reason ?? "Promise-to-pay status updated",
      changedBy: context.userId,
    });
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "collection_promise.updated",
    targetTable: "collection_promises",
    targetId: updatedRow.id,
    summary: `Updated promise-to-pay status from ${existing.status} to ${updatedRow.status}`,
    metadata: {
      previousStatus: existing.status,
      newStatus: updatedRow.status,
      reason: input.reason ?? null,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: { promise: mapPromiseRow(updatedRow) },
  };
}

export async function allocateConfirmedPaymentToPromise(
  supabase: SupabaseClient,
  context: AuthUserContext,
  promiseId: string,
  input: AllocatePromisePaymentInput
): Promise<ServiceResult<PromiseAllocationResultDto>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "collections:ptp_reconcile")
  ) {
    return {
      ok: false,
      status: 403,
      error:
        "Forbidden: insufficient role to allocate confirmed payments to promises",
    };
  }

  const { data, error } = await supabase.rpc("allocate_payment_to_promise", {
    p_institution_id: context.institutionId,
    p_promise_id: promiseId,
    p_payment_id: input.paymentId,
    p_amount_paise: input.amountPaise.toString(),
    p_actor_user_id: context.userId,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error) {
    const msg = error.message;
    const lower = msg.toLowerCase();
    const status = lower.includes("access denied")
      ? 403
      : lower.includes("not found")
        ? 404
        : lower.includes("idempotency key already used")
          ? 409
          : 400;
    return { ok: false, status, error: msg };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return {
      ok: false,
      status: 500,
      error: "Promise payment allocation returned no result",
    };
  }

  return {
    ok: true,
    data: {
      allocationId: String(row.allocation_id),
      promiseId: String(row.promise_id),
      promiseStatus: row.promise_status,
      fulfilledAmountPaise: String(row.fulfilled_amount_paise),
      remainingPromisePaise: String(row.remaining_promise_paise),
      idempotentReplay: Boolean(row.idempotent_replay),
    },
  };
}
