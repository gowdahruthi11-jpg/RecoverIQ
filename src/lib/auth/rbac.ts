import type { AppRole, Permission } from "@/types/auth";

export const ROLE_LABELS: Record<AppRole, string> = {
  institution_admin: "Institution Admin",
  manager: "Manager",
  agent: "Agent",
  borrower: "Borrower",
  executive: "Executive",
};

export const ROLE_DESCRIPTIONS: Record<AppRole, string> = {
  institution_admin:
    "Manage institution users, role assignments, account access, and full institution visibility.",
  manager:
    "View scoped accounts and agents, allocate accounts, review disputes, assistance requests, and policies.",
  agent:
    "View assigned accounts only, record authorised activities, and view permitted borrower info without altering balances.",
  borrower:
    "View own account information and payment history, submit disputes, and request financial assistance.",
  executive:
    "View aggregated institution analytics with zero direct access to borrower personal information.",
};

export const ROLE_PERMISSIONS: Record<AppRole, ReadonlySet<Permission>> = {
  institution_admin: new Set<Permission>([
    "users:read",
    "users:manage",
    "roles:assign",
    "accounts:read_all",
    "accounts:allocate",
    "borrowers:read_all",
    "borrowers:manage",
    "loans:read_all",
    "loans:manage",
    "agents:read",
    "disputes:read_all",
    "disputes:review",
    "assistance:read_all",
    "assistance:review",
    "policies:read",
    "policies:review",
    "payments:read_all",
    "payments:record",
    "payments:verify",
    "delinquency:read_all",
    "delinquency:manage",
    "collections:read_all",
    "collections:manage",
    "collections:log_activity",
    "collections:ptp_manage",
    "collections:ptp_reconcile",
    "collections:assign",
    "analytics:read_aggregated",
    "audit:read",
    "borrower_pii:read",
  ]),
  manager: new Set<Permission>([
    "accounts:read_all",
    "accounts:allocate",
    "borrowers:read_all",
    "borrowers:manage",
    "loans:read_all",
    "loans:manage",
    "agents:read",
    "disputes:read_all",
    "disputes:review",
    "assistance:read_all",
    "assistance:review",
    "policies:read",
    "policies:review",
    "payments:read_all",
    "payments:record",
    "payments:verify",
    "delinquency:read_all",
    "delinquency:manage",
    "collections:read_all",
    "collections:manage",
    "collections:log_activity",
    "collections:ptp_manage",
    "collections:ptp_reconcile",
    "collections:assign",
    "analytics:read_aggregated",
    "audit:read",
    "borrower_pii:read",
  ]),
  agent: new Set<Permission>([
    "accounts:read_assigned",
    "accounts:record_activity",
    "borrowers:read_assigned",
    "loans:read_assigned",
    "payments:read_assigned",
    "delinquency:read_assigned",
    "collections:read_assigned",
    "collections:log_activity",
    "collections:ptp_manage",
    "borrower_pii:read_assigned",
  ]),
  borrower: new Set<Permission>([
    "accounts:read_own",
    "borrowers:read_own",
    "loans:read_own",
    "payments:read_own",
    "delinquency:read_own",
    "disputes:submit",
    "assistance:request",
  ]),
  executive: new Set<Permission>(["analytics:read_aggregated"]),
};

const ROUTE_ALLOWED_ROLES: Array<{
  prefix: string;
  roles: ReadonlyArray<AppRole>;
}> = [
  { prefix: "/admin/users", roles: ["institution_admin"] },
  {
    prefix: "/dashboard",
    roles: ["institution_admin", "manager", "agent", "borrower", "executive"],
  },
  {
    prefix: "/analytics",
    roles: ["institution_admin", "manager", "executive"],
  },
  {
    prefix: "/accounts",
    roles: ["institution_admin", "manager", "agent", "borrower"],
  },
  {
    prefix: "/borrowers",
    roles: ["institution_admin", "manager", "agent", "borrower"],
  },
  {
    prefix: "/loans",
    roles: ["institution_admin", "manager", "agent", "borrower"],
  },
  {
    prefix: "/delinquency",
    roles: ["institution_admin", "manager", "agent", "borrower"],
  },
  {
    prefix: "/collections",
    roles: ["institution_admin", "manager", "agent"],
  },
  {
    prefix: "/agents",
    roles: ["institution_admin", "manager"],
  },
  {
    prefix: "/policies",
    roles: ["institution_admin", "manager"],
  },
  {
    prefix: "/payments",
    roles: ["institution_admin", "manager", "agent", "borrower"],
  },
  {
    prefix: "/disputes",
    roles: ["institution_admin", "manager", "borrower"],
  },
  {
    prefix: "/assistance",
    roles: ["institution_admin", "manager", "borrower"],
  },
  {
    prefix: "/audit",
    roles: ["institution_admin", "manager"],
  },
];

export function hasPermission(
  role: AppRole | null | undefined,
  permission: Permission
): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].has(permission);
}

export function canAccessRoute(
  role: AppRole | null | undefined,
  pathname: string
): boolean {
  if (!role) return false;
  const matched = ROUTE_ALLOWED_ROLES.find(
    (entry) =>
      pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`)
  );
  if (!matched) return false;
  return matched.roles.includes(role);
}

export function canAssignRole(
  actorRole: AppRole | null | undefined,
  targetRole: AppRole
): boolean {
  if (actorRole !== "institution_admin") return false;
  return ROLE_PERMISSIONS.institution_admin.has("roles:assign") && Boolean(targetRole);
}

export function canManageMembership(
  actorRole: AppRole | null | undefined
): boolean {
  return actorRole === "institution_admin";
}

export function canAccessBorrowerPii(
  role: AppRole | null | undefined
): boolean {
  if (!role) return false;
  return (
    hasPermission(role, "borrower_pii:read") ||
    hasPermission(role, "borrower_pii:read_assigned")
  );
}
