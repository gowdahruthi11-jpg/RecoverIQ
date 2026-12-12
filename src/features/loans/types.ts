import type {
  BorrowerStatus,
  DelinquencyStatus,
  LoanStatus,
  PaymentMethodType,
  PaymentStatus,
  RepaymentStatus,
} from "@/types/phase2";

export interface LoanAccountDto {
  id: string;
  institutionId: string;
  borrowerId: string;
  loanAccountNumber: string;
  productType: string;
  principalPaise: string;
  outstandingPrincipalPaise: string;
  interestRateBps: number;
  tenureMonths: number;
  emiAmountPaise: string;
  startDate: string;
  maturityDate: string;
  status: LoanStatus;
  createdAt: string;
  updatedAt: string;
}

export interface LoanBorrowerSummaryDto {
  id: string;
  customerRefNo: string;
  fullName: string;
  phone: string;
  email: string | null;
  status: BorrowerStatus;
}

export interface LoanActiveDelinquencyDto {
  id: string;
  dpd: number;
  totalOverduePaise: string;
  missedInstallments: number;
  status: DelinquencyStatus;
}

export interface LoanListItemDto {
  loan: LoanAccountDto;
  borrower: LoanBorrowerSummaryDto | null;
  activeDelinquency: LoanActiveDelinquencyDto | null;
}

export interface LoanListResponseDto {
  loans: LoanListItemDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface LoanScheduleInstallmentDto {
  id: string;
  installmentNumber: number;
  dueDate: string;
  emiAmountPaise: string;
  principalComponentPaise: string;
  interestComponentPaise: string;
  paidAmountPaise: string;
  outstandingAmountPaise: string;
  status: RepaymentStatus;
  paidAt: string | null;
}

export interface LoanPaymentSummaryDto {
  id: string;
  amountPaise: string;
  paymentDate: string;
  paymentMethod: PaymentMethodType;
  externalTxRef: string | null;
  status: PaymentStatus;
  allocatedPrincipalPaise: string;
  allocatedInterestPaise: string;
  unappliedExcessPaise: string;
  verifiedAt: string | null;
}

export interface LoanDelinquencyDto {
  id: string;
  startDate: string;
  dpd: number;
  totalOverduePaise: string;
  missedInstallments: number;
  lastPaymentDate: string | null;
  status: DelinquencyStatus;
  resolutionDate: string | null;
  reopenedCount: number;
}

export interface LoanStateHistoryDto {
  id: string;
  previousState: string | null;
  newState: string;
  reason: string | null;
  changedBy: string | null;
  createdAt: string;
}

export interface LoanScheduleSummaryDto {
  totalInstallments: number;
  totalScheduledPaise: string;
  totalPrincipalPaise: string;
  totalInterestPaise: string;
  totalPaidPaise: string;
  totalOutstandingPaise: string;
  upcomingCount: number;
  dueCount: number;
  partiallyPaidCount: number;
  paidCount: number;
  overdueCount: number;
  cancelledCount: number;
}

export interface LoanScheduleResponseDto {
  loan: LoanAccountDto;
  installments: LoanScheduleInstallmentDto[];
  summary: LoanScheduleSummaryDto;
}

export interface LoanDetailDto {
  loan: LoanAccountDto;
  borrower: LoanBorrowerSummaryDto | null;
  schedule: LoanScheduleInstallmentDto[];
  payments: LoanPaymentSummaryDto[];
  delinquencyEpisodes: LoanDelinquencyDto[];
  stateHistory: LoanStateHistoryDto[];
}
