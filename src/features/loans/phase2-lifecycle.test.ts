// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  addMonthsISO,
  computeIntegerEmiPaise,
  generateAmortizationSchedule,
} from "./emi-math";
import {
  decideEpisodeAction,
  evaluateLoanDelinquency,
} from "@/features/delinquency/engine";
import { validateLoanStatusTransition } from "./validation";

describe("Phase 2 integrated financial lifecycle (integer paise, zero float)", () => {
  it("flows cleanly from origination -> schedule -> partial payment delinquency -> cure -> reversal reopen", () => {
    const principalPaise = BigInt(10_000_000); // INR 1,00,000.00
    const interestRateBps = 1200; // 12.00% p.a.
    const tenureMonths = 12;
    const startDate = "2026-01-15";

    const emiPaise = computeIntegerEmiPaise({
      principalPaise,
      interestRateBps,
      tenureMonths,
    });
    expect(emiPaise).toBe(BigInt(888488));
    expect(addMonthsISO(startDate, tenureMonths)).toBe("2027-01-15");

    const schedule = generateAmortizationSchedule({
      principalPaise,
      interestRateBps,
      tenureMonths,
      emiAmountPaise: emiPaise,
      firstDueDate: "2026-02-15",
      asOfDate: "2026-01-15",
    });

    expect(schedule).toHaveLength(12);
    const totalScheduledPrincipal = schedule.reduce(
      (sum, row) => sum + row.principalComponentPaise,
      BigInt(0)
    );
    expect(totalScheduledPrincipal).toBe(principalPaise);

    // Loan cannot be marked closed while principal remains
    expect(
      validateLoanStatusTransition({
        currentStatus: "active",
        nextStatus: "closed",
        outstandingPrincipalPaise: principalPaise,
      }).ok
    ).toBe(false);

    // Step 1: On 2026-02-25, installment #1 (due 2026-02-15) has a partial payment of INR 4,000.00
    const partialPaidRemaining = emiPaise - BigInt(400_000);
    const evalPartial = evaluateLoanDelinquency({
      loanStatus: "active",
      asOfDate: "2026-02-25",
      lastConfirmedPaymentDate: "2026-02-20",
      scheduleRows: schedule.map((row) => ({
        id: `sched-${row.installmentNumber}`,
        dueDate: row.dueDate,
        outstandingAmountPaise:
          row.installmentNumber === 1
            ? partialPaidRemaining
            : row.emiAmountPaise,
        status: row.installmentNumber === 1 ? "partially_paid" : "upcoming",
      })),
    });

    expect(evalPartial.isDelinquent).toBe(true);
    expect(evalPartial.dpd).toBe(10);
    expect(evalPartial.missedInstallments).toBe(1);
    expect(evalPartial.totalOverduePaise).toBe(partialPaidRemaining);

    const openAction = decideEpisodeAction({
      evaluation: evalPartial,
      openEpisode: null,
      latestResolvedEpisode: null,
      loanStatus: "active",
      asOfDate: "2026-02-25",
    });
    expect(openAction.type).toBe("create_new");

    // Step 2: On 2026-02-27, remaining balance of installment #1 is paid -> episode resolves
    const evalCured = evaluateLoanDelinquency({
      loanStatus: "active",
      asOfDate: "2026-02-27",
      lastConfirmedPaymentDate: "2026-02-27",
      scheduleRows: schedule.map((row) => ({
        id: `sched-${row.installmentNumber}`,
        dueDate: row.dueDate,
        outstandingAmountPaise:
          row.installmentNumber === 1 ? BigInt(0) : row.emiAmountPaise,
        status: row.installmentNumber === 1 ? "paid" : "upcoming",
      })),
    });

    expect(evalCured.isDelinquent).toBe(false);
    const resolveAction = decideEpisodeAction({
      evaluation: evalCured,
      openEpisode: {
        id: "ep-1",
        status: "active",
        startDate: "2026-02-15",
        dpd: 10,
        totalOverduePaise: partialPaidRemaining,
        missedInstallments: 1,
        lastPaymentDate: "2026-02-20",
      },
      latestResolvedEpisode: null,
      loanStatus: "active",
      asOfDate: "2026-02-27",
    });
    expect(resolveAction.type).toBe("resolve_open");

    // Step 3: On 2026-03-02, payment #2 bounces and is reversed -> installment #1 is unpaid again -> reopens resolved episode!
    const evalReversed = evaluateLoanDelinquency({
      loanStatus: "active",
      asOfDate: "2026-03-02",
      lastConfirmedPaymentDate: "2026-02-20",
      scheduleRows: schedule.map((row) => ({
        id: `sched-${row.installmentNumber}`,
        dueDate: row.dueDate,
        outstandingAmountPaise:
          row.installmentNumber === 1
            ? partialPaidRemaining
            : row.emiAmountPaise,
        status: row.installmentNumber === 1 ? "partially_paid" : "upcoming",
      })),
    });

    const reopenAction = decideEpisodeAction({
      evaluation: evalReversed,
      openEpisode: null,
      latestResolvedEpisode: {
        id: "ep-1",
        startDate: "2026-02-15",
        resolutionDate: "2026-02-27",
        reopenedCount: 0,
      },
      loanStatus: "active",
      asOfDate: "2026-03-02",
    });
    expect(reopenAction.type).toBe("reopen_resolved");
    if (reopenAction.type === "reopen_resolved") {
      expect(reopenAction.reopenedCount).toBe(1);
      expect(reopenAction.dpd).toBe(15);
    }
  });
});
