import type { DataSourceMode, SupabaseStatusSummary } from "@/types";
import { publicEnvSchema } from "@/lib/validation/env";

function isPlaceholderValue(value: string, placeholderTokens: string[]): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return placeholderTokens.some((token) => trimmed.includes(token));
}

/**
 * Reads public environment variables safely without throwing during unconfigured setup.
 * Supports both NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and NEXT_PUBLIC_SUPABASE_ANON_KEY.
 * Note: Only NEXT_PUBLIC_* keys are read here; server secret keys are never referenced.
 */
export function getPublicSupabaseConfig() {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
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

  const rawAnonKey =
    parsed.success && parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY
      ? parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY
      : "";

  const rawPublishableKey =
    parsed.success && parsed.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      ? parsed.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      : "";

  const validPublishable = !isPlaceholderValue(rawPublishableKey, [
    "your-supabase-publishable-key",
    "your-supabase-anon-key",
  ])
    ? rawPublishableKey.trim()
    : "";

  const validAnon = !isPlaceholderValue(rawAnonKey, [
    "your-supabase-publishable-key",
    "your-supabase-anon-key",
  ])
    ? rawAnonKey.trim()
    : "";

  const anonKey = validPublishable || validAnon;
  const isPlaceholderUrl = isPlaceholderValue(url, ["your-project-ref"]);

  const configured = !isPlaceholderUrl && anonKey.length > 0;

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
    url: isPlaceholderUrl ? "" : url.trim(),
    anonKey,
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
