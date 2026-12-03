import type { Metadata } from "next";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ResetPasswordForm } from "./reset-password-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reset Password",
};

export default async function ResetPasswordPage() {
  const supabaseStatus = getSupabaseStatusSummary();
  let hasRecoverySession = false;

  if (supabaseStatus.configured) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      hasRecoverySession = Boolean(user);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#070B14] px-4 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(37,99,235,0.16),_transparent_55%)]"
      />
      <div className="relative z-10 w-full max-w-md">
        <ResetPasswordForm
          hasRecoverySession={hasRecoverySession}
          supabaseConfigured={supabaseStatus.configured}
        />
      </div>
    </div>
  );
}
