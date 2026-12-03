"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Mail, ShieldAlert } from "lucide-react";
import { forgotPasswordSchema } from "@/lib/validation/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function ForgotPasswordForm({
  supabaseConfigured,
}: {
  supabaseConfigured: boolean;
}) {
  const [email, setEmail] = React.useState("");
  const [fieldError, setFieldError] = React.useState<string | undefined>();
  const [formError, setFormError] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(
    null
  );
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldError(undefined);
    setFormError(null);
    setSuccessMessage(null);

    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setFieldError(parsed.error.flatten().fieldErrors.email?.[0]);
      return;
    }

    if (!supabaseConfigured) {
      setFormError(
        "Supabase Auth is not configured yet. Configure .env.local to send recovery emails."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: parsed.data.email }),
      });

      const payload = (await response.json()) as {
        error?: string;
        message?: string;
      };

      if (!response.ok) {
        setFormError(payload.error ?? "Unable to request password reset.");
        return;
      }

      setSuccessMessage(
        payload.message ??
          "If an account exists for that email address, a password reset link has been sent."
      );
    } catch {
      setFormError("Network error while requesting password recovery.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="w-full max-w-md border-slate-800/90 bg-[#0C1322]/95 shadow-2xl shadow-black/50">
      <CardHeader className="space-y-2 pb-5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-widest text-blue-400">
            Account Recovery
          </span>
          <Badge variant={supabaseConfigured ? "live" : "warning"}>
            {supabaseConfigured ? "Auth Ready" : "Setup Pending"}
          </Badge>
        </div>
        <CardTitle className="text-lg">Forgot Password</CardTitle>
        <CardDescription>
          Enter your registered email address to receive a one-time Supabase
          password recovery link.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {!supabaseConfigured && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p>
              Supabase Auth is not configured yet. Populate{" "}
              <code className="text-amber-100">.env.local</code> first.
            </p>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/35 bg-rose-950/25 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {formError}
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-950/20 px-3.5 py-3 text-xs text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <p>{successMessage}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Input
            label="Registered Email"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="operator@institution.in"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldError}
            disabled={isSubmitting}
          />

          <Button
            type="submit"
            variant="primary"
            size="lg"
            isLoading={isSubmitting}
            className="w-full"
          >
            <Mail className="h-4 w-4" />
            <span>Send Recovery Link</span>
          </Button>
        </form>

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
