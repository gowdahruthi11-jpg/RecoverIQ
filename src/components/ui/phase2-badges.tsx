import { Badge, type BadgeVariant } from "@/components/ui/badge";
import type {
  BorrowerStatus,
  DelinquencyStatus,
  LoanStatus,
  PaymentStatus,
  RepaymentStatus,
} from "@/types/phase2";

const BORROWER_BADGES: Record<BorrowerStatus, { label: string; variant: BadgeVariant }> = {
  active: { label: "Active", variant: "success" },
  inactive: { label: "Inactive", variant: "default" },
  closed: { label: "Closed", variant: "info" },
  suspended: { label: "Suspended", variant: "danger" },
};

const LOAN_BADGES: Record<LoanStatus, { label: string; variant: BadgeVariant }> = {
  draft: { label: "Draft", variant: "default" },
  active: { label: "Active", variant: "info" },
  closed: { label: "Closed", variant: "success" },
  settled: { label: "Settled", variant: "success" },
  written_off: { label: "Written Off", variant: "warning" },
  defaulted: { label: "Defaulted", variant: "danger" },
};

const REPAYMENT_BADGES: Record<RepaymentStatus, { label: string; variant: BadgeVariant }> = {
  upcoming: { label: "Upcoming", variant: "default" },
  due: { label: "Due", variant: "info" },
  partially_paid: { label: "Partially Paid", variant: "warning" },
  paid: { label: "Paid", variant: "success" },
  overdue: { label: "Overdue", variant: "danger" },
  cancelled: { label: "Cancelled", variant: "default" },
};

const PAYMENT_BADGES: Record<PaymentStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: "Pending", variant: "warning" },
  under_review: { label: "Under Review", variant: "info" },
  confirmed: { label: "Confirmed", variant: "success" },
  failed: { label: "Failed", variant: "danger" },
  reversed: { label: "Reversed", variant: "danger" },
};

const DELINQUENCY_BADGES: Record<DelinquencyStatus, { label: string; variant: BadgeVariant }> = {
  active: { label: "Active", variant: "warning" },
  escalated: { label: "Escalated", variant: "danger" },
  resolved: { label: "Resolved", variant: "success" },
  closed: { label: "Closed", variant: "default" },
};

export function BorrowerStatusBadge({ status }: { status: BorrowerStatus }) {
  const cfg = BORROWER_BADGES[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function LoanStatusBadge({ status }: { status: LoanStatus }) {
  const cfg = LOAN_BADGES[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function RepaymentStatusBadge({ status }: { status: RepaymentStatus }) {
  const cfg = REPAYMENT_BADGES[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const cfg = PAYMENT_BADGES[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function DelinquencyStatusBadge({ status }: { status: DelinquencyStatus }) {
  const cfg = DELINQUENCY_BADGES[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}
