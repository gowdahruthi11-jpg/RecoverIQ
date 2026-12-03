import { Database, ShieldAlert, Sparkles } from "lucide-react";
import type { SupabaseStatusSummary } from "@/types";
import { Badge } from "@/components/ui/badge";

export function DataModeBadge({ status }: { status: SupabaseStatusSummary }) {
  if (!status.configured) {
    return (
      <Badge variant="warning" title="Supabase environment variables not configured">
        <ShieldAlert className="h-3 w-3" />
        <span>Supabase Unconfigured</span>
      </Badge>
    );
  }

  if (status.dataMode === "live") {
    return (
      <Badge variant="live" title="Connected to live Supabase project">
        <Database className="h-3 w-3" />
        <span>Live Data</span>
      </Badge>
    );
  }

  return (
    <Badge variant="demo" title="Running in explicitly marked demo mode">
      <Sparkles className="h-3 w-3" />
      <span>Demo Mode</span>
    </Badge>
  );
}
