"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { loginSchema } from "@/lib/validation/auth";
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

export function LoginForm({
  supabaseConfigured,
}: {
  supabaseConfigured: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<{
    email?: string;
    password?: string;
  }>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        email: flattened.email?.[0],
        password: flattened.password?.[0],
      });
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setFormError(
        "Supabase Auth is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local to enable live authentication."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (error) {
        setFormError(error.message);
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setFormError("Unable to reach Supabase Authentication service.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="w-full max-w-md border-slate-800/90 bg-[#0C1322]/95 shadow-2xl shadow-black/50">
      <CardHeader className="space-y-3 pb-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-700 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">RecoverIQ 3.1</p>
              <p className="text-[11px] text-slate-400">
                Collections Control Plane
              </p>
            </div>
          </div>
          <Badge variant={supabaseConfigured ? "live" : "warning"}>
            {supabaseConfigured ? "Auth Ready" : "Setup Pending"}
          </Badge>
        </div>

        <div className="space-y-1 pt-1">
          <CardTitle className="text-lg">Operator Sign In</CardTitle>
          <CardDescription>
            Authenticate with your regulated NBFC / enterprise credentials via
            Supabase Auth.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {!supabaseConfigured && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p className="leading-relaxed">
              Supabase environment variables are not configured yet. Form
              validation is active; live sign-in activates once{" "}
              <code className="text-amber-100">.env.local</code> is populated.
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

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Input
            label="Corporate Email"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="compliance@institution.in"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
          />

          <Input
            label="Password"
            type="password"
            name="password"
            autoComplete="current-password"
            placeholder="••••••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />

          <Button
            type="submit"
            variant="primary"
            size="lg"
            isLoading={isSubmitting}
            className="w-full"
          >
            <Lock className="h-4 w-4" />
            <span>Sign In to Control Plane</span>
          </Button>
        </form>

        <div className="border-t border-slate-800/80 pt-4 flex items-center justify-between text-xs">
          <span className="text-slate-500">Phase 0 Shell Access</span>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1 font-medium text-blue-400 hover:text-blue-300"
          >
            <span>Open Dashboard Shell</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
