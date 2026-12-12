import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUserContext } from "@/types/auth";
import type { Database } from "@/types/database";
import { toBigIntPaise } from "@/types/phase2";
import { recordAuditEvent } from "@/lib/auth/audit";
import { hasPermission } from "@/lib/auth/rbac";
import type { RequestAuditMeta, ServiceResult } from "@/features/borrowers";
import {
  COLLECTION_SCORING_VERSION,
  computeCollectionPriority,
} from "./prioritization";
import type {
  PrioritizedCaseSummaryDto,
  PrioritizeCasesResultDto,
} from "./types";
import type { PrioritizeCasesInput } from "./validation";

type CaseRow = Database["public"]["Tables"]["collection_cases"]["Row"];
type LoanRow = Database["public"]["Tables"]["loan_accounts"]["Row"];
type DelinquencyRow =
  Database["public"]["Tables"]["delinquency_episodes"]["Row"];
type PromiseRow = Database["public"]["Tables"]["collection_promises"]["Row"];
type PaymentRow = Database["public"]["Tables"]["loan_payments"]["Row"];
type ActivityRow =
  Database["public"]["Tables"]["collection_activities"]["Row"];

export async function prioritizeCollectionCases(
  supabase: SupabaseClient,
  context: AuthUserContext,
  input: PrioritizeCasesInput,
  auditMeta: RequestAuditMeta
): Promise<ServiceResult<PrioritizeCasesResultDto>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "collections:manage")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to run collection prioritisation",
    };
  }

  const asOfDate = input.asOfDate ?? new Date().toISOString().slice(0, 10);

  let casesQuery = supabase
    .from("collection_cases")
    .select("*")
    .eq("institution_id", context.institutionId);

  if (input.caseId) {
    casesQuery = casesQuery.eq("id", input.caseId);
  } else {
    casesQuery = casesQuery.not("status", "in", "(resolved,closed)");
  }

  const { data: caseData, error: caseError } = await casesQuery;
  if (caseError) {
    return {
      ok: false,
      status: 500,
      error: "Failed to load collection cases for prioritisation",
    };
  }

  const cases = (caseData ?? []) as CaseRow[];
  if (input.caseId && cases.length === 0) {
    return {
      ok: false,
      status: 404,
      error: "Collection case not found in this institution",
    };
  }

  if (cases.length === 0) {
    return {
      ok: true,
      data: {
        asOfDate,
        scoringVersion: COLLECTION_SCORING_VERSION,
        casesEvaluated: 0,
        updatedCases: [],
      },
    };
  }

  const loanIds = Array.from(new Set(cases.map((c) => c.loan_id)));
  const episodeIds = Array.from(
    new Set(cases.map((c) => c.delinquency_episode_id))
  );
  const caseIds = cases.map((c) => c.id);

  const [loansRes, episodesRes, promisesRes, paymentsRes, activitiesRes] =
    await Promise.all([
      supabase
        .from("loan_accounts")
        .select("id, principal_paise")
        .eq("institution_id", context.institutionId)
        .in("id", loanIds),
      supabase
        .from("delinquency_episodes")
        .select(
          "id, dpd, total_overdue_paise, missed_installments, last_payment_date, status, reopened_count"
        )
        .eq("institution_id", context.institutionId)
        .in("id", episodeIds),
      supabase
        .from("collection_promises")
        .select("case_id, status, promised_date")
        .eq("institution_id", context.institutionId)
        .in("case_id", caseIds),
      supabase
        .from("loan_payments")
        .select("loan_id, status, payment_date")
        .eq("institution_id", context.institutionId)
        .in("loan_id", loanIds),
      supabase
        .from("collection_activities")
        .select("case_id, outcome")
        .eq("institution_id", context.institutionId)
        .in("case_id", caseIds),
    ]);

  const loanMap = new Map<string, Pick<LoanRow, "id" | "principal_paise">>();
  for (const l of (loansRes.data ?? []) as Pick<
    LoanRow,
    "id" | "principal_paise"
  >[]) {
    loanMap.set(l.id, l);
  }

  const episodeMap = new Map<string, DelinquencyRow>();
  for (const ep of (episodesRes.data ?? []) as DelinquencyRow[]) {
    episodeMap.set(ep.id, ep);
  }

  const promisesByCase = new Map<
    string,
    Array<Pick<PromiseRow, "status" | "promised_date">>
  >();
  for (const p of (promisesRes.data ?? []) as Pick<
    PromiseRow,
    "case_id" | "status" | "promised_date"
  >[]) {
    const arr = promisesByCase.get(p.case_id) ?? [];
    arr.push(p);
    promisesByCase.set(p.case_id, arr);
  }

  const paymentsByLoan = new Map<
    string,
    Array<Pick<PaymentRow, "status" | "payment_date">>
  >();
  for (const pay of (paymentsRes.data ?? []) as Pick<
    PaymentRow,
    "loan_id" | "status" | "payment_date"
  >[]) {
    const arr = paymentsByLoan.get(pay.loan_id) ?? [];
    arr.push(pay);
    paymentsByLoan.set(pay.loan_id, arr);
  }

  const activitiesByCase = new Map<
    string,
    Array<Pick<ActivityRow, "outcome">>
  >();
  for (const act of (activitiesRes.data ?? []) as Pick<
    ActivityRow,
    "case_id" | "outcome"
  >[]) {
    const arr = activitiesByCase.get(act.case_id) ?? [];
    arr.push(act);
    activitiesByCase.set(act.case_id, arr);
  }

  const updatedCases: PrioritizedCaseSummaryDto[] = [];

  for (const c of cases) {
    const loan = loanMap.get(c.loan_id);
    const episode = episodeMap.get(c.delinquency_episode_id);
    const casePromises = promisesByCase.get(c.id) ?? [];
    const loanPayments = paymentsByLoan.get(c.loan_id) ?? [];
    const caseActivities = activitiesByCase.get(c.id) ?? [];

    let brokenPromisesCount = 0;
    let pendingPromisesCount = 0;
    let nearestPendingPromiseDate: string | null = null;
    for (const p of casePromises) {
      if (p.status === "broken") brokenPromisesCount++;
      if (p.status === "pending" || p.status === "partially_kept") {
        pendingPromisesCount++;
        if (
          !nearestPendingPromiseDate ||
          p.promised_date < nearestPendingPromiseDate
        ) {
          nearestPendingPromiseDate = p.promised_date;
        }
      }
    }

    let confirmedPaymentsCount = 0;
    let failedOrReversedPaymentsCount = 0;
    let lastConfirmedPaymentDate: string | null =
      episode?.last_payment_date ?? null;

    for (const pay of loanPayments) {
      if (pay.status === "confirmed") {
        confirmedPaymentsCount++;
        if (
          !lastConfirmedPaymentDate ||
          pay.payment_date > lastConfirmedPaymentDate
        ) {
          lastConfirmedPaymentDate = pay.payment_date;
        }
      } else if (pay.status === "failed" || pay.status === "reversed") {
        failedOrReversedPaymentsCount++;
      }
    }

    const hasDisputeOrHardshipOutcome = caseActivities.some(
      (a) =>
        a.outcome === "dispute_raised" || a.outcome === "hardship_indicated"
    );

    const dpd = episode?.dpd ?? c.dpd_snapshot;
    const totalOverduePaise = episode
      ? toBigIntPaise(episode.total_overdue_paise)
      : toBigIntPaise(c.overdue_paise_snapshot);

    const result = computeCollectionPriority({
      dpd,
      totalOverduePaise,
      principalPaise: loan ? toBigIntPaise(loan.principal_paise) : BigInt(0),
      missedInstallments: episode?.missed_installments ?? 0,
      brokenPromisesCount,
      pendingPromisesCount,
      nearestPendingPromiseDate,
      confirmedPaymentsCount,
      failedOrReversedPaymentsCount,
      lastConfirmedPaymentDate,
      caseStatus: c.status,
      episodeStatus: episode?.status ?? "active",
      reopenedCount: episode?.reopened_count ?? 0,
      hasDisputeOrHardshipOutcome,
      asOfDate,
    });

    const { error: updateErr } = await supabase
      .from("collection_cases")
      .update({
        priority_score: result.priorityScore,
        priority_category: result.priorityCategory,
        priority_factors: result.factors,
        scoring_version: result.scoringVersion,
        recommended_action: result.recommendedAction,
        dpd_snapshot: dpd,
        overdue_paise_snapshot: totalOverduePaise.toString(),
      })
      .eq("institution_id", context.institutionId)
      .eq("id", c.id);

    if (!updateErr) {
      updatedCases.push({
        caseId: c.id,
        caseNumber: c.case_number,
        priorityScore: result.priorityScore,
        priorityCategory: result.priorityCategory,
        recommendedAction: result.recommendedAction,
        recommendationRationale: result.recommendationRationale,
        factors: result.factors,
        scoringVersion: result.scoringVersion,
      });
    }
  }

  await recordAuditEvent({
    institutionId: context.institutionId,
    actorUserId: context.userId,
    actorRole: context.role,
    eventType: "collection_cases.prioritized",
    targetTable: "collection_cases",
    targetId: input.caseId ?? context.institutionId,
    summary: `Prioritized ${updatedCases.length} collection case(s) using ${COLLECTION_SCORING_VERSION}`,
    metadata: {
      asOfDate,
      caseId: input.caseId ?? null,
      casesEvaluated: cases.length,
      casesUpdated: updatedCases.length,
    },
    ...auditMeta,
  });

  return {
    ok: true,
    data: {
      asOfDate,
      scoringVersion: COLLECTION_SCORING_VERSION,
      casesEvaluated: cases.length,
      updatedCases,
    },
  };
}
