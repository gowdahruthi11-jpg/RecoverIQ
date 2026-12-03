import type { Metadata } from "next";
import { getSupabaseStatusSummary } from "@/lib/supabase/env";
import { ForgotPasswordForm } from "./forgot-password-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Forgot Password",
};

export default function ForgotPasswordPage() {
  const supabaseStatus = getSupabaseStatusSummary();

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#070B14] px-4 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(37,99,235,0.16),_transparent_55%)]"
      />
      <div className="relative z-10 w-full max-w-md">
        <ForgotPasswordForm supabaseConfigured={supabaseStatus.configured} />
      </div>
    </div>
  );
}
