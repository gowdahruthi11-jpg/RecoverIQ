import type {
  BorrowerStatus,
  DelinquencyStatus,
  LoanStatus,
  RepaymentStatus,
} from "@/types/phase2";

export interface DelinquencyEpisodeDto {
  id: string;
  institutionId: string;
  loanId: string;
  borrowerId: string;
  startDate: string;
  dpd: number;
  totalOverduePaise: string;
  missedInstallments: number;
  lastPaymentDate: string | null;
  status: DelinquencyStatus;
  resolutionDate: string | null;
  reopenedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DelinquencyLoanSummaryDto {
  id: string;
  loanAccountNumber: string;
  productType: string;
  status: LoanStatus;
  outstandingPrincipalPaise: string;
}

export interface DelinquencyBorrowerSummaryDto {
  id: string;
  customerRefNo: string;
  fullName: string;
  phone: string;
  status: BorrowerStatus;
}

export interface DelinquencyListItemDto {
  episode: DelinquencyEpisodeDto;
  loan: DelinquencyLoanSummaryDto | null;
  borrower: DelinquencyBorrowerSummaryDto | null;
}

export interface DpdBucketSummaryDto {
  dpd1To30Count: number;
  dpd31To60Count: number;
  dpd61To90Count: number;
  dpd90PlusCount: number;
}

export interface DelinquencyListResponseDto {
  episodes: DelinquencyListItemDto[];
  summary: {
    activeCount: number;
    escalatedCount: number;
    resolvedCount: number;
    closedCount: number;
    totalOverduePaise: string;
    buckets: DpdBucketSummaryDto;
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface DelinquencyOverdueInstallmentDto {
  id: string;
  installmentNumber: number;
  dueDate: string;
  emiAmountPaise: string;
  paidAmountPaise: string;
  outstandingAmountPaise: string;
  status: RepaymentStatus;
}

export interface DelinquencyStateHistoryDto {
  id: string;
  previousState: string | null;
  newState: string;
  reason: string | null;
  changedBy: string | null;
  createdAt: string;
}

export interface DelinquencyDetailDto {
  episode: DelinquencyEpisodeDto;
  loan: DelinquencyLoanSummaryDto | null;
  borrower: DelinquencyBorrowerSummaryDto | null;
  overdueInstallments: DelinquencyOverdueInstallmentDto[];
  stateHistory: DelinquencyStateHistoryDto[];
}

export interface RecalculateDelinquencyResultDto {
  asOfDate: string;
  loansEvaluated: number;
  scheduleRowsUpdated: number;
  episodesCreated: number;
  episodesUpdated: number;
  episodesReopened: number;
  episodesResolved: number;
  episodesClosed: number;
  episodes: DelinquencyEpisodeDto[];
}
