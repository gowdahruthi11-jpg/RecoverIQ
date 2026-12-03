"use client";

import * as React from "react";
import { Database, ShieldAlert } from "lucide-react";
import type { SupabaseStatusSummary } from "@/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";

export interface ModuleCapability {
  title: string;
  detail: string;
}

export interface ModuleShellViewProps<T> {
  eyebrow: string;
  title: string;
  description: string;
  moduleCode: string;
  supabaseStatus: SupabaseStatusSummary;
  columns: DataTableColumn<T>[];
  rows?: T[];
  getRowKey: (row: T) => string;
  emptyTitle: string;
  emptyDescription: string;
  capabilities: ModuleCapability[];
}

type ViewPreviewMode = "default" | "loading" | "error";

/**
 * Shared modular workspace shell for Phase 0 domain routes.
 * Renders real empty/loading/error states and module boundaries without fake financial math.
 */
export function ModuleShellView<T>({
  eyebrow,
  title,
  description,
  moduleCode,
  supabaseStatus,
  columns,
  rows = [],
  getRowKey,
  emptyTitle,
  emptyDescription,
  capabilities,
}: ModuleShellViewProps<T>) {
  const [previewMode, setPreviewMode] =
    React.useState<ViewPreviewMode>("default");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${eyebrow} • ${moduleCode}`}
        badgeLabel={
          supabaseStatus.configured
            ? `Mode: ${supabaseStatus.dataMode}`
            : "Awaiting Supabase DB"
        }
        badgeVariant={supabaseStatus.configured ? "info" : "warning"}
        title={title}
        description={description}
        actions={
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0C1322] p-1">
            <Button
              size="sm"
              variant={previewMode === "default" ? "secondary" : "ghost"}
              onClick={() => setPreviewMode("default")}
            >
              Empty / Live
            </Button>
            <Button
              size="sm"
              variant={previewMode === "loading" ? "secondary" : "ghost"}
              onClick={() => setPreviewMode("loading")}
            >
              Loading
            </Button>
            <Button
              size="sm"
              variant={previewMode === "error" ? "secondary" : "ghost"}
              onClick={() => setPreviewMode("error")}
            >
              Error
            </Button>
          </div>
        }
      />

      {!supabaseStatus.configured && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-950/15 px-4 py-3 text-xs text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <span className="font-semibold">Phase 0 Boundary:</span>{" "}
            Supabase environment variables are not configured. This module
            intentionally displays an empty schema state rather than fabricated
            records.
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {capabilities.map((cap) => (
          <Card key={cap.title} className="bg-[#0A101D]/90">
            <CardHeader className="py-3.5 px-4">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-xs font-semibold text-blue-200">
                  {cap.title}
                </CardTitle>
                <Badge variant="default">Planned</Badge>
              </div>
            </CardHeader>
            <CardContent className="px-4 py-3 text-xs text-slate-400 leading-relaxed">
              {cap.detail}
            </CardContent>
          </Card>
        ))}
      </div>

      <DataTable
        columns={columns}
        data={rows}
        getRowKey={getRowKey}
        isLoading={previewMode === "loading"}
        errorMessage={
          previewMode === "error"
            ? `Simulated query failure in ${moduleCode} for Phase 0 error-state verification.`
            : undefined
        }
        onRetry={() => setPreviewMode("default")}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        emptyBadge={`${moduleCode} • Phase 0 Shell`}
        caption={title}
      />

      <div className="flex items-center justify-between rounded-lg border border-slate-800/70 bg-[#080E1A] px-4 py-2.5 text-[11px] text-slate-400">
        <span className="flex items-center gap-2">
          <Database className="h-3.5 w-3.5 text-blue-400" />
          Module Data Source:{" "}
          <strong className="text-slate-200">
            {supabaseStatus.configured
              ? supabaseStatus.dataMode
              : "unconfigured"}
          </strong>
        </span>
        <span>Zero hardcoded financial calculations</span>
      </div>
    </div>
  );
}
