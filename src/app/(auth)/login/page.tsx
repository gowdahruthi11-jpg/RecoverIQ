import type { Metadata } from "next";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Operator Sign In",
};

export default function LoginPage() {
  const supabaseStatus = getSupabaseStatusSummary();

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#070B14] px-4 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(37,99,235,0.16),_transparent_55%)]"
      />
      <div className="relative z-10 w-full max-w-md space-y-6">
        <LoginForm supabaseConfigured={supabaseStatus.configured} />
        <p className="text-center text-[11px] text-slate-500">
          Protected by RecoverIQ Niyam Compliance &amp; Supabase Auth. Only
          public anon credentials are used in the browser.
        </p>
      </div>
    </div>
  );
}
