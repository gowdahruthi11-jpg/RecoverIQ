import { toBigIntPaise } from "@/types/phase2";
import type {
  CollectionCaseStatus,
  CollectionPriorityCategory,
  DelinquencyStatus,
  PriorityFactor,
} from "@/types";
import { diffDaysISO } from "@/features/delinquency/engine";

export const COLLECTION_SCORING_VERSION = "v1.0-deterministic-rubric";

export interface CollectionPriorityInput {
  dpd: number;
  totalOverduePaise: bigint;
  principalPaise: bigint;
  missedInstallments: number;
  brokenPromisesCount: number;
  pendingPromisesCount: number;
  nearestPendingPromiseDate: string | null;
  confirmedPaymentsCount: number;
  failedOrReversedPaymentsCount: number;
  lastConfirmedPaymentDate: string | null;
  caseStatus: CollectionCaseStatus;
  episodeStatus: DelinquencyStatus;
  reopenedCount: number;
  hasDisputeOrHardshipOutcome: boolean;
  asOfDate: string;
}

export interface CollectionPriorityResult {
  scoringVersion: string;
  scoreType: "operational_collection_priority";
  priorityScore: number;
  priorityCategory: CollectionPriorityCategory;
  factors: PriorityFactor[];
  recommendedAction: string;
  recommendationRationale: string;
}

function addDaysISO(isoDate: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const dt = new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days)
  );
  return dt.toISOString().slice(0, 10);
}

/**
 * Deterministic, explainable operational collections priority rubric (0–100).
 * Explicitly NOT a statistical Probability of Default (PD) score.
 */
export function computeCollectionPriority(
  input: CollectionPriorityInput
): CollectionPriorityResult {
  if (input.caseStatus === "resolved" || input.caseStatus === "closed") {
    return {
      scoringVersion: COLLECTION_SCORING_VERSION,
      scoreType: "operational_collection_priority",
      priorityScore: 0,
      priorityCategory: "low",
      factors: [
        {
          code: "CASE_INACTIVE",
          label: "Terminal / Resolved Case",
          points: 0,
          detail: `Case is in "${input.caseStatus}" state`,
        },
      ],
      recommendedAction: "no_action_required",
      recommendationRationale: `Case is already ${input.caseStatus}.`,
    };
  }

  const factors: PriorityFactor[] = [];

  // 1. Days Past Due (0..32 pts)
  const dpd = Math.max(0, input.dpd);
  const dpdPoints =
    dpd >= 90
      ? 32
      : dpd >= 60
        ? 26
        : dpd >= 30
          ? 19
          : dpd >= 15
            ? 12
            : dpd >= 1
              ? 6
              : 0;
  factors.push({
    code: "DPD_SEVERITY",
    label: "Days Past Due Severity",
    points: dpdPoints,
    detail: `${dpd} DPD recorded as of ${input.asOfDate}`,
  });

  // 2. Overdue Exposure & Principal Ratio (0..22 pts, integer BigInt math)
  const overduePaise =
    input.totalOverduePaise > BigInt(0) ? input.totalOverduePaise : BigInt(0);
  const overdueRupees = overduePaise / BigInt(100);
  const baseExposurePts =
    overdueRupees >= BigInt(100_000)
      ? 16
      : overdueRupees >= BigInt(25_000)
        ? 12
        : overdueRupees >= BigInt(5_000)
          ? 8
          : overduePaise > BigInt(0)
            ? 4
            : 0;

  let ratioBonusPts = 0;
  if (input.principalPaise > BigInt(0) && overduePaise > BigInt(0)) {
    const ratioBps = (overduePaise * BigInt(10000)) / input.principalPaise;
    ratioBonusPts = ratioBps >= BigInt(2500) ? 6 : ratioBps >= BigInt(1000) ? 3 : 0;
  }
  const exposurePoints = baseExposurePts + ratioBonusPts;
  factors.push({
    code: "OVERDUE_EXPOSURE",
    label: "Overdue Balance Exposure",
    points: exposurePoints,
    detail: `Overdue ₹${overdueRupees.toString()} across active obligations`,
  });

  // 3. Missed Installments (0..12 pts)
  const missedPoints = Math.min(12, Math.max(0, input.missedInstallments) * 4);
  factors.push({
    code: "MISSED_INSTALLMENTS",
    label: "Missed Installments",
    points: missedPoints,
    detail: `${input.missedInstallments} missed/unpaid installment(s)`,
  });

  // 4. Promise-to-Pay Reliability (0..14 pts)
  const brokenPromisePoints = Math.min(
    14,
    Math.max(0, input.brokenPromisesCount) * 7
  );
  if (brokenPromisePoints > 0) {
    factors.push({
      code: "BROKEN_PROMISES",
      label: "Broken Promise History",
      points: brokenPromisePoints,
      detail: `${input.brokenPromisesCount} previously broken promise(s)`,
    });
  }

  // 5. Recent Payment Behaviour & Recency (0..12 pts)
  const daysSincePayment = input.lastConfirmedPaymentDate
    ? diffDaysISO(input.lastConfirmedPaymentDate, input.asOfDate)
    : null;
  const recencyPts =
    daysSincePayment === null
      ? 6
      : daysSincePayment >= 45
        ? 6
        : daysSincePayment >= 21
          ? 4
          : daysSincePayment >= 1
            ? 2
            : 0;
  const failurePts = Math.min(
    6,
    Math.max(0, input.failedOrReversedPaymentsCount) * 3
  );
  const paymentBehaviourPoints = recencyPts + failurePts;
  factors.push({
    code: "PAYMENT_BEHAVIOUR",
    label: "Payment Recency & Failures",
    points: paymentBehaviourPoints,
    detail:
      daysSincePayment === null
        ? `No confirmed payment recorded; ${input.failedOrReversedPaymentsCount} failed/reversed payment(s)`
        : `${daysSincePayment} day(s) since last confirmed payment; ${input.failedOrReversedPaymentsCount} failed/reversed payment(s)`,
  });

  // 6. Case & Episode Escalation / Reopening State (0..8 pts)
  const escalationPts =
    input.caseStatus === "escalated" || input.episodeStatus === "escalated"
      ? 5
      : 0;
  const reopenedPts = input.reopenedCount > 0 ? 3 : 0;
  const caseStatePoints = Math.min(8, escalationPts + reopenedPts);
  if (caseStatePoints > 0) {
    factors.push({
      code: "CASE_STATE",
      label: "Escalation & Reopening Posture",
      points: caseStatePoints,
      detail: `Case "${input.caseStatus}", delinquency "${input.episodeStatus}", reopened ${input.reopenedCount} time(s)`,
    });
  }

  const rawScore =
    dpdPoints +
    exposurePoints +
    missedPoints +
    brokenPromisePoints +
    paymentBehaviourPoints +
    caseStatePoints;
  const priorityScore = Math.max(0, Math.min(100, rawScore));

  const priorityCategory: CollectionPriorityCategory =
    priorityScore >= 75
      ? "critical"
      : priorityScore >= 50
        ? "high"
        : priorityScore >= 25
          ? "medium"
          : "low";

  let recommendedAction: string;
  let recommendationRationale: string;

  if (input.hasDisputeOrHardshipOutcome) {
    recommendedAction = "compliance_hold_and_hardship_review";
    recommendationRationale =
      "Recent activity flagged a borrower dispute or hardship indication; verify fair-practice hold before further outreach.";
  } else if (
    input.pendingPromisesCount > 0 &&
    input.nearestPendingPromiseDate &&
    input.nearestPendingPromiseDate <= addDaysISO(input.asOfDate, 2)
  ) {
    recommendedAction = "monitor_ptp_and_send_payment_reminder";
    recommendationRationale = `Active promise-to-pay is due on ${input.nearestPendingPromiseDate}; send verified payment link reminder and monitor settlement.`;
  } else if (
    priorityCategory === "critical" ||
    input.brokenPromisesCount >= 2 ||
    dpd >= 60
  ) {
    recommendedAction = "supervisor_escalation_and_field_outreach";
    recommendationRationale = `High urgency (${dpd} DPD, score ${priorityScore}/100, ${input.brokenPromisesCount} broken promise(s)); escalate for supervisor review and DRA field outreach.`;
  } else if (priorityCategory === "high") {
    recommendedAction = "senior_agent_call_and_ptp_restructure";
    recommendationRationale = `Elevated risk (${dpd} DPD, score ${priorityScore}/100); schedule senior agent phone outreach to negotiate structured PTP or assistance.`;
  } else if (priorityCategory === "medium") {
    recommendedAction = "structured_call_and_upi_intent_followup";
    recommendationRationale = `Moderate delinquency (${dpd} DPD); initiate structured call follow-up with SatyaPay payment link.`;
  } else {
    recommendedAction = "digital_reminder_sms_whatsapp";
    recommendationRationale = `Early-stage delinquency (${dpd} DPD); send compliant digital reminder via SMS/WhatsApp.`;
  }

  return {
    scoringVersion: COLLECTION_SCORING_VERSION,
    scoreType: "operational_collection_priority",
    priorityScore,
    priorityCategory,
    factors,
    recommendedAction,
    recommendationRationale,
  };
}

export function normalizePaise(value: number | string | bigint): bigint {
  return toBigIntPaise(value);
}
