import type {
  DelinquencyStatus,
  LoanStatus,
  RepaymentStatus,
} from "@/types/phase2";

const MS_PER_DAY = 86_400_000;

export function diffDaysISO(earlierIso: string, laterIso: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(earlierIso);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(laterIso);
  if (!m1 || !m2) {
    throw new Error(`Invalid ISO date passed to diffDaysISO: "${earlierIso}" / "${laterIso}"`);
  }

  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  if (t2 <= t1) {
    return 0;
  }

  return Math.floor((t2 - t1) / MS_PER_DAY);
}

export interface EvaluatableScheduleInstallment {
  id: string;
  dueDate: string;
  outstandingAmountPaise: bigint;
  status: RepaymentStatus;
}

export interface ScheduleStatusChange {
  scheduleId: string;
  previousStatus: RepaymentStatus;
  nextStatus: "due" | "overdue";
}

export interface LoanDelinquencyEvaluation {
  isDelinquent: boolean;
  startDate: string | null;
  dpd: number;
  totalOverduePaise: bigint;
  missedInstallments: number;
  lastPaymentDate: string | null;
  scheduleStatusChanges: ScheduleStatusChange[];
}

const TERMINAL_LOAN_STATUSES: ReadonlySet<LoanStatus> = new Set([
  "closed",
  "settled",
  "written_off",
]);

/**
 * Pure deterministic delinquency evaluator using integer paise and UTC date diffs.
 * Does not apply simplistic regulatory NPA classifications.
 */
export function evaluateLoanDelinquency(params: {
  loanStatus: LoanStatus;
  scheduleRows: ReadonlyArray<EvaluatableScheduleInstallment>;
  lastConfirmedPaymentDate: string | null;
  asOfDate: string;
}): LoanDelinquencyEvaluation {
  const { loanStatus, scheduleRows, lastConfirmedPaymentDate, asOfDate } =
    params;

  if (TERMINAL_LOAN_STATUSES.has(loanStatus)) {
    return {
      isDelinquent: false,
      startDate: null,
      dpd: 0,
      totalOverduePaise: BigInt(0),
      missedInstallments: 0,
      lastPaymentDate: lastConfirmedPaymentDate,
      scheduleStatusChanges: [],
    };
  }

  let totalOverdue = BigInt(0);
  let missedInstallments = 0;
  let earliestOverdueDueDate: string | null = null;
  const scheduleStatusChanges: ScheduleStatusChange[] = [];

  for (const row of scheduleRows) {
    if (
      row.status === "cancelled" ||
      row.status === "paid" ||
      row.outstandingAmountPaise <= BigInt(0)
    ) {
      continue;
    }

    if (row.dueDate < asOfDate) {
      totalOverdue += row.outstandingAmountPaise;
      missedInstallments += 1;

      if (!earliestOverdueDueDate || row.dueDate < earliestOverdueDueDate) {
        earliestOverdueDueDate = row.dueDate;
      }

      if (row.status === "upcoming" || row.status === "due") {
        scheduleStatusChanges.push({
          scheduleId: row.id,
          previousStatus: row.status,
          nextStatus: "overdue",
        });
      }
    } else if (row.dueDate === asOfDate && row.status === "upcoming") {
      scheduleStatusChanges.push({
        scheduleId: row.id,
        previousStatus: row.status,
        nextStatus: "due",
      });
    }
  }

  if (missedInstallments === 0 || !earliestOverdueDueDate) {
    return {
      isDelinquent: false,
      startDate: null,
      dpd: 0,
      totalOverduePaise: BigInt(0),
      missedInstallments: 0,
      lastPaymentDate: lastConfirmedPaymentDate,
      scheduleStatusChanges,
    };
  }

  return {
    isDelinquent: true,
    startDate: earliestOverdueDueDate,
    dpd: diffDaysISO(earliestOverdueDueDate, asOfDate),
    totalOverduePaise: totalOverdue,
    missedInstallments,
    lastPaymentDate: lastConfirmedPaymentDate,
    scheduleStatusChanges,
  };
}

export interface ExistingOpenEpisodeSnapshot {
  id: string;
  status: Extract<DelinquencyStatus, "active" | "escalated">;
  startDate: string;
  dpd: number;
  totalOverduePaise: bigint;
  missedInstallments: number;
  lastPaymentDate: string | null;
}

export interface ExistingResolvedEpisodeSnapshot {
  id: string;
  startDate: string;
  resolutionDate: string | null;
  reopenedCount: number;
}

export type EpisodeMutationAction =
  | { type: "noop" }
  | {
      type: "create_new";
      startDate: string;
      dpd: number;
      totalOverduePaise: bigint;
      missedInstallments: number;
      lastPaymentDate: string | null;
    }
  | {
      type: "update_open";
      episodeId: string;
      status: Extract<DelinquencyStatus, "active" | "escalated">;
      startDate: string;
      dpd: number;
      totalOverduePaise: bigint;
      missedInstallments: number;
      lastPaymentDate: string | null;
      changed: boolean;
    }
  | {
      type: "reopen_resolved";
      episodeId: string;
      previousResolutionDate: string | null;
      startDate: string;
      dpd: number;
      totalOverduePaise: bigint;
      missedInstallments: number;
      lastPaymentDate: string | null;
      reopenedCount: number;
    }
  | {
      type: "resolve_open";
      episodeId: string;
      previousStatus: Extract<DelinquencyStatus, "active" | "escalated">;
      resolutionDate: string;
    }
  | {
      type: "close_open";
      episodeId: string;
      previousStatus: Extract<DelinquencyStatus, "active" | "escalated">;
      resolutionDate: string;
    };

const REOPEN_WINDOW_DAYS = 30;

/**
 * Resolves how a loan's delinquency evaluation transitions open/resolved episodes:
 * - Preserves `escalated` status while delinquent.
 * - Reopens a `resolved` episode if relapse happens within 30 days or if an earlier
 *   installment (e.g. from payment reversal) is overdue.
 * - Preserves older historical episodes untouched and starts a new episode otherwise.
 */
export function decideEpisodeAction(params: {
  evaluation: LoanDelinquencyEvaluation;
  openEpisode: ExistingOpenEpisodeSnapshot | null;
  latestResolvedEpisode: ExistingResolvedEpisodeSnapshot | null;
  loanStatus: LoanStatus;
  asOfDate: string;
}): EpisodeMutationAction {
  const {
    evaluation,
    openEpisode,
    latestResolvedEpisode,
    loanStatus,
    asOfDate,
  } = params;

  if (evaluation.isDelinquent && evaluation.startDate) {
    if (openEpisode) {
      const effectiveStartDate =
        openEpisode.startDate <= evaluation.startDate
          ? openEpisode.startDate
          : evaluation.startDate;
      const effectiveDpd = diffDaysISO(effectiveStartDate, asOfDate);

      const changed =
        openEpisode.startDate !== effectiveStartDate ||
        openEpisode.dpd !== effectiveDpd ||
        openEpisode.totalOverduePaise !== evaluation.totalOverduePaise ||
        openEpisode.missedInstallments !== evaluation.missedInstallments ||
        openEpisode.lastPaymentDate !== evaluation.lastPaymentDate;

      return {
        type: "update_open",
        episodeId: openEpisode.id,
        status: openEpisode.status,
        startDate: effectiveStartDate,
        dpd: effectiveDpd,
        totalOverduePaise: evaluation.totalOverduePaise,
        missedInstallments: evaluation.missedInstallments,
        lastPaymentDate: evaluation.lastPaymentDate,
        changed,
      };
    }

    if (latestResolvedEpisode) {
      const withinCureWindow =
        latestResolvedEpisode.resolutionDate !== null &&
        diffDaysISO(latestResolvedEpisode.resolutionDate, asOfDate) <=
          REOPEN_WINDOW_DAYS;
      const earlierInstallmentReopened =
        latestResolvedEpisode.resolutionDate !== null &&
        evaluation.startDate <= latestResolvedEpisode.resolutionDate;

      if (withinCureWindow || earlierInstallmentReopened) {
        return {
          type: "reopen_resolved",
          episodeId: latestResolvedEpisode.id,
          previousResolutionDate: latestResolvedEpisode.resolutionDate,
          startDate: evaluation.startDate,
          dpd: evaluation.dpd,
          totalOverduePaise: evaluation.totalOverduePaise,
          missedInstallments: evaluation.missedInstallments,
          lastPaymentDate: evaluation.lastPaymentDate,
          reopenedCount: latestResolvedEpisode.reopenedCount + 1,
        };
      }
    }

    return {
      type: "create_new",
      startDate: evaluation.startDate,
      dpd: evaluation.dpd,
      totalOverduePaise: evaluation.totalOverduePaise,
      missedInstallments: evaluation.missedInstallments,
      lastPaymentDate: evaluation.lastPaymentDate,
    };
  }

  if (openEpisode) {
    if (TERMINAL_LOAN_STATUSES.has(loanStatus)) {
      return {
        type: "close_open",
        episodeId: openEpisode.id,
        previousStatus: openEpisode.status,
        resolutionDate: asOfDate,
      };
    }

    return {
      type: "resolve_open",
      episodeId: openEpisode.id,
      previousStatus: openEpisode.status,
      resolutionDate: asOfDate,
    };
  }

  return { type: "noop" };
}
