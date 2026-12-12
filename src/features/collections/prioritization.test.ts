// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AppRole } from "@/types/auth";

const TEST_INST_ID = "11111111-1111-4111-8111-111111111111";
const TEST_USER_ID = "22222222-2222-4222-8222-222222222222";
const TEST_LOAN_ID = "44444444-4444-4444-8444-444444444444";
const TEST_EPISODE_ID = "55555555-5555-4555-8555-555555555555";
const TEST_CASE_ID = "66666666-6666-4666-8666-666666666666";

const {
  mockAuthState,
  mockQueryState,
  mockRecordAuditEvent,
  mockCreateSupabaseServerClient,
} = vi.hoisted(() => {
  const authState: {
    authenticated: boolean;
    role: AppRole;
    institutionId: string;
  } = {
    authenticated: true,
    role: "manager",
    institutionId: "11111111-1111-4111-8111-111111111111",
  };

  type QueryHandler = (state: {
    table: string;
    op: "select" | "insert" | "update";
    payload?: unknown;
  }) => { data: unknown; error: { message: string } | null };

  const queryState: { handler: QueryHandler } = {
    handler: () => ({ data: null, error: null }),
  };

  const recordAuditEvent = vi.fn(async () => {});

  function createQueryBuilder(table: string) {
    const state: {
      table: string;
      op: "select" | "insert" | "update";
      payload?: unknown;
    } = {
      table,
      op: "select",
    };

    const execute = () => Promise.resolve(queryState.handler(state));

    const builder: Record<string, unknown> = {
      select: () => builder,
      update: (payload: unknown) => {
        state.op = "update";
        state.payload = payload;
        return builder;
      },
      eq: () => builder,
      not: () => builder,
      in: () => builder,
      then: (
        onFulfilled?: (val: unknown) => unknown,
        onRejected?: (err: unknown) => unknown
      ) => execute().then(onFulfilled, onRejected),
    };

    return builder;
  }

  const createSupabaseServerClient = vi.fn(async () => ({
    auth: {
      getUser: vi.fn(async () => {
        if (!authState.authenticated) {
          return {
            data: { user: null },
            error: { message: "Not authenticated" },
          };
        }
        return {
          data: {
            user: {
              id: TEST_USER_ID,
              email: "manager@recoveriq.test",
              user_metadata: { full_name: "Test Manager" },
            },
          },
          error: null,
        };
      }),
    },
    from: (table: string) => {
      if (table === "user_profiles") {
        const result = Promise.resolve({
          data: {
            id: TEST_USER_ID,
            email: "manager@recoveriq.test",
            full_name: "Test Manager",
            default_institution_id: authState.institutionId,
            is_active: true,
          },
          error: null,
        });
        const b: Record<string, unknown> = {
          select: () => b,
          eq: () => b,
          maybeSingle: () => result,
        };
        return b;
      }

      if (table === "institution_memberships") {
        const result = Promise.resolve({
          data: [
            {
              id: "99999999-9999-4999-8999-999999999999",
              institution_id: authState.institutionId,
              role: authState.role,
              status: "active",
              institutions: {
                id: authState.institutionId,
                name: "Test FinBank",
                code: "TFB",
              },
            },
          ],
          error: null,
        });
        const b: Record<string, unknown> = {
          select: () => b,
          eq: () => b,
          order: () => result,
        };
        return b;
      }

      return createQueryBuilder(table);
    },
  }));

  return {
    mockAuthState: authState,
    mockQueryState: queryState,
    mockRecordAuditEvent: recordAuditEvent,
    mockCreateSupabaseServerClient: createSupabaseServerClient,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: mockCreateSupabaseServerClient,
}));

vi.mock("@/lib/auth/audit", () => ({
  extractRequestAuditMetadata: vi.fn(() => ({
    ipAddress: "127.0.0.1",
    userAgent: "vitest",
  })),
  recordAuditEvent: mockRecordAuditEvent,
}));

import {
  COLLECTION_SCORING_VERSION,
  computeCollectionPriority,
} from "./prioritization";
import { POST as prioritizeHandler } from "@/app/api/collections/cases/prioritize/route";

describe("Deterministic & explainable collection prioritisation engine", () => {
  it("computes critical operational priority with explicit contributing factors (not a PD score)", () => {
    const res = computeCollectionPriority({
      dpd: 92,
      totalOverduePaise: BigInt(12_000_000), // INR 1,20,000
      principalPaise: BigInt(20_000_000), // 60% ratio
      missedInstallments: 3,
      brokenPromisesCount: 2,
      pendingPromisesCount: 0,
      nearestPendingPromiseDate: null,
      confirmedPaymentsCount: 1,
      failedOrReversedPaymentsCount: 1,
      lastConfirmedPaymentDate: "2026-01-01",
      caseStatus: "escalated",
      episodeStatus: "escalated",
      reopenedCount: 1,
      hasDisputeOrHardshipOutcome: false,
      asOfDate: "2026-03-15",
    });

    expect(res.scoringVersion).toBe(COLLECTION_SCORING_VERSION);
    expect(res.scoreType).toBe("operational_collection_priority");
    expect(res.priorityScore).toBeGreaterThanOrEqual(75);
    expect(res.priorityScore).toBeLessThanOrEqual(100);
    expect(res.priorityCategory).toBe("critical");
    expect(res.recommendedAction).toBe(
      "supervisor_escalation_and_field_outreach"
    );

    const factorSum = res.factors.reduce((acc, f) => acc + f.points, 0);
    expect(Math.min(100, factorSum)).toBe(res.priorityScore);
  });

  it("prioritizes compliance hold when dispute or hardship was indicated", () => {
    const res = computeCollectionPriority({
      dpd: 65,
      totalOverduePaise: BigInt(5_000_000),
      principalPaise: BigInt(10_000_000),
      missedInstallments: 2,
      brokenPromisesCount: 1,
      pendingPromisesCount: 0,
      nearestPendingPromiseDate: null,
      confirmedPaymentsCount: 0,
      failedOrReversedPaymentsCount: 0,
      lastConfirmedPaymentDate: null,
      caseStatus: "in_progress",
      episodeStatus: "active",
      reopenedCount: 0,
      hasDisputeOrHardshipOutcome: true,
      asOfDate: "2026-03-15",
    });

    expect(res.recommendedAction).toBe("compliance_hold_and_hardship_review");
    expect(res.recommendationRationale).toMatch(/dispute or hardship/i);
  });

  it("recommends PTP monitoring when an active promise is due within 2 days", () => {
    const res = computeCollectionPriority({
      dpd: 18,
      totalOverduePaise: BigInt(888488),
      principalPaise: BigInt(10_000_000),
      missedInstallments: 1,
      brokenPromisesCount: 0,
      pendingPromisesCount: 1,
      nearestPendingPromiseDate: "2026-03-16",
      confirmedPaymentsCount: 2,
      failedOrReversedPaymentsCount: 0,
      lastConfirmedPaymentDate: "2026-02-25",
      caseStatus: "ptp_active",
      episodeStatus: "active",
      reopenedCount: 0,
      hasDisputeOrHardshipOutcome: false,
      asOfDate: "2026-03-15",
    });

    expect(res.priorityCategory).toBe("medium");
    expect(res.recommendedAction).toBe(
      "monitor_ptp_and_send_payment_reminder"
    );
  });

  it("assigns 0 score and no_action_required for resolved/closed cases", () => {
    const res = computeCollectionPriority({
      dpd: 0,
      totalOverduePaise: BigInt(0),
      principalPaise: BigInt(10_000_000),
      missedInstallments: 0,
      brokenPromisesCount: 0,
      pendingPromisesCount: 0,
      nearestPendingPromiseDate: null,
      confirmedPaymentsCount: 12,
      failedOrReversedPaymentsCount: 0,
      lastConfirmedPaymentDate: "2026-03-15",
      caseStatus: "resolved",
      episodeStatus: "resolved",
      reopenedCount: 0,
      hasDisputeOrHardshipOutcome: false,
      asOfDate: "2026-03-15",
    });

    expect(res.priorityScore).toBe(0);
    expect(res.recommendedAction).toBe("no_action_required");
  });
});

describe("Collection prioritisation API (POST /api/collections/cases/prioritize)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.authenticated = true;
    mockAuthState.role = "manager";
    mockAuthState.institutionId = TEST_INST_ID;
    mockQueryState.handler = () => ({ data: null, error: null });
  });

  it("enforces 401/403 RBAC for unauthenticated, agent, borrower, and executive callers", async () => {
    mockAuthState.authenticated = false;
    const unauth = await prioritizeHandler(
      new NextRequest("http://localhost/api/collections/cases/prioritize", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(unauth.status).toBe(401);

    mockAuthState.authenticated = true;
    for (const role of ["agent", "borrower", "executive"] as const) {
      mockAuthState.role = role;
      const forbidden = await prioritizeHandler(
        new NextRequest("http://localhost/api/collections/cases/prioritize", {
          method: "POST",
          body: JSON.stringify({}),
        })
      );
      expect(forbidden.status).toBe(403);
    }
  });

  it("recalculates open case priority using promises, payments, and activities and logs audit event", async () => {
    let updatedPayload: Record<string, unknown> | undefined;

    mockQueryState.handler = ({ table, op, payload }) => {
      if (table === "collection_cases" && op === "select") {
        return {
          data: [
            {
              id: TEST_CASE_ID,
              institution_id: TEST_INST_ID,
              case_number: "COL-2026-0001",
              loan_id: TEST_LOAN_ID,
              borrower_id: "33333333-3333-4333-8333-333333333333",
              delinquency_episode_id: TEST_EPISODE_ID,
              status: "in_progress",
              dpd_snapshot: 45,
              overdue_paise_snapshot: "3000000",
            },
          ],
          error: null,
        };
      }
      if (table === "loan_accounts") {
        return {
          data: [{ id: TEST_LOAN_ID, principal_paise: "10000000" }],
          error: null,
        };
      }
      if (table === "delinquency_episodes") {
        return {
          data: [
            {
              id: TEST_EPISODE_ID,
              dpd: 45,
              total_overdue_paise: "3000000",
              missed_installments: 2,
              last_payment_date: "2026-01-15",
              status: "active",
              reopened_count: 1,
            },
          ],
          error: null,
        };
      }
      if (table === "collection_promises") {
        return {
          data: [
            {
              case_id: TEST_CASE_ID,
              status: "broken",
              promised_date: "2026-02-20",
            },
          ],
          error: null,
        };
      }
      if (table === "loan_payments") {
        return {
          data: [
            {
              loan_id: TEST_LOAN_ID,
              status: "reversed",
              payment_date: "2026-02-18",
            },
          ],
          error: null,
        };
      }
      if (table === "collection_activities") {
        return {
          data: [{ case_id: TEST_CASE_ID, outcome: "no_answer" }],
          error: null,
        };
      }
      if (table === "collection_cases" && op === "update") {
        updatedPayload = payload as Record<string, unknown>;
        return { data: {}, error: null };
      }
      return { data: [], error: null };
    };

    const res = await prioritizeHandler(
      new NextRequest("http://localhost/api/collections/cases/prioritize", {
        method: "POST",
        body: JSON.stringify({ asOfDate: "2026-03-15" }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.casesEvaluated).toBe(1);
    expect(body.scoringVersion).toBe(COLLECTION_SCORING_VERSION);
    expect(body.updatedCases[0].priorityScore).toBeGreaterThanOrEqual(50);
    expect(updatedPayload?.scoring_version).toBe(COLLECTION_SCORING_VERSION);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });
});
