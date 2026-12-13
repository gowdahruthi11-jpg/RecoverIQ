import type {
  BorrowerStatus,
  DelinquencyStatus,
  LoanStatus,
} from "@/types/phase2";
import type {
  CollectionActivityOutcome,
  CollectionActivityType,
  CollectionCaseStatus,
  CollectionPriorityCategory,
  CollectionPromiseStatus,
  PriorityFactor,
} from "@/types/phase3";

export interface CollectionCaseDto {
  id: string;
  institutionId: string;
  caseNumber: string;
  loanId: string;
  borrowerId: string;
  delinquencyEpisodeId: string;
  assignedAgentId: string | null;
  status: CollectionCaseStatus;
  priorityScore: number;
  priorityCategory: CollectionPriorityCategory;
  priorityFactors: PriorityFactor[];
  scoringVersion: string;
  recommendedAction: string;
  dpdSnapshot: number;
  overduePaiseSnapshot: string;
  nextFollowUpAt: string | null;
  escalatedAt: string | null;
  escalatedBy: string | null;
  resolutionNotes: string | null;
  closedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionCaseLoanSummaryDto {
  id: string;
  loanAccountNumber: string;
  productType: string;
  status: LoanStatus;
  outstandingPrincipalPaise: string;
}

export interface CollectionCaseBorrowerSummaryDto {
  id: string;
  customerRefNo: string;
  fullName: string;
  phone: string;
  status: BorrowerStatus;
}

export interface CollectionCaseEpisodeSummaryDto {
  id: string;
  startDate: string;
  dpd: number;
  totalOverduePaise: string;
  missedInstallments: number;
  lastPaymentDate: string | null;
  status: DelinquencyStatus;
}

export interface CollectionCaseAgentSummaryDto {
  userId: string;
  fullName: string;
  email: string;
}

export interface CollectionCaseListItemDto {
  collectionCase: CollectionCaseDto;
  loan: CollectionCaseLoanSummaryDto | null;
  borrower: CollectionCaseBorrowerSummaryDto | null;
  delinquencyEpisode: CollectionCaseEpisodeSummaryDto | null;
  assignedAgent: CollectionCaseAgentSummaryDto | null;
}

export interface CollectionCaseListResponseDto {
  cases: CollectionCaseListItemDto[];
  summary: {
    openCount: number;
    inProgressCount: number;
    ptpActiveCount: number;
    escalatedCount: number;
    resolvedCount: number;
    closedCount: number;
    totalOverduePaise: string;
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface CollectionActivityDto {
  id: string;
  institutionId: string;
  caseId: string;
  loanId: string;
  borrowerId: string;
  actorUserId: string;
  activityType: CollectionActivityType;
  outcome: CollectionActivityOutcome;
  borrowerResponse: string | null;
  notes: string | null;
  contactedAt: string;
  nextFollowUpAt: string | null;
  correctsActivityId: string | null;
  createdAt: string;
}

export interface CollectionPromiseDto {
  id: string;
  institutionId: string;
  caseId: string;
  loanId: string;
  borrowerId: string;
  promisedAmountPaise: string;
  fulfilledAmountPaise: string;
  promisedDate: string;
  status: CollectionPromiseStatus;
  followUpAction: string | null;
  recordedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionCaseAssignmentDto {
  id: string;
  caseId: string;
  fromAgentId: string | null;
  toAgentId: string | null;
  assignedBy: string | null;
  reason: string;
  assignedAt: string;
}

export interface CollectionStateHistoryDto {
  id: string;
  previousState: string | null;
  newState: string;
  reason: string | null;
  changedBy: string | null;
  createdAt: string;
}

export interface CollectionCaseDetailDto {
  collectionCase: CollectionCaseDto;
  loan: CollectionCaseLoanSummaryDto | null;
  borrower: CollectionCaseBorrowerSummaryDto | null;
  delinquencyEpisode: CollectionCaseEpisodeSummaryDto | null;
  assignedAgent: CollectionCaseAgentSummaryDto | null;
  recentActivities: CollectionActivityDto[];
  promises: CollectionPromiseDto[];
  assignmentHistory: CollectionCaseAssignmentDto[];
  stateHistory: CollectionStateHistoryDto[];
}

export interface ReopenCollectionCaseResultDto {
  caseId: string;
  previousStatus: CollectionCaseStatus;
  newStatus: CollectionCaseStatus;
}

export interface CollectionActivityListResponseDto {
  activities: CollectionActivityDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface PromiseListItemDto {
  promise: CollectionPromiseDto;
  caseNumber: string | null;
  loanAccountNumber: string | null;
  borrowerName: string | null;
}

export interface PromiseListResponseDto {
  promises: PromiseListItemDto[];
  summary: {
    pendingCount: number;
    keptCount: number;
    partiallyKeptCount: number;
    brokenCount: number;
    cancelledCount: number;
    totalPromisedPaise: string;
    totalFulfilledPaise: string;
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface PromiseAllocationResultDto {
  allocationId: string;
  promiseId: string;
  promiseStatus: CollectionPromiseStatus;
  fulfilledAmountPaise: string;
  remainingPromisePaise: string;
  idempotentReplay: boolean;
}

export interface PrioritizedCaseSummaryDto {
  caseId: string;
  caseNumber: string;
  priorityScore: number;
  priorityCategory: CollectionPriorityCategory;
  recommendedAction: string;
  recommendationRationale: string;
  factors: PriorityFactor[];
  scoringVersion: string;
}

export interface PrioritizeCasesResultDto {
  asOfDate: string;
  scoringVersion: string;
  casesEvaluated: number;
  updatedCases: PrioritizedCaseSummaryDto[];
}

export type AgentCapacityStatus =
  | "available"
  | "balanced"
  | "near_capacity"
  | "overloaded";

export interface AgentWorkloadSummaryDto {
  userId: string;
  fullName: string;
  email: string;
  activeCaseCount: number;
  openCount: number;
  inProgressCount: number;
  ptpActiveCount: number;
  escalatedCount: number;
  criticalPriorityCount: number;
  highPriorityCount: number;
  followUpsDueCount: number;
  overduePromisesCount: number;
  totalOverduePaise: string;
  averagePriorityScore: number;
  maxDpd: number;
  workloadLoadIndex: number;
  capacityStatus: AgentCapacityStatus;
}

export interface AgentAssignmentRecommendationDto {
  agentUserId: string;
  fullName: string;
  email: string;
  suitabilityScore: number;
  capacityStatus: AgentCapacityStatus;
  activeCaseCount: number;
  totalOverduePaise: string;
  workloadLoadIndex: number;
  reasons: string[];
}

export interface AgentWorkloadOverviewDto {
  asOfIso: string;
  totalActiveAgents: number;
  totalAssignedActiveCases: number;
  unassignedActiveCasesCount: number;
  unassignedOverduePaise: string;
  targetCaseId: string | null;
  agents: AgentWorkloadSummaryDto[];
  recommendations: AgentAssignmentRecommendationDto[];
}

export interface AssignCollectionCaseResultDto {
  caseId: string;
  caseNumber: string;
  fromAgentId: string | null;
  toAgentId: string | null;
  assignmentHistoryId: string;
  assignedAgent: CollectionCaseAgentSummaryDto | null;
  collectionCase: CollectionCaseDto;
}

export interface CollectionAssignmentHistoryItemDto {
  assignment: CollectionCaseAssignmentDto;
  caseNumber: string | null;
  fromAgent: CollectionCaseAgentSummaryDto | null;
  toAgent: CollectionCaseAgentSummaryDto | null;
  assignedByProfile: CollectionCaseAgentSummaryDto | null;
}

export interface CollectionAssignmentListResponseDto {
  assignments: CollectionAssignmentHistoryItemDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface ExecutiveCollectionsSummaryDto {
  institutionId: string;
  openCases: number;
  inProgressCases: number;
  ptpActiveCases: number;
  escalatedCases: number;
  resolvedCases: number;
  closedCases: number;
  lowPriorityOpenCases: number;
  mediumPriorityOpenCases: number;
  highPriorityOpenCases: number;
  criticalPriorityOpenCases: number;
  totalOpenOverduePaise: string;
  pendingPtpCount: number;
  keptPtpCount: number;
  partiallyKeptPtpCount: number;
  brokenPtpCount: number;
  totalPromisedPaise: string;
  totalFulfilledPaise: string;
  ptpFulfilmentRateBps: number;
  agentsWithOpenCases: number;
  followUpsDueCount: number;
}
