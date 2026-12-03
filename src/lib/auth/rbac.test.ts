import { describe, expect, it } from "vitest";
import {
  canAccessBorrowerPii,
  canAccessRoute,
  canAssignRole,
  canManageMembership,
  hasPermission,
} from "./rbac";

describe("RBAC matrix and privilege escalation guards", () => {
  it("grants institution_admin full user management and institution scope", () => {
    expect(hasPermission("institution_admin", "users:manage")).toBe(true);
    expect(hasPermission("institution_admin", "roles:assign")).toBe(true);
    expect(canAccessRoute("institution_admin", "/admin/users")).toBe(true);
    expect(canAssignRole("institution_admin", "manager")).toBe(true);
    expect(canManageMembership("institution_admin")).toBe(true);
  });

  it("allows manager operational review without user/role administration", () => {
    expect(hasPermission("manager", "accounts:allocate")).toBe(true);
    expect(hasPermission("manager", "disputes:review")).toBe(true);
    expect(hasPermission("manager", "policies:review")).toBe(true);
    expect(hasPermission("manager", "users:manage")).toBe(false);
    expect(hasPermission("manager", "roles:assign")).toBe(false);
    expect(canAccessRoute("manager", "/admin/users")).toBe(false);
    expect(canAssignRole("manager", "institution_admin")).toBe(false);
  });

  it("restricts agent to assigned accounts and prevents balance or admin changes", () => {
    expect(hasPermission("agent", "accounts:read_assigned")).toBe(true);
    expect(hasPermission("agent", "accounts:record_activity")).toBe(true);
    expect(hasPermission("agent", "accounts:read_all")).toBe(false);
    expect(hasPermission("agent", "payments:read_all")).toBe(false);
    expect(canAccessRoute("agent", "/accounts")).toBe(true);
    expect(canAccessRoute("agent", "/policies")).toBe(false);
    expect(canAccessRoute("agent", "/admin/users")).toBe(false);
    expect(canAssignRole("agent", "institution_admin")).toBe(false);
  });

  it("restricts borrower to self-service routes only", () => {
    expect(hasPermission("borrower", "accounts:read_own")).toBe(true);
    expect(hasPermission("borrower", "payments:read_own")).toBe(true);
    expect(hasPermission("borrower", "disputes:submit")).toBe(true);
    expect(hasPermission("borrower", "assistance:request")).toBe(true);
    expect(hasPermission("borrower", "accounts:read_all")).toBe(false);
    expect(canAccessRoute("borrower", "/payments")).toBe(true);
    expect(canAccessRoute("borrower", "/disputes")).toBe(true);
    expect(canAccessRoute("borrower", "/assistance")).toBe(true);
    expect(canAccessRoute("borrower", "/audit")).toBe(false);
    expect(canAccessRoute("borrower", "/agents")).toBe(false);
  });

  it("restricts executive to aggregated analytics with zero direct borrower PII", () => {
    expect(hasPermission("executive", "analytics:read_aggregated")).toBe(true);
    expect(canAccessBorrowerPii("executive")).toBe(false);
    expect(canAccessRoute("executive", "/analytics")).toBe(true);
    expect(canAccessRoute("executive", "/accounts")).toBe(false);
    expect(canAccessRoute("executive", "/disputes")).toBe(false);
    expect(canAccessRoute("executive", "/admin/users")).toBe(false);
  });
});
