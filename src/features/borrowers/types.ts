import type {
  BorrowerStatus,
  DelinquencyStatus,
  LoanStatus,
  PaymentMethodType,
  PaymentStatus,
} from "@/types/phase2";

export interface BorrowerAccountDto {
  id: string;
  institutionId: string;
  portalUserId: string | null;
  customerRefNo: string;
  fullName: string;
  phone: string;
  email: string | null;
  address: string | null;
  status: BorrowerStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BorrowerAssignedAgentDto {
  assignmentId: string;
  agentUserId: string;
  fullName: string;
  email: string;
  accountReference: string;
  assignedAt: string;
}

export interface BorrowerFinancialSummaryDto {
  totalLoans: number;
  activeLoans: number;
  overdueLoans: number;
  totalPrincipalPaise: string;
  totalOutstandingPrincipalPaise: string;
  totalOverduePaise: string;
  confirmedPaymentsPaise: string;
  maxDpd: number;
}

export interface BorrowerListItemDto {
  borrower: BorrowerAccountDto;
  assignedAgents: BorrowerAssignedAgentDto[];
  financialSummary: BorrowerFinancialSummaryDto;
}

export interface BorrowerListResponseDto {
  borrowers: BorrowerListItemDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface BorrowerLoanSummaryDto {
  id: string;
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
}

export interface BorrowerPaymentHistoryDto {
  id: string;
  loanId: string;
  amountPaise: string;
  paymentDate: string;
  paymentMethod: PaymentMethodType;
  externalTxRef: string | null;
  status: PaymentStatus;
  verifiedAt: string | null;
}

export interface BorrowerDelinquencySummaryDto {
  id: string;
  loanId: string;
  startDate: string;
  dpd: number;
  totalOverduePaise: string;
  missedInstallments: number;
  lastPaymentDate: string | null;
  status: DelinquencyStatus;
  resolutionDate: string | null;
}

export interface BorrowerStateHistoryDto {
  id: string;
  previousState: string | null;
  newState: string;
  reason: string | null;
  changedBy: string | null;
  createdAt: string;
}

export interface BorrowerDetailDto {
  borrower: BorrowerAccountDto;
  assignedAgents: BorrowerAssignedAgentDto[];
  financialSummary: BorrowerFinancialSummaryDto;
  loans: BorrowerLoanSummaryDto[];
  recentPayments: BorrowerPaymentHistoryDto[];
  delinquencyEpisodes: BorrowerDelinquencySummaryDto[];
  stateHistory: BorrowerStateHistoryDto[];
}
