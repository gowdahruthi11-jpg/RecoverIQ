// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AppRole } from "@/types/auth";

const TEST_INST_ID = "11111111-1111-4111-8111-111111111111";
const TEST_USER_ID = "22222222-2222-4222-8222-222222222222";
const TEST_CASE_ID = "66666666-6666-4666-8666-666666666666";
const AGENT_A_ID = "77777777-7777-4777-8777-777777777777";
const AGENT_B_ID = "88888888-8888-4888-8888-888888888888";
const TEST_HISTORY_ID = "99999999-9999-4999-8999-999999999999";

const {
  mockAuthState,
  mockQueryState,
  mockRpcHandler,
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
    op: "select";
  }) => {
    data: unknown;
    error: { message: string; code?: string } | null;
    count?: number | null;
  };

  const queryState: { handler: QueryHandler } = {
    handler: () => ({ data: null, error: null, count: 0 }),
  };

  const rpcHandler = vi.fn(
    async (...args: [string, Record<string, unknown>]) => {
      void args;
      return {
        data: [
          {
            case_id: TEST_CASE_ID,
            from_agent_id: AGENT_A_ID,
            to_agent_id: AGENT_B_ID,
            assignment_history_id: TEST_HISTORY_ID,
          },
        ] as unknown,
        error: null as { message: string } | null,
      };
    }
  );

  const recordAuditEvent = vi.fn(async () => {});

  function createQueryBuilder(table: string) {
    const state = {
      table,
      op: "select" as const,
    };

    const execute = () => Promise.resolve(queryState.handler(state));

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: () => builder,
      not: () => builder,
      in: () => builder,
      or: () => builder,
      order: () => builder,
      range: () => builder,
      limit: () => builder,
      single: () => execute(),
      maybeSingle: () => execute(),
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
    rpc: rpcHandler,
    from: (table: string) => {
      if (table === "user_profiles") {
        let isSingle = false;
        const b: Record<string, unknown> = {
          select: () => b,
          eq: () => b,
          in: () =>
            Promise.resolve({
              data: [
                {
                  id: AGENT_A_ID,
                  full_name: "Agent Alpha",
                  email: "alpha@recoveriq.test",
                },
                {
                  id: AGENT_B_ID,
                  full_name: "Agent Beta",
                  email: "beta@recoveriq.test",
                },
                {
                  id: TEST_USER_ID,
                  full_name: "Test Manager",
                  email: "manager@recoveriq.test",
                },
              ],
              error: null,
            }),
          maybeSingle: () => {
            isSingle = true;
            return Promise.resolve({
              data: {
                id: TEST_USER_ID,
                email: "manager@recoveriq.test",
                full_name: "Test Manager",
                default_institution_id: authState.institutionId,
                is_active: true,
              },
              error: null,
            });
          },
          then: (
            onFulfilled?: (val: unknown) => unknown,
            onRejected?: (err: unknown) => unknown
          ) => {
            void isSingle;
            return Promise.resolve({ data: [], error: null }).then(
              onFulfilled,
              onRejected
            );
          },
        };
        return b;
      }

      if (table === "institution_memberships") {
        let isSingleCheck = false;
        let isAgentList = false;
        const b: Record<string, unknown> = {
          select: (cols?: string) => {
            if (cols?.includes("user_profiles")) {
              isAgentList = true;
            }
            return b;
          },
          eq: () => b,
          order: () => b,
          limit: () => b,
          maybeSingle: () => {
            isSingleCheck = true;
            return queryState.handler({
              table: isAgentList ? "agent_membership_verify" : table,
              op: "select",
            });
          },
          then: (
            onFulfilled?: (val: unknown) => unknown,
            onRejected?: (err: unknown) => unknown
          ) => {
            if (!isSingleCheck && isAgentList) {
              return Promise.resolve(
                queryState.handler({
                  table: "institution_agents",
                  op: "select",
                })
              ).then(onFulfilled, onRejected);
            }
            return Promise.resolve({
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
            }).then(onFulfilled, onRejected);
          },
        };
        return b;
      }

      return createQueryBuilder(table);
    },
  }));

  return {
    mockAuthState: authState,
    mockQueryState: queryState,
    mockRpcHandler: rpcHandler,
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
  computeAgentWorkloadSummaries,
  recommendAgentsForAssignment,
} from "./workload";
import { POST as assignCaseHandler } from "@/app/api/collections/cases/[id]/assign/route";
import { GET as workloadHandler } from "@/app/api/collections/agents/workload/route";
import { GET as assignmentsHistoryHandler } from "@/app/api/collections/assignments/route";

function makeCaseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_CASE_ID,
    institution_id: TEST_INST_ID,
    case_number: "COL-2026-CASE01",
    loan_id: "44444444-4444-4444-8444-444444444444",
    borrower_id: "33333333-3333-4333-8333-333333333333",
    delinquency_episode_id: "55555555-5555-4555-8555-555555555555",
    assigned_agent_id: AGENT_A_ID,
    status: "in_progress",
    priority_score: 78,
    priority_category: "critical",
    priority_factors: [],
    scoring_version: "v1.0-deterministic-rubric",
    recommended_action: "senior_agent_call_and_ptp_restructure",
    dpd_snapshot: 64,
    overdue_paise_snapshot: "4500000",
    next_follow_up_at: "2026-03-14T10:00:00Z",
    escalated_at: null,
    escalated_by: null,
    resolution_notes: null,
    closed_at: null,
    created_by: TEST_USER_ID,
    created_at: "2026-03-01T00:00:00Z",
    updated_at: "2026-03-10T00:00:00Z",
    ...overrides,
  };
}

describe("Agent workload & assignment recommendation engine", () => {
  it("computes BigInt overdue totals, capacity classifications, and excludes closed cases", () => {
    const result = computeAgentWorkloadSummaries({
      asOfIso: "2026-03-15T12:00:00Z",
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
          id: "c1",
          assignedAgentId: AGENT_A_ID,
          status: "escalated",
          priorityScore: 86,
          priorityCategory: "critical",
          dpdSnapshot: 90,
          overduePaiseSnapshot: "2500000",
          nextFollowUpAt: "2026-03-14T09:00:00Z",
        },
        {
          id: "c2",
          assignedAgentId: AGENT_A_ID,
          status: "in_progress",
          priorityScore: 76,
          priorityCategory: "critical",
          dpdSnapshot: 62,
          overduePaiseSnapshot: "1500000",
          nextFollowUpAt: "2026-03-15T10:00:00Z",
        },
        {
          id: "c3",
          assignedAgentId: AGENT_A_ID,
          status: "resolved",
          priorityScore: 0,
          priorityCategory: "low",
          dpdSnapshot: 0,
          overduePaiseSnapshot: "9999999",
          nextFollowUpAt: null,
        },
        {
          id: "c4",
          assignedAgentId: null,
          status: "open",
          priorityScore: 55,
          priorityCategory: "medium",
          dpdSnapshot: 30,
          overduePaiseSnapshot: "800000",
          nextFollowUpAt: null,
        },
      ],
      pendingPromises: [
        {
          caseId: "c1",
          status: "pending",
          promisedDate: "2026-03-14",
        },
      ],
    });

    expect(result.totalAssignedActiveCases).toBe(2);
    expect(result.unassignedActiveCasesCount).toBe(1);
    expect(result.unassignedOverduePaise).toBe("800000");

    // Sorted ascending by workloadLoadIndex -> Agent Beta (0 load) first
    expect(result.agents[0]?.userId).toBe(AGENT_B_ID);
    expect(result.agents[0]?.capacityStatus).toBe("available");
    expect(result.agents[0]?.totalOverduePaise).toBe("0");

    const alpha = result.agents.find((a) => a.userId === AGENT_A_ID);
    expect(alpha?.activeCaseCount).toBe(2);
    expect(alpha?.totalOverduePaise).toBe("4000000");
    expect(alpha?.followUpsDueCount).toBe(2);
    expect(alpha?.overduePromisesCount).toBe(1);
    expect(alpha?.maxDpd).toBe(90);
    // 2*3 + 2*3(critical) + 1*2(escalated) + 2*2(followUps) + 1*2(overduePtp) = 20 -> balanced
    expect(alpha?.workloadLoadIndex).toBe(20);
    expect(alpha?.capacityStatus).toBe("balanced");

    const recs = recommendAgentsForAssignment({
      agents: result.agents,
      targetCase: {
        id: "c1",
        priorityCategory: "critical",
        status: "escalated",
        assignedAgentId: AGENT_A_ID,
      },
      excludeCurrentAgent: true,
    });

    expect(recs).toHaveLength(1);
    expect(recs[0]?.agentUserId).toBe(AGENT_B_ID);
    expect(recs[0]?.suitabilityScore).toBe(100);
    expect(recs[0]?.reasons.some((r) => r.includes("critical case handling"))).toBe(
      true
    );
  });
});

describe("Stage 6 Case Assignment, Workload, and Assignment History APIs", () => {
  beforeEach(() => {
    mockAuthState.authenticated = true;
    mockAuthState.role = "manager";
    mockAuthState.institutionId = TEST_INST_ID;
    mockRpcHandler.mockClear();
    mockRecordAuditEvent.mockClear();
    mockQueryState.handler = () => ({ data: null, error: null, count: 0 });
  });

  it("blocks agent, borrower, and executive from assigning cases or reading team workload", async () => {
    for (const role of ["agent", "borrower", "executive"] as const) {
      mockAuthState.role = role;

      const assignRes = await assignCaseHandler(
        new NextRequest(
          `http://localhost/api/collections/cases/${TEST_CASE_ID}/assign`,
          {
            method: "POST",
            body: JSON.stringify({
              toAgentId: AGENT_B_ID,
              reason: "Rebalancing team queue",
            }),
          }
        ),
        { params: Promise.resolve({ id: TEST_CASE_ID }) }
      );
      expect(assignRes.status).toBe(403);

      const workloadRes = await workloadHandler(
        new NextRequest("http://localhost/api/collections/agents/workload")
      );
      expect(workloadRes.status).toBe(403);
    }

    for (const role of ["borrower", "executive"] as const) {
      mockAuthState.role = role;
      const historyRes = await assignmentsHistoryHandler(
        new NextRequest("http://localhost/api/collections/assignments")
      );
      expect(historyRes.status).toBe(403);
    }
  });

  it("rejects reassigning a resolved/closed case or targeting an inactive/non-agent user", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "collection_cases") {
        return { data: makeCaseRow({ status: "resolved" }), error: null };
      }
      return { data: null, error: null };
    };

    const resolvedRes = await assignCaseHandler(
      new NextRequest(
        `http://localhost/api/collections/cases/${TEST_CASE_ID}/assign`,
        {
          method: "POST",
          body: JSON.stringify({
            toAgentId: AGENT_B_ID,
            reason: "Should fail on resolved case",
          }),
        }
      ),
      { params: Promise.resolve({ id: TEST_CASE_ID }) }
    );
    expect(resolvedRes.status).toBe(409);

    mockQueryState.handler = ({ table }) => {
      if (table === "collection_cases") {
        return { data: makeCaseRow({ status: "in_progress" }), error: null };
      }
      if (table === "agent_membership_verify") {
        return { data: null, error: null };
      }
      return { data: null, error: null };
    };

    const invalidAgentRes = await assignCaseHandler(
      new NextRequest(
        `http://localhost/api/collections/cases/${TEST_CASE_ID}/assign`,
        {
          method: "POST",
          body: JSON.stringify({
            toAgentId: AGENT_B_ID,
            reason: "Cross-tenant or inactive user test",
          }),
        }
      ),
      { params: Promise.resolve({ id: TEST_CASE_ID }) }
    );
    expect(invalidAgentRes.status).toBe(400);
    expect(mockRpcHandler).not.toHaveBeenCalled();
  });

  it("reassigns a case through assign_collection_case RPC and records audit_events", async () => {
    let fetchCount = 0;
    mockQueryState.handler = ({ table }) => {
      if (table === "collection_cases") {
        fetchCount += 1;
        return {
          data: makeCaseRow({
            assigned_agent_id: fetchCount === 1 ? AGENT_A_ID : AGENT_B_ID,
          }),
          error: null,
        };
      }
      if (table === "agent_membership_verify") {
        return {
          data: {
            user_id: AGENT_B_ID,
            status: "active",
            user_profiles: {
              id: AGENT_B_ID,
              full_name: "Agent Beta",
              email: "beta@recoveriq.test",
              is_active: true,
            },
          },
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const res = await assignCaseHandler(
      new NextRequest(
        `http://localhost/api/collections/cases/${TEST_CASE_ID}/assign`,
        {
          method: "POST",
          body: JSON.stringify({
            toAgentId: AGENT_B_ID,
            reason: "Load balancing escalation queue",
          }),
        }
      ),
      { params: Promise.resolve({ id: TEST_CASE_ID }) }
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.fromAgentId).toBe(AGENT_A_ID);
    expect(json.toAgentId).toBe(AGENT_B_ID);
    expect(json.assignmentHistoryId).toBe(TEST_HISTORY_ID);
    expect(json.assignedAgent.email).toBe("beta@recoveriq.test");

    expect(mockRpcHandler).toHaveBeenCalledWith("assign_collection_case", {
      p_institution_id: TEST_INST_ID,
      p_case_id: TEST_CASE_ID,
      p_to_agent_id: AGENT_B_ID,
      p_actor_user_id: TEST_USER_ID,
      p_reason: "Load balancing escalation queue",
    });

    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        institutionId: TEST_INST_ID,
        actorUserId: TEST_USER_ID,
        eventType: "collection_case.assigned",
        targetId: TEST_CASE_ID,
      })
    );
  });

  it("returns team workload overview and case-specific recommendations for manager", async () => {
    let caseQueryCount = 0;
    mockQueryState.handler = ({ table }) => {
      if (table === "institution_agents") {
        return {
          data: [
            {
              user_id: AGENT_A_ID,
              status: "active",
              user_profiles: {
                id: AGENT_A_ID,
                full_name: "Agent Alpha",
                email: "alpha@recoveriq.test",
                is_active: true,
              },
            },
            {
              user_id: AGENT_B_ID,
              status: "active",
              user_profiles: {
                id: AGENT_B_ID,
                full_name: "Agent Beta",
                email: "beta@recoveriq.test",
                is_active: true,
              },
            },
          ],
          error: null,
        };
      }
      if (table === "collection_cases") {
        caseQueryCount += 1;
        const row = makeCaseRow({ assigned_agent_id: AGENT_A_ID });
        return {
          data: caseQueryCount === 1 ? row : [row],
          error: null,
        };
      }
      if (table === "collection_promises") {
        return {
          data: [
            {
              case_id: TEST_CASE_ID,
              status: "pending",
              promised_date: "2026-03-10",
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const res = await workloadHandler(
      new NextRequest(
        `http://localhost/api/collections/agents/workload?caseId=${TEST_CASE_ID}`
      )
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.totalActiveAgents).toBe(2);
    expect(json.totalAssignedActiveCases).toBe(1);
    expect(json.targetCaseId).toBe(TEST_CASE_ID);
    expect(json.recommendations).toHaveLength(1);
    expect(json.recommendations[0].agentUserId).toBe(AGENT_B_ID);
  });

  it("lists collection assignment history for manager and agent", async () => {
    mockAuthState.role = "agent";
    mockQueryState.handler = ({ table }) => {
      if (table === "collection_case_assignments") {
        return {
          data: [
            {
              id: TEST_HISTORY_ID,
              institution_id: TEST_INST_ID,
              case_id: TEST_CASE_ID,
              from_agent_id: AGENT_A_ID,
              to_agent_id: AGENT_B_ID,
              assigned_by: TEST_USER_ID,
              reason: "Rebalanced shift coverage",
              assigned_at: "2026-03-15T08:00:00Z",
            },
          ],
          error: null,
          count: 1,
        };
      }
      if (table === "collection_cases") {
        return {
          data: [{ id: TEST_CASE_ID, case_number: "COL-2026-CASE01" }],
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const res = await assignmentsHistoryHandler(
      new NextRequest(
        `http://localhost/api/collections/assignments?caseId=${TEST_CASE_ID}`
      )
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.assignments).toHaveLength(1);
    expect(json.assignments[0].caseNumber).toBe("COL-2026-CASE01");
    expect(json.assignments[0].assignment.reason).toBe(
      "Rebalanced shift coverage"
    );
  });
});
