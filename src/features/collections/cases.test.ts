// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AppRole } from "@/types/auth";

const TEST_INST_ID = "11111111-1111-4111-8111-111111111111";
const TEST_USER_ID = "22222222-2222-4222-8222-222222222222";
const TEST_BORROWER_ID = "33333333-3333-4333-8333-333333333333";
const TEST_LOAN_ID = "44444444-4444-4444-8444-444444444444";
const TEST_EPISODE_ID = "55555555-5555-4555-8555-555555555555";
const TEST_CASE_ID = "66666666-6666-4666-8666-666666666666";
const TEST_AGENT_ID = "77777777-7777-4777-8777-777777777777";

const {
  mockAuthState,
  mockQueryState,
  mockRpcHandler,
  mockAdminInsertHistory,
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
  }) => { data: unknown; error: { message: string; code?: string } | null; count?: number | null };

  const queryState: { handler: QueryHandler } = {
    handler: () => ({ data: null, error: null, count: 0 }),
  };

  const rpcHandler = vi.fn(
    async (...args: [string, Record<string, unknown>]) => {
      void args;
      return {
        data: null as unknown,
        error: null as { message: string } | null,
      };
    }
  );

  const adminInsertHistory = vi.fn(async () => ({ error: null }));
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
      insert: (payload: unknown) => {
        state.op = "insert";
        state.payload = payload;
        return builder;
      },
      update: (payload: unknown) => {
        state.op = "update";
        state.payload = payload;
        return builder;
      },
      eq: () => builder,
      not: () => builder,
      in: () => builder,
      ilike: () => builder,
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
          in: () =>
            Promise.resolve({
              data: [
                {
                  id: TEST_AGENT_ID,
                  full_name: "Field Officer One",
                  email: "agent@recoveriq.test",
                },
              ],
              error: null,
            }),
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
        const state = { roleFilter: "" };
        const b: Record<string, unknown> = {
          select: () => b,
          eq: (col: string, val: unknown) => {
            if (col === "role") state.roleFilter = String(val);
            return b;
          },
          order: () => result,
          maybeSingle: () =>
            Promise.resolve({
              data: state.roleFilter === "agent" ? { id: "agent-mem-1" } : null,
              error: null,
            }),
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
    mockAdminInsertHistory: adminInsertHistory,
    mockRecordAuditEvent: recordAuditEvent,
    mockCreateSupabaseServerClient: createSupabaseServerClient,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: mockCreateSupabaseServerClient,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => ({
    from: vi.fn(() => ({
      insert: mockAdminInsertHistory,
    })),
  })),
}));

vi.mock("@/lib/auth/audit", () => ({
  extractRequestAuditMetadata: vi.fn(() => ({
    ipAddress: "127.0.0.1",
    userAgent: "vitest",
  })),
  recordAuditEvent: mockRecordAuditEvent,
}));

import {
  updateCollectionCaseSchema,
  validateCollectionCaseTransition,
} from "./validation";
import {
  GET as listCasesHandler,
  POST as createCaseHandler,
} from "@/app/api/collections/cases/route";
import {
  GET as getCaseHandler,
  PATCH as patchCaseHandler,
} from "@/app/api/collections/cases/[id]/route";
import { POST as reopenCaseHandler } from "@/app/api/collections/cases/[id]/reopen/route";

function buildCaseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_CASE_ID,
    institution_id: TEST_INST_ID,
    case_number: "COL-2026-55555555",
    loan_id: TEST_LOAN_ID,
    borrower_id: TEST_BORROWER_ID,
    delinquency_episode_id: TEST_EPISODE_ID,
    assigned_agent_id: TEST_AGENT_ID,
    status: "open",
    priority_score: 48,
    priority_category: "medium",
    priority_factors: [
      {
        code: "DPD_SEVERITY",
        label: "Days Past Due Severity",
        points: 15,
        detail: "30 DPD recorded on delinquency episode",
      },
    ],
    scoring_version: "v1.0-baseline",
    recommended_action: "structured_call_follow_up",
    dpd_snapshot: 30,
    overdue_paise_snapshot: "888488",
    next_follow_up_at: null,
    escalated_at: null,
    escalated_by: null,
    resolution_notes: null,
    closed_at: null,
    created_by: TEST_USER_ID,
    created_at: "2026-03-05T10:00:00Z",
    updated_at: "2026-03-05T10:00:00Z",
    ...overrides,
  };
}

describe("Collection case validation & lifecycle rules", () => {
  it("rejects unauthorized field tampering on updateCollectionCaseSchema", () => {
    expect(
      updateCollectionCaseSchema.safeParse({
        status: "in_progress",
        assignedAgentId: TEST_AGENT_ID,
      }).success
    ).toBe(false);

    expect(
      updateCollectionCaseSchema.safeParse({
        priorityScore: 99,
      }).success
    ).toBe(false);

    expect(
      updateCollectionCaseSchema.safeParse({
        status: "in_progress",
        reason: "Starting agent outreach",
      }).success
    ).toBe(true);
  });

  it("enforces case lifecycle transitions and blocks resolving while delinquency remains", () => {
    expect(
      validateCollectionCaseTransition({
        currentStatus: "open",
        nextStatus: "resolved",
        hasOpenDelinquency: false,
      }).ok
    ).toBe(false);

    expect(
      validateCollectionCaseTransition({
        currentStatus: "in_progress",
        nextStatus: "resolved",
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

    expect(
      validateCollectionCaseTransition({
        currentStatus: "resolved",
        nextStatus: "in_progress",
        hasOpenDelinquency: true,
      }).ok
    ).toBe(false);

    expect(
      validateCollectionCaseTransition({
        currentStatus: "closed",
        nextStatus: "open",
        hasOpenDelinquency: false,
      }).ok
    ).toBe(false);
  });
});

describe("Collection Case REST APIs (/api/collections/cases)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.authenticated = true;
    mockAuthState.role = "manager";
    mockAuthState.institutionId = TEST_INST_ID;
    mockQueryState.handler = () => ({ data: null, error: null, count: 0 });
  });

  it("enforces 401 and blocks borrower and executive roles completely (403)", async () => {
    mockAuthState.authenticated = false;
    const unauth = await listCasesHandler(
      new NextRequest("http://localhost/api/collections/cases")
    );
    expect(unauth.status).toBe(401);

    mockAuthState.authenticated = true;
    for (const role of ["borrower", "executive"] as const) {
      mockAuthState.role = role;

      const listRes = await listCasesHandler(
        new NextRequest("http://localhost/api/collections/cases")
      );
      expect(listRes.status).toBe(403);

      const detailRes = await getCaseHandler(
        new NextRequest(`http://localhost/api/collections/cases/${TEST_CASE_ID}`),
        { params: Promise.resolve({ id: TEST_CASE_ID }) }
      );
      expect(detailRes.status).toBe(403);
    }

    mockAuthState.role = "agent";
    const postRes = await createCaseHandler(
      new NextRequest("http://localhost/api/collections/cases", {
        method: "POST",
        body: JSON.stringify({ delinquencyEpisodeId: TEST_EPISODE_ID }),
      })
    );
    expect(postRes.status).toBe(403);

    const reopenRes = await reopenCaseHandler(
      new NextRequest(`http://localhost/api/collections/cases/${TEST_CASE_ID}/reopen`, {
        method: "POST",
        body: JSON.stringify({ reason: "Agent cannot reopen" }),
      }),
      { params: Promise.resolve({ id: TEST_CASE_ID }) }
    );
    expect(reopenRes.status).toBe(403);
  });

  it("rejects creating duplicate open cases (409) and resolved episode cases (400)", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "delinquency_episodes") {
        return {
          data: {
            id: TEST_EPISODE_ID,
            institution_id: TEST_INST_ID,
            loan_id: TEST_LOAN_ID,
            borrower_id: TEST_BORROWER_ID,
            dpd: 0,
            total_overdue_paise: "0",
            missed_installments: 0,
            status: "resolved",
          },
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const resolvedRes = await createCaseHandler(
      new NextRequest("http://localhost/api/collections/cases", {
        method: "POST",
        body: JSON.stringify({ delinquencyEpisodeId: TEST_EPISODE_ID }),
      })
    );
    expect(resolvedRes.status).toBe(400);

    mockQueryState.handler = ({ table }) => {
      if (table === "delinquency_episodes") {
        return {
          data: {
            id: TEST_EPISODE_ID,
            institution_id: TEST_INST_ID,
            loan_id: TEST_LOAN_ID,
            borrower_id: TEST_BORROWER_ID,
            dpd: 30,
            total_overdue_paise: "888488",
            missed_installments: 1,
            status: "active",
          },
          error: null,
        };
      }
      if (table === "collection_cases") {
        return {
          data: [{ id: TEST_CASE_ID, case_number: "COL-2026-0001", status: "open" }],
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const dupRes = await createCaseHandler(
      new NextRequest("http://localhost/api/collections/cases", {
        method: "POST",
        body: JSON.stringify({ delinquencyEpisodeId: TEST_EPISODE_ID }),
      })
    );
    expect(dupRes.status).toBe(409);
  });

  it("creates a case, calculates baseline priority, assigns initial agent via RPC, and logs audit/history", async () => {
    mockQueryState.handler = ({ table, op }) => {
      if (table === "delinquency_episodes") {
        return {
          data: {
            id: TEST_EPISODE_ID,
            institution_id: TEST_INST_ID,
            loan_id: TEST_LOAN_ID,
            borrower_id: TEST_BORROWER_ID,
            dpd: 42,
            total_overdue_paise: "2800000",
            missed_installments: 2,
            status: "active",
          },
          error: null,
        };
      }
      if (table === "collection_cases" && op === "select") {
        return { data: [], error: null };
      }
      if (table === "collection_cases" && op === "insert") {
        return {
          data: buildCaseRow({
            assigned_agent_id: null,
            dpd_snapshot: 42,
            overdue_paise_snapshot: "2800000",
            priority_score: 49,
          }),
          error: null,
        };
      }
      return { data: null, error: null };
    };

    mockRpcHandler.mockResolvedValueOnce({
      data: [{ case_id: TEST_CASE_ID }],
      error: null,
    });

    const res = await createCaseHandler(
      new NextRequest("http://localhost/api/collections/cases", {
        method: "POST",
        body: JSON.stringify({
          delinquencyEpisodeId: TEST_EPISODE_ID,
          assignedAgentId: TEST_AGENT_ID,
        }),
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.collectionCase.assignedAgentId).toBe(TEST_AGENT_ID);
    expect(body.collectionCase.dpdSnapshot).toBe(42);
    expect(mockRpcHandler).toHaveBeenCalledWith("assign_collection_case", {
      p_institution_id: TEST_INST_ID,
      p_case_id: TEST_CASE_ID,
      p_to_agent_id: TEST_AGENT_ID,
      p_actor_user_id: TEST_USER_ID,
      p_reason: "Initial case assignment at creation",
    });
    expect(mockAdminInsertHistory).toHaveBeenCalledTimes(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("lists collection cases and loads full case detail cleanly", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "collection_cases") {
        return {
          data: [buildCaseRow()],
          error: null,
          count: 1,
        };
      }
      if (table === "loan_accounts") {
        return {
          data: [
            {
              id: TEST_LOAN_ID,
              loan_account_number: "LN-2026-0001",
              product_type: "MSME Loan",
              status: "active",
              outstanding_principal_paise: "9000000",
            },
          ],
          error: null,
        };
      }
      if (table === "borrower_accounts") {
        return {
          data: [
            {
              id: TEST_BORROWER_ID,
              customer_ref_no: "CUST-001",
              full_name: "Asha Rao",
              phone: "+919876543210",
              status: "active",
            },
          ],
          error: null,
        };
      }
      if (table === "delinquency_episodes") {
        return {
          data: [
            {
              id: TEST_EPISODE_ID,
              start_date: "2026-02-01",
              dpd: 30,
              total_overdue_paise: "888488",
              missed_installments: 1,
              last_payment_date: null,
              status: "active",
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    };

    const listRes = await listCasesHandler(
      new NextRequest("http://localhost/api/collections/cases")
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.cases).toHaveLength(1);
    expect(listBody.summary.openCount).toBe(1);
    expect(listBody.summary.totalOverduePaise).toBe("888488");

    mockQueryState.handler = ({ table }) => {
      if (table === "collection_cases") {
        return { data: buildCaseRow(), error: null };
      }
      return { data: [], error: null };
    };

    const detailRes = await getCaseHandler(
      new NextRequest(`http://localhost/api/collections/cases/${TEST_CASE_ID}`),
      { params: Promise.resolve({ id: TEST_CASE_ID }) }
    );
    expect(detailRes.status).toBe(200);
    const detailBody = await detailRes.json();
    expect(detailBody.collectionCase.caseNumber).toBe("COL-2026-55555555");
  });

  it("blocks resolving a case with active delinquency and executes controlled reopen RPC", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "collection_cases") {
        return { data: buildCaseRow({ status: "in_progress" }), error: null };
      }
      if (table === "delinquency_episodes") {
        return { data: [{ id: TEST_EPISODE_ID }], error: null };
      }
      return { data: null, error: null };
    };

    const badResolve = await patchCaseHandler(
      new NextRequest(`http://localhost/api/collections/cases/${TEST_CASE_ID}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "resolved" }),
      }),
      { params: Promise.resolve({ id: TEST_CASE_ID }) }
    );
    expect(badResolve.status).toBe(400);

    mockRpcHandler.mockResolvedValueOnce({
      data: [
        {
          case_id: TEST_CASE_ID,
          previous_status: "resolved",
          new_status: "in_progress",
        },
      ],
      error: null,
    });

    const reopenRes = await reopenCaseHandler(
      new NextRequest(`http://localhost/api/collections/cases/${TEST_CASE_ID}/reopen`, {
        method: "POST",
        body: JSON.stringify({ reason: "Payment reversal reopened delinquency" }),
      }),
      { params: Promise.resolve({ id: TEST_CASE_ID }) }
    );
    expect(reopenRes.status).toBe(200);
    const reopenBody = await reopenRes.json();
    expect(reopenBody.previousStatus).toBe("resolved");
    expect(reopenBody.newStatus).toBe("in_progress");
  });
});
