import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getPublicSupabaseConfig } from "./env";
import { getServerRealtimeOptions } from "./realtime-transport";

/**
 * Creates a request-scoped Supabase server client using Next.js cookies and the public anon/publishable key.
 * Returns null if Supabase environment variables are not configured yet.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  const { url, anonKey, configured } = getPublicSupabaseConfig();

  if (!configured) {
    return null;
  }

  const cookieStore = await cookies();
  const realtime = getServerRealtimeOptions();

  return createServerClient(url, anonKey, {
    ...(realtime ? { realtime } : {}),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot mutate cookies during render; middleware handles refresh.
        }
      },
    },
  });
}
