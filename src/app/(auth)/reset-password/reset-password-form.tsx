"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
} from "lucide-react";
import { resetPasswordSchema } from "@/lib/validation/auth";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function ResetPasswordForm({
  hasRecoverySession,
  supabaseConfigured,
}: {
  hasRecoverySession: boolean;
  supabaseConfigured: boolean;
}) {
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<{
    password?: string;
    confirmPassword?: string;
  }>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isSuccess, setIsSuccess] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = resetPasswordSchema.safeParse({ password, confirmPassword });
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        password: flattened.password?.[0],
        confirmPassword: flattened.confirmPassword?.[0],
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const payload = (await response.json()) as {
        error?: string;
        fieldErrors?: { password?: string[]; confirmPassword?: string[] };
      };

      if (!response.ok) {
        if (payload.fieldErrors) {
          setFieldErrors({
            password: payload.fieldErrors.password?.[0],
            confirmPassword: payload.fieldErrors.confirmPassword?.[0],
          });
        }
        setFormError(payload.error ?? "Unable to update password.");
        return;
      }

      setIsSuccess(true);
      setTimeout(() => {
        router.push("/dashboard");
        router.refresh();
      }, 1200);
    } catch {
      setFormError("Unable to reach authentication service.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="w-full max-w-md border-slate-800/90 bg-[#0C1322]/95 shadow-2xl shadow-black/50">
      <CardHeader className="space-y-2 pb-5">
        <span className="text-xs font-semibold uppercase tracking-widest text-blue-400">
          Security Update
        </span>
        <CardTitle className="text-lg">Set New Password</CardTitle>
        <CardDescription>
          Choose a strong password of at least 10 characters for your RecoverIQ
          account.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {!supabaseConfigured || !hasRecoverySession ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-lg border border-amber-500/35 bg-amber-950/20 px-3.5 py-3 text-xs text-amber-200 leading-relaxed"
            >
              {!supabaseConfigured
                ? "Supabase Auth is not configured yet. Configure .env.local before resetting passwords."
                : "No active recovery session found. Open the password reset link from your email or request a new link."}
            </div>
            <Link href="/forgot-password">
              <Button variant="outline" className="w-full">
                Request New Recovery Link
              </Button>
            </Link>
          </div>
        ) : isSuccess ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-950/20 px-3.5 py-3 text-xs text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <p>Password updated successfully. Redirecting to Command Center…</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/35 bg-rose-950/25 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {formError}
              </div>
            )}

            <Input
              label="New Password"
              type={showPassword ? "text" : "password"}
              name="password"
              autoComplete="new-password"
              placeholder="Minimum 10 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fieldErrors.password}
              disabled={isSubmitting}
              rightElement={
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="rounded p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              }
            />

            <Input
              label="Confirm New Password"
              type={showPassword ? "text" : "password"}
              name="confirmPassword"
              autoComplete="new-password"
              placeholder="Re-enter new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              error={fieldErrors.confirmPassword}
              disabled={isSubmitting}
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isSubmitting}
              className="w-full"
            >
              <KeyRound className="h-4 w-4" />
              <span>Update Password</span>
            </Button>
          </form>
        )}

        <div className="border-t border-slate-800/80 pt-4">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Sign In</span>
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
