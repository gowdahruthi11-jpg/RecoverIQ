import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getPublicSupabaseConfig } from "./env";
import { getServerRealtimeOptions } from "./realtime-transport";

/**
 * Server-only Supabase admin client using SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY.
 * Never import this file in client components or browser bundles.
 */
export function createSupabaseAdminClient(): SupabaseClient | null {
  if (typeof window !== "undefined") {
    throw new Error(
      "Security violation: createSupabaseAdminClient must never run in a browser context."
    );
  }

  const { url } = getPublicSupabaseConfig();
  const secretKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();

  if (
    !url ||
    !secretKey ||
    secretKey.includes("your-supabase-service-role-key") ||
    secretKey.includes("your-supabase-secret-key")
  ) {
    return null;
  }

  const realtime = getServerRealtimeOptions();

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    ...(realtime ? { realtime } : {}),
  });
}
