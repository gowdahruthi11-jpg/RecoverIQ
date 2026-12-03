import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPublicSupabaseConfig } from "./env";

let browserClient: SupabaseClient | null = null;

/**
 * Returns a singleton Supabase browser client using only public anon credentials.
 * Returns null when NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are not configured.
 */
export function createSupabaseBrowserClient(): SupabaseClient | null {
  const { url, anonKey, configured } = getPublicSupabaseConfig();

  if (!configured) {
    return null;
  }

  if (!browserClient) {
    browserClient = createBrowserClient(url, anonKey);
  }

  return browserClient;
}
