export type DataSourceMode = "demo" | "live" | "unconfigured";

export type ModuleReadiness = "shell-ready" | "planned" | "configured";

export interface PlatformModuleStatus {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  route: string;
  readiness: ModuleReadiness;
  phase: string;
  description: string;
}

export interface AsyncViewState<T> {
  status: "idle" | "loading" | "ready" | "empty" | "error";
  data: T | null;
  errorMessage?: string;
  dataMode: DataSourceMode;
}

export interface SupabaseStatusSummary {
  configured: boolean;
  hasUrl: boolean;
  hasAnonKey: boolean;
  dataMode: DataSourceMode;
}
