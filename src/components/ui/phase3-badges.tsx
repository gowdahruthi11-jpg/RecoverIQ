import { Badge, type BadgeVariant } from "@/components/ui/badge";
import type {
  CollectionActivityOutcome,
  CollectionActivityType,
  CollectionCaseStatus,
  CollectionPriorityCategory,
  CollectionPromiseStatus,
} from "@/types/phase3";
import type { AgentCapacityStatus } from "@/features/collections/types";

const CASE_STATUS_BADGES: Record<
  CollectionCaseStatus,
  { label: string; variant: BadgeVariant }
> = {
  open: { label: "Open", variant: "info" },
  in_progress: { label: "In Progress", variant: "warning" },
  ptp_active: { label: "PTP Active", variant: "info" },
  escalated: { label: "Escalated", variant: "danger" },
  resolved: { label: "Resolved", variant: "success" },
  closed: { label: "Closed", variant: "default" },
};

const PRIORITY_BADGES: Record<
  CollectionPriorityCategory,
  { label: string; variant: BadgeVariant }
> = {
  low: { label: "Low", variant: "default" },
  medium: { label: "Medium", variant: "info" },
  high: { label: "High", variant: "warning" },
  critical: { label: "Critical", variant: "danger" },
};

const PROMISE_BADGES: Record<
  CollectionPromiseStatus,
  { label: string; variant: BadgeVariant }
> = {
  pending: { label: "Pending", variant: "warning" },
  kept: { label: "Kept", variant: "success" },
  partially_kept: { label: "Partially Kept", variant: "info" },
  broken: { label: "Broken", variant: "danger" },
  cancelled: { label: "Cancelled", variant: "default" },
};

const CAPACITY_BADGES: Record<
  AgentCapacityStatus,
  { label: string; variant: BadgeVariant }
> = {
  available: { label: "Available", variant: "success" },
  balanced: { label: "Balanced", variant: "info" },
  near_capacity: { label: "Near Capacity", variant: "warning" },
  overloaded: { label: "Overloaded", variant: "danger" },
};

const ACTIVITY_TYPE_LABELS: Record<CollectionActivityType, string> = {
  call: "Outbound Call",
  sms: "SMS",
  whatsapp: "WhatsApp",
  email: "Email",
  field_visit: "Field Visit",
  payment_discussion: "Payment Discussion",
  escalation_review: "Escalation Review",
  note: "Internal Note",
};

const ACTIVITY_OUTCOME_LABELS: Record<
  CollectionActivityOutcome,
  { label: string; variant: BadgeVariant }
> = {
  contacted: { label: "Contacted", variant: "info" },
  no_answer: { label: "No Answer", variant: "default" },
  callback_requested: { label: "Callback Requested", variant: "info" },
  promise_made: { label: "Promise Made", variant: "success" },
  payment_discussed: { label: "Payment Discussed", variant: "info" },
  dispute_raised: { label: "Dispute Raised", variant: "danger" },
  hardship_indicated: { label: "Hardship Indicated", variant: "warning" },
  broken_promise: { label: "Broken Promise", variant: "danger" },
  refused: { label: "Refused", variant: "danger" },
  other: { label: "Other", variant: "default" },
};

const RECOMMENDED_ACTION_LABELS: Record<string, string> = {
  compliance_hold_and_hardship_review: "Compliance Hold & Hardship Review",
  monitor_ptp_and_send_payment_reminder: "Monitor PTP & Send Reminder",
  supervisor_escalation_and_field_outreach: "Supervisor Escalation & Field Visit",
  senior_agent_call_and_ptp_restructure: "Senior Call & PTP Restructure",
  structured_call_and_upi_intent_followup: "Structured Call & UPI Follow-up",
  digital_reminder_sms_whatsapp: "Digital Reminder (SMS / WhatsApp)",
  no_action_required: "No Action Required",
};

export function CollectionCaseStatusBadge({
  status,
}: {
  status: CollectionCaseStatus;
}) {
  const cfg = CASE_STATUS_BADGES[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function CollectionPriorityBadge({
  category,
  score,
}: {
  category: CollectionPriorityCategory;
  score?: number;
}) {
  const cfg = PRIORITY_BADGES[category];
  return (
    <Badge variant={cfg.variant}>
      {cfg.label}
      {typeof score === "number" ? ` • ${score}` : ""}
    </Badge>
  );
}

export function PromiseStatusBadge({
  status,
}: {
  status: CollectionPromiseStatus;
}) {
  const cfg = PROMISE_BADGES[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function AgentCapacityBadge({
  status,
}: {
  status: AgentCapacityStatus;
}) {
  const cfg = CAPACITY_BADGES[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function ActivityOutcomeBadge({
  outcome,
}: {
  outcome: CollectionActivityOutcome;
}) {
  const cfg = ACTIVITY_OUTCOME_LABELS[outcome];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function formatActivityTypeLabel(type: CollectionActivityType): string {
  return ACTIVITY_TYPE_LABELS[type] ?? type;
}

export function formatRecommendedActionLabel(action: string): string {
  return RECOMMENDED_ACTION_LABELS[action] ?? action.replaceAll("_", " ");
}
