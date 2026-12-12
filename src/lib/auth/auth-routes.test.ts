// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockGetUser,
  mockSignInWithPassword,
  mockSignOut,
  mockAdminFrom,
  mockServerFrom,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockSignInWithPassword: vi.fn(),
  mockSignOut: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockServerFrom: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn((_url, _key, options) => ({
    auth: {
      getUser: mockGetUser,
      signInWithPassword: async (creds: unknown) => {
        const res = await mockSignInWithPassword(creds);
        if (!res.error) {
          options?.cookies?.setAll?.([
            {
              name: "sb-test-auth-token",
              value: "mock-jwt",
              options: { path: "/", maxAge: 3600, httpOnly: true },
            },
          ]);
        }
        return res;
      },
      signOut: async () => {
        options?.cookies?.setAll?.([
          {
            name: "sb-test-auth-token",
            value: "",
            options: { path: "/", maxAge: 0 },
          },
        ]);
        return mockSignOut();
      },
    },
    from: mockServerFrom,
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => ({
    from: mockAdminFrom,
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
    from: mockServerFrom,
  })),
}));

import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { POST as invitePost } from "@/app/api/admin/users/route";
import { PATCH as patchMembership } from "@/app/api/admin/users/[membershipId]/route";
import { updateSupabaseSession } from "@/lib/supabase/middleware";

function setupAuthProfileAndMembership(options: {
  userId: string;
  email: string;
  fullName: string;
  institutionId: string;
  institutionName: string;
  role: "institution_admin" | "manager" | "agent" | "borrower" | "executive";
  status?: "active" | "inactive";
}) {
  mockGetUser.mockResolvedValue({
    data: { user: { id: options.userId, email: options.email } },
    error: null,
  });

  mockServerFrom.mockImplementation((table: string) => {
    if (table === "user_profiles") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: options.userId,
                email: options.email,
                full_name: options.fullName,
                default_institution_id: options.institutionId,
                is_active: true,
              },
            }),
          }),
        }),
      };
    }
    return {
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: async () => ({
              data: [
                {
                  id: "mem-1",
                  institution_id: options.institutionId,
                  role: options.role,
                  status: options.status ?? "active",
                  institutions: {
                    id: options.institutionId,
                    name: options.institutionName,
                    code: "INST",
                  },
                },
              ],
            }),
            limit: () => ({
              maybeSingle: async () => ({
                data: {
                  institution_id: options.institutionId,
                  role: options.role,
                  status: options.status ?? "active",
                },
              }),
            }),
          }),
        }),
      }),
    };
  });
}

const TEST_USER_ADMIN = "11111111-1111-4111-8111-111111111101";
const TEST_USER_INACTIVE = "11111111-1111-4111-8111-111111111102";
const TEST_USER_AGENT = "11111111-1111-4111-8111-111111111103";
const TEST_INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TEST_INST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("Authentication, protected routes, and RBAC API handlers", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://exampleproj.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    vi.clearAllMocks();

    mockAdminFrom.mockReturnValue({
      insert: vi.fn().mockResolvedValue({ error: null }),
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("handles successful login and remembers persistent session", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: TEST_USER_ADMIN, email: "admin@nbfc.in" } },
      error: null,
    });
    setupAuthProfileAndMembership({
      userId: TEST_USER_ADMIN,
      email: "admin@nbfc.in",
      fullName: "Admin",
      institutionId: TEST_INST_A,
      institutionName: "NBFC A",
      role: "institution_admin",
    });

    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "admin@nbfc.in",
        password: "Password!2026",
        rememberMe: true,
        redirectTo: "/accounts",
      }),
    });

    const res = await loginPost(req);
    const json = (await res.json()) as { ok: boolean; redirectTo: string };

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.redirectTo).toBe("/accounts");
    expect(res.cookies.get("sb-test-auth-token")?.value).toBe("mock-jwt");
  });

  it("creates ephemeral session cookie when rememberMe is false", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: TEST_USER_ADMIN, email: "admin@nbfc.in" } },
      error: null,
    });
    setupAuthProfileAndMembership({
      userId: TEST_USER_ADMIN,
      email: "admin@nbfc.in",
      fullName: "Admin",
      institutionId: TEST_INST_A,
      institutionName: "NBFC A",
      role: "institution_admin",
    });

    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "admin@nbfc.in",
        password: "Password!2026",
        rememberMe: false,
      }),
    });

    const res = await loginPost(req);
    expect(res.status).toBe(200);
    expect(res.cookies.get("riq_session_mode")?.value).toBe("ephemeral");
  });

  it("rejects invalid login credentials with 401", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { message: "Invalid login credentials" },
    });

    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "admin@nbfc.in",
        password: "WrongPassword123",
      }),
    });

    const res = await loginPost(req);
    expect(res.status).toBe(401);
  });

  it("blocks deactivated profiles on login and records an audit event", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: TEST_USER_INACTIVE, email: "inactive@nbfc.in" } },
      error: null,
    });
    mockSignOut.mockResolvedValue({ error: null });
    mockServerFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { is_active: false },
          }),
        }),
      }),
    }));

    const insertMock = vi.fn().mockResolvedValue({ error: null });
    mockAdminFrom.mockReturnValue({ insert: insertMock });

    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "inactive@nbfc.in",
        password: "Password!2026",
      }),
    });

    const res = await loginPost(req);
    expect(res.status).toBe(403);
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        event_type: "auth.login_blocked_inactive",
      })
    );
  });

  it("logs out authenticated users and clears session", async () => {
    setupAuthProfileAndMembership({
      userId: TEST_USER_ADMIN,
      email: "admin@nbfc.in",
      fullName: "Admin",
      institutionId: TEST_INST_A,
      institutionName: "NBFC A",
      role: "institution_admin",
    });
    mockSignOut.mockResolvedValue({ error: null });

    const req = new NextRequest("http://localhost:3000/api/auth/logout", {
      method: "POST",
    });
    const res = await logoutPost(req);
    expect(res.status).toBe(200);
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it("redirects unauthenticated visitors away from protected routes", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const req = new NextRequest("http://localhost:3000/dashboard");
    const res = await updateSupabaseSession(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
  });

  it("prevents privilege escalation when non-admin invites or modifies roles", async () => {
    setupAuthProfileAndMembership({
      userId: TEST_USER_AGENT,
      email: "agent@nbfc.in",
      fullName: "Agent One",
      institutionId: TEST_INST_A,
      institutionName: "NBFC A",
      role: "agent",
    });

    const inviteReq = new NextRequest("http://localhost:3000/api/admin/users", {
      method: "POST",
      body: JSON.stringify({
        email: "escalate@nbfc.in",
        fullName: "Escalated User",
        role: "institution_admin",
      }),
    });
    const inviteRes = await invitePost(inviteReq);
    expect(inviteRes.status).toBe(403);

    const patchReq = new NextRequest(
      "http://localhost:3000/api/admin/users/11111111-1111-4111-8111-111111111111",
      {
        method: "PATCH",
        body: JSON.stringify({ role: "institution_admin" }),
      }
    );
    const patchRes = await patchMembership(patchReq, {
      params: Promise.resolve({
        membershipId: "11111111-1111-4111-8111-111111111111",
      }),
    });
    expect(patchRes.status).toBe(403);
  });

  it("blocks cross-institution membership modification by an Institution Admin", async () => {
    setupAuthProfileAndMembership({
      userId: TEST_USER_ADMIN,
      email: "admin@nbfc-a.in",
      fullName: "Admin A",
      institutionId: TEST_INST_A,
      institutionName: "NBFC A",
      role: "institution_admin",
    });

    const insertAuditMock = vi.fn().mockResolvedValue({ error: null });
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "institution_memberships") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "22222222-2222-4222-8222-222222222222",
                  institution_id: TEST_INST_B,
                  user_id: "33333333-3333-4333-8333-333333333333",
                  role: "agent",
                  status: "active",
                  invitation_status: "accepted",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return { insert: insertAuditMock };
    });

    const patchReq = new NextRequest(
      "http://localhost:3000/api/admin/users/22222222-2222-4222-8222-222222222222",
      {
        method: "PATCH",
        body: JSON.stringify({ status: "inactive" }),
      }
    );
    const patchRes = await patchMembership(patchReq, {
      params: Promise.resolve({
        membershipId: "22222222-2222-4222-8222-222222222222",
      }),
    });

    expect(patchRes.status).toBe(404);
    expect(insertAuditMock).toHaveBeenCalled();
  });
});
