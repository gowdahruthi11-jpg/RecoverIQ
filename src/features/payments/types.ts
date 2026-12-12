import type {
  LoanStatus,
  PaymentMethodType,
  PaymentStatus,
} from "@/types/phase2";

export interface PaymentRecordDto {
  id: string;
  institutionId: string;
  loanId: string;
  borrowerId: string;
  amountPaise: string;
  paymentDate: string;
  paymentMethod: PaymentMethodType;
  externalTxRef: string | null;
  status: PaymentStatus;
  allocatedPrincipalPaise: string;
  allocatedInterestPaise: string;
  unappliedExcessPaise: string;
  confirmationIdempotencyKey: string | null;
  reversalIdempotencyKey: string | null;
  reversalReason: string | null;
  verifiedAt: string | null;
  verifiedBy: string | null;
  recordedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentLoanSummaryDto {
  id: string;
  loanAccountNumber: string;
  productType: string;
  status: LoanStatus;
  outstandingPrincipalPaise: string;
}

export interface PaymentBorrowerSummaryDto {
  id: string;
  customerRefNo: string;
  fullName: string;
}

export interface PaymentListItemDto {
  payment: PaymentRecordDto;
  loan: PaymentLoanSummaryDto | null;
  borrower: PaymentBorrowerSummaryDto | null;
}

export interface PaymentListResponseDto {
  payments: PaymentListItemDto[];
  summary: {
    totalAmountPaise: string;
    confirmedAmountPaise: string;
    pendingAmountPaise: string;
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface PaymentAllocationEntryDto {
  id: string;
  scheduleId: string;
  installmentNumber: number | null;
  dueDate: string | null;
  entryType: "allocation" | "reversal";
  totalPaise: string;
  principalPaise: string;
  interestPaise: string;
  createdAt: string;
}

export interface PaymentStateHistoryDto {
  id: string;
  previousState: string | null;
  newState: string;
  reason: string | null;
  changedBy: string | null;
  createdAt: string;
}

export interface PaymentDetailDto {
  payment: PaymentRecordDto;
  loan: PaymentLoanSummaryDto | null;
  borrower: PaymentBorrowerSummaryDto | null;
  allocations: PaymentAllocationEntryDto[];
  stateHistory: PaymentStateHistoryDto[];
}

export interface PaymentConfirmationResultDto {
  paymentId: string;
  paymentStatus: PaymentStatus;
  allocatedPrincipalPaise: string;
  allocatedInterestPaise: string;
  unappliedExcessPaise: string;
  newOutstandingPrincipalPaise: string;
  idempotentReplay: boolean;
}

export interface PaymentReversalResultDto {
  paymentId: string;
  paymentStatus: PaymentStatus;
  reversedPrincipalPaise: string;
  reversedInterestPaise: string;
  newOutstandingPrincipalPaise: string;
  idempotentReplay: boolean;
}
