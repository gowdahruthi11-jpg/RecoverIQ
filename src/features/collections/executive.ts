import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUserContext } from "@/types/auth";
import type { Database } from "@/types/database";
import { hasPermission } from "@/lib/auth/rbac";
import type { ServiceResult } from "@/features/borrowers";
import type { ExecutiveCollectionsSummaryDto } from "./types";

type RpcSummaryRow =
  Database["public"]["Functions"]["get_phase3_executive_collections_summary"]["Returns"][number];

export async function getExecutiveCollectionsSummary(
  supabase: SupabaseClient,
  context: AuthUserContext
): Promise<ServiceResult<ExecutiveCollectionsSummaryDto>> {
  if (
    !context.institutionId ||
    !hasPermission(context.role, "analytics:read_aggregated")
  ) {
    return {
      ok: false,
      status: 403,
      error: "Forbidden: insufficient role to view aggregate collections summary",
    };
  }

  const { data, error } = await supabase.rpc(
    "get_phase3_executive_collections_summary",
    {
      p_institution_id: context.institutionId,
    }
  );

  if (error) {
    return {
      ok: false,
      status: 500,
      error: error.message || "Failed to load aggregate collections summary",
    };
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | RpcSummaryRow
    | undefined;

  if (!row) {
    return {
      ok: true,
      data: {
        institutionId: context.institutionId,
        openCases: 0,
        inProgressCases: 0,
        ptpActiveCases: 0,
        escalatedCases: 0,
        resolvedCases: 0,
        closedCases: 0,
        lowPriorityOpenCases: 0,
        mediumPriorityOpenCases: 0,
        highPriorityOpenCases: 0,
        criticalPriorityOpenCases: 0,
        totalOpenOverduePaise: "0",
        pendingPtpCount: 0,
        keptPtpCount: 0,
        partiallyKeptPtpCount: 0,
        brokenPtpCount: 0,
        totalPromisedPaise: "0",
        totalFulfilledPaise: "0",
        ptpFulfilmentRateBps: 0,
        agentsWithOpenCases: 0,
        followUpsDueCount: 0,
      },
    };
  }

  return {
    ok: true,
    data: {
      institutionId: row.institution_id,
      openCases: Number(row.open_cases ?? 0),
      inProgressCases: Number(row.in_progress_cases ?? 0),
      ptpActiveCases: Number(row.ptp_active_cases ?? 0),
      escalatedCases: Number(row.escalated_cases ?? 0),
      resolvedCases: Number(row.resolved_cases ?? 0),
      closedCases: Number(row.closed_cases ?? 0),
      lowPriorityOpenCases: Number(row.low_priority_open_cases ?? 0),
      mediumPriorityOpenCases: Number(row.medium_priority_open_cases ?? 0),
      highPriorityOpenCases: Number(row.high_priority_open_cases ?? 0),
      criticalPriorityOpenCases: Number(row.critical_priority_open_cases ?? 0),
      totalOpenOverduePaise: String(row.total_open_overdue_paise ?? "0"),
      pendingPtpCount: Number(row.pending_ptp_count ?? 0),
      keptPtpCount: Number(row.kept_ptp_count ?? 0),
      partiallyKeptPtpCount: Number(row.partially_kept_ptp_count ?? 0),
      brokenPtpCount: Number(row.broken_ptp_count ?? 0),
      totalPromisedPaise: String(row.total_promised_paise ?? "0"),
      totalFulfilledPaise: String(row.total_fulfilled_paise ?? "0"),
      ptpFulfilmentRateBps: Number(row.ptp_fulfilment_rate_bps ?? 0),
      agentsWithOpenCases: Number(row.agents_with_open_cases ?? 0),
      followUpsDueCount: Number(row.followups_due_count ?? 0),
    },
  };
}
