"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ErrorState } from "@/components/ui/error-state";
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("RecoverIQ boundary error:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#070B14] p-6">
      <div className="w-full max-w-lg space-y-4">
        <ErrorState
          title="Unexpected control plane error"
          message={
            error.message ||
            "An unexpected rendering error occurred. You can retry or return to the Command Center."
          }
          onRetry={reset}
        />
        <div className="flex justify-center">
          <Link href="/dashboard">
            <Button variant="ghost" size="sm">
              Return to Command Center
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
