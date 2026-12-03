import type { DataSourceMode, SupabaseStatusSummary } from "@/types";
import { publicEnvSchema } from "@/lib/validation/env";

/**
 * Reads public environment variables safely without throwing during unconfigured setup.
 * Note: Only NEXT_PUBLIC_* keys are read here; service role keys are never referenced.
 */
export function getPublicSupabaseConfig() {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? "",
    NEXT_PUBLIC_DATA_MODE:
      process.env.NEXT_PUBLIC_DATA_MODE === "live" ||
      process.env.NEXT_PUBLIC_DATA_MODE === "demo"
        ? process.env.NEXT_PUBLIC_DATA_MODE
        : undefined,
  });

  const url =
    parsed.success && parsed.data.NEXT_PUBLIC_SUPABASE_URL
      ? parsed.data.NEXT_PUBLIC_SUPABASE_URL
      : "";
  const anonKey =
    parsed.success && parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY
      ? parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY
      : "";

  const isPlaceholderUrl =
    url.includes("your-project-ref") || url.trim().length === 0;
  const isPlaceholderKey =
    anonKey.includes("your-supabase-anon-key") || anonKey.trim().length === 0;

  const configured = !isPlaceholderUrl && !isPlaceholderKey;

  const requestedMode = parsed.success
    ? parsed.data.NEXT_PUBLIC_DATA_MODE
    : undefined;

  let dataMode: DataSourceMode = "unconfigured";
  if (configured) {
    dataMode = requestedMode === "live" ? "live" : "demo";
  } else if (requestedMode === "demo") {
    dataMode = "demo";
  }

  return {
    url: isPlaceholderUrl ? "" : url,
    anonKey: isPlaceholderKey ? "" : anonKey,
    configured,
    dataMode,
  };
}

export function getSupabaseStatusSummary(): SupabaseStatusSummary {
  const config = getPublicSupabaseConfig();
  return {
    configured: config.configured,
    hasUrl: Boolean(config.url),
    hasAnonKey: Boolean(config.anonKey),
    dataMode: config.dataMode,
  };
}
