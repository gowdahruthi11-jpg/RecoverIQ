// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockInsert, mockAdminClient } = vi.hoisted(() => {
  const mockInsert = vi.fn();
  const mockAdminClient = vi.fn(() => ({
    from: () => ({
      insert: mockInsert,
    }),
  }));
  return { mockInsert, mockAdminClient };
});

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: mockAdminClient,
}));

import { extractRequestAuditMetadata, recordAuditEvent } from "./audit";

describe("trusted server-side audit workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("blocks recordAuditEvent execution in browser environments", async () => {
    vi.stubGlobal("window", {});
    await expect(
      recordAuditEvent({
        eventType: "auth.login",
        summary: "Test",
      })
    ).rejects.toThrow(/Security violation/);
  });

  it("validates audit payloads with Zod before writing", async () => {
    const res = await recordAuditEvent({
      eventType: "",
      summary: "",
    });
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Invalid audit event payload");
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("persists valid audit events via service_role admin client and surfaces PostgREST errors", async () => {
    const okRes = await recordAuditEvent({
      institutionId: "11111111-1111-4111-8111-111111111111",
      actorUserId: "22222222-2222-4222-8222-222222222222",
      actorRole: "institution_admin",
      eventType: "rbac.role_assigned",
      summary: "Assigned agent role",
    });
    expect(okRes).toEqual({ ok: true });
    expect(mockInsert).toHaveBeenCalledTimes(1);

    mockInsert.mockResolvedValueOnce({
      error: { message: "permission denied" },
    });
    const errRes = await recordAuditEvent({
      eventType: "rbac.role_assigned",
      summary: "Failed insert",
    });
    expect(errRes).toEqual({ ok: false, error: "permission denied" });
  });

  it("extracts client IP and user-agent safely from NextRequest", () => {
    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: {
        "x-forwarded-for": "203.0.113.10, 10.0.0.1",
        "user-agent": "RecoverIQ-Test-Agent",
      },
    });
    expect(extractRequestAuditMetadata(req)).toEqual({
      ipAddress: "203.0.113.10",
      userAgent: "RecoverIQ-Test-Agent",
    });
  });
});
