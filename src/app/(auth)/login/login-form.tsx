"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { loginSchema, sanitizeRedirectPath } from "@/lib/validation/auth";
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

export interface LoginFormProps {
  supabaseConfigured: boolean;
  redirectTo?: string;
  initialNotice?: string | null;
}

export function LoginForm({
  supabaseConfigured,
  redirectTo,
  initialNotice,
}: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [rememberMe, setRememberMe] = React.useState(true);
  const [fieldErrors, setFieldErrors] = React.useState<{
    email?: string;
    password?: string;
  }>({});
  const [formError, setFormError] = React.useState<string | null>(
    initialNotice ?? null
  );
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = loginSchema.safeParse({ email, password, rememberMe });
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        email: flattened.email?.[0],
        password: flattened.password?.[0],
      });
      return;
    }

    if (!supabaseConfigured) {
      setFormError(
        "Supabase Auth is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local to authenticate."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: parsed.data.email,
          password: parsed.data.password,
          rememberMe: parsed.data.rememberMe,
          redirectTo: sanitizeRedirectPath(redirectTo, "/dashboard"),
        }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        error?: string;
        redirectTo?: string;
        fieldErrors?: { email?: string[]; password?: string[] };
      };

      if (!response.ok) {
        if (payload.fieldErrors) {
          setFieldErrors({
            email: payload.fieldErrors.email?.[0],
            password: payload.fieldErrors.password?.[0],
          });
        }
        setFormError(payload.error ?? "Authentication failed. Please try again.");
        return;
      }

      router.push(sanitizeRedirectPath(payload.redirectTo, "/dashboard"));
      router.refresh();
    } catch {
      setFormError("Unable to reach authentication service. Check your connection.");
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
          <CardTitle className="text-lg">Sign In</CardTitle>
          <CardDescription>
            Protected enterprise access. Authenticate with your institution
            account via Supabase Auth.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {!supabaseConfigured && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p className="leading-relaxed">
              Supabase environment variables are missing. Protected dashboards
              remain locked until <code className="text-amber-100">.env.local</code>{" "}
              is configured and migrations are applied.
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
            label="Work Email"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="operator@institution.in"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
            disabled={isSubmitting}
          />

          <Input
            label="Password"
            type={showPassword ? "text" : "password"}
            name="password"
            autoComplete="current-password"
            placeholder="••••••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
            disabled={isSubmitting}
            rightElement={
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="rounded p-1 text-slate-400 hover:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/60 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            }
          />

          <div className="flex items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                disabled={isSubmitting}
                className="h-3.5 w-3.5 rounded border-slate-700 bg-[#070B14] text-blue-600 focus:ring-blue-500"
              />
              <span>Remember session</span>
            </label>

            <Link
              href="/forgot-password"
              className="font-medium text-blue-400 hover:text-blue-300"
            >
              Forgot password?
            </Link>
          </div>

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

        <div className="border-t border-slate-800/80 pt-4 text-[11px] text-slate-400 leading-relaxed">
          Access is strictly provisioned by your{" "}
          <span className="text-slate-200 font-medium">Institution Admin</span>.
          Public registration cannot grant privileged roles.
        </div>
      </CardContent>
    </Card>
  );
}
