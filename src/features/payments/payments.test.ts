// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AppRole } from "@/types/auth";

const TEST_INST_ID = "11111111-1111-4111-8111-111111111111";
const TEST_USER_ID = "22222222-2222-4222-8222-222222222222";
const TEST_BORROWER_ID = "33333333-3333-4333-8333-333333333333";
const TEST_LOAN_ID = "44444444-4444-4444-8444-444444444444";
const TEST_PAYMENT_ID = "55555555-5555-4555-8555-555555555555";
const TEST_SCHED_ID = "66666666-6666-4666-8666-666666666666";

const {
  mockAuthState,
  mockQueryState,
  mockRpcHandler,
  mockAdminUpdateHandler,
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

  const adminUpdateHandler = vi.fn(async (...args: [string, unknown]) => {
    void args;
    return {
      data: null as unknown,
      error: null as { message: string; code?: string } | null,
    };
  });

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
      ilike: () => builder,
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

      return createQueryBuilder(table);
    },
  }));

  return {
    mockAuthState: authState,
    mockQueryState: queryState,
    mockRpcHandler: rpcHandler,
    mockAdminUpdateHandler: adminUpdateHandler,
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
    from: vi.fn((table: string) => ({
      insert: mockAdminInsertHistory,
      update: (payload: unknown) => {
        const builder: Record<string, unknown> = {
          eq: () => builder,
          select: () => builder,
          single: () => mockAdminUpdateHandler(table, payload),
        };
        return builder;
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
  confirmPaymentSchema,
  createPaymentSchema,
  reversePaymentSchema,
  updatePaymentStatusSchema,
} from "./validation";
import {
  GET as listPaymentsHandler,
  POST as createPaymentHandler,
} from "@/app/api/payments/route";
import {
  GET as getPaymentHandler,
  PATCH as patchPaymentHandler,
} from "@/app/api/payments/[id]/route";
import { POST as confirmPaymentHandler } from "@/app/api/payments/[id]/confirm/route";
import { POST as reversePaymentHandler } from "@/app/api/payments/[id]/reverse/route";

function buildPaymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TEST_PAYMENT_ID,
    institution_id: TEST_INST_ID,
    loan_id: TEST_LOAN_ID,
    borrower_id: TEST_BORROWER_ID,
    amount_paise: "888488",
    payment_date: "2026-02-14",
    payment_method: "upi",
    external_tx_ref: "UPI-REF-2026-0001",
    status: "pending",
    allocated_principal_paise: "0",
    allocated_interest_paise: "0",
    unapplied_excess_paise: "0",
    confirmation_idempotency_key: null,
    reversal_idempotency_key: null,
    reversal_reason: null,
    verified_at: null,
    verified_by: null,
    recorded_by: TEST_USER_ID,
    created_at: "2026-02-14T10:00:00Z",
    updated_at: "2026-02-14T10:00:00Z",
    ...overrides,
  };
}

describe("Payment validation schemas", () => {
  it("prevents creating confirmed payments directly and enforces positive integer paise", () => {
    expect(
      createPaymentSchema.safeParse({
        loanId: TEST_LOAN_ID,
        amountPaise: "0",
        paymentDate: "2026-02-14",
        paymentMethod: "upi",
      }).success
    ).toBe(false);

    expect(
      createPaymentSchema.safeParse({
        loanId: TEST_LOAN_ID,
        amountPaise: "888488",
        paymentDate: "2026-02-14",
        paymentMethod: "upi",
        status: "confirmed",
      }).success
    ).toBe(false);

    const ok = createPaymentSchema.safeParse({
      loanId: TEST_LOAN_ID,
      amountPaise: "888488",
      paymentDate: "2026-02-14",
      paymentMethod: "upi",
      externalTxRef: "UPI-12345",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.amountPaise).toBe(BigInt(888488));
      expect(ok.data.status).toBe("pending");
    }
  });

  it("rejects direct confirmed/reversed transitions on PATCH and validates RPC payloads", () => {
    expect(
      updatePaymentStatusSchema.safeParse({ status: "confirmed" }).success
    ).toBe(false);
    expect(
      updatePaymentStatusSchema.safeParse({ status: "reversed" }).success
    ).toBe(false);
    expect(
      updatePaymentStatusSchema.safeParse({
        status: "failed",
        reason: "UPI debit failed",
      }).success
    ).toBe(true);

    expect(
      confirmPaymentSchema.safeParse({ idempotencyKey: "short" }).success
    ).toBe(false);
    expect(
      confirmPaymentSchema.safeParse({ idempotencyKey: "confirm-key-0001" })
        .success
    ).toBe(true);

    expect(
      reversePaymentSchema.safeParse({
        reason: "no",
        idempotencyKey: "reverse-key-0001",
      }).success
    ).toBe(false);
    expect(
      reversePaymentSchema.safeParse({
        reason: "Chargeback received from bank",
        idempotencyKey: "reverse-key-0001",
      }).success
    ).toBe(true);
  });
});

describe("Payments REST API & transactional confirmation/reversal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.authenticated = true;
    mockAuthState.role = "manager";
    mockAuthState.institutionId = TEST_INST_ID;
    mockQueryState.handler = () => ({ data: null, error: null, count: 0 });
  });

  it("enforces 401/403 RBAC across payment read, record, confirm, and reverse endpoints", async () => {
    mockAuthState.authenticated = false;
    const unauthRes = await listPaymentsHandler(
      new NextRequest("http://localhost/api/payments")
    );
    expect(unauthRes.status).toBe(401);

    mockAuthState.authenticated = true;
    mockAuthState.role = "executive";
    const execListRes = await listPaymentsHandler(
      new NextRequest("http://localhost/api/payments")
    );
    expect(execListRes.status).toBe(403);

    for (const role of ["agent", "borrower"] as const) {
      mockAuthState.role = role;

      const createRes = await createPaymentHandler(
        new NextRequest("http://localhost/api/payments", {
          method: "POST",
          body: JSON.stringify({
            loanId: TEST_LOAN_ID,
            amountPaise: "50000",
            paymentDate: "2026-02-14",
            paymentMethod: "upi",
          }),
        })
      );
      expect(createRes.status).toBe(403);

      const confirmRes = await confirmPaymentHandler(
        new NextRequest(`http://localhost/api/payments/${TEST_PAYMENT_ID}/confirm`, {
          method: "POST",
          body: JSON.stringify({ idempotencyKey: "confirm-key-1234" }),
        }),
        { params: Promise.resolve({ id: TEST_PAYMENT_ID }) }
      );
      expect(confirmRes.status).toBe(403);

      const reverseRes = await reversePaymentHandler(
        new NextRequest(`http://localhost/api/payments/${TEST_PAYMENT_ID}/reverse`, {
          method: "POST",
          body: JSON.stringify({
            reason: "Bank bounce",
            idempotencyKey: "reverse-key-1234",
          }),
        }),
        { params: Promise.resolve({ id: TEST_PAYMENT_ID }) }
      );
      expect(reverseRes.status).toBe(403);
    }
  });

  it("records a pending payment with borrower/loan consistency and duplicate ref check", async () => {
    mockQueryState.handler = ({ table, op }) => {
      if (table === "loan_accounts") {
        return {
          data: {
            id: TEST_LOAN_ID,
            borrower_id: TEST_BORROWER_ID,
            loan_account_number: "LN-2026-0001",
            status: "active",
          },
          error: null,
        };
      }
      if (table === "loan_payments" && op === "select") {
        return { data: null, error: null };
      }
      if (table === "loan_payments" && op === "insert") {
        return { data: buildPaymentRow(), error: null };
      }
      return { data: null, error: null };
    };

    const mismatchRes = await createPaymentHandler(
      new NextRequest("http://localhost/api/payments", {
        method: "POST",
        body: JSON.stringify({
          loanId: TEST_LOAN_ID,
          borrowerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          amountPaise: "888488",
          paymentDate: "2026-02-14",
          paymentMethod: "upi",
        }),
      })
    );
    expect(mismatchRes.status).toBe(400);

    const okRes = await createPaymentHandler(
      new NextRequest("http://localhost/api/payments", {
        method: "POST",
        body: JSON.stringify({
          loanId: TEST_LOAN_ID,
          borrowerId: TEST_BORROWER_ID,
          amountPaise: "888488",
          paymentDate: "2026-02-14",
          paymentMethod: "upi",
          externalTxRef: "UPI-REF-2026-0001",
        }),
      })
    );

    expect(okRes.status).toBe(201);
    const body = await okRes.json();
    expect(body.payment.status).toBe("pending");
    expect(body.payment.allocatedPrincipalPaise).toBe("0");
    expect(mockAdminInsertHistory).toHaveBeenCalledTimes(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("updates pending payment to failed via admin client and blocks mutating confirmed payments", async () => {
    mockQueryState.handler = ({ table }) => {
      if (table === "loan_payments") {
        return { data: buildPaymentRow({ status: "confirmed" }), error: null };
      }
      return { data: null, error: null };
    };

    const blockedRes = await patchPaymentHandler(
      new NextRequest(`http://localhost/api/payments/${TEST_PAYMENT_ID}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "failed" }),
      }),
      { params: Promise.resolve({ id: TEST_PAYMENT_ID }) }
    );
    expect(blockedRes.status).toBe(400);

    mockQueryState.handler = ({ table }) => {
      if (table === "loan_payments") {
        return { data: buildPaymentRow({ status: "pending" }), error: null };
      }
      return { data: null, error: null };
    };
    mockAdminUpdateHandler.mockResolvedValueOnce({
      data: buildPaymentRow({ status: "failed" }),
      error: null,
    });

    const failRes = await patchPaymentHandler(
      new NextRequest(`http://localhost/api/payments/${TEST_PAYMENT_ID}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "failed",
          reason: "Gateway timeout",
        }),
      }),
      { params: Promise.resolve({ id: TEST_PAYMENT_ID }) }
    );
    expect(failRes.status).toBe(200);
    const body = await failRes.json();
    expect(body.payment.status).toBe("failed");
    expect(mockAdminInsertHistory).toHaveBeenCalledTimes(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("confirms payment via confirm_loan_payment RPC and handles idempotent replay & conflicts", async () => {
    mockRpcHandler.mockResolvedValueOnce({
      data: [
        {
          payment_id: TEST_PAYMENT_ID,
          payment_status: "confirmed",
          allocated_principal_paise: "788488",
          allocated_interest_paise: "100000",
          unapplied_excess_paise: "0",
          new_outstanding_principal_paise: "9211512",
          idempotent_replay: false,
        },
      ],
      error: null,
    });

    const confirmRes = await confirmPaymentHandler(
      new NextRequest(`http://localhost/api/payments/${TEST_PAYMENT_ID}/confirm`, {
        method: "POST",
        body: JSON.stringify({ idempotencyKey: "confirm-key-0001" }),
      }),
      { params: Promise.resolve({ id: TEST_PAYMENT_ID }) }
    );
    expect(confirmRes.status).toBe(200);
    expect(mockRpcHandler).toHaveBeenCalledWith("confirm_loan_payment", {
      p_institution_id: TEST_INST_ID,
      p_payment_id: TEST_PAYMENT_ID,
      p_actor_user_id: TEST_USER_ID,
      p_idempotency_key: "confirm-key-0001",
    });

    const body = await confirmRes.json();
    expect(body.paymentStatus).toBe("confirmed");
    expect(body.allocatedPrincipalPaise).toBe("788488");
    expect(body.allocatedInterestPaise).toBe("100000");
    expect(body.idempotentReplay).toBe(false);

    mockRpcHandler.mockResolvedValueOnce({
      data: null,
      error: { message: "Confirmation idempotency key already used for another payment" },
    });

    const conflictRes = await confirmPaymentHandler(
      new NextRequest(`http://localhost/api/payments/${TEST_PAYMENT_ID}/confirm`, {
        method: "POST",
        body: JSON.stringify({ idempotencyKey: "confirm-key-0001" }),
      }),
      { params: Promise.resolve({ id: TEST_PAYMENT_ID }) }
    );
    expect(conflictRes.status).toBe(409);
  });

  it("reverses confirmed payment via reverse_loan_payment RPC and rejects unconfirmed reversal", async () => {
    mockRpcHandler.mockResolvedValueOnce({
      data: [
        {
          payment_id: TEST_PAYMENT_ID,
          payment_status: "reversed",
          reversed_principal_paise: "788488",
          reversed_interest_paise: "100000",
          new_outstanding_principal_paise: "10000000",
          idempotent_replay: false,
        },
      ],
      error: null,
    });

    const reverseRes = await reversePaymentHandler(
      new NextRequest(`http://localhost/api/payments/${TEST_PAYMENT_ID}/reverse`, {
        method: "POST",
        body: JSON.stringify({
          reason: "Instrument dishonoured",
          idempotencyKey: "reverse-key-0001",
        }),
      }),
      { params: Promise.resolve({ id: TEST_PAYMENT_ID }) }
    );
    expect(reverseRes.status).toBe(200);
    const body = await reverseRes.json();
    expect(body.paymentStatus).toBe("reversed");
    expect(body.reversedPrincipalPaise).toBe("788488");
    expect(body.newOutstandingPrincipalPaise).toBe("10000000");

    mockRpcHandler.mockResolvedValueOnce({
      data: null,
      error: { message: "Only confirmed payments may be reversed (current status: pending)" },
    });

    const badStateRes = await reversePaymentHandler(
      new NextRequest(`http://localhost/api/payments/${TEST_PAYMENT_ID}/reverse`, {
        method: "POST",
        body: JSON.stringify({
          reason: "Instrument dishonoured",
          idempotencyKey: "reverse-key-0002",
        }),
      }),
      { params: Promise.resolve({ id: TEST_PAYMENT_ID }) }
    );
    expect(badStateRes.status).toBe(400);
  });

  it("returns payment details with allocation breakdown and hides stateHistory from borrower", async () => {
    mockAuthState.role = "borrower";
    mockQueryState.handler = ({ table }) => {
      if (table === "loan_payments") {
        return {
          data: buildPaymentRow({
            status: "confirmed",
            allocated_principal_paise: "788488",
            allocated_interest_paise: "100000",
          }),
          error: null,
        };
      }
      if (table === "loan_accounts") {
        return {
          data: {
            id: TEST_LOAN_ID,
            loan_account_number: "LN-2026-0001",
            product_type: "Personal Term Loan",
            status: "active",
            outstanding_principal_paise: "9211512",
          },
          error: null,
        };
      }
      if (table === "borrower_accounts") {
        return {
          data: {
            id: TEST_BORROWER_ID,
            customer_ref_no: "CUST-001",
            full_name: "Asha Rao",
          },
          error: null,
        };
      }
      if (table === "loan_payment_allocations") {
        return {
          data: [
            {
              id: "alloc-1",
              institution_id: TEST_INST_ID,
              payment_id: TEST_PAYMENT_ID,
              schedule_id: TEST_SCHED_ID,
              entry_type: "allocation",
              total_paise: "888488",
              principal_paise: "788488",
              interest_paise: "100000",
              created_at: "2026-02-14T10:05:00Z",
            },
          ],
          error: null,
        };
      }
      if (table === "loan_repayment_schedule") {
        return {
          data: [
            {
              id: TEST_SCHED_ID,
              installment_number: 1,
              due_date: "2026-02-15",
            },
          ],
          error: null,
        };
      }
      if (table === "account_state_history") {
        throw new Error("borrower should not read internal account_state_history");
      }
      return { data: [], error: null };
    };

    const res = await getPaymentHandler(
      new NextRequest(`http://localhost/api/payments/${TEST_PAYMENT_ID}`),
      { params: Promise.resolve({ id: TEST_PAYMENT_ID }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.allocations).toHaveLength(1);
    expect(body.allocations[0].installmentNumber).toBe(1);
    expect(body.stateHistory).toEqual([]);
  });
});
