// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicSupabaseConfig, getSupabaseStatusSummary } from "./env";
import { createSupabaseAdminClient } from "./admin";

describe("Supabase env & security boundaries", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reports unconfigured when placeholder values are present", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://your-project-ref.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "your-supabase-anon-key");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_DATA_MODE", "");

    const summary = getSupabaseStatusSummary();
    expect(summary.configured).toBe(false);
    expect(summary.dataMode).toBe("unconfigured");
  });

  it("supports NEXT_PUBLIC_SUPABASE_ANON_KEY and respects explicit demo/live mode", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://exampleproj.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key");
    vi.stubEnv("NEXT_PUBLIC_DATA_MODE", "live");

    const config = getPublicSupabaseConfig();
    expect(config.configured).toBe(true);
    expect(config.anonKey).toBe("anon-test-key");
    expect(config.dataMode).toBe("live");
  });

  it("supports NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY mapping", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://exampleproj.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "sb_publishable_test_key"
    );

    const config = getPublicSupabaseConfig();
    expect(config.configured).toBe(true);
    expect(config.anonKey).toBe("sb_publishable_test_key");
  });

  it("creates server-only admin client when SUPABASE_SECRET_KEY is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://exampleproj.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "sb_publishable_test_key");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test_key");

    const admin = createSupabaseAdminClient();
    expect(admin).not.toBeNull();
  });

  it("blocks admin client execution when window is defined", () => {
    vi.stubGlobal("window", {});
    expect(() => createSupabaseAdminClient()).toThrow(/Security violation/);
  });
});
