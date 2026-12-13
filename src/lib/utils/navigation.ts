import type { NavGroup, NavItem, PlatformModuleStatus } from "@/types";

export const PLATFORM_NAV_ITEMS: NavItem[] = [
  {
    id: "dashboard",
    label: "Command Center",
    href: "/dashboard",
    section: "command",
    description: "Executive collections posture and modular system health",
    moduleTag: "Core",
    iconName: "LayoutDashboard",
  },
  {
    id: "analytics",
    label: "Analytics",
    href: "/analytics",
    section: "command",
    description: "Portfolio recovery cohorts and channel telemetry",
    moduleTag: "ExplainIQ",
    iconName: "BarChart3",
  },
  {
    id: "accounts",
    label: "Delinquent Accounts",
    href: "/accounts",
    section: "operations",
    description: "DPD buckets, borrower profiles, and resolution queues",
    moduleTag: "Accounts",
    iconName: "Landmark",
  },
  {
    id: "borrowers",
    label: "Borrowers Registry",
    href: "/borrowers",
    section: "operations",
    description: "Borrower KYC profiles, agent assignment, and portfolio exposure",
    moduleTag: "Borrowers",
    iconName: "UserCheck",
  },
  {
    id: "loans",
    label: "Loan Accounts",
    href: "/loans",
    section: "operations",
    description: "Loan origination, EMI schedules, and principal tracking",
    moduleTag: "Loans",
    iconName: "FileSpreadsheet",
  },
  {
    id: "delinquency",
    label: "Delinquency & DPD",
    href: "/delinquency",
    section: "operations",
    description: "Active DPD monitoring, overdue installments, and episode tracking",
    moduleTag: "DPD Engine",
    iconName: "AlertTriangle",
  },
  {
    id: "collections",
    label: "Collections Workbench",
    href: "/collections",
    section: "operations",
    description: "Prioritized collection cases, outreach activities, PTPs, and agent workload",
    moduleTag: "Collections",
    iconName: "Briefcase",
  },
  {
    id: "agents",
    label: "AI & Field Agents",
    href: "/agents",
    section: "operations",
    description: "Automated outreach agents and field recovery coordination",
    moduleTag: "Agents",
    iconName: "Bot",
  },
  {
    id: "payments",
    label: "SatyaPay & UPI",
    href: "/payments",
    section: "operations",
    description: "Verified settlement links, UPI intents, and reconciliation",
    moduleTag: "SatyaPay",
    iconName: "BadgeIndianRupee",
  },
  {
    id: "disputes",
    label: "Disputes & Grievances",
    href: "/disputes",
    section: "operations",
    description: "Borrower objections, cooling-off holds, and escalation SLAs",
    moduleTag: "ResolvIQ",
    iconName: "AlertTriangle",
  },
  {
    id: "assistance",
    label: "Hardship & Assistance",
    href: "/assistance",
    section: "operations",
    description: "Restructuring requests and empathetic hardship workflows",
    moduleTag: "ResolvIQ",
    iconName: "HeartHandshake",
  },
  {
    id: "policies",
    label: "Niyam Policies",
    href: "/policies",
    section: "governance",
    description: "RBI fair-practice guardrails, contact windows, and rulebooks",
    moduleTag: "Niyam",
    iconName: "Scale",
  },
  {
    id: "audit",
    label: "Immutable Audit",
    href: "/audit",
    section: "governance",
    description: "Tamper-evident decision logs, policy checks, and consent trail",
    moduleTag: "Audit",
    iconName: "ScrollText",
  },
  {
    id: "admin-users",
    label: "User & Role Admin",
    href: "/admin/users",
    section: "governance",
    description: "Institution member provisioning, roles, and access states",
    moduleTag: "RBAC",
    iconName: "Users",
  },
];

export const PLATFORM_NAV_GROUPS: NavGroup[] = [
  {
    key: "command",
    title: "Command & Intelligence",
    items: PLATFORM_NAV_ITEMS.filter((item) => item.section === "command"),
  },
  {
    key: "operations",
    title: "Resolution Operations",
    items: PLATFORM_NAV_ITEMS.filter((item) => item.section === "operations"),
  },
  {
    key: "governance",
    title: "Compliance & Audit",
    items: PLATFORM_NAV_ITEMS.filter((item) => item.section === "governance"),
  },
];

export const PLATFORM_MODULES: PlatformModuleStatus[] = [
  {
    id: "accounts",
    code: "MOD-ACC",
    name: "Accounts Registry",
    subtitle: "DPD Segmentation & Case Queue",
    route: "/accounts",
    readiness: "shell-ready",
    phase: "Phase 0 Shell",
    description:
      "Modular domain boundary for delinquent loan accounts, DPD buckets, and borrower contact eligibility.",
  },
  {
    id: "niyam",
    code: "MOD-NYM",
    name: "Niyam Compliance",
    subtitle: "RBI Fair Practice Guardrails",
    route: "/policies",
    readiness: "shell-ready",
    phase: "Phase 0 Shell",
    description:
      "Policy engine shell for 08:00–19:00 IST contact hours, frequency caps, and statutory disclosures.",
  },
  {
    id: "resolviq",
    code: "MOD-RSV",
    name: "ResolvIQ Engine",
    subtitle: "Dispute & Hardship Workflows",
    route: "/disputes",
    readiness: "shell-ready",
    phase: "Phase 0 Shell",
    description:
      "Structured intake for borrower disputes, grievance redressal, and hardship restructuring plans.",
  },
  {
    id: "satyapay",
    code: "MOD-STP",
    name: "SatyaPay Gateway",
    subtitle: "UPI & Verified Settlement Links",
    route: "/payments",
    readiness: "shell-ready",
    phase: "Phase 0 Shell",
    description:
      "Payment verification boundary for tamper-safe UPI settlement intents and receipt ledgering.",
  },
  {
    id: "explainiq",
    code: "MOD-EXP",
    name: "ExplainIQ Telemetry",
    subtitle: "Portfolio Analytics & Attribution",
    route: "/analytics",
    readiness: "shell-ready",
    phase: "Phase 0 Shell",
    description:
      "Explainable recovery metrics and non-black-box reason codes across outreach strategies.",
  },
  {
    id: "agents",
    code: "MOD-AGT",
    name: "Agent Orchestration",
    subtitle: "Voice, WhatsApp & Field Ops",
    route: "/agents",
    readiness: "shell-ready",
    phase: "Phase 0 Shell",
    description:
      "Coordination layer for supervised AI outreach agents and licensed recovery personnel.",
  },
  {
    id: "audit",
    code: "MOD-AUD",
    name: "Audit Ledger",
    subtitle: "Compliance & Event Traceability",
    route: "/audit",
    readiness: "shell-ready",
    phase: "Phase 0 Shell",
    description:
      "Append-only event trail capturing policy evaluations, communication consent, and operator actions.",
  },
];

export function findNavItemByPath(pathname: string): NavItem | undefined {
  return PLATFORM_NAV_ITEMS.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );
}
