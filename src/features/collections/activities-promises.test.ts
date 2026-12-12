// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AppRole } from "@/types/auth";

const TEST_INST_ID = "11111111-1111-4111-8111-111111111111";
const TEST_USER_ID = "22222222-2222-4222-8222-222222222222";
const TEST_OTHER_AGENT_ID = "33333333-3333-4333-8333-333333333333";
const TEST_BORROWER_ID = "44444444-4444-4444-8444-444444444444";
const TEST_LOAN_ID = "55555555-5555-4555-8555-555555555555";
const TEST_CASE_ID = "66666666-6666-4666-8666-666666666666";
const TEST_PROMISE_ID = "77777777-7777-4777-8777-777777777777";
const TEST_PAYMENT_ID = "88888888-8888-4888-8888-888888888888";
const TEST_ACTIVITY_ID = "99999999-9999-4999-8999-999999999991";

const {
  mockAuthState,
  mockQueryState,
  mockRpcHandler,
  mockAdminUpdate,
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

  const adminUpdate = vi.fn(async () => ({ error: null }));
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
      in: () => builder,
      lt: () => builder,
      order: () => builder,
      range: () => builder,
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
              email: "operator@recoveriq.test",
              user_metadata: { full_name: "Test Operator" },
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
            email: "operator@recoveriq.test",
            full_name: "Test Operator",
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
    mockRpcHandler: rpcHandler,
    mockAdminUpdate: adminUpdate,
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
      update: () => {
        const b: Record<string, unknown> = {
          eq: () => b,
          then: (
            onFulfilled?: (val: unknown) => unknown,
            onRejected?: (err: unknown) => unknown
          ) => mockAdminUpdate().then(onFulfilled, onRejected),
        };
        return b;
      },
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
  allocatePromisePaymentSchema,
  createPromiseSchema,
  updatePromiseSchema,
} from "./validation";
import {
  GET as listActivitiesHandler,
  POST as recordActivityHandler,
} from "@/app/api/collections/cases/[id]/activities/route";
import {
  GET as listPromisesHandler,
  POST as createPromiseHandler,
} from "@/app/api/collections/promises/route";
import { PATCH as patchPromiseHandler } from "@/app/api/collections/promises/[id]/route";
import { POST as allocatePromiseHandler } from "@/app/api/collections/promises/[id]/allocate/route";

function buildCaseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_CASE_ID,
    institution_id: TEST_INST_ID,
    case_number: "COL-2026-0001",
    loan_id: TEST_LOAN_ID,
    borrower_id: TEST_BORROWER_ID,
    delinquency_episode_id: "12345678-1234-4123-8123-123456789012",
    assigned_agent_id: TEST_USER_ID,
    status: "open",
    priority_score: 60,
    priority_category: "high",
    priority_factors: [],
    scoring_version: "v1.0-baseline",
    recommended_action: "priority_call_and_ptp_negotiation",
    dpd_snapshot: 32,
    overdue_paise_snapshot: "888488",
    next_follow_up_at: null,
    escalated_at: null,
    escalated_by: null,
    resolution_notes: null,
    closed_at: null,
    created_by: TEST_USER_ID,
    created_at: "2026-03-01T10:00:00Z",
    updated_at: "2026-03-01T10:00:00Z",
    ...overrides,
  };
}

function buildPromiseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_PROMISE_ID,
    institution_id: TEST_INST_ID,
    case_id: TEST_CASE_ID,
    loan_id: TEST_LOAN_ID,
    borrower_id: TEST_BORROWER_ID,
    promised_amount_paise: "888488",
    fulfilled_amount_paise: "0",
    promised_date: "2026-03-10",
    status: "pending",
    follow_up_action: "Send UPI link 24h prior",
    recorded_by: TEST_USER_ID,
    reviewed_by: null,
    reviewed_at: null,
    created_at: "2026-03-05T10:00:00Z",
    updated_at: "2026-03-05T10:00:00Z",
    ...overrides,
  };
}

describe("Activity & Promise-to-Pay validation schemas", () => {
  it("prevents creating kept promises directly or over-fulfilling via PATCH", () => {
    expect(
      createPromiseSchema.safeParse({
        caseId: TEST_CASE_ID,
        promisedAmountPaise: "0",
        promisedDate: "2026-03-10",
      }).success
    ).toBe(false);

    expect(
      createPromiseSchema.safeParse({
        caseId: TEST_CASE_ID,
        promisedAmountPaise: "500000",
        promisedDate: "2026-03-10",
        status: "kept",
      }).success
    ).toBe(false);

    expect(
      updatePromiseSchema.safeParse({ status: "kept" }).success
    ).toBe(false);
    expect(
      updatePromiseSchema.safeParse({ status: "partially_kept" }).success
    ).toBe(false);
    expect(
      updatePromiseSchema.safeParse({ fulfilledAmountPaise: "500000" }).success
    ).toBe(false);

    expect(
      allocatePromisePaymentSchema.safeParse({
        paymentId: TEST_PAYMENT_ID,
        amountPaise: "500000",
        idempotencyKey: "ptp-alloc-key-0001",
      }).success
    ).toBe(true);
  });
});

describe("Collection Activities API (/api/collections/cases/[id]/activities)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.authenticated = true;
    mockAuthState.role = "agent";
    mockAuthState.institutionId = TEST_INST_ID;
    mockQueryState.handler = () => ({ data: null, error: null, count: 0 });
  });

  it("blocks borrower/executive access and unassigned agent logging (403)", async () => {
    for (const role of ["borrower", "executive"] as const) {
      mockAuthState.role = role;
      const getRes = await listActivitiesHandler(
        new NextRequest(
          `http://localhost/api/collections/cases/${TEST_CASE_ID}/activities`
        ),
        { params: Promise.resolve({ id: TEST_CASE_ID }) }
      );
      expect(getRes.status).toBe(403);
    }

    mockAuthState.role = "agent";
    mockQueryState.handler = ({ table }) => {
      if (table === "collection_cases") {
        return {
          data: buildCaseRow({ assigned_agent_id: TEST_OTHER_AGENT_ID }),
          error: null,
        };
      }
      return { data: null, error: null };
    };

    const unassignedRes = await recordActivityHandler(
      new NextRequest(
        `http://localhost/api/collections/cases/${TEST_CASE_ID}/activities`,
        {
          method: "POST",
          body: JSON.stringify({
            activityType: "call",
            outcome: "no_answer",
          }),
        }
      ),
      { params: Promise.resolve({ id: TEST_CASE_ID }) }
    );
    expect(unassignedRes.status).toBe(403);
  });

  it("logs activity for assigned agent, moves open case to in_progress, and records audit", async () => {
    mockQueryState.handler = ({ table, op }) => {
      if (table === "collection_cases") {
        return {
          data: buildCaseRow({ status: "open", assigned_agent_id: TEST_USER_ID }),
          error: null,
        };
      }
      if (table === "collection_activities" && op === "insert") {
        return {
          data: {
            id: TEST_ACTIVITY_ID,
            institution_id: TEST_INST_ID,
            case_id: TEST_CASE_ID,
            loan_id: TEST_LOAN_ID,
            borrower_id: TEST_BORROWER_ID,
            actor_user_id: TEST_USER_ID,
            activity_type: "call",
            outcome: "promise_made",
            borrower_response: "Will pay by Friday",
            notes: "Confirmed UPI reminder",
            contacted_at: "2026-03-05T10:00:00Z",
            next_follow_up_at: "2026-03-10T09:00:00Z",
            corrects_activity_id: null,
            created_at: "2026-03-05T10:00:00Z",
          },
          error: null,
        };
      }
      return { data: [], error: null };
    };

    const res = await recordActivityHandler(
      new NextRequest(
        `http://localhost/api/collections/cases/${TEST_CASE_ID}/activities`,
        {
          method: "POST",
          body: JSON.stringify({
            activityType: "call",
            outcome: "promise_made",
            borrowerResponse: "Will pay by Friday",
            notes: "Confirmed UPI reminder",
            nextFollowUpAt: "2026-03-10T09:00:00Z",
          }),
        }
      ),
      { params: Promise.resolve({ id: TEST_CASE_ID }) }
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.activity.outcome).toBe("promise_made");
    expect(mockAdminUpdate).toHaveBeenCalledTimes(1);
    expect(mockAdminInsertHistory).toHaveBeenCalledTimes(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });
});

describe("Promise-to-Pay & Reconciliation APIs (/api/collections/promises)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.authenticated = true;
    mockAuthState.role = "manager";
    mockAuthState.institutionId = TEST_INST_ID;
    mockQueryState.handler = () => ({ data: null, error: null, count: 0 });
  });

  it("creates a pending promise for an assigned case and transitions case to ptp_active", async () => {
    mockAuthState.role = "agent";
    mockQueryState.handler = ({ table, op }) => {
      if (table === "collection_cases") {
        return {
          data: buildCaseRow({ status: "in_progress", assigned_agent_id: TEST_USER_ID }),
          error: null,
        };
      }
      if (table === "collection_promises" && op === "insert") {
        return { data: buildPromiseRow(), error: null };
      }
      return { data: [], error: null };
    };

    const res = await createPromiseHandler(
      new NextRequest("http://localhost/api/collections/promises", {
        method: "POST",
        body: JSON.stringify({
          caseId: TEST_CASE_ID,
          promisedAmountPaise: "888488",
          promisedDate: "2026-03-10",
          followUpAction: "Send UPI link 24h prior",
        }),
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.promise.status).toBe("pending");
    expect(body.promise.fulfilledAmountPaise).toBe("0");
    expect(mockAdminUpdate).toHaveBeenCalledTimes(1);
    expect(mockAdminInsertHistory).toHaveBeenCalledTimes(2);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("lists promises with BigInt totals and blocks agents from reconciling or marking broken", async () => {
    mockAuthState.role = "agent";

    const patchDenied = await patchPromiseHandler(
      new NextRequest(`http://localhost/api/collections/promises/${TEST_PROMISE_ID}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "broken" }),
      }),
      { params: Promise.resolve({ id: TEST_PROMISE_ID }) }
    );
    expect(patchDenied.status).toBe(403);

    const allocDenied = await allocatePromiseHandler(
      new NextRequest(
        `http://localhost/api/collections/promises/${TEST_PROMISE_ID}/allocate`,
        {
          method: "POST",
          body: JSON.stringify({
            paymentId: TEST_PAYMENT_ID,
            amountPaise: "888488",
            idempotencyKey: "ptp-alloc-key-0001",
          }),
        }
      ),
      { params: Promise.resolve({ id: TEST_PROMISE_ID }) }
    );
    expect(allocDenied.status).toBe(403);

    mockAuthState.role = "manager";
    mockQueryState.handler = ({ table }) => {
      if (table === "collection_promises") {
        return {
          data: [
            buildPromiseRow({ status: "kept", fulfilled_amount_paise: "888488" }),
            buildPromiseRow({
              id: "77777777-7777-4777-8777-777777777778",
              status: "pending",
              promised_amount_paise: "500000",
              fulfilled_amount_paise: "0",
            }),
          ],
          error: null,
          count: 2,
        };
      }
      return { data: [], error: null };
    };

    const listRes = await listPromisesHandler(
      new NextRequest("http://localhost/api/collections/promises")
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.promises).toHaveLength(2);
    expect(listBody.summary.keptCount).toBe(1);
    expect(listBody.summary.pendingCount).toBe(1);
    expect(listBody.summary.totalPromisedPaise).toBe("1388488");
    expect(listBody.summary.totalFulfilledPaise).toBe("888488");
  });

  it("allocates confirmed payment to promise via RPC and rejects unconfirmed payments", async () => {
    mockRpcHandler.mockResolvedValueOnce({
      data: [
        {
          allocation_id: "alloc-ptp-1",
          promise_id: TEST_PROMISE_ID,
          promise_status: "kept",
          fulfilled_amount_paise: "888488",
          remaining_promise_paise: "0",
          idempotent_replay: false,
        },
      ],
      error: null,
    });

    const okRes = await allocatePromiseHandler(
      new NextRequest(
        `http://localhost/api/collections/promises/${TEST_PROMISE_ID}/allocate`,
        {
          method: "POST",
          body: JSON.stringify({
            paymentId: TEST_PAYMENT_ID,
            amountPaise: "888488",
            idempotencyKey: "ptp-alloc-key-0001",
          }),
        }
      ),
      { params: Promise.resolve({ id: TEST_PROMISE_ID }) }
    );

    expect(okRes.status).toBe(200);
    expect(mockRpcHandler).toHaveBeenCalledWith("allocate_payment_to_promise", {
      p_institution_id: TEST_INST_ID,
      p_promise_id: TEST_PROMISE_ID,
      p_payment_id: TEST_PAYMENT_ID,
      p_amount_paise: "888488",
      p_actor_user_id: TEST_USER_ID,
      p_idempotency_key: "ptp-alloc-key-0001",
    });

    const okBody = await okRes.json();
    expect(okBody.promiseStatus).toBe("kept");
    expect(okBody.remainingPromisePaise).toBe("0");

    mockRpcHandler.mockResolvedValueOnce({
      data: null,
      error: {
        message:
          "Only confirmed payments may be allocated to promises (current status: pending)",
      },
    });

    const unconfirmedRes = await allocatePromiseHandler(
      new NextRequest(
        `http://localhost/api/collections/promises/${TEST_PROMISE_ID}/allocate`,
        {
          method: "POST",
          body: JSON.stringify({
            paymentId: TEST_PAYMENT_ID,
            amountPaise: "888488",
            idempotencyKey: "ptp-alloc-key-0002",
          }),
        }
      ),
      { params: Promise.resolve({ id: TEST_PROMISE_ID }) }
    );
    expect(unconfirmedRes.status).toBe(400);
  });
});
