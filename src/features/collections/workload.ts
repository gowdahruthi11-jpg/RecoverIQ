import { toBigIntPaise } from "@/types/phase2";
import type {
  CollectionCaseStatus,
  CollectionPriorityCategory,
  CollectionPromiseStatus,
} from "@/types/phase3";
import type {
  AgentAssignmentRecommendationDto,
  AgentCapacityStatus,
  AgentWorkloadSummaryDto,
} from "./types";

export const WORKLOAD_THRESHOLDS = {
  balancedMinCases: 4,
  nearCapacityMinCases: 10,
  overloadedMinCases: 16,
  balancedMinLoadIndex: 12,
  nearCapacityMinLoadIndex: 30,
  overloadedMinLoadIndex: 48,
} as const;

export interface AgentProfileInput {
  userId: string;
  fullName: string;
  email: string;
}

export interface WorkloadCaseInput {
  id: string;
  assignedAgentId: string | null;
  status: CollectionCaseStatus;
  priorityScore: number;
  priorityCategory: CollectionPriorityCategory;
  dpdSnapshot: number;
  overduePaiseSnapshot: string | bigint | number;
  nextFollowUpAt: string | null;
}

export interface WorkloadPromiseInput {
  caseId: string;
  status: CollectionPromiseStatus;
  promisedDate: string;
}

function isActiveCollectionStatus(status: CollectionCaseStatus): boolean {
  return status !== "resolved" && status !== "closed";
}

function classifyCapacityStatus(
  activeCaseCount: number,
  workloadLoadIndex: number
): AgentCapacityStatus {
  if (
    activeCaseCount >= WORKLOAD_THRESHOLDS.overloadedMinCases ||
    workloadLoadIndex >= WORKLOAD_THRESHOLDS.overloadedMinLoadIndex
  ) {
    return "overloaded";
  }

  if (
    activeCaseCount >= WORKLOAD_THRESHOLDS.nearCapacityMinCases ||
    workloadLoadIndex >= WORKLOAD_THRESHOLDS.nearCapacityMinLoadIndex
  ) {
    return "near_capacity";
  }

  if (
    activeCaseCount >= WORKLOAD_THRESHOLDS.balancedMinCases ||
    workloadLoadIndex >= WORKLOAD_THRESHOLDS.balancedMinLoadIndex
  ) {
    return "balanced";
  }

  return "available";
}

function clampScore(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function computeAgentWorkloadSummaries(params: {
  agents: AgentProfileInput[];
  cases: WorkloadCaseInput[];
  pendingPromises: WorkloadPromiseInput[];
  asOfIso?: string;
}): {
  asOfIso: string;
  agents: AgentWorkloadSummaryDto[];
  totalAssignedActiveCases: number;
  unassignedActiveCasesCount: number;
  unassignedOverduePaise: string;
} {
  const asOfIso = params.asOfIso ?? new Date().toISOString();
  const asOfMs = Date.parse(asOfIso);
  const asOfDate = asOfIso.slice(0, 10);

  const overduePromisesByCase = new Map<string, number>();
  for (const promise of params.pendingPromises) {
    if (promise.status === "pending" && promise.promisedDate < asOfDate) {
      overduePromisesByCase.set(
        promise.caseId,
        (overduePromisesByCase.get(promise.caseId) ?? 0) + 1
      );
    }
  }

  const casesByAgent = new Map<string, WorkloadCaseInput[]>();
  let totalAssignedActiveCases = 0;
  let unassignedActiveCasesCount = 0;
  let unassignedOverdue = BigInt(0);

  for (const c of params.cases) {
    if (!isActiveCollectionStatus(c.status)) {
      continue;
    }

    if (!c.assignedAgentId) {
      unassignedActiveCasesCount += 1;
      unassignedOverdue += toBigIntPaise(c.overduePaiseSnapshot);
      continue;
    }

    totalAssignedActiveCases += 1;
    const list = casesByAgent.get(c.assignedAgentId) ?? [];
    list.push(c);
    casesByAgent.set(c.assignedAgentId, list);
  }

  const summaries: AgentWorkloadSummaryDto[] = params.agents.map((agent) => {
    const assigned = casesByAgent.get(agent.userId) ?? [];

    let openCount = 0;
    let inProgressCount = 0;
    let ptpActiveCount = 0;
    let escalatedCount = 0;
    let criticalPriorityCount = 0;
    let highPriorityCount = 0;
    let followUpsDueCount = 0;
    let overduePromisesCount = 0;
    let totalOverdue = BigInt(0);
    let priorityScoreSum = 0;
    let maxDpd = 0;

    for (const c of assigned) {
      switch (c.status) {
        case "open":
          openCount += 1;
          break;
        case "in_progress":
          inProgressCount += 1;
          break;
        case "ptp_active":
          ptpActiveCount += 1;
          break;
        case "escalated":
          escalatedCount += 1;
          break;
      }

      if (c.priorityCategory === "critical") {
        criticalPriorityCount += 1;
      } else if (c.priorityCategory === "high") {
        highPriorityCount += 1;
      }

      if (c.nextFollowUpAt) {
        const followUpMs = Date.parse(c.nextFollowUpAt);
        if (!Number.isNaN(followUpMs) && followUpMs <= asOfMs) {
          followUpsDueCount += 1;
        }
      }

      overduePromisesCount += overduePromisesByCase.get(c.id) ?? 0;
      totalOverdue += toBigIntPaise(c.overduePaiseSnapshot);
      priorityScoreSum += c.priorityScore;
      if (c.dpdSnapshot > maxDpd) {
        maxDpd = c.dpdSnapshot;
      }
    }

    const activeCaseCount = assigned.length;
    const averagePriorityScore =
      activeCaseCount > 0 ? Math.round(priorityScoreSum / activeCaseCount) : 0;

    const workloadLoadIndex =
      activeCaseCount * 3 +
      criticalPriorityCount * 3 +
      escalatedCount * 2 +
      highPriorityCount +
      followUpsDueCount * 2 +
      overduePromisesCount * 2;

    const capacityStatus = classifyCapacityStatus(
      activeCaseCount,
      workloadLoadIndex
    );

    return {
      userId: agent.userId,
      fullName: agent.fullName,
      email: agent.email,
      activeCaseCount,
      openCount,
      inProgressCount,
      ptpActiveCount,
      escalatedCount,
      criticalPriorityCount,
      highPriorityCount,
      followUpsDueCount,
      overduePromisesCount,
      totalOverduePaise: totalOverdue.toString(),
      averagePriorityScore,
      maxDpd,
      workloadLoadIndex,
      capacityStatus,
    };
  });

  summaries.sort((a, b) => {
    if (a.workloadLoadIndex !== b.workloadLoadIndex) {
      return a.workloadLoadIndex - b.workloadLoadIndex;
    }
    if (a.activeCaseCount !== b.activeCaseCount) {
      return a.activeCaseCount - b.activeCaseCount;
    }
    return a.fullName.localeCompare(b.fullName);
  });

  return {
    asOfIso,
    agents: summaries,
    totalAssignedActiveCases,
    unassignedActiveCasesCount,
    unassignedOverduePaise: unassignedOverdue.toString(),
  };
}

export function recommendAgentsForAssignment(params: {
  agents: AgentWorkloadSummaryDto[];
  targetCase?: {
    id: string;
    priorityCategory: CollectionPriorityCategory;
    status: CollectionCaseStatus;
    assignedAgentId: string | null;
  } | null;
  excludeCurrentAgent?: boolean;
}): AgentAssignmentRecommendationDto[] {
  const { agents, targetCase, excludeCurrentAgent = true } = params;

  const isUrgentCase =
    targetCase !== undefined &&
    targetCase !== null &&
    (targetCase.priorityCategory === "critical" ||
      targetCase.priorityCategory === "high" ||
      targetCase.status === "escalated");

  const candidates = agents.filter((agent) => {
    if (
      excludeCurrentAgent &&
      targetCase?.assignedAgentId &&
      agent.userId === targetCase.assignedAgentId
    ) {
      return false;
    }
    return true;
  });

  const recommendations: AgentAssignmentRecommendationDto[] = candidates.map(
    (agent) => {
      let score = 100;
      const reasons: string[] = [];

      const loadPenalty = Math.min(60, agent.workloadLoadIndex * 2);
      score -= loadPenalty;

      const followUpPenalty = Math.min(20, agent.followUpsDueCount * 4);
      score -= followUpPenalty;

      const brokenPromisePenalty = Math.min(12, agent.overduePromisesCount * 3);
      score -= brokenPromisePenalty;

      if (agent.capacityStatus === "available") {
        reasons.push(
          `Available capacity (${agent.activeCaseCount} active cases, load index ${agent.workloadLoadIndex})`
        );
      } else if (agent.capacityStatus === "balanced") {
        reasons.push(
          `Balanced queue (${agent.activeCaseCount} active cases, load index ${agent.workloadLoadIndex})`
        );
      } else if (agent.capacityStatus === "near_capacity") {
        reasons.push(
          `Near capacity (${agent.activeCaseCount} active cases, load index ${agent.workloadLoadIndex})`
        );
      } else {
        reasons.push(
          `Overloaded queue (${agent.activeCaseCount} active cases, load index ${agent.workloadLoadIndex})`
        );
      }

      if (agent.followUpsDueCount === 0 && agent.overduePromisesCount === 0) {
        reasons.push("Zero overdue follow-ups or pending broken PTPs");
      } else {
        if (agent.followUpsDueCount > 0) {
          reasons.push(`${agent.followUpsDueCount} follow-up(s) currently due`);
        }
        if (agent.overduePromisesCount > 0) {
          reasons.push(
            `${agent.overduePromisesCount} past-due pending PTP(s) in queue`
          );
        }
      }

      if (isUrgentCase) {
        if (agent.capacityStatus === "available") {
          score += 8;
          reasons.push(
            `Headroom suitable for ${targetCase?.priorityCategory ?? "urgent"} case handling`
          );
        } else if (agent.capacityStatus === "balanced") {
          score += 3;
        } else if (agent.capacityStatus === "overloaded") {
          score -= 15;
        }

        if (agent.criticalPriorityCount >= 3) {
          score -= 10;
          reasons.push(
            `Already handling ${agent.criticalPriorityCount} critical priority cases`
          );
        }
      }

      const suitabilityScore = clampScore(score, 0, 100);

      return {
        agentUserId: agent.userId,
        fullName: agent.fullName,
        email: agent.email,
        suitabilityScore,
        capacityStatus: agent.capacityStatus,
        activeCaseCount: agent.activeCaseCount,
        totalOverduePaise: agent.totalOverduePaise,
        workloadLoadIndex: agent.workloadLoadIndex,
        reasons,
      };
    }
  );

  recommendations.sort((a, b) => {
    if (a.suitabilityScore !== b.suitabilityScore) {
      return b.suitabilityScore - a.suitabilityScore;
    }
    if (a.workloadLoadIndex !== b.workloadLoadIndex) {
      return a.workloadLoadIndex - b.workloadLoadIndex;
    }
    if (a.activeCaseCount !== b.activeCaseCount) {
      return a.activeCaseCount - b.activeCaseCount;
    }
    return a.agentUserId.localeCompare(b.agentUserId);
  });

  return recommendations;
}
