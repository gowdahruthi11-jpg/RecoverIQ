export const APP_ROLES = [
  "institution_admin",
  "manager",
  "agent",
  "borrower",
  "executive",
] as const;

export type AppRole = (typeof APP_ROLES)[number];

export const MEMBERSHIP_STATUSES = [
  "active",
  "inactive",
  "invited",
  "suspended",
] as const;

export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const INVITATION_STATUSES = [
  "pending",
  "accepted",
  "revoked",
  "expired",
] as const;

export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export type Permission =
  | "users:read"
  | "users:manage"
  | "roles:assign"
  | "accounts:read_all"
  | "accounts:read_assigned"
  | "accounts:read_own"
  | "accounts:allocate"
  | "accounts:record_activity"
  | "borrowers:read_all"
  | "borrowers:read_assigned"
  | "borrowers:read_own"
  | "borrowers:manage"
  | "loans:read_all"
  | "loans:read_assigned"
  | "loans:read_own"
  | "loans:manage"
  | "agents:read"
  | "disputes:read_all"
  | "disputes:review"
  | "disputes:submit"
  | "assistance:read_all"
  | "assistance:review"
  | "assistance:request"
  | "policies:read"
  | "policies:review"
  | "payments:read_all"
  | "payments:read_assigned"
  | "payments:read_own"
  | "payments:record"
  | "payments:verify"
  | "delinquency:read_all"
  | "delinquency:read_assigned"
  | "delinquency:read_own"
  | "delinquency:manage"
  | "collections:read_all"
  | "collections:read_assigned"
  | "collections:manage"
  | "collections:log_activity"
  | "collections:ptp_manage"
  | "collections:ptp_reconcile"
  | "collections:assign"
  | "analytics:read_aggregated"
  | "audit:read"
  | "borrower_pii:read"
  | "borrower_pii:read_assigned";

export interface AuthUserContext {
  userId: string;
  email: string;
  fullName: string;
  membershipId: string | null;
  institutionId: string | null;
  institutionName: string | null;
  institutionCode: string | null;
  role: AppRole | null;
  membershipStatus: MembershipStatus | null;
}
