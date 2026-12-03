import type { RealtimeClientOptions } from "@supabase/supabase-js";

/**
 * Fallback WebSocket constructor used strictly on Node <22 server runtimes where
 * globalThis.WebSocket is absent so HTTP-only Auth/PostgREST clients can initialize.
 */
class ServerFallbackWebSocket {
  constructor() {
    throw new Error(
      "Realtime WebSocket connections require Node 22+ or browser WebSocket support."
    );
  }
}

export function getServerRealtimeOptions(): RealtimeClientOptions | undefined {
  if (typeof WebSocket !== "undefined") {
    return undefined;
  }

  return {
    transport: ServerFallbackWebSocket as unknown as RealtimeClientOptions["transport"],
  };
}
