// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/types/auth";
import { computeCollectionPriority } from "./prioritization";
import {
  allocatePromisePaymentSchema,
  updatePromiseSchema,
  validateCollectionCaseTransition,
} from "./validation";
import {
  computeAgentWorkloadSummaries,
  recommendAgentsForAssignment,
} from "./workload";

const TEST_INST_ID = "11111111-1111-4111-8111-111111111111";
const TEST_USER_ID = "22222222-2222-4222-8222-222222222222";
const AGENT_A_ID = "77777777-7777-4777-8777-777777777777";
const AGENT_B_ID = "88888888-8888-4888-8888-888888888888";

const { mockAuthState, mockRpcHandler, mockCreateSupabaseServerClient } =
  vi.hoisted(() => {
    const authState: {
      authenticated: boolean;
      role: AppRole;
      institutionId: string;
    } = {
      authenticated: true,
      role: "executive",
      institutionId: "11111111-1111-4111-8111-111111111111",
    };

    const rpcHandler = vi.fn(async (fnName: string) => {
      if (fnName === "get_phase3_executive_collections_summary") {
        return {
          data: [
            {
              institution_id: TEST_INST_ID,
              open_cases: 3,
              in_progress_cases: 5,
              ptp_active_cases: 2,
              escalated_cases: 1,
              resolved_cases: 4,
              closed_cases: 1,
              low_priority_open_cases: 2,
              medium_priority_open_cases: 4,
              high_priority_open_cases: 3,
              critical_priority_open_cases: 2,
              total_open_overdue_paise: "9500000",
              pending_ptp_count: 2,
              kept_ptp_count: 3,
              partially_kept_ptp_count: 1,
              broken_ptp_count: 1,
              total_promised_paise: "4000000",
              total_fulfilled_paise: "2500000",
              ptp_fulfilment_rate_bps: 6250,
              agents_with_open_cases: 3,
              followups_due_count: 2,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });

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
                email: "exec@recoveriq.test",
                user_metadata: { full_name: "Test Executive" },
              },
            },
            error: null,
          };
        }),
      },
      rpc: rpcHandler,
      from: (table: string) => {
        if (table === "user_profiles") {
          const b: Record<string, unknown> = {
            select: () => b,
            eq: () => b,
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  id: TEST_USER_ID,
                  email: "exec@recoveriq.test",
                  full_name: "Test Executive",
                  default_institution_id: authState.institutionId,
                  is_active: true,
                },
                error: null,
              }),
          };
          return b;
        }
        if (table === "institution_memberships") {
          const b: Record<string, unknown> = {
            select: () => b,
            eq: () => b,
            order: () => b,
            limit: () => b,
            then: (
              onFulfilled?: (val: unknown) => unknown,
              onRejected?: (err: unknown) => unknown
            ) =>
              Promise.resolve({
                data: [
                  {
                    id: "mem-1",
                    institution_id: authState.institutionId,
                    role: authState.role,
                    status: "active",
                    institutions: {
                      id: authState.institutionId,
                      name: "RecoverIQ Demo NBFC",
                      status: "active",
                    },
                  },
                ],
                error: null,
              }).then(onFulfilled, onRejected),
          };
          return b;
        }
        return {};
      },
    }));

    return {
      mockAuthState: authState,
      mockRpcHandler: rpcHandler,
      mockCreateSupabaseServerClient: createSupabaseServerClient,
    };
  });

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: mockCreateSupabaseServerClient,
}));

import { GET as executiveSummaryHandler } from "@/app/api/collections/executive-summary/route";

describe("Phase 3 integrated collections lifecycle & executive security", () => {
  beforeEach(() => {
    mockAuthState.authenticated = true;
    mockAuthState.role = "executive";
    mockAuthState.institutionId = TEST_INST_ID;
    mockRpcHandler.mockClear();
  });

  it("coordinates prioritisation, workload balancing, lifecycle guards, and promise allocation rules", () => {
    // 1. Operational priority calculation on a delinquent loan (never PD)
    const initialPriority = computeCollectionPriority({
      dpd: 48,
      totalOverduePaise: BigInt(4_500_000),
      principalPaise: BigInt(15_000_000),
      missedInstallments: 2,
      brokenPromisesCount: 1,
      pendingPromisesCount: 0,
      nearestPendingPromiseDate: null,
      confirmedPaymentsCount: 1,
      failedOrReversedPaymentsCount: 0,
      lastConfirmedPaymentDate: "2026-01-15",
      caseStatus: "in_progress",
      episodeStatus: "active",
      reopenedCount: 0,
      hasDisputeOrHardshipOutcome: false,
      asOfDate: "2026-03-15",
    });

    expect(initialPriority.scoreType).toBe("operational_collection_priority");
    expect(initialPriority.priorityScore).toBeGreaterThanOrEqual(50);

    // 2. Workload balancing recommends available Agent B over loaded Agent A
    const workload = computeAgentWorkloadSummaries({
      asOfIso: "2026-03-15T10:00:00Z",
      agents: [
        {
          userId: AGENT_A_ID,
          fullName: "Agent Alpha",
          email: "alpha@recoveriq.test",
        },
        {
          userId: AGENT_B_ID,
          fullName: "Agent Beta",
          email: "beta@recoveriq.test",
        },
      ],
      cases: [
        {
          id: "case-existing",
          assignedAgentId: AGENT_A_ID,
          status: "escalated",
          priorityScore: 88,
          priorityCategory: "critical",
          dpdSnapshot: 90,
          overduePaiseSnapshot: "9000000",
          nextFollowUpAt: "2026-03-14T08:00:00Z",
        },
      ],
      pendingPromises: [],
    });

    const recs = recommendAgentsForAssignment({
      agents: workload.agents,
      targetCase: {
        id: "case-new",
        priorityCategory: initialPriority.priorityCategory,
        status: "open",
        assignedAgentId: null,
      },
    });
    expect(recs[0]?.agentUserId).toBe(AGENT_B_ID);

    // 3. Promises cannot be manually flipped to kept without confirmed payment allocation
    const forgedKept = updatePromiseSchema.safeParse({ status: "kept" });
    expect(forgedKept.success).toBe(false);

    const validAllocation = allocatePromisePaymentSchema.safeParse({
      paymentId: "44444444-4444-4444-8444-444444444444",
      amountPaise: "2000000",
      idempotencyKey: "ptp-alloc-20260315-001",
    });
    expect(validAllocation.success).toBe(true);

    // 4. Case cannot resolve while delinquency remains open; resolved case requires controlled reopen
    expect(
      validateCollectionCaseTransition({
        currentStatus: "ptp_active",
        nextStatus: "resolved",
        hasOpenDelinquency: true,
      }).ok
    ).toBe(false);

    expect(
      validateCollectionCaseTransition({
        currentStatus: "resolved",
        nextStatus: "in_progress",
        hasOpenDelinquency: true,
      }).ok
    ).toBe(false);

    expect(
      validateCollectionCaseTransition({
        currentStatus: "in_progress",
        nextStatus: "resolved",
        hasOpenDelinquency: false,
      }).ok
    ).toBe(true);
  });

  it("enforces zero-PII executive summary access and blocks agent and borrower roles", async () => {
    for (const blockedRole of ["agent", "borrower"] as const) {
      mockAuthState.role = blockedRole;
      const blockedRes = await executiveSummaryHandler();
      expect(blockedRes.status).toBe(403);
    }

    mockAuthState.role = "executive";
    const res = await executiveSummaryHandler();
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;

    expect(mockRpcHandler).toHaveBeenCalledWith(
      "get_phase3_executive_collections_summary",
      { p_institution_id: TEST_INST_ID }
    );
    expect(json.totalOpenOverduePaise).toBe("9500000");
    expect(json.ptpFulfilmentRateBps).toBe(6250);
    // Explicitly confirm zero borrower/case/payment PII keys exist in DTO
    expect(json).not.toHaveProperty("borrowerName");
    expect(json).not.toHaveProperty("borrowerId");
    expect(json).not.toHaveProperty("caseId");
    expect(json).not.toHaveProperty("phone");
  });
});
