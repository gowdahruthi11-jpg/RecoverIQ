// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AppRole } from "@/types/auth";

const TEST_INST_ID = "11111111-1111-4111-8111-111111111111";
const TEST_USER_ID = "22222222-2222-4222-8222-222222222222";
const TEST_BORROWER_ID = "33333333-3333-4333-8333-333333333333";
const TEST_LOAN_ID = "44444444-4444-4444-8444-444444444444";
const TEST_EPISODE_ID = "77777777-7777-4777-8777-777777777777";

const {
  mockAuthState,
  mockQueryState,
  mockAdminDbHandler,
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

  const adminDbHandler = vi.fn(
    async (...args: [string, "insert" | "update", unknown]) => {
      void args;
      return {
        data: null as unknown,
        error: null as { message: string } | null,
      };
    }
  );

  const recordAuditEvent = vi.fn(async () => {});

  function createQueryBuilder(table: string, isAdmin = false) {
    const state: {
      table: string;
      op: "select" | "insert" | "update";
      payload?: unknown;
    } = {
      table,
      op: "select",
    };

    const execute = () =>
      isAdmin && state.op !== "select"
        ? adminDbHandler(state.table, state.op, state.payload)
        : Promise.resolve(queryState.handler(state));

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
      gte: () => builder,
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
    from: (table: string) => {
      if (table === "user_profiles") {
        const profileResult = Promise.resolve({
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
          maybeSingle: () => profileResult,
        };
        return b;
      }

      if (table === "institution_memberships") {
        const membershipResult = Promise.resolve({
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
          order: () => membershipResult,
        };
        return b;
      }

      return createQueryBuilder(table, false);
    },
  }));

  return {
    mockAuthState: authState,
    mockQueryState: queryState,
    mockAdminDbHandler: adminDbHandler,
    mockRecordAuditEvent: recordAuditEvent,
    mockCreateSupabaseServerClient: createSupabaseServerClient,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: mockCreateSupabaseServerClient,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => ({
    from: (table: string) => {
      const state: { op: "insert" | "update"; payload?: unknown } = {
        op: "insert",
      };
      const execute = () => mockAdminDbHandler(table, state.op, state.payload);
      const builder: Record<string, unknown> = {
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
        select: () => builder,
        single: () => execute(),
        then: (
          onFulfilled?: (val: unknown) => unknown,
          onRejected?: (err: unknown) => unknown
        ) => execute().then(onFulfilled, onRejected),
      };
      return builder;
    },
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
  decideEpisodeAction,
  diffDaysISO,
  evaluateLoanDelinquency,
} from "./engine";
import { validateManualDelinquencyTransition } from "./validation";
import { GET as listDelinquencyHandler } from "@/app/api/delinquency/route";
import {
  GET as getEpisodeHandler,
  PATCH as patchEpisodeHandler,
} from "@/app/api/delinquency/[id]/route";
import { POST as recalculateHandler } from "@/app/api/delinquency/recalculate/route";

function buildEpisodeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_EPISODE_ID,
    institution_id: TEST_INST_ID,
    loan_id: TEST_LOAN_ID,
    borrower_id: TEST_BORROWER_ID,
    start_date: "2026-02-15",
    dpd: 18,
    total_overdue_paise: "1376976",
    missed_installments: 2,
    last_payment_date: "2026-02-01",
    status: "active",
    resolution_date: null,
    reopened_count: 0,
    created_at: "2026-03-05T10:00:00Z",
    updated_at: "2026-03-05T10:00:00Z",
    ...overrides,
  };
}

describe("Delinquency deterministic DPD & episode state engine", () => {
  it("computes exact UTC day differences and overdue totals including partial payments", () => {
    expect(diffDaysISO("2026-02-15", "2026-03-05")).toBe(18);
    expect(diffDaysISO("2026-03-05", "2026-03-05")).toBe(0);
    expect(diffDaysISO("2026-03-10", "2026-03-05")).toBe(0);

    const evalResult = evaluateLoanDelinquency({
      loanStatus: "active",
      asOfDate: "2026-03-05",
      lastConfirmedPaymentDate: "2026-02-01",
      scheduleRows: [
        {
          id: "s1",
          dueDate: "2026-01-15",
          outstandingAmountPaise: BigInt(0),
          status: "paid",
        },
        {
          id: "s2",
          dueDate: "2026-02-15",
          outstandingAmountPaise: BigInt(488488),
          status: "partially_paid",
        },
        {
          id: "s3",
          dueDate: "2026-03-01",
          outstandingAmountPaise: BigInt(888488),
          status: "due",
        },
        {
          id: "s4",
          dueDate: "2026-03-05",
          outstandingAmountPaise: BigInt(888488),
          status: "upcoming",
        },
      ],
    });

    expect(evalResult.isDelinquent).toBe(true);
    expect(evalResult.startDate).toBe("2026-02-15");
    expect(evalResult.dpd).toBe(18);
    expect(evalResult.totalOverduePaise).toBe(BigInt(1376976));
    expect(evalResult.missedInstallments).toBe(2);
    expect(evalResult.scheduleStatusChanges).toEqual([
      { scheduleId: "s3", previousStatus: "due", nextStatus: "overdue" },
      { scheduleId: "s4", previousStatus: "upcoming", nextStatus: "due" },
    ]);
  });

  it("reopens resolved episodes on relapse/reversal within 30d and preserves older resolved history", () => {
    const overdueEval = {
      isDelinquent: true,
      startDate: "2026-02-15",
      dpd: 25,
      totalOverduePaise: BigInt(888488),
      missedInstallments: 1,
      lastPaymentDate: "2026-02-01",
      scheduleStatusChanges: [],
    };

    const reopenAction = decideEpisodeAction({
      evaluation: overdueEval,
      openEpisode: null,
      latestResolvedEpisode: {
        id: "ep-prev",
        startDate: "2026-02-15",
        resolutionDate: "2026-03-01",
        reopenedCount: 0,
      },
      loanStatus: "active",
      asOfDate: "2026-03-12",
    });
    expect(reopenAction.type).toBe("reopen_resolved");
    if (reopenAction.type === "reopen_resolved") {
      expect(reopenAction.reopenedCount).toBe(1);
    }

    const oldResolvedNewCycle = decideEpisodeAction({
      evaluation: {
        ...overdueEval,
        startDate: "2026-06-15",
        dpd: 10,
      },
      openEpisode: null,
      latestResolvedEpisode: {
        id: "ep-old",
        startDate: "2026-01-15",
        resolutionDate: "2026-01-25",
        reopenedCount: 0,
      },
      loanStatus: "active",
      asOfDate: "2026-06-25",
    });
    expect(oldResolvedNewCycle.type).toBe("create_new");
  });

  it("preserves escalated status during open updates and resolves when cleared", () => {
    const escalatedUpdate = decideEpisodeAction({
      evaluation: {
        isDelinquent: true,
        startDate: "2026-02-15",
        dpd: 35,
        totalOverduePaise: BigInt(888488),
        missedInstallments: 1,
        lastPaymentDate: null,
        scheduleStatusChanges: [],
      },
      openEpisode: {
        id: TEST_EPISODE_ID,
        status: "escalated",
        startDate: "2026-02-15",
        dpd: 30,
        totalOverduePaise: BigInt(888488),
        missedInstallments: 1,
        lastPaymentDate: null,
      },
      latestResolvedEpisode: null,
      loanStatus: "active",
      asOfDate: "2026-03-22",
    });
    expect(escalatedUpdate.type).toBe("update_open");
    if (escalatedUpdate.type === "update_open") {
      expect(escalatedUpdate.status).toBe("escalated");
      expect(escalatedUpdate.dpd).toBe(35);
      expect(escalatedUpdate.changed).toBe(true);
    }

    const resolvedAction = decideEpisodeAction({
      evaluation: {
        isDelinquent: false,
        startDate: null,
        dpd: 0,
        totalOverduePaise: BigInt(0),
        missedInstallments: 0,
        lastPaymentDate: "2026-03-22",
        scheduleStatusChanges: [],
      },
      openEpisode: {
        id: TEST_EPISODE_ID,
        status: "active",
        startDate: "2026-02-15",
        dpd: 35,
        totalOverduePaise: BigInt(888488),
        missedInstallments: 1,
        lastPaymentDate: null,
      },
      latestResolvedEpisode: null,
      loanStatus: "active",
      asOfDate: "2026-03-22",
    });
    expect(resolvedAction.type).toBe("resolve_open");
  });

  it("enforces manual delinquency transition guards", () => {
    expect(
      validateManualDelinquencyTransition({
        currentStatus: "active",
        nextStatus: "resolved",
        totalOverduePaise: BigInt(0),
      }).ok
    ).toBe(false);

    expect(
      validateManualDelinquencyTransition({
        currentStatus: "active",
        nextStatus: "closed",
        totalOverduePaise: BigInt(10000),
      }).ok
    ).toBe(false);

    expect(
      validateManualDelinquencyTransition({
        currentStatus: "active",
        nextStatus: "escalated",
        totalOverduePaise: BigInt(10000),
      }).ok
    ).toBe(true);
  });
});

describe("Delinquency REST API endpoints (/api/delinquency)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.authenticated = true;
    mockAuthState.role = "manager";
    mockAuthState.institutionId = TEST_INST_ID;
    mockQueryState.handler = () => ({ data: null, error: null, count: 0 });
  });

  it("enforces 401/403 RBAC across delinquency endpoints", async () => {
    mockAuthState.authenticated = false;
    const unauthRes = await listDelinquencyHandler(
      new NextRequest("http://localhost/api/delinquency")
    );
    expect(unauthRes.status).toBe(401);

    mockAuthState.authenticated = true;
    mockAuthState.role = "executive";
    const execListRes = await listDelinquencyHandler(
      new NextRequest("http://localhost/api/delinquency")
    );
    expect(execListRes.status).toBe(403);

    const execDetailRes = await getEpisodeHandler(
      new NextRequest(`http://localhost/api/delinquency/${TEST_EPISODE_ID}`),
      { params: Promise.resolve({ id: TEST_EPISODE_ID }) }
    );
    expect(execDetailRes.status).toBe(403);

    for (const role of ["agent", "borrower"] as const) {
      mockAuthState.role = role;
      const recalcRes = await recalculateHandler(
        new NextRequest("http://localhost/api/delinquency/recalculate", {
          method: "POST",
          body: JSON.stringify({ asOfDate: "2026-03-05" }),
        })
      );
      expect(recalcRes.status).toBe(403);

      const patchRes = await patchEpisodeHandler(
        new NextRequest(`http://localhost/api/delinquency/${TEST_EPISODE_ID}`, {
          method: "PATCH",
          body: JSON.stringify({
            status: "escalated",
            reason: "Agent cannot escalate",
          }),
        }),
        { params: Promise.resolve({ id: TEST_EPISODE_ID }) }
      );
      expect(patchRes.status).toBe(403);
    }
  });

  it("lists delinquency episodes with DPD buckets and overdue totals", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "delinquency_episodes") {
        return {
          data: [
            buildEpisodeRow({ dpd: 18, total_overdue_paise: "500000", status: "active" }),
            buildEpisodeRow({
              id: "88888888-8888-4888-8888-888888888888",
              dpd: 95,
              total_overdue_paise: "900000",
              status: "escalated",
            }),
          ],
          error: null,
          count: 2,
        };
      }
      if (table === "loan_accounts") {
        return {
          data: [
            {
              id: TEST_LOAN_ID,
              loan_account_number: "LN-2026-0001",
              product_type: "Personal Loan",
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
      return { data: [], error: null };
    };

    const res = await listDelinquencyHandler(
      new NextRequest("http://localhost/api/delinquency")
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.episodes).toHaveLength(2);
    expect(body.summary.activeCount).toBe(1);
    expect(body.summary.escalatedCount).toBe(1);
    expect(body.summary.totalOverduePaise).toBe("1400000");
    expect(body.summary.buckets.dpd1To30Count).toBe(1);
    expect(body.summary.buckets.dpd90PlusCount).toBe(1);
  });

  it("recalculates delinquency: updates schedule status, creates episode, and logs audit/history", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "loan_accounts") {
        return {
          data: [
            {
              id: TEST_LOAN_ID,
              institution_id: TEST_INST_ID,
              borrower_id: TEST_BORROWER_ID,
              status: "active",
            },
          ],
          error: null,
        };
      }
      if (table === "loan_repayment_schedule") {
        return {
          data: [
            {
              id: "sched-1",
              loan_id: TEST_LOAN_ID,
              due_date: "2026-02-15",
              outstanding_amount_paise: "888488",
              status: "due",
            },
          ],
          error: null,
        };
      }
      if (table === "loan_payments") {
        return { data: [], error: null };
      }
      if (table === "delinquency_episodes") {
        return { data: [], error: null };
      }
      return { data: [], error: null };
    };

    mockAdminDbHandler.mockImplementation(async (table, op) => {
      if (table === "delinquency_episodes" && op === "insert") {
        return { data: buildEpisodeRow({ dpd: 18 }), error: null };
      }
      return { data: {}, error: null };
    });

    const res = await recalculateHandler(
      new NextRequest("http://localhost/api/delinquency/recalculate", {
        method: "POST",
        body: JSON.stringify({
          loanId: TEST_LOAN_ID,
          asOfDate: "2026-03-05",
        }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.loansEvaluated).toBe(1);
    expect(body.scheduleRowsUpdated).toBe(1);
    expect(body.episodesCreated).toBe(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("resolves open delinquency episode on recalculation when overdue installments are cleared", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "loan_accounts") {
        return {
          data: [
            {
              id: TEST_LOAN_ID,
              institution_id: TEST_INST_ID,
              borrower_id: TEST_BORROWER_ID,
              status: "active",
            },
          ],
          error: null,
        };
      }
      if (table === "loan_repayment_schedule") {
        return {
          data: [
            {
              id: "sched-1",
              loan_id: TEST_LOAN_ID,
              due_date: "2026-02-15",
              outstanding_amount_paise: "0",
              status: "paid",
            },
          ],
          error: null,
        };
      }
      if (table === "loan_payments") {
        return {
          data: [{ loan_id: TEST_LOAN_ID, payment_date: "2026-03-05" }],
          error: null,
        };
      }
      if (table === "delinquency_episodes") {
        return {
          data: [buildEpisodeRow({ status: "active", dpd: 18 })],
          error: null,
        };
      }
      return { data: [], error: null };
    };

    mockAdminDbHandler.mockImplementation(async (table, op) => {
      if (table === "delinquency_episodes" && op === "update") {
        return {
          data: buildEpisodeRow({
            status: "resolved",
            dpd: 0,
            total_overdue_paise: "0",
            missed_installments: 0,
            resolution_date: "2026-03-05",
          }),
          error: null,
        };
      }
      return { data: {}, error: null };
    });

    const res = await recalculateHandler(
      new NextRequest("http://localhost/api/delinquency/recalculate", {
        method: "POST",
        body: JSON.stringify({ asOfDate: "2026-03-05" }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.episodesResolved).toBe(1);
    expect(body.episodes[0].status).toBe("resolved");
    expect(body.episodes[0].resolutionDate).toBe("2026-03-05");
  });

  it("hides internal stateHistory from borrower on GET /api/delinquency/[id] and enforces PATCH escalation checks", async () => {
    mockAuthState.role = "borrower";
    mockQueryState.handler = ({ table }) => {
      if (table === "delinquency_episodes") {
        return { data: buildEpisodeRow(), error: null };
      }
      if (table === "account_state_history") {
        throw new Error("borrower should not read internal account_state_history");
      }
      return { data: [], error: null };
    };

    const borrowerDetail = await getEpisodeHandler(
      new NextRequest(`http://localhost/api/delinquency/${TEST_EPISODE_ID}`),
      { params: Promise.resolve({ id: TEST_EPISODE_ID }) }
    );
    expect(borrowerDetail.status).toBe(200);
    const detailBody = await borrowerDetail.json();
    expect(detailBody.stateHistory).toEqual([]);

    mockAuthState.role = "manager";
    mockQueryState.handler = ({ table }) => {
      if (table === "delinquency_episodes") {
        return {
          data: buildEpisodeRow({ total_overdue_paise: "500000", status: "active" }),
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const invalidClose = await patchEpisodeHandler(
      new NextRequest(`http://localhost/api/delinquency/${TEST_EPISODE_ID}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "closed",
          reason: "Attempting invalid close",
        }),
      }),
      { params: Promise.resolve({ id: TEST_EPISODE_ID }) }
    );
    expect(invalidClose.status).toBe(400);

    mockAdminDbHandler.mockResolvedValueOnce({
      data: buildEpisodeRow({ status: "escalated" }),
      error: null,
    });

    const escalateRes = await patchEpisodeHandler(
      new NextRequest(`http://localhost/api/delinquency/${TEST_EPISODE_ID}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "escalated",
          reason: "Repeated non-response after field follow-up",
        }),
      }),
      { params: Promise.resolve({ id: TEST_EPISODE_ID }) }
    );
    expect(escalateRes.status).toBe(200);
    const escBody = await escalateRes.json();
    expect(escBody.episode.status).toBe("escalated");
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });
});
